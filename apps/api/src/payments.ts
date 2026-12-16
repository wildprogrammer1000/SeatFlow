import type { Order } from "@prisma/client";
import Stripe from "stripe";
import { BadRequestException } from "@nestjs/common";

export type Outcome = { success: boolean | null; id: string };
interface Gateway {
  charge(order: Order): Promise<Outcome | null>;
  refund(order: Order): Promise<Outcome | null>;
}

const mock: Gateway = {
  async charge(o) {
    if (!["APPROVE", "DELAY", "DECLINE"].includes(o.scenario)) return null;
    return { success: o.scenario !== "DECLINE", id: "mock:" + o.id };
  },
  async refund(o) {
    return { success: true, id: "mock:" + o.refundKey };
  },
};

export function provider() {
  const key = process.env.STRIPE_TEST_SECRET_KEY;
  if (!key) return "MOCK";
  if (!key.startsWith("sk_test_"))
    throw new Error("Stripe 테스트 키만 허용됩니다.");
  return "STRIPE";
}

function client() {
  if (provider() !== "STRIPE") throw new Error("테스트 키가 필요합니다.");
  const port = process.env.NODE_ENV === "test" && process.env.TEST_STRIPE_PORT;
  return new Stripe(process.env.STRIPE_TEST_SECRET_KEY!, {
    maxNetworkRetries: 0,
    timeout: 5000,
    ...(port
      ? { host: "127.0.0.1", protocol: "http" as const, port: Number(port) }
      : {}),
  });
}

// Do not create again after the provider's idempotency retention window.
const recent = (at: Date | null) =>
  at && Date.now() - at.getTime() < 23 * 3600000;
const stripe: Gateway = {
  async charge(o) {
    const api = client();
    if (!o.paymentId && !recent(o.createdAt)) return null;
    const p = o.paymentId
      ? await api.paymentIntents.retrieve(o.paymentId)
      : await api.paymentIntents
          .create(
            {
              amount: o.amount,
              currency: "krw",
              allowed_payment_method_types: ["card"],
              payment_method: "pm_card_visa",
              confirm: true,
              metadata: { orderId: o.id },
            },
            { idempotencyKey: o.requestKey },
          )
          .catch((error) => {
            if (
              error instanceof Stripe.errors.StripeCardError &&
              error.payment_intent
            )
              return error.payment_intent;
            throw error;
          });
    if (
      p.livemode !== false ||
      p.metadata.orderId !== o.id ||
      p.amount !== o.amount ||
      p.currency !== "krw" ||
      !p.id ||
      (o.paymentId && p.id !== o.paymentId)
    )
      return null;
    if (p.status === "succeeded" && p.amount_received === o.amount)
      return { success: true, id: p.id };
    if (p.status === "canceled" || p.status === "requires_payment_method")
      return { success: false, id: p.id };
    return { success: null, id: p.id };
  },
  async refund(o) {
    if (
      !o.paymentId ||
      !o.refundKey ||
      (!o.refundId && !recent(o.refundRequestedAt))
    )
      return null;
    const api = client();
    const r = o.refundId
      ? await api.refunds.retrieve(o.refundId)
      : await api.refunds.create(
          {
            payment_intent: o.paymentId,
            amount: o.amount,
            metadata: { orderId: o.id, attempt: o.refundKey },
          },
          { idempotencyKey: o.refundKey },
        );
    if (
      !r.id ||
      (o.refundId && r.id !== o.refundId) ||
      r.metadata?.orderId !== o.id ||
      r.metadata.attempt !== o.refundKey ||
      r.payment_intent !== o.paymentId ||
      r.amount !== o.amount ||
      r.currency !== "krw"
    )
      return null;
    return {
      id: r.id,
      success:
        r.status === "succeeded"
          ? true
          : ["failed", "canceled"].includes(r.status ?? "")
            ? false
            : null,
    };
  },
};

export function gateway(o: Order) {
  if (o.provider === "STRIPE") return stripe;
  if (o.provider === "MOCK") return mock;
  throw Error("알 수 없는 결제 방식입니다.");
}

// A signed event only wakes reconciliation. Never issue tickets from its payload.
export function notification(raw: Buffer, signature: string) {
  try {
    const secret = process.env.STRIPE_TEST_WEBHOOK_SECRET;
    if (!secret || !signature) throw Error();
    const event = client().webhooks.constructEvent(raw, signature, secret);
    if (event.livemode) throw Error();
    if (
      event.type === "payment_intent.succeeded" ||
      event.type === "payment_intent.payment_failed" ||
      event.type === "refund.updated" ||
      event.type === "refund.created"
    ) {
      const obj = event.data.object;
      return {
        id: obj.metadata?.orderId,
        external: obj.id,
        refund: obj.object === "refund",
      };
    }
  } catch {
    throw new BadRequestException("테스트 결제 알림을 검증하지 못했습니다.");
  }
}
