import { beforeAll, test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
const api = process.env.TEST_API;
if (!api) throw Error("격리된 API 필요");
const show = "forest-1";
const seat = (label: string) => show + "-" + label;
const request = (cookie: string, path: string, body?: object) =>
  fetch(api + path, {
    headers: { cookie, "Content-Type": "application/json" },
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
  });
const reserve = (cookie: string, labels: string[], requestId = randomUUID()) =>
  request(cookie, "/showtimes/" + show + "/holds", {
    seatIds: labels.map(seat),
    requestId,
  });
const snapshot = async (cookie: string) =>
  (await request(cookie, "/showtimes/" + show + "/seats")).json();
const action = (cookie: string, id: string, op: string) =>
  request(cookie, "/holds/" + id + "/" + op, {});
let users: string[];
beforeAll(async () => {
  users = await Promise.all(
    ["guest", "guest2"].map(async (username) => {
      const r = await request("", "/auth/login", {
        username,
        password: "seatflow-demo",
      });
      return r.headers.get("set-cookie")!.split(";")[0]!;
    }),
  );
});
test("A1+A2 / A2+A3 경합: 정확히 한 묶음, A2만 충돌, 비소유자 차단", async () => {
  const groups = [
    ["A2", "A1"],
    ["A3", "A2"],
  ];
  const results = await Promise.all(
    users.map((cookie, i) => reserve(cookie, groups[i]!)),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  const w = results.findIndex((r) => r.ok),
    l = 1 - w;
  const { hold } = await results[w]!.json();
  expect((await results[l]!.json()).conflicts).toEqual([seat("A2")]);
  const other = await snapshot(users[l]!);
  expect(other.hold).toBeNull();
  expect(
    other.seats.filter((s: any) => s.status === "HELD").map((s: any) => s.id),
  ).toEqual(hold.seatIds);
  expect(hold.seatIds).toEqual(groups[w]!.map(seat).sort());
  for (const op of ["confirm", "release"])
    expect((await action(users[l]!, hold.id, op)).status).toBe(403);
  expect(
    (await (await action(users[w]!, hold.id, "confirm")).json()).amount,
  ).toBe(90000);
  expect((await action(users[w]!, hold.id, "release")).status).toBe(200);
  expect((await snapshot(users[l]!)).remaining).toBe(40);
});
test("중복 요청과 동일 계정 추가 선점은 시간을 늘리거나 4석을 초과하지 않는다", async () => {
  const cookie = users[0]!,
    key = randomUUID();
  const replies = await Promise.all(
    [key, key, key].map(
      async (k) =>
        (await (await reserve(cookie, ["A1", "B2", "C3", "D4"], k)).json())
          .hold,
    ),
  );
  expect(replies[0].seatIds).toHaveLength(4);
  expect(replies[1]).toEqual(replies[0]);
  expect(replies[2]).toEqual(replies[0]);
  expect((await reserve(cookie, ["E1"])).status).toBe(409);
  await action(cookie, replies[0].id, "release");
  expect((await reserve(cookie, ["A1", "B2", "C3", "D4"], key)).status).toBe(
    410,
  );
});
test("빈 묶음, 중복, 초과, 다른 회차 좌석, 판매 전, 판매 완료 차단", async () => {
  for (const ids of [
    [],
    ["A1", "A1"],
    ["A1", "A2", "A3", "A4", "A5"],
    ["A1", "Z1"],
  ])
    expect((await reserve(users[0]!, ids)).status).toBe(400);
  for (const [id, seatId, status] of [
    ["forest-1", "midnight-2-A1", 400],
    ["orbit-1", "orbit-1-A1", 409],
    ["midnight-1", "midnight-1-A1", 409],
  ] as const)
    expect(
      (
        await request(users[0]!, "/showtimes/" + id + "/holds", {
          seatIds: [seatId],
        })
      ).status,
    ).toBe(status);
});
test("만료 후 확인 불가, 재선점 및 이전 소유자의 해제 차단", async () => {
  const cookie = users[0]!,
    other = users[1]!;
  const { hold, serverNow } = await (
    await reserve(cookie, ["A1", "C1"])
  ).json();
  expect(Date.parse(hold.expiresAt) - Date.parse(serverNow)).toBe(2000);
  expect((await snapshot(cookie)).hold).toEqual(hold);
  await wait(2050);
  expect(
    (
      await request(cookie, "/holds/" + hold.id + "/checkout", {
        method: "CARD",
      })
    ).status,
  ).toBe(410);
  expect((await action(cookie, hold.id, "confirm")).status).toBe(410);
  const next = await (await reserve(other, ["A1"])).json();
  expect(next.hold.seatIds).toEqual([seat("A1")]);
  expect((await action(cookie, hold.id, "release")).status).toBe(410);
  expect((await snapshot(other)).remaining).toBe(39);
  await action(other, next.hold.id, "release");
});
test("모의 결제는 소유자만 가능하며 중복 결제·응답 유실에도 티켓은 좌석당 하나다", async () => {
  const [user, other] = users as [string, string];
  const { hold } = await (await reserve(user, ["A1", "C1"])).json();
  const pay = (cookie: string) =>
    request(cookie, "/holds/" + hold.id + "/checkout", {
      method: "EASY",
      amount: 1,
    });
  expect((await pay(other)).status).toBe(403);
  const replies = await Promise.all(
    Array.from({ length: 5 }, async () => {
      const result = await pay(user);
      expect(result.status).toBe(200);
      return result.json();
    }),
  );
  for (const result of replies) expect(result).toEqual(replies[0]);
  expect(replies[0].amount).toBe(80000);
  expect(replies[0].items).toHaveLength(2);
  expect(
    new Set(replies[0].items.map((i: { ticketId: string }) => i.ticketId)).size,
  ).toBe(2);
  const info = async (cookie: string) =>
    (
      await request(cookie, "/showtimes/" + show + "/seats?booking=" + hold.id)
    ).json();
  const paid = await info(user);
  expect(paid.receipt).toEqual(replies[0]);
  expect(paid.hold).toBeNull();
  expect(
    paid.seats.filter((s: { status: string }) => s.status === "SOLD"),
  ).toHaveLength(2);
  expect((await info(other)).receipt).toBeNull();
  expect(await (await request(user, "/tickets")).json()).toHaveLength(1);
  expect(await (await request(other, "/tickets")).json()).toEqual([]);
  expect((await reserve(other, ["A1"])).status).toBe(409);
});

test("거절된 주문은 이력에만 남고 좌석을 즉시 다시 판매할 수 있다", async () => {
  const [me, other] = users as [string, string];
  const { hold } = await (await reserve(me, ["B1", "B2"])).json();
  const url = "/holds/" + hold.id + "/checkout";
  const failed = await (
    await request(me, url, { method: "CARD", scenario: "DECLINE" })
  ).json();
  expect(failed.status).toBe("FAILED");
  expect(
    failed.items.every((i: { ticketId: string | null }) => i.ticketId === null),
  ).toBe(true);
  expect(await (await request(me, url, { method: "EASY" })).json()).toEqual(
    failed,
  );
  expect(
    (await (await request(me, "/orders")).json()).some(
      (o: { id: string }) => o.id === failed.id,
    ),
  ).toBe(true);
  expect(
    (await (await request(me, "/tickets")).json()).some(
      (o: { id: string }) => o.id === failed.id,
    ),
  ).toBe(false);
  const next = await (await reserve(other, ["B1", "B2"])).json();
  expect(next.hold.seatIds).toHaveLength(2);
  await action(other, next.hold.id, "release");
});

test("만료 직전 접수 후 원래 기한·확인 기한이 지나도 재판매 금지, 대사 후 한 번만 발급", async () => {
  const [me, other] = users as [string, string];
  const { hold } = await (await reserve(me, ["D1", "D2"])).json();
  await wait(1250);
  const url = "/holds/" + hold.id + "/checkout";
  const pending = await (
    await request(me, url, { method: "CARD", scenario: "DELAY" })
  ).json();
  expect(pending.status).toBe("PENDING");
  expect(
    pending.items.map((i: { ticketId: string | null }) => i.ticketId),
  ).toEqual([null, null]);
  await wait(4200);
  const state = await snapshot(me);
  expect(Date.parse(state.serverNow)).toBeGreaterThan(
    Date.parse(pending.checkBy),
  );
  expect(state.receipt.id).toBe(pending.id);
  expect((await reserve(me, ["E1"])).status).toBe(409);
  expect(
    (await (await request(other, "/orders")).json()).some(
      (row: { id: string }) => row.id === pending.id,
    ),
  ).toBe(false);
  expect(state.hold).toBeNull();
  expect((await snapshot(other)).receipt).toBeNull();
  expect((await reserve(other, ["D1", "D3"])).status).toBe(409);
  expect((await action(me, hold.id, "release")).status).toBe(410);
  expect(
    await (
      await request(me, url, { method: "EASY", scenario: "DECLINE" })
    ).json(),
  ).toEqual(pending);
  // The history endpoint only reads orders: settlement here must come from the worker.
  await expect
    .poll(
      async () => {
        const rows = await (await request(me, "/orders")).json();
        return rows.find((row: { id: string }) => row.id === pending.id)
          ?.status;
      },
      { interval: 300, timeout: 9500 },
    )
    .toBe("PAID");
  const orders = await (await request(me, "/orders")).json();
  expect(
    orders.filter((o: { id: string }) => o.id === pending.id),
  ).toHaveLength(1);
  const paid = await (await request(me, url, { method: "CARD" })).json();
  expect(paid.status).toBe("PAID");
  expect(paid.id).toBe(pending.id);
  expect(
    new Set(paid.items.map((i: { ticketId: string }) => i.ticketId)).size,
  ).toBe(2);
  expect((await reserve(other, ["D1"])).status).toBe(409);
}, 20000);
