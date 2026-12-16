import { PrismaClient } from "@prisma/client";
import { afterAll, expect, test } from "vitest";
if (
  !process.env.TEST_API ||
  new URL(process.env.DATABASE_URL!).searchParams.get("schema") !==
    "seatflow_test_01"
)
  throw Error("테스트 스키마 전용");
const db = new PrismaClient();
afterAll(() => db.$disconnect());
test("게시본 좌석과 가격은 고정되며 같은 회차 내 중복은 불가능하다", async () => {
  const seat = await db.showSeat.findUniqueOrThrow({
    where: { id: "midnight-2-A1" },
  });
  await expect(
    db.showSeat.create({ data: { ...seat, id: "duplicate" } }),
  ).rejects.toMatchObject({ code: "P2002" });
  await expect(
    db.showSeat.update({ where: { id: seat.id }, data: { price: 1 } }),
  ).rejects.toThrow(/snapshot/);
  await expect(db.showSeat.delete({ where: { id: seat.id } })).rejects.toThrow(
    /snapshot/,
  );
  await expect(
    db.seat.update({ where: { id: seat.seatId }, data: { label: "F1" } }),
  ).rejects.toThrow(/immutable/);
  await expect(
    db.layoutVersion.update({
      where: { id: seat.layoutId },
      data: { publishedAt: null },
    }),
  ).rejects.toThrow(/snapshot/);
});
test("별도 트랜잭션으로 회차별 재고 독립성을 검증하고 롤백한다", async () => {
  await expect(
    db.$transaction(async (tx) => {
      await tx.showSeat.update({
        where: { id: "midnight-1-A2" },
        data: { status: "HELD" },
      });
      const same = await tx.showSeat.findUniqueOrThrow({
        where: { id: "midnight-2-A2" },
      });
      expect(same.status).toBe("AVAILABLE");
      throw Error("rollback-verified");
    }),
  ).rejects.toThrow("rollback-verified");
});
