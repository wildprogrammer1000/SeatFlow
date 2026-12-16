import { uploadPoster } from "./posters";
import { committed } from "./live";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { expireDue } from "./holds";

const str = (n = 100) => z.string().trim().min(1).max(n);
const price = z.number().int().min(1).max(100000000);
const coord = z.number().int().min(0).max(9999);
const point = z.object({
  x: coord,
  y: coord,
  angle: z.number().int().min(-180).max(180).default(0),
  zone: str(16),
  label: str(32),
  grade: str(12),
  price: price.or(z.literal(0)),
  blocked: z.boolean(),
});
const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("queue"),
    id: str(),
    showId: str(),
    limit: z.number().int().min(0).max(500),
  }),
  z.object({
    action: z.literal("assign"),
    id: str(),
    showId: str(),
    username: str().toLowerCase(),
    remove: z.boolean(),
  }),
  z.object({
    action: z.literal("layout"),
    id: str().optional(),
    venueId: str().optional(),
    name: str(60),
    publish: z.boolean(),
    plan: z.array(point).min(1).max(10000),
  }),
  z.object({
    action: z.literal("save"),
    id: str().optional(),
    title: str(),
    genre: str(30),
    minutes: z.number().int().min(1).max(1440),
    description: str(5000),
    poster: z.string().min(1).max(700000).nullable(),
  }),
  z.object({
    action: z.literal("visibility"),
    id: str(),
    visible: z.boolean(),
  }),
  z.object({ action: z.literal("delete"), id: str() }),
  z.object({
    action: z.literal("pause"),
    id: str(),
    showId: str(),
    paused: z.boolean(),
  }),
  z.object({
    action: z.literal("schedule"),
    id: str(),
    layoutId: str(),
    startsAt: z.iso.datetime(),
    opensAt: z.iso.datetime(),
    closesAt: z.iso.datetime(),
    prices: z.record(str(12), price),
  }),
]);
type Point = z.infer<typeof point>;
async function layout(
  tx: Prisma.TransactionClient,
  ownerId: string,
  c: Extract<z.infer<typeof command>, { action: "layout" }>,
) {
  const { name, plan, publish } = c;
  const sellable = plan.filter((p) => !p.blocked);
  if (publish) {
    const labels = new Set<string>(),
      positions = new Set<string>();
    if (!sellable.length)
      throw new BadRequestException("판매할 좌석이 없습니다.");
    for (const p of plan) {
      const pos = p.x + ":" + p.y;
      if (labels.has(p.label) || positions.has(pos) || (!p.blocked && !p.price))
        throw new BadRequestException(
          p.label + " 번호 중복, 위치 겹침 또는 가격 누락을 확인하세요.",
        );
      labels.add(p.label);
      positions.add(pos);
    }
  }
  const venueId = c.venueId ?? randomUUID();
  if (!c.venueId)
    await tx.venue.create({ data: { name, ownerId, id: venueId } });
  const venue = await tx.venue.findFirst({ where: { id: venueId, ownerId } });
  if (!venue) throw new NotFoundException("담당 공연장이 아닙니다.");
  const id = c.id ?? randomUUID();
  if (c.id) {
    const edit = await tx.layoutVersion.updateMany({
      where: { id, venueId, publishedAt: null },
      data: { plan },
    });
    if (!edit.count)
      throw new ConflictException("게시본은 새 버전으로 편집하세요.");
  } else {
    const last = await tx.layoutVersion.aggregate({
      where: { venueId },
      _max: { version: true },
    });
    await tx.layoutVersion.create({
      data: { id, venueId, version: (last._max.version ?? 0) + 1, plan },
    });
  }
  if (publish) {
    await tx.seat.createMany({
      data: sellable.map((p) => ({
        id: randomUUID(),
        layoutId: id,
        label: p.label,
        grade: p.grade,
        row: p.y + 1,
        col: p.x + 1,
      })),
    });
    await tx.layoutVersion.update({
      where: { id },
      data: { publishedAt: new Date() },
    });
  }
  return { id, venueId };
}

export async function change(db: PrismaClient, ownerId: string, body: unknown) {
  const parsed = command.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      "필수 항목과 날짜, 좌석 수, 가격을 확인하세요.",
    );
  const c = parsed.data;
  let retainedPoster: string | null = null;
  if (c.action === "save" && c.poster) {
    if (!c.poster.startsWith("data:")) {
      if (!c.id) throw new BadRequestException("이미지 파일을 선택하세요.");
      retainedPoster = c.poster;
    } else {
      // Check ownership first, but do not hold DB locks while waiting on S3.
      if (
        c.id &&
        !(await db.performance.findFirst({
          where: { id: c.id, organizerId: ownerId, deleted: false },
          select: { id: true },
        }))
      )
        throw new NotFoundException("담당 공연을 찾을 수 없습니다.");
      c.poster = await uploadPoster(c.poster);
    }
  }
  const result = await db.$transaction(
    async (tx) => {
      // Serialize edits by organizer, then take the same show locks as checkout.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${ownerId} FOR UPDATE`;
      if (c.action === "layout") return layout(tx, ownerId, c);
      if (c.action === "save") {
        const { action, id, ...data } = c;
        if (!id)
          return tx.performance.create({
            data: {
              ...data,
              id: randomUUID(),
              organizerId: ownerId,
              visible: false,
            },
            select: { id: true },
          });
      }
      const id = c.id!;
      const item = await tx.performance.findFirst({
        where: { id, organizerId: ownerId, deleted: false },
      });
      if (!item) throw new NotFoundException("담당 공연을 찾을 수 없습니다.");
      if (retainedPoster && retainedPoster !== item.poster)
        throw new BadRequestException(
          "포스터가 변경되었습니다. 새로고침 후 다시 시도하세요.",
        );
      await tx.$queryRaw`SELECT id FROM "Showtime" WHERE "performanceId"=${id} ORDER BY id FOR UPDATE`;
      const shows = await tx.showtime.findMany({
        where: { performanceId: id },
      });
      if (c.action === "schedule") {
        const startsAt = new Date(c.startsAt),
          opensAt = new Date(c.opensAt),
          closesAt = new Date(c.closesAt);
        if (shows.some((s) => +s.startsAt === +startsAt))
          throw new BadRequestException(
            "동일한 일시의 회차가 이미 존재합니다.",
          );
        if (
          opensAt >= closesAt ||
          closesAt > startsAt ||
          closesAt <= new Date()
        )
          throw new BadRequestException(
            "예매 시작·마감·공연 일시를 확인하세요.",
          );
        const version = await tx.layoutVersion.findFirst({
          where: {
            id: c.layoutId,
            venue: { OR: [{ ownerId }, { ownerId: null }] },
            publishedAt: { not: null },
          },
          include: { seats: true },
        });
        if (!version?.seats.length)
          throw new BadRequestException("게시된 좌석도를 선택하세요.");
        const plan = new Map(
          ((version.plan ?? []) as Point[]).map((p) => [p.label, p.price]),
        );
        const showtimeId = randomUUID(),
          layoutId = version.id;
        await tx.showtime.create({
          data: {
            id: showtimeId,
            layoutId,
            performanceId: id,
            startsAt,
            opensAt,
            closesAt,
          },
        });
        await tx.showSeat.createMany({
          data: version.seats.map((s) => {
            const amount = Object.hasOwn(c.prices, s.grade)
              ? c.prices[s.grade]
              : plan.get(s.label);
            if (!amount)
              throw new BadRequestException(s.grade + "석 가격을 입력하세요.");
            return {
              id: randomUUID(),
              showtimeId,
              layoutId,
              seatId: s.id,
              price: amount,
            };
          }),
        });
        return { id, showtimeId };
      }
      if (c.action === "assign") {
        if (!shows.some((s) => s.id === c.showId))
          throw new NotFoundException("회차를 찾을 수 없습니다.");
        const staff = await tx.user.findFirst({
          where: { username: c.username, role: "STAFF" },
          select: { id: true },
        });
        if (!staff)
          throw new NotFoundException("입장 담당자 아이디를 확인하세요.");
        await tx.showtime.update({
          where: { id: c.showId },
          data: {
            staff: c.remove ? { disconnect: staff } : { connect: staff },
          },
        });
        return { id };
      }
      if (c.action === "queue") {
        const show = shows.find((s) => s.id === c.showId);
        if (!show) throw new NotFoundException("회차를 찾을 수 없습니다.");
        const updated = await tx.showtime.update({
          where: { id: c.showId },
          data: {
            queueLimit: c.limit,
            queueEpoch: { increment: !c.limit || !show.queueLimit ? 1 : 0 },
            revision: { increment: 1 },
          },
        });
        return { id, revision: updated.revision };
      }
      if (c.action === "pause") {
        const [changed] = await tx.showtime.updateManyAndReturn({
          where: { id: c.showId, performanceId: id },
          data: { paused: c.paused, revision: { increment: 1 } },
          select: { revision: true },
        });
        if (!changed) throw new NotFoundException("회차를 찾을 수 없습니다.");
        return { id, revision: changed.revision };
      }
      if (c.action === "visibility" && c.visible && !shows.length)
        throw new ConflictException("회차를 먼저 추가하세요.");
      if (
        c.action === "delete" ||
        (c.action === "visibility" && !c.visible) ||
        (c.action === "save" && c.minutes !== item.minutes)
      ) {
        const busy = await tx.hold.findFirst({
          where: {
            showtime: { performanceId: id },
            OR: [
              { order: { isNot: null } },
              { status: "ACTIVE", expiresAt: { gt: new Date() } },
            ],
          },
        });
        const sold = await tx.showSeat.findFirst({
          where: { showtime: { performanceId: id }, status: "SOLD" },
        });
        if (busy || sold)
          throw new ConflictException(
            c.action === "delete"
              ? "예매 중이거나 판매 기록이 있는 공연은 삭제할 수 없습니다. 대신 판매를 중지하세요."
              : "예매 중이거나 판매 기록이 있는 공연은 비공개 전환과 공연 시간 변경이 제한됩니다.",
          );
      }
      const { action, id: ignored, ...fields } = c;
      await tx.performance.update({
        where: { id },
        data: action === "delete" ? { deleted: true, visible: false } : fields,
      });
      return { id };
    },
    { timeout: 30000 },
  );
  if (
    (c.action === "pause" || c.action === "queue") &&
    "revision" in result &&
    typeof result.revision === "number"
  )
    committed({ showId: c.showId, revision: result.revision, changes: [] });
  return result;
}

export async function studio(db: PrismaClient, ownerId: string) {
  await expireDue(db);
  const layouts = await db.layoutVersion.findMany({
    where: { venue: { OR: [{ ownerId }, { ownerId: null }] } },
    include: { venue: true },
    orderBy: { version: "desc" },
  });
  const events = await db.performance.findMany({
    where: { organizerId: ownerId, deleted: false },
    include: {
      shows: {
        orderBy: { startsAt: "asc" },
        include: {
          staff: { select: { username: true } },
          _count: { select: { seats: true } },
          holds: {
            where: { order: { isNot: null } },
            select: {
              user: { select: { name: true } },
              order: {
                select: {
                  id: true,
                  amount: true,
                  refundFailed: true,
                  status: true,
                  items: {
                    select: {
                      usedAt: true,
                      showSeat: {
                        select: { seat: { select: { label: true } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  return {
    layouts: layouts.map((l) => ({
      ...l,
      editable: l.venue.ownerId === ownerId,
    })),
    events: events.map(({ shows, ...p }) => ({
      ...p,
      shows: shows.map(({ _count, holds, ...s }) => ({
        ...s,
        total: _count.seats,
        // Legacy demo inventory also contains blocked seats without orders.
        sold: holds.reduce(
          (n, { order }) =>
            n +
            (order && ["PAID", "REFUND_PENDING"].includes(order.status)
              ? order.items.length
              : 0),
          0,
        ),
        orders: holds.map(({ user, order }) => ({
          name: user.name,
          id: order!.id,
          status: order!.status,
          refundFailed: order!.refundFailed,
          used: order!.items.filter((i) => i.usedAt).length,
          amount: order!.amount,
          labels: order!.items.map((i) => i.showSeat.seat.label),
        })),
      })),
    })),
  };
}
