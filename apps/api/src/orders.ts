import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
} from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type ApplySeats, clock, mine, withShow } from "./holds";

type Tx = Prisma.TransactionClient;
const fields = {
  id: true,
  holdId: true,
  status: true,
  amount: true,
  paymentMethod: true,
  createdAt: true,
  resolvedAt: true,
  checkBy: true,
  items: {
    select: { showSeatId: true, price: true, ticketId: true },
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
) {
  const order = await tx.order.findUniqueOrThrow({
    where: { holdId },
    select: { ...fields, resultAt: true, scenario: true },
  });
  const now = await clock(tx);
  if (order.status === "PENDING" && order.resultAt && now >= order.resultAt) {
    const approved = order.scenario === "APPROVE" || order.scenario === "DELAY";
    if (!approved && order.scenario !== "DECLINE")
      throw new ConflictException("결제 결과를 확인 중입니다.");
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
      data: { status: approved ? "PAID" : "FAILED", resolvedAt: now },
    });
  }
  return tx.order.findUniqueOrThrow({ where: { holdId }, select: fields });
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
  const accepted = await withShow(db, showtimeId, async (tx) => {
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
    // CONVERTED seats stay HELD but are no longer subject to the ACTIVE expiry sweep.
    await tx.order.create({
      data: {
        holdId,
        requestKey: "mock:" + holdId,
        paymentMethod: method,
        scenario,
        createdAt: now,
        checkBy: new Date(now.getTime() + 4000),
        resultAt: new Date(now.getTime() + (scenario === "DELAY" ? 10000 : 0)),
        amount: seats.reduce((sum, s) => sum + s.price, 0),
        items: {
          create: seats.map((s) => ({ showSeatId: s.id, price: s.price })),
        },
      },
    });
    return true;
  });
  if (!accepted)
    throw new GoneException(
      "결제 시간이 만료되었습니다. 좌석을 다시 선택하세요.",
    );
  // Persist acceptance separately so an interruption can be recovered without charging again.
  return withShow(db, showtimeId, (tx, _now, _show, apply) =>
    settle(tx, apply, showtimeId, holdId),
  );
}

export async function reconcile(db: PrismaClient) {
  const due = await db.$queryRaw<
    { showtimeId: string; holdId: string }[]
  >`SELECT h."showtimeId",o."holdId" FROM "Order" o JOIN "Hold" h ON o."holdId"=h.id WHERE o.status='PENDING' AND o."resultAt"<=clock_timestamp() ORDER BY o."resultAt" LIMIT 50`;
  for (const { showtimeId, holdId } of due) {
    try {
      await withShow(db, showtimeId, (tx, _now, _show, apply) =>
        settle(tx, apply, showtimeId, holdId),
      );
    } catch (error) {
      console.error("결제 재확인 실패", error);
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
      status: true,
      items: {
        select: { showSeat: { select: { seat: { select: { label: true } } } } },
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
