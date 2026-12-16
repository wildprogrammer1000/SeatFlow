import { routeLive } from "./live-proxy.mjs";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const api = process.env.TEST_API,
  web = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
if (!api) throw Error("pnpm test:studio로 실행하세요.");
async function login(username) {
  const res = await fetch(api + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "seatflow-demo" }),
  });
  return res.headers.get("set-cookie").split(";")[0];
}
const host = await login("host"),
  guest = await login("guest");
const request = (cookie, path, body) =>
  fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const edit = async (body, status = 200, cookie = host) => {
  const res = await request(cookie, "/admin/studio", body);
  const data = await res.json();
  assert.equal(res.status, status, JSON.stringify(data));
  return data;
};
const studio = async () => (await request(host, "/admin/studio")).json();
const fixture = {
  action: "save",
  title: "초안",
  genre: "음악",
  description: "초안 설명",
  minutes: 90,
  poster: null,
};
await edit(fixture, 403, guest);
await edit({ ...fixture, poster: "data:image/png;base64,YWJj" }, 400);
await edit(
  {
    ...fixture,
    poster: "https://storage.seungjuh.com/other-service/image.png",
  },
  400,
);
const temp = await edit(fixture);
await edit(
  {
    ...fixture,
    id: temp.id,
    poster: "https://storage.seungjuh.com/seatflow/posters/test.jpg",
  },
  400,
);
await edit({ ...fixture, id: temp.id, title: "수정" });
assert.equal((await request(guest, "/performances/" + temp.id)).status, 404);
await edit({ action: "delete", id: temp.id });
assert(!(await studio()).events.some((e) => e.id === temp.id));
const point = {
  x: 0,
  y: 0,
  zone: "A",
  label: "A1",
  grade: "R",
  price: 500,
  blocked: false,
};
for (const other of [
  { ...point, x: 1, label: "A2", angle: 181 },
  { ...point, x: 1 },
  { ...point, label: "A2" },
  { ...point, x: 1, label: "A2", price: 0 },
]) {
  await edit(
    { action: "layout", name: "오류", publish: true, plan: [point, other] },
    400,
  );
}
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const film = process.env.STUDIO_VIDEO;
const pause = async (ms = 1300) => {
  if (film) await wait(ms);
};
const size = { width: 1440, height: 1000 };
const ctx = await browser.newContext({
  viewport: size,
  recordVideo: film ? { dir: film, size } : undefined,
});
const page = await ctx.newPage(),
  errors = [];
await routeLive(page, api);
await ctx.route(
  "https://storage.seungjuh.com/seatflow-local/posters/**",
  (route) =>
    route.fulfill({
      path: "apps/web/public/seatflow-share.png",
      contentType: "image/png",
    }),
);
page.on("pageerror", (e) => {
  console.error(e.message);
  errors.push(e.message);
});
page.setDefaultTimeout(10000);
const auth = async (cookie) =>
  ctx.addCookies([
    { name: "sf_session", value: cookie.split("=")[1], url: web },
  ]);
await page.route("**/api/**", async (r) => {
  const req = r.request();
  try {
    const response = await r.fetch({
      url: api + req.url().slice(web.length + 4),
      headers: await req.allHeaders(),
    });
    if (response.status() >= 400)
      console.error(req.url(), await response.text());
    await r.fulfill({ response });
  } catch {
    await r.abort().catch(() => {});
  }
});
const button = (name) => page.getByRole("button", { name, exact: true });
const fill = (name, value) =>
  page.getByLabel(name, { exact: true }).fill(value);
const click = async (name) => {
  await button(name).click();
  await pause();
};
const messages = {
  "초안 저장": "좌석도 초안이 저장되었습니다.",
  "좌석도 게시": "좌석도 v1 게시가 완료되었습니다.",
  "공연 등록": "공연이 등록되었습니다.",
  "변경 저장": "공연 정보가 수정되었습니다.",
  "회차 추가": "새로운 회차가 추가되었습니다.",
  "공연 공개": "공연이 공개되었습니다.",
  "비공개 전환": "공연이 비공개로 전환되었습니다.",
};
const stack = page.getByRole("complementary", { name: "작업 알림" });
const save = async (name) => {
  const pending = page.waitForResponse(
    (r) => r.url().endsWith("/admin/studio") && r.request().method() === "POST",
  );
  await button(name).click();
  assert((await pending).ok());
  await stack.getByText(messages[name], { exact: true }).waitFor();
  assert((await stack.locator(".sfToast").count()) <= 3);
  await pause();
};
const fits = async () =>
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
try {
  await auth(host);
  await page.goto(web);
  await page.getByRole("link", { name: "공연 관리" }).click();
  await click("좌석 편집기");
  if (!film) {
    await fill("공연장 이름", "편집 테스트");
    await fill("행", "1");
    await fill("열", "2");
    await page.getByLabel("좌석 방향", { exact: true }).selectOption("stage");
    await click("＋ 2석 생성");
    await fill("구역명", "B");
    await click("＋ 2석 생성");
    await click("A구역 · 2석");
    await click("B구역 · 2석");
    await page.getByText("선택 편집 · 4석").waitFor();
    await click("선택 해제");
    const surface = page.locator(".mapSurface");
    await surface.locator("canvas").first().waitFor();
    await surface.evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    const rect = await surface.boundingBox();
    const x = rect.x + rect.width / 2 - 31,
      y = rect.y + rect.height / 2 - 62;
    const drag = async (x, y, dx, dy, button = "left") => {
      await page.mouse.move(x, y);
      await page.mouse.down({ button });
      await page.mouse.move(x + dx, y + dy, { steps: 6 });
      await page.mouse.up({ button });
    };
    await drag(x, y, 62, 0, "right");
    await page.getByText("선택 편집 · 0석").waitFor();
    await drag(x + 62, y, 62, 0);
    await page.getByText("선택 편집 · 2석").waitFor();
    assert.equal(
      await button("A구역 · 2석").getAttribute("aria-pressed"),
      "true",
    );
    await drag(x + 62, y, 62, 0);
    await drag(x + 124, y, 0, 124);
    await stack.getByText("좌석이 겹쳐 원래 위치로 되돌렸습니다.").waitFor();
    await page.getByLabel("좌석 방향", { exact: true }).selectOption("manual");
    await page.getByLabel(/각도 \(°\)/).fill("-35");
    await click("선택 좌석에 방향 적용");
    await save("초안 저장");
    const draft = (await studio()).layouts.find(
      (l) => l.venue.name === "편집 테스트",
    );
    assert.deepEqual(
      draft.plan.map(({ x, y, angle }) => [x, y, angle]),
      [
        [1, 0, -35],
        [2, 0, -35],
        [0, 2, 7],
        [1, 2, -7],
      ],
    );
    await page.reload();
    await click("좌석 편집기");
    await page.getByLabel("좌석도 불러오기").selectOption(draft.id);
    await click("좌석 목록");
    assert.match(
      await page.locator(".pointList button").first().innerText(),
      /-35°/,
    );
    await page.getByLabel("좌석도 불러오기").selectOption("");
    await page.reload();
    await click("좌석 편집기");
  }
  await fill("공연장 이름", "한강 아트홀");
  await fill("통로 간격 (열)", "4");
  await click("＋ 40석 생성");
  await page.locator(".mapSurface canvas").first().waitFor();
  await click("전체 선택");
  if (!film) {
    await click("←");
    await stack
      .getByRole("alert")
      .getByText("좌석이 편집 범위를 벗어납니다.")
      .waitFor();
    await click("등급·가격 적용");
    await click("선택 삭제");
    await stack.getByText("40개 좌석이 삭제되었습니다.").waitFor();
    assert.equal(await stack.locator(".sfToast").count(), 3);
    await stack.getByRole("button", { name: "실행 취소" }).click();
    await page.getByText("40 / 10,000석").waitFor();
    await stack.getByRole("button", { name: "알림 닫기" }).first().click();
  }
  await click("90° 회전");
  await click("실행 취소");
  await click("좌석 목록");
  await page.locator(".pointList button").first().click();
  await click("판매 제외/복원");
  await click("좌석 목록");
  await save("초안 저장");
  await page.reload();
  await click("좌석 편집기");
  const version = (await studio()).layouts.find(
    (l) => l.venue.name === "한강 아트홀",
  );
  await page.getByLabel("좌석도 불러오기").selectOption(version.id);
  await click("관객 미리보기");
  await save("좌석도 게시");
  await edit(
    {
      action: "layout",
      name: "한강 아트홀",
      id: version.id,
      venueId: version.venueId,
      plan: [point],
      publish: false,
    },
    409,
  );
  await click("공연 관리");
  await click("＋ 새 공연");
  await fill("공연명", "한강의 밤");
  await fill("장르", "재즈");
  await fill("상세 설명", "한강 아트홀에서 펼쳐지는 재즈 트리오의 첫 라이브.");
  if (!film) {
    await page
      .locator("input[type=file]")
      .setInputFiles("apps/web/public/seatflow-share.png");
    await page.getByAltText("포스터 미리보기").waitFor();
  }
  await save("공연 등록");
  if (!film) {
    const savedPoster = async () =>
      (await studio()).events.find((e) => e.title === "한강의 밤").poster;
    const url = await savedPoster();
    assert.match(
      url,
      /^https:\/\/storage\.seungjuh\.com\/seatflow-local\/posters\/[a-f0-9]{64}\.png$/,
    );
    await save("변경 저장");
    assert.equal(await savedPoster(), url);
  }
  const date = (days) =>
    new Date(Date.now() + days * 86400000 + 32400000)
      .toISOString()
      .slice(0, 16);
  const lastStart = date(5);
  for (const day of [4, 5]) {
    await page.getByLabel("게시 좌석도").selectOption(version.id);
    await fill("공연 일시", day === 5 ? lastStart : date(day));
    await fill("예매 시작", date(-1));
    await fill("예매 마감", date(day - 1));
    if (day === 5) await fill("R석 (원)", "72000");
    await save("회차 추가");
  }
  if (!film) {
    await fill("공연 일시", lastStart);
    await fill("예매 시작", date(-1));
    await fill("예매 마감", date(4));
    await click("회차 추가");
    await stack
      .getByRole("alert")
      .getByText("동일한 일시의 회차가 이미 존재합니다.")
      .waitFor();
  }
  await save("공연 공개");
  if (!film) {
    await save("비공개 전환");
    await save("공연 공개");
  }
  const event = (await studio()).events.find((e) => e.title === "한강의 밤");
  assert.equal(event.shows.length, 2);
  const showId = event.shows[0].id;
  await edit({
    action: "layout",
    venueId: version.venueId,
    name: "한강 아트홀",
    plan: [point],
    publish: true,
  });
  const seats = async (id) =>
    (await request(guest, "/showtimes/" + id + "/seats")).json();
  for (const [i, s] of event.shows.entries()) {
    const snapshot = await seats(s.id);
    assert.equal(snapshot.total, 39);
    assert.equal(snapshot.seats[0].label, "A-1-2");
    assert.equal(snapshot.seats[0].price, i ? 72000 : 60000);
  }
  const stop = { action: "pause", id: event.id, showId, paused: true };
  await edit(stop);
  assert.equal(
    (
      await request(guest, "/showtimes/" + showId + "/holds", {
        seatIds: [(await seats(showId)).seats[0].id],
      })
    ).status,
    409,
  );
  await edit({ ...stop, paused: false });
  await auth(guest);
  await page.goto(web + "/?performance=" + event.id + "&showtime=" + showId);
  if (!film) {
    const image = page.locator(".detail .print img");
    await image.waitFor();
    assert.equal(await image.getAttribute("src"), event.poster);
    await image.evaluate((img) => img.decode());
  }
  await click("예매하기");
  const map = page.locator(".mapSurface");
  await map.waitFor();
  await pause();
  for (const scale of [1, 1.4]) {
    const box = await map.boundingBox();
    const unit = Math.min(62, (box.width - 12) / 9, (380 - 12) / 5) * scale;
    await map.click({ position: { x: box.width / 2 - unit, y: 190 } });
    if (scale === 1) {
      await page.getByText("선택한 좌석 (1/4)").waitFor();
      await click("확대");
    }
  }
  await page.getByText("선택한 좌석 (0/4)").waitFor();
  await page.setViewportSize({ width: 375, height: 830 });
  await fits();
  await button("좌석 목록").focus();
  await page.keyboard.press("Enter");
  const list = page.locator(".pointList button");
  assert(await list.first().isDisabled());
  await list.nth(1).focus();
  await page.keyboard.press("Space");
  await page.getByText("선택한 좌석 (1/4)").waitFor();
  await fits();
  await click("선택 완료");
  await click("60,000원 결제하기");
  await page.getByText("예매가 완료되었습니다").waitFor();
  await edit({ action: "delete", id: event.id }, 409);
  await auth(host);
  await page.setViewportSize(size);
  await page.goto(web + "/admin");
  await click("판매 현황");
  if (!film) {
    await click("새로고침");
    await stack.getByText("최신 판매 현황을 불러왔습니다.").waitFor();
    await page.mouse.move(1, 1);
    await stack
      .locator(".sfToast")
      .first()
      .waitFor({ state: "detached", timeout: 5500 });
  }
  await page
    .locator("summary")
    .filter({ hasText: "한강의 밤" })
    .first()
    .click();
  await page.getByText(/김하늘 · A-1-2/).waitFor();
  await pause(2300);
  await page.setViewportSize({ width: 375, height: 830 });
  await fits();
  if (!film) {
    await click("새로고침");
    const toast = stack.getByText("최신 판매 현황을 불러왔습니다.");
    await toast.waitFor();
    const box = await stack.boundingBox();
    assert(box.y > 600 && box.x >= 0 && box.x + box.width <= 375);
    await stack.getByRole("button", { name: "알림 닫기" }).click();
  }
  await click("공연 관리");
  await fits();
  await click("좌석 편집기");
  await fits();
  assert.deepEqual(errors, []);
  if (!film) {
    const large = await edit({
      action: "layout",
      name: "대형 홀",
      publish: true,
      plan: Array.from({ length: 10000 }, (_, i) => ({
        ...point,
        x: i % 100,
        y: Math.floor(i / 100),
        label: "L" + i,
      })),
    });
    const iso = (d) => new Date(Date.now() + d * 86400000).toISOString();
    const largeShow = await edit({
      action: "schedule",
      id: event.id,
      layoutId: large.id,
      opensAt: iso(-1),
      closesAt: iso(6),
      startsAt: iso(7),
      prices: {},
    });
    const snapshot = await seats(largeShow.showtimeId);
    assert.equal(snapshot.total, 10000);
    assert.equal(snapshot.plan.length, 10000);
    console.log("10k publish and inventory passed");
  }
  console.log(
    "Studio: CRUD, validation, version isolation, prices, zoom, keyboard checkout, dashboard passed",
  );
} catch (e) {
  console.log((await page.locator("body").innerText()).slice(0, 900));
  await page.screenshot({ path: "/tmp/studio-error.png" });
  throw e;
} finally {
  await ctx.close();
  if (film) console.log(await page.video().path());
  await browser.close();
}
