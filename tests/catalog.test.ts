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

test("프로필 변경은 본인에게만 적용하고 비밀번호 변경 시 다른 세션을 폐기한다", async () => {
  const post = (path: string, body: object, cookie = "") =>
    fetch(api + "/auth/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify(body),
    });
  const fields = {
    username: "profile_user",
    password: "beforeTest1",
    name: "원래이름",
  };
  const signup = await post("signup", fields);
  const { id } = await signup.json();
  const cookie = signup.headers.get("set-cookie")!.split(";")[0]!;
  const other = (await login(fields.username, fields.password)).headers
    .get("set-cookie")!
    .split(";")[0]!;
  const profile = { id, name: "  새이름  " };
  expect((await post("profile", profile)).status).toBe(401);
  for (const data of [
    { ...profile, id: "guest" },
    { ...profile, name: " " },
    { ...profile, name: "a".repeat(31) },
    { ...profile, role: "STAFF" },
  ])
    expect((await post("profile", data, cookie)).status).toBe(400);
  expect(await (await post("profile", profile, cookie)).json()).toEqual({
    id,
    username: fields.username,
    name: "새이름",
    role: "AUDIENCE",
  });
  expect((await (await get("/auth/me", other)).json()).name).toBe("새이름");
  const password = { id, current: fields.password, password: "afterTest2" };
  expect(
    (await post("password", { ...password, current: "wrong" }, cookie)).status,
  ).toBe(400);
  const changed = await post("password", password, cookie);
  expect(changed.status).toBe(200);
  const fresh = changed.headers.get("set-cookie")!.split(";")[0]!;
  expect(fresh).not.toBe(cookie);
  expect((await get("/auth/me", fresh)).status).toBe(200);
  expect((await get("/auth/me", other)).status).toBe(401);
  expect((await get("/auth/me", cookie)).status).toBe(401);
  expect((await login(fields.username, fields.password)).status).toBe(401);
  expect((await login(fields.username, password.password)).status).toBe(200);
});
test("공유 계정 이름은 세션에만 적용하며 비밀번호는 바꿀 수 없다", async () => {
  const one = await session("guest"),
    two = await session("guest");
  const { id, username } = await (await get("/auth/me", one)).json();
  expect(username).toBe("guest");
  expect(id).not.toBe((await (await get("/auth/me", two)).json()).id);
  const update = await fetch(api + "/auth/profile", {
    method: "POST",
    headers: { cookie: one, "Content-Type": "application/json" },
    body: JSON.stringify({ id, name: "개인별칭" }),
  });
  expect(update.status).toBe(200);
  expect((await (await get("/auth/me", one)).json()).name).toBe("개인별칭");
  expect((await (await get("/auth/me", two)).json()).name).toBe("김하늘");
  expect(
    (
      await fetch(api + "/auth/password", {
        method: "POST",
        headers: { cookie: one },
      })
    ).status,
  ).toBe(403);
});

test("운영 CLI는 관객과 기본값을 거절하며 변경한 운영자의 세션을 폐기한다", async () => {
  const target = new URL(process.env.DATABASE_URL!);
  expect(["127.0.0.1", "localhost"]).toContain(target.hostname);
  expect(target.searchParams.get("schema")).toBe("seatflow_test_01");
  const { spawnSync } = await import("node:child_process");
  const { randomUUID } = await import("node:crypto");
  const reset = (id: string, input: string) =>
    spawnSync(process.execPath, ["--import", "tsx", "src/operator.ts", id], {
      cwd: "apps/api",
      input,
      encoding: "utf8",
    });
  const password = randomUUID();
  const cookie = await session("host");
  expect(reset("guest", password).status).toBe(1);
  expect(reset("host", "seatflow-demo").status).toBe(1);
  const result = reset("host", password);
  expect(result.status).toBe(0);
  expect(result.stdout + result.stderr).not.toContain(password);
  expect((await get("/auth/me", cookie)).status).toBe(401);
  expect((await login("host")).status).toBe(401);
  expect((await login("host", password)).status).toBe(200);
}, 15000);
