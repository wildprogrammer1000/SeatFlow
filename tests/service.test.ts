import { test, expect } from "vitest";
const api = process.env.TEST_API;
if (!api) throw Error("pnpm test로 테스트 회차를 시작하세요.");
test("Postgres and Redis are reachable", async () => {
  expect(await (await fetch(api + "/health")).json()).toEqual({
    database: "ok",
    redis: "PONG",
  });
});
test("only one concurrent hold succeeds", async () => {
  const seats = await (await fetch(api + "/seats")).json();
  expect(seats).toHaveLength(40);
  expect(seats.every((s: { held: boolean }) => !s.held)).toBe(true);
  const seat = seats.find((s: { held: boolean }) => !s.held);
  const responses = await Promise.all(
    Array.from({ length: 10 }, () =>
      fetch(api + "/seats/" + seat.id + "/hold", { method: "POST" }),
    ),
  );
  expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
  expect(responses.filter((r) => r.status === 409)).toHaveLength(9);
});
