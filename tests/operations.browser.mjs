import { chromium } from "@playwright/test";
import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { routeLive } from "./live-proxy.mjs";
const {
  TEST_API: api,
  TEST_STRIPE_PORT: port,
  STRIPE_TEST_WEBHOOK_SECRET: secret,
  DATABASE_URL,
} = process.env;
if (
  !api ||
  !port ||
  !secret ||
  new URL(DATABASE_URL).searchParams.get("schema") !== "seatflow_test_01"
)
  throw Error("격리 테스트만 실행하세요.");
const { PrismaClient } = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
)("@prisma/client");
const db = new PrismaClient();
const film = process.env.OPERATIONS_VIDEO;
const pause = (ms) => (film ? wait(ms) : Promise.resolve());
const web = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
const show = "midnight-2";
const mode = (state) => fetch("http://127.0.0.1:" + port + "/fixture/" + state);
function request(cookie, path, body) {
  return fetch(api + "/" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function json(res) {
  const r = await res;
  const value = await r.json();
  assert(r.ok, JSON.stringify(value));
  return value;
}
async function login(username) {
  const r = await request("", "auth/login", {
    username,
    password: "seatflow-demo",
  });
  return r.headers.get("set-cookie").split(";")[0];
}
const [user, staff, host, other] = await Promise.all(
  ["guest", "staff", "host", "guest2"].map(login),
);
async function buy(...labels) {
  const { hold } = await json(
    request(user, "showtimes/" + show + "/holds", {
      requestId: randomUUID(),
      seatIds: labels.map((l) => show + "-" + l),
    }),
  );
  return json(
    request(user, "holds/" + hold.id + "/checkout", {
      method: "CARD",
      amount: 1,
    }),
  );
}
const cancel = (o, who = user) =>
  request(who, "orders/" + o.id + "/cancel", {});
const scan = (o, who = staff, s = show) =>
  request(who, "staff/showtimes/" + s + "/admit", {
    ticketId: o.items[0].ticketId,
  });
const read = (id) =>
  db.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
async function wake(o, refund = false) {
  const record = await read(o.id);
  const body = JSON.stringify({
    id: "evt_fixture",
    object: "event",
    type: refund ? "refund.updated" : "payment_intent.succeeded",
    livemode: false,
    data: {
      object: {
        object: refund ? "refund" : "payment_intent",
        metadata: { orderId: o.id },
        id: refund ? record.refundId : record.paymentId,
      },
    },
  });
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret)
    .update(t + "." + body)
    .digest("hex");
  const notify = (signature) =>
    fetch(api + "/payments/stripe", {
      method: "POST",
      headers: {
        "stripe-signature": signature,
        "content-type": "application/json",
      },
      body,
    });
  assert.equal((await notify("bad")).status, 400);
  for (let i = 0; i < 3; i++) await json(notify("t=" + t + ",v1=" + sig));
}
async function until(id, status) {
  for (let i = 0; i < 50; i++) {
    const o = await read(id);
    if (o.status === status) return o;
    await wait(120);
  }
  throw Error(status + " not reached");
}
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
async function mobile(cookie) {
  const size = { width: 376, height: 812 };
  const ctx = await browser.newContext({
    viewport: { ...size, width: 375 },
    recordVideo: film && cookie !== host ? { dir: film, size } : undefined,
  });
  await ctx.addCookies([
    { url: web, name: "sf_session", value: cookie.split("=")[1] },
  ]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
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
const detail = (o) =>
  web +
  "/?performance=midnight&showtime=" +
  show +
  "&step=seats&booking=" +
  o.holdId;
try {
  await mode("processing");
  const pending = await buy("A1", "A2");
  assert.equal(pending.status, "PENDING");
  assert.equal(pending.amount, 120000);
  await mode("mismatch");
  await wake(pending);
  await wait(1500);
  assert.equal((await read(pending.id)).status, "PENDING");
  await mode("succeeded");
  await wake(pending);
  const paid = await until(pending.id, "PAID");
  await wake(paid);
  assert.equal((await read(paid.id)).items[0].ticketId, paid.items[0].ticketId);
  assert.equal((await request(other, "orders/" + paid.id)).status, 404);
  assert.equal((await cancel(paid, other)).status, 403);
  assert.equal((await scan(paid, user)).status, 403);
  assert.equal((await scan(paid, staff, "midnight-1")).status, 409);
  const assign = (remove) =>
    json(
      request(host, "admin/studio", {
        action: "assign",
        id: "midnight",
        showId: show,
        username: "staff",
        remove,
      }),
    );
  await assign(true);
  assert.equal((await scan(paid)).status, 403);
  await assign(false);
  console.log(
    "Signed duplicate notifications, mismatched amount, ownership and assignment passed",
  );
  await mode("pending");
  assert.equal((await json(cancel(paid))).status, "REFUND_PENDING");
  assert.equal((await scan(paid)).status, 409);
  assert.equal(
    (await db.showSeat.findUnique({ where: { id: show + "-A1" } })).status,
    "SOLD",
  );
  await mode("failed");
  await wake(paid, true);
  assert.equal((await until(paid.id, "PAID")).refundFailed, true);
  await mode("succeeded");
  const audience = await mobile(user);
  await audience.goto(detail(paid));
  await audience.getByText(/환불에 실패/).waitFor();
  await audience.locator(".cancelOrder").scrollIntoViewIfNeeded();
  await pause(1600);
  audience.once("dialog", (d) => d.accept());
  await audience.getByRole("button", { name: "예매 전체 취소" }).click();
  await audience.getByText("예매가 취소되었습니다").waitFor();
  assert.equal(await audience.locator(".admissionCode").count(), 0);
  await pause(1700);
  assert.equal((await scan(paid)).status, 409);
  const fresh = await buy("A1");
  assert.notEqual(fresh.items[0].ticketId, paid.items[0].ticketId);
  assert.equal((await scan(paid)).status, 409);
  console.log(
    "Pending, failed, retried refund, mobile cancellation, resale and old ticket rejection passed",
  );
  await audience.goto(detail(fresh));
  const qr = await audience.locator(".admissionCode svg").screenshot();
  await pause(2000);
  const gate = await mobile(staff);
  await gate.goto(web + "/?step=gate");
  await gate.getByLabel("담당 회차").selectOption(show);
  await pause(1400);
  // Feed the rendered mobile QR into the real scanner without using a physical camera.
  await gate.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 420;
    const c = canvas.getContext("2d");
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 420, 420);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(10);
      setTimeout(() => c.drawImage(img, 99, 99, 222, 222), 100);
      return stream;
    };
  }, qr.toString("base64"));
  await gate.getByRole("button", { name: "QR 스캔 시작" }).click();
  await gate.getByText(/입장 완료 · A1/).waitFor();
  await pause(1900);
  await gate.getByLabel("티켓 번호").fill(fresh.items[0].ticketId);
  await gate.getByText("번호로 입장 처리").click();
  await gate.getByText("이미 입장한 티켓입니다.").waitFor();
  await pause(1700);
  await audience.reload();
  await audience.getByText("입장 완료", { exact: true }).waitFor();
  for (const p of [gate, audience])
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  if (film) {
    await pause(1700);
    for (const [p, name] of [
      [gate, "gate"],
      [audience, "audience"],
    ]) {
      await p.context().close();
      await p.video().saveAs(film + "/" + name + ".webm");
    }
  }
  const second = await buy("A2");
  const scans = await Promise.all(
    Array.from({ length: 10 }, () => scan(second)),
  );
  assert.equal(scans.filter((r) => r.ok).length, 1);
  assert.equal((await cancel(second)).status, 409);
  const race = await buy("A3");
  const replies = await Promise.all([cancel(race), scan(race)]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const current = await read(race.id);
  assert.equal(current.status === "CANCELED", !current.items[0].usedAt);
  console.log(
    "375px QR camera stream, manual input, 10 simultaneous scans and cancellation race passed",
  );
  const ledger = await db.order.findMany({
    where: { hold: { showtimeId: show } },
    include: { items: true },
  });
  const valid = ledger.filter((o) => o.status === "PAID");
  const sold = valid.flatMap((o) => o.items).length;
  const used = valid.flatMap((o) => o.items).filter((i) => i.usedAt).length;
  const revenue = valid.reduce((n, o) => n + o.amount, 0);
  const canceled = ledger.filter((o) => o.status === "CANCELED").length;
  const admin = await mobile(host);
  await admin.goto(web + "/admin");
  await admin.getByRole("button", { name: "판매 현황" }).click();
  const summary = admin.locator("summary").filter({ hasText: "주문 4건" });
  await summary.waitFor();
  const text = await summary.innerText();
  for (const value of [
    "판매 " + sold + " / 40석",
    revenue.toLocaleString("ko-KR") + "원",
    "취소 " + canceled + "건",
    "입장 " + used + "명",
  ])
    assert(text.includes(value), text);
  console.log("Studio matches order ledger", { sold, used, revenue, canceled });
} finally {
  await browser.close();
  await db.$disconnect();
}
