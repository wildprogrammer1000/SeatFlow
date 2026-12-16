import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type ApplySeats, clock, mine, withShow } from "./holds";

import { line } from "./queue";
import { gateway, provider, notification, type Outcome } from "./payments";
type Tx = Prisma.TransactionClient;
const fields = {
  provider: true,
  refundFailed: true,
  refundedAt: true,
  id: true,
  holdId: true,
  status: true,
  amount: true,
  paymentMethod: true,
  createdAt: true,
  resolvedAt: true,
  checkBy: true,
  items: {
    select: { showSeatId: true, price: true, ticketId: true, usedAt: true },
    orderBy: { showSeatId: "asc" },
  },
} satisfies Prisma.OrderSelect;
const payment = z.object({
  method: z.enum(["CARD", "EASY"]),
  scenario: z.enum(["APPROVE", "DECLINE", "DELAY"]).default("APPROVE"),
});

// Only a known processor result changes inventory. checkBy merely changes the message.
async function settle(
  tx: Tx,
  apply: ApplySeats,
  showtimeId: string,
  holdId: string,
  outcome?: Outcome,
) {
  const order = await tx.order.findUniqueOrThrow({
    where: { holdId },
    include: { items: true },
  });
  const now = await clock(tx);
  if (
    order.status === "PENDING" &&
    !outcome &&
    order.provider === "MOCK" &&
    order.resultAt &&
    now >= order.resultAt
  )
    outcome = (await gateway(order).charge(order)) ?? undefined;
  if (order.status === "PENDING" && outcome && outcome.success !== null) {
    const approved = outcome.success;
    const changed = await apply(
      {
        id: { in: order.items.map((i) => i.showSeatId) },
        showtimeId,
        status: "HELD",
        holds: { some: { holdId } },
      },
      approved ? "SOLD" : "AVAILABLE",
    );
    if (!changed.length || changed.length !== order.items.length)
      throw new ConflictException("좌석 정보를 확인 중입니다.");
    if (approved) {
      for (const item of order.items)
        await tx.orderItem.update({
          where: {
            orderId_showSeatId: {
              orderId: order.id,
              showSeatId: item.showSeatId,
            },
          },
          data: { ticketId: randomUUID() },
        });
    }
    await tx.order.update({
      where: { id: order.id, status: "PENDING" },
      data: {
        paymentId: outcome.id,
        status: approved ? "PAID" : "FAILED",
        resolvedAt: now,
      },
    });
  }
  return tx.order.findUniqueOrThrow({ where: { holdId }, select: fields });
}

// Private status checks don't need the entire seat map or a show lock.
export async function orderStatus(
  db: PrismaClient,
  id: string,
  userId: string,
) {
  const receipt = await db.order.findFirst({
    where: { id, hold: { userId } },
    select: fields,
  });
  if (!receipt) throw new NotFoundException("주문을 찾을 수 없습니다.");
  return { receipt, serverNow: new Date() };
}

// Called inside the same show lock as the inventory snapshot.
export async function receipt(
  tx: Tx,
  apply: ApplySeats,
  userId: string,
  showtimeId: string,
  booking?: string,
) {
  const order = await tx.order.findFirst({
    where: {
      hold: { userId, showtimeId },
      ...(booking ? { holdId: booking } : { status: "PENDING" as const }),
    },
    select: { holdId: true },
  });
  return order ? settle(tx, apply, showtimeId, order.holdId) : null;
}

export async function checkout(
  db: PrismaClient,
  holdId: string,
  userId: string,
  body: unknown,
) {
  const input = payment.safeParse(body);
  if (!input.success)
    throw new BadRequestException("결제 수단과 모의 결제 방식을 확인하세요.");
  const owner = await db.hold.findUnique({
    where: { id: holdId },
    select: { userId: true, showtimeId: true },
  });
  if (!owner || owner.userId !== userId)
    throw new ForbiddenException("본인의 예매만 결제할 수 있습니다.");
  const { showtimeId } = owner;
  const { scenario, method } = input.data;
  const accepted = await withShow(db, showtimeId, async (tx, _now, show) => {
    // The original choice wins even when a retry carries a different scenario or method.
    if (await tx.order.findUnique({ where: { holdId }, select: { id: true } }))
      return true;
    const hold = await mine(tx, showtimeId, userId);
    if (!hold || hold.id !== holdId) return false;
    const seats = await tx.showSeat.findMany({
      where: { id: { in: hold.seatIds }, showtimeId, status: "HELD" },
      select: { id: true, price: true },
    });
    if (!seats.length || seats.length !== hold.seatIds.length)
      throw new ConflictException("좌석 정보를 다시 확인하세요.");
    const now = await clock(tx);
    const claimed = await tx.hold.updateMany({
      where: { id: holdId, userId, status: "ACTIVE", expiresAt: { gt: now } },
      data: { status: "CONVERTED" },
    });
    if (!claimed.count) return false;
    const processor = provider();
    const amount = seats.reduce((sum, s) => sum + s.price, 0);
    if (
      processor === "STRIPE" &&
      (method !== "CARD" || scenario !== "APPROVE" || amount > 99999999)
    )
      throw new BadRequestException(
        "Stripe 테스트 카드로 99,999,999원까지만 결제할 수 있습니다.",
      );
    // CONVERTED seats stay HELD but are no longer subject to the ACTIVE expiry sweep.
    await tx.order.create({
      data: {
        holdId,
        provider: processor,
        requestKey: processor.toLowerCase() + ":" + holdId,
        paymentMethod: method,
        scenario,
        createdAt: now,
        checkBy: new Date(now.getTime() + 4000),
        resultAt: new Date(now.getTime() + (scenario === "DELAY" ? 10000 : 0)),
        amount,
        items: {
          create: seats.map((s) => ({ showSeatId: s.id, price: s.price })),
        },
      },
    });
    return show;
  });
  if (!accepted)
    throw new GoneException(
      "결제 시간이 만료되었습니다. 좌석을 다시 선택하세요.",
    );
  // A new order no longer needs a selection slot. Replays must not release a later pass.
  if (accepted !== true && accepted.queueLimit)
    await line(accepted, "leave", userId).catch(() => undefined);
  // Persist acceptance separately so an interruption can be recovered without charging again.
  await processOrder(db, holdId);
  return db.order.findUniqueOrThrow({ where: { holdId }, select: fields });
}

// Provider I/O happens outside the show lock. The locked re-read fences stale
// replies, including a delayed failed refund from an earlier attempt.
async function processOrder(db: PrismaClient, holdId: string) {
  const o = await db.order.findUniqueOrThrow({
    where: { holdId },
    include: { hold: { select: { showtimeId: true } } },
  });
  const refund = o.status === "REFUND_PENDING";
  if (
    (!refund && o.status !== "PENDING") ||
    !o.resultAt ||
    +o.resultAt > Date.now()
  )
    return;
  const result = await (
    refund ? gateway(o).refund(o) : gateway(o).charge(o)
  ).catch(() => null);
  const showId = o.hold.showtimeId;
  await withShow(db, showId, async (tx, now, _show, apply) => {
    const current = await tx.order.findUniqueOrThrow({
      where: { holdId },
      include: { items: true },
    });
    if (current.status !== o.status || current.refundKey !== o.refundKey)
      return;
    const known = refund ? current.refundId : current.paymentId;
    if (known && result && known !== result.id) return;
    const where = { id: o.id };
    if (!result || result.success === null) {
      await tx.order.update({
        where,
        data: {
          resultAt: new Date(+now + 15000),
          ...(refund ? { refundId: result?.id } : { paymentId: result?.id }),
        },
      });
      return;
    }
    if (!refund) {
      await settle(tx, apply, showId, holdId, result);
      return;
    }
    if (result.success) {
      const released = await apply(
        { status: "SOLD", id: { in: current.items.map((i) => i.showSeatId) } },
        "AVAILABLE",
      );
      if (!released.length || released.length !== current.items.length)
        throw new ConflictException("재고를 확인하세요.");
      await tx.orderItem.updateMany({
        where: { orderId: o.id },
        data: { voidedAt: now },
      });
    }
    await tx.order.update({
      where,
      data: {
        status: result.success ? "CANCELED" : "PAID",
        refundId: result.id,
        refundFailed: !result.success,
        refundedAt: result.success ? now : null,
        resultAt: null,
      },
    });
  });
}

export async function cancel(db: PrismaClient, id: string, userId: string) {
  const order = await db.order.findFirst({
    where: { id, hold: { userId } },
    select: { hold: true },
  });
  if (!order) throw new ForbiddenException("본인의 예매만 취소할 수 있습니다.");
  const { showtimeId } = order.hold;
  await withShow(db, showtimeId, async (tx, now) => {
    const current = await tx.order.findUniqueOrThrow({
      where: { id },
      include: { items: true, hold: { include: { showtime: true } } },
    });
    if (current.status === "CANCELED" || current.status === "REFUND_PENDING")
      return;
    if (
      current.status !== "PAID" ||
      current.items.some((i) => i.usedAt) ||
      now >= current.hold.showtime.startsAt
    )
      throw new ConflictException(
        "공연 시작 전 미사용 예매만 전체 취소할 수 있습니다.",
      );
    await tx.order.update({
      where: { id },
      data: {
        status: "REFUND_PENDING",
        refundKey: randomUUID(),
        refundRequestedAt: now,
        refundFailed: false,
        refundId: null,
        resultAt: now,
      },
    });
  });
  await processOrder(db, order.hold.id);
  return db.order.findUniqueOrThrow({
    where: { id },
    select: { status: true, refundFailed: true },
  });
}

export async function admit(
  db: PrismaClient,
  showtimeId: string,
  userId: string,
  body: unknown,
) {
  const code = z.object({ ticketId: z.uuid() }).safeParse(body);
  if (!code.success) throw new BadRequestException("티켓 번호를 확인하세요.");
  return withShow(db, showtimeId, async (tx, now) => {
    const show = await tx.showtime.findFirst({
      where: { id: showtimeId, staff: { some: { id: userId } } },
      include: { performance: true },
    });
    if (!show) throw new ForbiddenException("배정받은 회차가 아닙니다.");
    const item = await tx.orderItem.findUnique({
      where: { ticketId: code.data.ticketId },
      include: { order: true, showSeat: { include: { seat: true } } },
    });
    if (
      !item ||
      item.showSeat.showtimeId !== showtimeId ||
      item.showSeat.status !== "SOLD" ||
      item.voidedAt ||
      item.order.status !== "PAID" ||
      +now >= +show.startsAt + show.performance.minutes * 60000
    )
      throw new ConflictException("회차가 다르거나 유효하지 않은 티켓입니다.");
    if (item.usedAt) throw new ConflictException("이미 입장한 티켓입니다.");
    await tx.orderItem.update({
      where: { ticketId: item.ticketId! },
      data: { usedAt: now, usedBy: userId },
    });
    return { label: item.showSeat.seat.label, usedAt: now };
  });
}

export async function wake(db: PrismaClient, raw: Buffer, signature: string) {
  const event = notification(raw, signature);
  if (event?.id && event.external) {
    await db.order.updateMany({
      where: {
        id: event.id,
        provider: "STRIPE",
        ...(event.refund
          ? { status: "REFUND_PENDING", refundId: event.external }
          : { status: "PENDING", paymentId: event.external }),
      },
      data: { resultAt: new Date() },
    });
  }
  return { received: true };
}

export async function reconcile(db: PrismaClient) {
  const due = await db.order.findMany({
    where: {
      status: { in: ["PENDING", "REFUND_PENDING"] },
      resultAt: { lte: new Date() },
    },
    orderBy: { resultAt: "asc" },
    take: 50,
    select: { holdId: true },
  });
  for (const { holdId } of due) {
    try {
      await processOrder(db, holdId);
    } catch {
      console.error("결제·환불 재확인 실패");
    }
  }
}

export async function bookings(
  db: PrismaClient,
  userId: string,
  upcoming: boolean,
) {
  const orders = await db.order.findMany({
    where: {
      hold: { userId },
      ...(upcoming ? { status: "PAID" as const } : {}),
    },
    select: {
      id: true,
      holdId: true,
      amount: true,
      createdAt: true,
      resolvedAt: true,
      paymentMethod: true,
      refundFailed: true,
      provider: true,
      status: true,
      items: {
        select: {
          usedAt: true,
          showSeat: { select: { seat: { select: { label: true } } } },
        },
        orderBy: { showSeatId: "asc" },
      },
      hold: {
        select: {
          showtime: {
            select: {
              id: true,
              startsAt: true,
              performance: { select: { id: true, title: true, minutes: true } },
            },
          },
        },
      },
    },
    orderBy: upcoming
      ? { hold: { showtime: { startsAt: "asc" } } }
      : { createdAt: { sort: "desc", nulls: "last" } },
  });
  return orders
    .map(({ holdId, items, hold: { showtime }, ...order }) => ({
      ...order,
      booking: holdId,
      count: items.length,
      used: items.filter((i) => i.usedAt).length,
      labels: items.map((i) => i.showSeat.seat.label),
      showId: showtime.id,
      startsAt: showtime.startsAt,
      performance: showtime.performance,
      ended:
        showtime.startsAt.getTime() + showtime.performance.minutes * 60000 <=
        Date.now(),
    }))
    .filter((order) => !upcoming || !order.ended);
}
