import { setTimeout as wait } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { routeLive } from "./live-proxy.mjs";
const api = process.env.TEST_API;
if (!api || new URL(api).hostname !== "127.0.0.1") throw Error("격리 API 전용");
const film = process.env.QUEUE_VIDEO;
const web = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
const show = "midnight-2",
  path = "/showtimes/" + show;
const request = (cookie, url, body) =>
  fetch(api + url, {
    method: body ? "POST" : "GET",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
async function login(username) {
  const r = await request("", "/auth/login", {
    username,
    password: "seatflow-demo",
  });
  return r.headers.get("set-cookie").split(";")[0];
}
const [a, b, host] = await Promise.all(["guest", "guest2", "host"].map(login));
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
async function pageFor(cookie, width) {
  const ctx = await browser.newContext({
    viewport: { width, height: 850 },
    recordVideo:
      film && cookie === b
        ? { dir: film, size: { width: 376, height: 850 } }
        : undefined,
  });
  await ctx.addCookies([
    { url: web, name: "sf_session", value: cookie.split("=")[1] },
  ]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await routeLive(page, api);
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const response = await route.fetch({
      url: api + req.url().slice(web.length + 4),
      headers: await req.allHeaders(),
    });
    await route.fulfill({ response });
  });
  return page;
}
const join = async (cookie) =>
  (await request(cookie, path + "/queue", { action: "join" })).json();
const buy = (cookie) =>
  request(cookie, path + "/holds", {
    seatIds: [show + "-A1"],
    requestId: randomUUID(),
  });
const url = web + "/?performance=midnight&showtime=" + show + "&step=seats";
try {
  const admin = await pageFor(host, 1280);
  await admin.goto(web + "/admin");
  await admin.getByRole("button", { name: /한밤의 재즈 클럽/ }).click();
  const control = admin.locator(".queueControl").last();
  await control.getByRole("spinbutton").fill("1");
  await control.getByRole("button").click();
  await control.getByText("대기 0명 · 입장 0 / 1명").waitFor();
  assert.equal((await request(a, "/admin" + path + "/queue")).status, 403);
  assert.equal(
    (await request(host, path + "/queue", { action: "join" })).status,
    403,
  );
  assert.equal((await buy(a)).status, 429);
  assert.equal((await request(b, path + "/seats?booking=forged")).status, 429);
  assert.equal((await request(b, "/showtimes/midnight-1/seats")).status, 200);
  const first = await pageFor(a, 1180),
    second = await pageFor(b, 375);
  const seat = (p) => p.locator('[data-seat="A1"]');
  await first.goto(url);
  await seat(first).waitFor();
  await second.goto(url);
  await second.getByText("1번째").waitFor();
  if (film) await wait(1500);
  await second.reload();
  await second.getByText("1번째").waitFor();
  assert.equal(await seat(second).count(), 0);
  assert(
    await second.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const repeats = await Promise.all(Array.from({ length: 6 }, () => join(b)));
  assert(
    repeats.every((r) => r.position === 1 && r.waiting === 1 && r.active === 1),
  );
  await control.getByText("대기 1명 · 입장 1 / 1명").waitFor();
  await first.getByText("좌석 선택 종료").click();
  await seat(second).waitFor();
  assert.equal((await buy(a)).status, 429);
  await first.goto(url);
  await first.getByText("1번째").waitFor();
  await first.getByText("대기 취소").click();
  await first.waitForURL((u) => !u.searchParams.has("step"));
  if (film) await wait(1300);
  await seat(second).click();
  if (film) await wait(1200);
  await second.getByText("선택 완료", { exact: true }).click();
  if (film) await wait(1300);
  await second.getByRole("button", { name: /결제하기/ }).click();
  await second.getByText("예매가 완료되었습니다").waitFor();
  assert.equal((await join(a)).admitted, true);
  if (film) await wait(1500);
  await second.reload();
  await second.getByText("예매가 완료되었습니다").waitFor();
  assert.equal((await buy(b)).status, 429);
  if (film) {
    await wait(1400);
    await second.context().close();
    await second.video().saveAs(film + "/queue.webm");
  }
  console.log(
    "queue: owner monitoring, direct access, refresh, FIFO, cancellation, checkout release and ticket access OK",
  );
} finally {
  await browser.close();
}
