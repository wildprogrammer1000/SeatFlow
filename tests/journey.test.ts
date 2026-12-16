import { expect, test } from "vitest";
import { journeys, seatState } from "../apps/web/src/app/journey/model";

function scenario(name: string) {
  return journeys.find((j) => j.name === name)!.steps;
}
test("후보, 선점, 판매 상태는 서로 배타적이다", () => {
  for (const { steps } of journeys)
    for (const s of steps) {
      const ids = [s.candidate, s.held, s.other, s.sold].flatMap(
        (v) => v?.split(" ") ?? [],
      );
      expect(new Set(ids).size).toBe(ids.length);
      if (s.order === "확인 중") {
        expect(s.held).toBeTruthy();
        expect(s.deadline).toBeUndefined();
      }
      if (s.ticket === "유효") expect(s.sold).toBeTruthy();
    }
});
test("정상 예매에서 후보는 서버 선점이 아니며 승인 후에만 판매된다", () => {
  expect(scenario("정상 예매").map((s) => seatState(s, "A1"))).toEqual([
    "available",
    "available",
    "candidate",
    "held",
    "held",
    "sold",
    "sold",
  ]);
});
test("충돌한 묶음은 일부만 선점하지 않는다", () => {
  const steps = scenario("일부 좌석 충돌");
  expect(steps[1]).toMatchObject({ candidate: "A1", other: "A2" });
  expect(steps[1]?.held).toBeUndefined();
  expect(steps.at(-1)?.sold).toBe("A1 A3");
});
test("만료 직전 접수는 보호되지만 만료 시점 접수는 거절된다", () => {
  expect(scenario("만료 직전 결제")[1]).toMatchObject({
    held: "A1 A2",
    order: "확인 중",
  });
  const expired = scenario("선점 만료")[1]!;
  expect(expired.order).toBeUndefined();
  expect(seatState(expired, "A1")).toBe("available");
});
test("응답 유실과 대사 중 재판매 금지", () => {
  expect(scenario("응답 유실").map((s) => seatState(s, "A1"))).toEqual([
    "held",
    "held",
    "held",
    "sold",
    "sold",
  ]);
});
test("환불 확인 후 티켓 무효화와 재판매", () => {
  const steps = scenario("취소 후 재판매");
  expect(steps[1]).toMatchObject({ sold: "A1 A2", ticket: "정지" });
  expect(steps[2]?.ticket).toBe("무효");
  expect(seatState(steps[2]!, "A1")).toBe("available");
});
