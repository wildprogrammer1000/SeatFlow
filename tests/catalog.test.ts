import { test, expect } from "vitest";
const api = process.env.TEST_API;
if (!api) throw Error("pnpm test로 실행하세요.");
const get = (path: string, cookie = "") =>
  fetch(api + path, { headers: { cookie } });
const login = (id: string, password = "seatflow-demo") =>
  fetch(api + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: id, password }),
  });
async function session(id: string) {
  const response = await login(id);
  expect(response.status).toBe(200);
  expect(await response.json()).not.toHaveProperty("passwordHash");
  const cookie = response.headers.get("set-cookie")!;
  expect(cookie).toContain("HttpOnly");
  return cookie.split(";")[0]!;
}
test("검색어와 KST 날짜를 같은 회차에 적용한다", async () => {
  const list = await (await get("/performances")).json();
  expect(list).toHaveLength(4);
  expect(list.map((p: any) => p.shows[0].status)).toEqual([
    "OPEN",
    "OPEN",
    "UPCOMING",
    "SOLD_OUT",
  ]);
  const detail = await (await get("/performances/midnight")).json();
  expect(detail.shows).toHaveLength(2);
  const day = new Date(detail.shows[1].startsAt).toLocaleDateString("sv-SE", {
    timeZone: "Asia/Seoul",
  });
  const filtered = await (await get("/performances?q=재즈&date=" + day)).json();
  expect(filtered).toHaveLength(1);
  expect(filtered[0].shows).toEqual([detail.shows[1]]);
  expect(
    await (await get("/performances?q=피아노&date=" + day)).json(),
  ).toEqual([]);
  expect((await get("/performances?date=2026-02-30")).status).toBe(400);
  expect((await get("/performances/missing")).status).toBe(404);
});
test("로그인 실패, 역할 분리, 로그아웃 후 세션 폐기", async () => {
  expect((await login("guest", "wrong")).status).toBe(401);
  expect((await get("/admin/performances")).status).toBe(401);
  const guest = await session("guest"),
    host = await session("host"),
    staff = await session("staff");
  expect((await get("/auth/me", guest)).status).toBe(200);
  expect((await get("/admin/performances", guest)).status).toBe(403);
  expect((await get("/staff/showtimes", guest)).status).toBe(403);
  expect((await get("/staff/showtimes", host)).status).toBe(403);
  expect((await get("/admin/performances", staff)).status).toBe(403);
  expect(await (await get("/admin/performances", host)).json()).toHaveLength(4);
  expect(await (await get("/staff/showtimes", staff)).json()).toHaveLength(5);
  expect(
    (
      await fetch(api + "/auth/logout", {
        method: "POST",
        headers: { cookie: guest },
      })
    ).status,
  ).toBe(200);
  expect((await get("/auth/me", guest)).status).toBe(401);
});
test("두 회차에 40석씩 생성하고 A1 가격·재고를 분리한다", async () => {
  const path = "/showtimes/midnight-1/seats";
  expect((await get(path)).status).toBe(401);
  const cookie = await session("guest2");
  const a = await (await get(path, cookie)).json(),
    b = await (await get("/showtimes/midnight-2/seats", cookie)).json();
  expect(a.seats).toHaveLength(40);
  expect(b.seats).toHaveLength(40);
  expect(a.seats[0]).toMatchObject({
    label: "A1",
    price: 55000,
    status: "SOLD",
  });
  expect(b.seats[0]).toMatchObject({
    label: "A1",
    price: 60000,
    status: "AVAILABLE",
  });
  expect(a.seats[0].id).not.toBe(b.seats[0].id);
});

test("아이디 중복 확인 및 동시 가입은 대소문자 구분 없이 한 계정만 허용한다", async () => {
  const post = (path: string, body: object) =>
    fetch(api + "/auth/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const check = (username: string) => post("check-username", { username });
  expect((await check("a@b.com")).status).toBe(400);
  expect(await (await check("Guest")).json()).toEqual({
    username: "guest",
    available: false,
  });
  expect(await (await check("new_user")).json()).toEqual({
    username: "new_user",
    available: true,
  });
  const fields = {
    name: "테스트",
    password: "validPassword1",
    role: "ORGANIZER",
  };
  expect((await post("signup", { ...fields, username: "ab" })).status).toBe(
    400,
  );
  expect(
    (await post("signup", { ...fields, username: "new_user", password: "a" }))
      .status,
  ).toBe(400);
  const results = await Promise.all(
    ["New_User", "new_user"].map((username) =>
      post("signup", { ...fields, username }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  const success = results.find((r) => r.status === 201)!;
  const profile = await success.json();
  expect(profile).toMatchObject({ username: "new_user", role: "AUDIENCE" });
  expect(profile).not.toHaveProperty("passwordHash");
  expect(profile).not.toHaveProperty("email");
  expect(
    await (
      await get("/auth/me", success.headers.get("set-cookie")!.split(";")[0])
    ).json(),
  ).toEqual(profile);
  expect((await login("NEW_USER", fields.password)).status).toBe(200);
  expect((await (await check("new_USER")).json()).available).toBe(false);
});
