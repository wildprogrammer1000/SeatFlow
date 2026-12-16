import assert from "node:assert/strict";
import { sweepDemos } from "../src/demo.ts";

export async function verifyCleanup(db) {
  const paid = await db.order.findFirstOrThrow({
    where: {
      status: "PAID",
      provider: "MOCK",
      hold: { userId: { startsWith: "demo:" } },
    },
    include: { hold: true, items: true },
  });
  const id = paid.hold.userId;
  const seat = { id: paid.items[0].showSeatId };
  await sweepDemos(db);
  assert.equal(
    (await db.showSeat.findUniqueOrThrow({ where: seat })).status,
    "SOLD",
  );
  await db.session.updateMany({
    where: { userId: id },
    data: { expiresAt: new Date(0) },
  });
  await sweepDemos(db);
  assert.equal(
    (await db.showSeat.findUniqueOrThrow({ where: seat })).status,
    "AVAILABLE",
  );
  assert.equal(await db.user.findUnique({ where: { id } }), null);
  assert.ok(await db.user.findUnique({ where: { id: "guest" } }));
}
