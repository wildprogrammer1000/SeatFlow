import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from "@nestjs/common";
import { requirePass } from "./queue";
import { committed } from "./live";
import { Inventory, Prisma, PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

type Tx = Prisma.TransactionClient;
const duration =
  process.env.NODE_ENV === "test" &&
  new URL(process.env.DATABASE_URL!).searchParams.get("schema") ===
    "seatflow_test_01"
    ? z.coerce
        .number()
        .int()
        .positive()
        .parse(process.env.TEST_HOLD_SECONDS ?? 300)
    : 300;
const selection = z.object({
  seatIds: z
    .array(z.string().min(1).max(128))
    .min(1)
    .max(4)
    .refine((ids) => new Set(ids).size === ids.length),
  requestId: z.string().uuid().optional(),
});
export type ApplySeats = (
  where: Prisma.ShowSeatWhereInput,
  status: Inventory,
) => Promise<{ id: string }[]>;
type Schedule = {
  id: string;
  queueLimit: number;
  queueEpoch: number;
  lockMs: number;
  paused: boolean;
  performanceId: string;
  opensAt: Date;
  startsAt: Date;
};
export async function clock(tx: Tx) {
  const [row] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp() AS now`;
  return row!.now;
}
async function free(
  tx: Tx,
  apply: ApplySeats,
  showtimeId: string,
  ids: string[],
  status: "EXPIRED" | "RELEASED",
) {
  if (!ids.length) return;
  await apply(
    {
      showtimeId,
      status: "HELD",
      holds: { some: { holdId: { in: ids } } },
    },
    "AVAILABLE",
  );
  await tx.hold.updateMany({
    where: { id: { in: ids }, status: "ACTIVE" },
    data: { status },
  });
}
// All inventory changes for a show share this lock. Read the clock AFTER any wait.
export async function withShow<T>(
  db: PrismaClient,
  showtimeId: string,
  run: (tx: Tx, now: Date, schedule: Schedule, apply: ApplySeats) => Promise<T>,
) {
  const changes = new Map<string, Inventory>();
  let revision = 0;
  const result = await db.$transaction(async (tx) => {
    const [show] = await tx.$queryRaw<
      Schedule[]
    >`WITH locked AS MATERIALIZED (SELECT s.id,s."queueLimit",s."queueEpoch",s."opensAt",COALESCE(s."closesAt",s."startsAt") AS "startsAt",s.paused,s."performanceId" FROM "Showtime" s WHERE s.id=${showtimeId} FOR UPDATE OF s) SELECT locked.*, (extract(epoch from clock_timestamp()-statement_timestamp())*1000)::float8 AS "lockMs" FROM locked`;
    if (
      show &&
      process.env.NODE_ENV === "test" &&
      process.env.LOAD_METRICS === "1"
    )
      process.send?.({ lockMs: show.lockMs });
    if (!show) throw new NotFoundException("회차를 찾을 수 없습니다.");
    const apply: ApplySeats = async (where, status) => {
      const rows = await tx.showSeat.updateManyAndReturn({
        where: { ...where, showtimeId },
        data: { status },
        select: { id: true },
      });
      if (rows.length && !changes.size) {
        const updated = await tx.showtime.update({
          where: { id: showtimeId },
          data: { revision: { increment: 1 } },
          select: { revision: true },
        });
        revision = updated.revision;
      }
      for (const row of rows) changes.set(row.id, status);
      return rows;
    };
    const now = await clock(tx);
    const expired = await tx.hold.findMany({
      where: { showtimeId, status: "ACTIVE", expiresAt: { lte: now } },
      select: { id: true },
    });
    await free(
      tx,
      apply,
      showtimeId,
      expired.map((h) => h.id),
      "EXPIRED",
    );
    return run(tx, now, show, apply);
  });
  if (changes.size)
    committed({
      showId: showtimeId,
      revision,
      changes: Array.from(changes, ([id, status]) => ({ id, status })),
    });
  return result;
}
export async function expireDue(db: PrismaClient) {
  const due = await db.$queryRaw<
    { showtimeId: string }[]
  >`SELECT DISTINCT "showtimeId" FROM "Hold" WHERE status='ACTIVE' AND "expiresAt" <= clock_timestamp()`;
  for (const { showtimeId } of due)
    await withShow(db, showtimeId, async () => {});
}
const includeItems = {
  items: {
    select: { showSeatId: true },
    orderBy: { showSeatId: "asc" as const },
  },
};
type Bundle = { id: string; expiresAt: Date; items: { showSeatId: string }[] };
function view(hold: Bundle) {
  return {
    id: hold.id,
    expiresAt: hold.expiresAt,
    seatIds: hold.items.map((i) => i.showSeatId),
  };
}
export async function mine(tx: Tx, showtimeId: string, userId: string) {
  const hold = await tx.hold.findFirst({
    where: { showtimeId, userId, status: "ACTIVE" },
    include: includeItems,
  });
  return hold ? view(hold) : null;
}
export async function acquire(
  db: PrismaClient,
  showtimeId: string,
  userId: string,
  body: unknown,
) {
  const input = selection.safeParse(body);
  if (!input.success)
    throw new BadRequestException(
      "같은 회차의 서로 다른 좌석 1~4개를 선택하세요.",
    );
  const ids = input.data.seatIds.sort();
  const id = createHash("sha256")
    .update(
      JSON.stringify([
        userId,
        showtimeId,
        input.data.requestId ?? randomUUID(),
      ]),
    )
    .digest("hex");
  return withShow(db, showtimeId, async (tx, now, show, apply) => {
    if (show.paused || now < show.opensAt || now >= show.startsAt)
      throw new ConflictException("판매 중인 회차가 아닙니다.");
    // One round trip under the show lock instead of four sequential reads.
    const [state] = await tx.$queryRaw<
      {
        visible: boolean;
        pending: boolean;
        expired: boolean;
        active: boolean;
      }[]
    >`
      SELECT EXISTS(SELECT 1 FROM "Performance" WHERE id=${show.performanceId} AND visible AND NOT deleted) AS visible,
        EXISTS(SELECT 1 FROM "Hold" h JOIN "Order" o ON o."holdId"=h.id
          WHERE h."userId"=${userId} AND h."showtimeId"=${showtimeId} AND o.status='PENDING') AS pending,
        EXISTS(SELECT 1 FROM "Hold" WHERE id=${id} AND status<>'ACTIVE') AS expired,
        EXISTS(SELECT 1 FROM "Hold" WHERE "userId"=${userId} AND "showtimeId"=${showtimeId} AND status='ACTIVE') AS active`;
    if (!state?.visible)
      throw new ConflictException("판매 중인 회차가 아닙니다.");
    if (state.pending)
      throw new ConflictException("진행 중인 결제 결과를 먼저 확인하세요.");
    if (state.expired)
      throw new GoneException(
        "예매 시간이 지났습니다. 좌석을 다시 선택하세요.",
      );
    const active = state.active ? await mine(tx, showtimeId, userId) : null;
    if (active) {
      if (
        active.seatIds.length === ids.length &&
        ids.every((seat) => active.seatIds.includes(seat))
      )
        return { hold: active, serverNow: now };
      throw new ConflictException("진행 중인 예매가 있습니다.");
    }
    await requirePass(show, userId);
    const seats = await tx.showSeat.findMany({
      where: { id: { in: ids }, showtimeId },
      select: { id: true, status: true },
    });
    if (seats.length !== ids.length)
      throw new BadRequestException("해당 회차의 좌석이 아닙니다.");
    const unavailable = seats.filter((s) => s.status !== "AVAILABLE");
    if (unavailable.length)
      throw new ConflictException({
        code: "SEAT_CONFLICT",
        message: "다른 좌석을 선택하세요.",
        conflicts: unavailable.map((s) => s.id).sort(),
      });
    const held = await apply({ id: { in: ids }, status: "AVAILABLE" }, "HELD");
    const conflicts = ids.filter((id) => !held.some((s) => s.id === id));
    if (conflicts.length)
      throw new ConflictException({
        code: "SEAT_CONFLICT",
        message: "다른 좌석을 선택하세요.",
        conflicts,
      });
    const serverNow = await clock(tx);
    if (serverNow >= show.startsAt)
      throw new ConflictException("판매가 종료되었습니다.");
    const expiresAt = new Date(
      Math.min(serverNow.getTime() + duration * 1000, show.startsAt.getTime()),
    );
    const hold = await tx.hold.create({
      data: {
        id,
        userId,
        showtimeId,
        expiresAt,
        items: { create: ids.map((showSeatId) => ({ showSeatId })) },
      },
      include: includeItems,
    });
    return { hold: view(hold), serverNow };
  });
}
export async function inspectHold(
  db: PrismaClient,
  id: string,
  userId: string,
  release: boolean,
) {
  const owner = await db.hold.findUnique({
    where: { id },
    select: { userId: true, showtimeId: true },
  });
  if (!owner) throw new NotFoundException("예매 정보를 찾을 수 없습니다.");
  if (owner.userId !== userId)
    throw new ForbiddenException("본인의 예매만 변경할 수 있습니다.");
  const result = await withShow(
    db,
    owner.showtimeId,
    async (tx, now, _show, apply) => {
      const hold = await mine(tx, owner.showtimeId, userId);
      if (!hold || hold.id !== id) return null;
      if (release) {
        await free(tx, apply, owner.showtimeId, [id], "RELEASED");
        return { released: true, serverNow: now };
      }
      const seats = await tx.showSeat.findMany({
        where: {
          id: { in: hold.seatIds },
          showtimeId: owner.showtimeId,
          status: "HELD",
        },
      });
      const serverNow = await clock(tx);
      if (serverNow >= hold.expiresAt || seats.length !== hold.seatIds.length)
        return null;
      return {
        hold,
        serverNow,
        amount: seats.reduce((sum, s) => sum + s.price, 0),
      };
    },
  );
  if (!result)
    throw new GoneException(
      "예매 시간이 지났거나 좌석이 변경되었습니다. 좌석을 다시 선택하세요.",
    );
  return result;
}
