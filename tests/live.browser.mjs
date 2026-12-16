import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { routeLive } from "./live-proxy.mjs";
const api = process.env.TEST_API,
  web = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
if (!api) throw Error("pnpm test:live로 실행하세요.");
const show = "midnight-2",
  base = "/showtimes/" + show;
const request = (cookie, path, body) =>
  fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
async function login(username) {
  const res = await request("", "/auth/login", {
    username,
    password: "seatflow-demo",
  });
  return res.headers.get("set-cookie").split(";")[0];
}
const actor = await login("guest2"),
  host = await login("host");
async function reserve(label) {
  const r = await request(actor, base + "/holds", {
    seatIds: [show + "-" + label],
  });
  assert.equal(r.status, 201);
  return (await r.json()).hold.id;
}
async function finish(id, op = "release", body = {}) {
  const r = await request(actor, "/holds/" + id + "/" + op, body);
  assert.equal(r.status, 200);
}
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const errors = [];
async function open(blocked = false, showId = show) {
  const ctx = await browser.newContext({
    viewport: { width: 1180, height: 900 },
  });
  const cookie = await login("guest");
  await ctx.addCookies([
    { url: web, name: "sf_session", value: cookie.split("=")[1] },
  ]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  await routeLive(page, api, blocked);
  const tab = { page, ctx, cookie, count: 0 };
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    if (req.url().includes("/seats")) tab.count++;
    try {
      const response = await route.fetch({
        url: api + req.url().slice(web.length + 4),
        headers: await req.allHeaders(),
      });
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => {});
    }
  });
  await page.goto(
    web + "/?performance=midnight&showtime=" + showId + "&step=seats",
  );
  await page
    .locator(blocked ? "[data-sync=fallback]" : "[data-sync=live]")
    .waitFor();
  return tab;
}
const state = (tabs, label, status) =>
  Promise.all(
    tabs.map(({ page }) =>
      page.waitForFunction(
        ([label, status]) =>
          document
            .querySelector('[data-seat="' + label + '"]')
            ?.classList.contains(status),
        [label, status],
      ),
    ),
  );
const count = (tabs) => tabs.reduce((n, t) => n + t.count, 0);
const three = (blocked) =>
  Promise.all([open(blocked), open(blocked), open(blocked)]);
async function measure(blocked) {
  const tabs = await three(blocked);
  const initial = count(tabs);
  const start = performance.now();
  await wait(450);
  const t = performance.now(),
    id = await reserve("A1");
  await state(tabs, "A1", "HELD");
  const held = Math.round(performance.now() - t);
  await wait(Math.max(0, 3450 - (performance.now() - start)));
  const u = performance.now();
  await finish(id);
  await state(tabs, "A1", "AVAILABLE");
  const released = Math.round(performance.now() - u);
  await wait(Math.max(0, 6700 - (performance.now() - start)));
  const reads = count(tabs) - initial;
  console.log({ mode: blocked ? "poll" : "live", reads, held, released });
  if (blocked) assert(reads >= 6);
  else assert.equal(reads, 0);
  return tabs;
}
try {
  const baseline = await measure(true);
  await Promise.all(baseline.map((t) => t.ctx.close()));
  const tabs = await measure(false);
  const [a, b, c] = tabs;
  const other = await open(false, "midnight-1");
  await a.page.locator('[data-seat="A3"]').click();
  await a.page.locator('[data-seat="A2"]').click();
  await reserve("A2");
  await state(tabs, "A2", "HELD");
  await a.page.getByText(/A2 좌석은/).waitFor();
  assert.equal(
    await a.page.locator('[data-seat="A3"]').getAttribute("aria-pressed"),
    "true",
  );
  await state(tabs, "A2", "AVAILABLE");
  console.log("expiry and alternate selection OK");
  const before = b.count;
  await b.page.evaluate(() => {
    window.liveTest.drop = true;
  });
  const id = await reserve("B1");
  await state([a, c], "B1", "HELD");
  await finish(id, "checkout", { method: "CARD" });
  await state(tabs, "B1", "SOLD");
  assert(b.count > before);
  const reads = b.count;
  await b.page.evaluate(() => {
    const { socket, frames } = window.liveTest;
    for (const data of frames.slice(-2).reverse())
      socket.dispatchEvent(new MessageEvent("message", { data }));
  });
  await wait(150);
  await state(tabs, "B1", "SOLD");
  assert.equal(b.count, reads);
  console.log("missing, duplicate and out-of-order frames OK");
  const last = await reserve("C1");
  await state(tabs, "C1", "HELD");
  await a.page.evaluate(() => {
    window.liveTest.drop = true;
  });
  const old = a.count;
  await finish(last);
  await state(tabs, "C1", "AVAILABLE");
  assert(a.count > old);
  console.log("lost final frame recovered by head");
  await c.page.evaluate(() => {
    window.liveTest.blocked = true;
    window.liveTest.socket.close();
  });
  await c.page.locator("[data-sync=fallback]").waitFor();
  const offline = await reserve("D1");
  await state(tabs, "D1", "HELD");
  await finish(offline, "checkout", { method: "CARD", scenario: "DECLINE" });
  await c.page.evaluate(() => {
    window.liveTest.blocked = false;
  });
  await c.page.locator("[data-sync=live]").waitFor();
  await state(tabs, "D1", "AVAILABLE");
  console.log("disconnect, fallback and reconnect OK");
  for (const paused of [true, false]) {
    const result = await request(host, "/admin/studio", {
      action: "pause",
      id: "midnight",
      showId: show,
      paused,
    });
    assert.equal(result.status, 200);
    await Promise.all(
      tabs.map((t) =>
        t.page
          .getByText(
            paused ? "판매가 중지되었거나 마감되었습니다." : "실시간 좌석 현황",
            { exact: true },
          )
          .waitFor(),
      ),
    );
  }
  const db = await (await request(actor, base + "/seats")).json();
  for (const { page } of tabs) {
    const seats = await page
      .locator("[data-seat]")
      .evaluateAll((nodes) =>
        nodes.map((n) => [
          n.dataset.seat,
          n.classList[1] === "PICKED" ? "AVAILABLE" : n.classList[1],
        ]),
      );
    assert.deepEqual(
      seats,
      db.seats.map((s) => [s.label, s.status]),
    );
    const frames = await page.evaluate(() => window.liveTest.frames);
    for (const frame of frames) {
      const [, event] = JSON.parse(frame.slice(2));
      assert.equal(event.showId, show);
      assert.deepEqual(Object.keys(event).sort(), [
        "changes",
        "revision",
        "showId",
      ]);
      for (const change of event.changes)
        assert.deepEqual(Object.keys(change).sort(), ["id", "status"]);
    }
  }
  assert.equal(
    await other.page.evaluate(() => window.liveTest.frames.length),
    0,
  );
  const version = db.revision;
  const rollback = await request(actor, base + "/holds", {
    seatIds: [show + "-B1", show + "-B2"],
  });
  assert.equal(rollback.status, 409);
  assert.equal(
    (await (await request(actor, base + "/seats")).json()).revision,
    version,
  );
  assert.equal((await request(other.cookie, "/auth/logout", {})).ok, true);
  await other.page.locator("[data-sync=fallback]").waitFor();
  console.log("rollback kept revision; logout disconnected subscription");
  assert.deepEqual(errors, []);
  console.log(
    "three clients match database; room isolation, privacy, pause/resume OK",
  );
} finally {
  await browser.close();
}
