// Loopback-only contract fixture. The actual Stripe SDK serializes every request.
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";

export async function paymentFixture() {
  const records = new Map(),
    keys = new Map();
  let mode = "succeeded";
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const params = new URLSearchParams(body);
    const send = (value, status = 200) =>
      res
        .writeHead(status, { "content-type": "application/json" })
        .end(JSON.stringify(value));
    if (req.url.startsWith("/fixture/")) {
      mode = req.url.split("/").pop();
      return send({ ok: true });
    }
    const refund = req.url.startsWith("/v1/refunds");
    const key = req.headers["idempotency-key"];
    const obj = refund ? "refund" : "payment_intent";
    let record;
    if (req.method === "POST") {
      if (
        !key ||
        !params.get("metadata[orderId]") ||
        (!refund &&
          (params.get("payment_method") !== "pm_card_visa" ||
            params.get("confirm") !== "true")) ||
        (refund && !records.has(params.get("payment_intent")))
      )
        return send({ error: { message: "Invalid parameters" } }, 400);
      if (!keys.has(key)) {
        const id = obj + "_" + randomUUID();
        keys.set(key, id);
        records.set(id, {
          object: obj,
          id,
          livemode: false,
          metadata: {
            orderId: params.get("metadata[orderId]"),
            attempt: params.get("metadata[attempt]"),
          },
          payment_intent: params.get("payment_intent"),
          amount: Number(params.get("amount")),
          currency: params.get("currency") ?? "krw",
        });
      }
      record = records.get(keys.get(key));
    } else record = records.get(req.url.split("/").pop());
    if (!record) return send({ error: { message: "Not found" } }, 404);
    if (mode === "offline")
      return send({ error: { message: "unavailable" } }, 503);
    return send({
      ...record,
      status: mode === "mismatch" ? "succeeded" : mode,
      amount_received: mode === "mismatch" ? 1 : record.amount,
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  Object.assign(process.env, {
    TEST_STRIPE_PORT: String(server.address().port),
    STRIPE_TEST_SECRET_KEY: "sk_test_" + randomUUID(),
    STRIPE_TEST_WEBHOOK_SECRET: randomUUID(),
  });
  return server;
}
