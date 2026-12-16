import { hashPassword } from "./password";
import type { PrismaClient } from "@prisma/client";

export async function seedSeats(db: PrismaClient, reset = false) {
  const data = Array.from({ length: 40 }, (_, i) => ({
    id: String.fromCharCode(65 + Math.floor(i / 8)) + ((i % 8) + 1),
  }));
  await db.$transaction(async (tx) => {
    if (reset) {
      const [row] = await tx.$queryRaw<
        { name: string }[]
      >`SELECT current_schema() AS name`;
      if (row?.name !== "seatflow_test_01")
        throw Error("테스트 회차 외 초기화 금지");
      await tx.demoSeat.deleteMany();
    }
    await tx.demoSeat.createMany({ data, skipDuplicates: true });
  });
}

const lineup = [
  [
    "midnight",
    "한밤의 재즈 클럽",
    "재즈",
    "피아노와 콘트라베이스, 드럼이 들려주는 서울의 밤. 스탠더드 재즈와 즉흥 연주를 가까이에서 만나는 트리오 공연입니다.",
    60,
  ],
  [
    "forest",
    "숲의 소리",
    "어쿠스틱",
    "두 대의 기타와 목소리로 담아낸 사계절의 소리. 숲에서 직접 녹음한 빗소리가 무대 위로 흐릅니다.",
    80,
  ],
  [
    "orbit",
    "오르빗 라이브",
    "일렉트로닉",
    "모듈러 신시사이저와 빛이 만드는 우주 여행. 신보 전곡을 라이브로 선보입니다.",
    90,
  ],
  [
    "keys",
    "겨울의 피아노",
    "클래식",
    "쇼팽의 녹턴에서 드뷔시의 달빛까지, 겨울 저녁을 위한 독주회입니다.",
    70,
  ],
] as const;
export async function seedCatalog(db: PrismaClient) {
  const accounts = await Promise.all(
    (["AUDIENCE", "AUDIENCE", "ORGANIZER", "STAFF"] as const).map(
      async (role, i) => {
        const id = ["guest", "guest2", "host", "staff"][i]!;
        return {
          id,
          role,
          name: ["김하늘", "이바다", "공연 기획자", "입장 담당자"][i]!,
          username: id,
          passwordHash: await hashPassword(
            i >= 2 && process.env.COOKIE_SECURE === "true"
              ? crypto.randomUUID()
              : "seatflow-demo",
          ),
        };
      },
    ),
  );
  await db.$transaction(async (tx) => {
    await tx.user.createMany({ data: accounts, skipDuplicates: true });
    await tx.venue.createMany({
      data: [{ id: "roof", name: "서울 루프홀" }],
      skipDuplicates: true,
    });
    const layoutId = "roof-v1";
    const layout = await tx.layoutVersion.upsert({
      where: { id: layoutId },
      create: { id: layoutId, venueId: "roof", version: 1 },
      update: {},
    });
    if (!layout.publishedAt) {
      await tx.seat.createMany({
        data: Array.from({ length: 40 }, (_, i) => {
          const label =
            String.fromCharCode(65 + Math.floor(i / 8)) + ((i % 8) + 1);
          return {
            id: layoutId + "-" + label,
            layoutId,
            label,
            row: Math.floor(i / 8) + 1,
            col: (i % 8) + 1,
            grade: i < 16 ? "R" : "S",
          };
        }),
        skipDuplicates: true,
      });
      await tx.layoutVersion.update({
        where: { id: layoutId },
        data: { publishedAt: new Date() },
      });
    }
    const seats = await tx.seat.findMany({ where: { layoutId } });
    await tx.performance.createMany({
      data: lineup.map(([id, title, genre, description, minutes]) => ({
        id,
        title,
        genre,
        description,
        minutes,
        organizerId: "host",
      })),
      skipDuplicates: true,
    });
    const today =
      Math.floor((Date.now() + 9 * 3600000) / 86400000) * 86400000 -
      9 * 3600000;
    for (const [performanceId, number, day, hour, price] of [
      ["midnight", 1, 10, 19, 55000],
      ["midnight", 2, 11, 17, 60000],
      ["forest", 1, 12, 18, 45000],
      ["orbit", 1, 17, 20, 77000],
      ["keys", 1, 18, 19, 66000],
    ] as const) {
      const id = performanceId + "-" + number;
      if (await tx.showtime.findUnique({ where: { id } })) continue;
      await tx.showtime.create({
        data: {
          id,
          performanceId,
          layoutId,
          startsAt: new Date(today + day * 86400000 + hour * 3600000),
          opensAt: new Date(
            today + (performanceId === "orbit" ? 5 : -7) * 86400000,
          ),
          staff: { connect: { id: "staff" } },
        },
      });
      await tx.showSeat.createMany({
        data: seats.map((seat) => ({
          id: id + "-" + seat.label,
          showtimeId: id,
          layoutId,
          seatId: seat.id,
          price: price - (seat.grade === "S" ? 10000 : 0),
          status:
            performanceId === "keys" ||
            (id === "midnight-1" &&
              ["A1", "B3", "B4", "D6"].includes(seat.label))
              ? "SOLD"
              : "AVAILABLE",
        })),
      });
    }
  });
}
