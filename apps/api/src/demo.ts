import type { PrismaClient, Prisma } from "@prisma/client";
import { withShow } from "./holds";

// These IDs can only be issued by the server; ordinary signups receive UUIDs.
const abandoned = {
  role: "AUDIENCE",
  id: { startsWith: "demo:" },
  sessions: { none: {} },
} satisfies Prisma.UserWhereInput;
const disposable = {
  user: abandoned,
  status: { not: "ACTIVE" },
  OR: [
    { order: null },
    {
      order: {
        provider: "MOCK",
        status: { in: ["PAID", "FAILED", "CANCELED"] },
        items: { none: { usedAt: { not: null } } },
      },
    },
  ],
} satisfies Prisma.HoldWhereInput;

export async function sweepDemos(db: PrismaClient) {
  await db.session.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  const holds = await db.hold.findMany({
    where: disposable,
    take: 50,
    select: { id: true, showtimeId: true },
  });
  for (const { id, showtimeId } of holds) {
    // Recheck after acquiring the same lock as admission, refunds and sales.
    await withShow(db, showtimeId, async (tx, _now, _show, apply) => {
      const hold = await tx.hold.findFirst({
        where: { id, ...disposable },
        include: { order: { include: { items: true } } },
      });
      if (!hold) return;
      const { order } = hold;
      if (order) {
        if (order.status === "PAID") {
          const ids = order.items.map((item) => item.showSeatId);
          const released = await apply(
            { id: { in: ids }, status: "SOLD" },
            "AVAILABLE",
          );
          if (released.length !== ids.length)
            throw Error("체험 주문 재고 불일치");
        }
        await tx.orderItem.deleteMany({ where: { orderId: order.id } });
        await tx.order.delete({ where: { id: order.id } });
      }
      await tx.holdItem.deleteMany({ where: { holdId: id } });
      await tx.hold.delete({ where: { id } });
    });
  }
  await db.user.deleteMany({ where: { ...abandoned, holds: { none: {} } } });
}
