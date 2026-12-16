import { routeLive } from "./live-proxy.mjs";
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const api = process.env.TEST_API;
if (!api) throw Error("pnpm test:holds로 실행하세요.");
const web = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const demo = process.env.MVP_VIDEO;
const record = demo || process.env.HOLD_VIDEO;
const show = "midnight-2";
const endpoint = "/showtimes/" + show + "/holds";
async function login(username) {
  const res = await fetch(api + "/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: "seatflow-demo" }),
  });
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie").split(";")[0].split("=")[1];
}
const post = async (token, path, data = {}) => {
  const res = await fetch(api + path, {
    method: "POST",
    headers: {
      cookie: "sf_session=" + token,
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });
  assert(res.ok, await res.clone().text());
  return res.json();
};
try {
  const token = await login("guest"),
    other = await login("guest2");
  for (const width of [1180, 375]) {
    const film = record && width === 1180;
    const size = { width, height: demo ? 940 : 830 };
    const context = await browser.newContext({
      viewport: size,
      recordVideo: film ? { dir: record, size } : undefined,
    });
    await context.addCookies([
      { url: web, name: "sf_session", value: token, httpOnly: true },
    ]);
    const page = await context.newPage();
    await routeLive(page, api);
    const errors = [];
    let dropResponse = false;
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    // Keep cookies on the web origin while routing all API traffic to TEST-01.
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      try {
        const headers = await req.allHeaders();
        const response = await route.fetch({
          url: api + req.url().slice(web.length + 4),
          headers,
        });
        if (dropResponse && req.url().endsWith("/checkout") && response.ok()) {
          dropResponse = false;
          return await route.abort("failed");
        }
        await route.fulfill({ response });
      } catch (err) {
        if (!page.isClosed()) await route.abort().catch(() => {});
      }
    });
    const seat = (id) => page.locator('[data-seat="' + id + '"]');
    const button = (name) => page.getByRole("button", { name, exact: true });
    const center = () =>
      page
        .locator(".seatview")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
    const pause = async (ms) => {
      if (film) await wait(ms);
    };
    if (demo) {
      const { recordMvp } = await import("./mvp.browser.mjs");
      await recordMvp({
        page,
        web,
        seat,
        button,
        other,
        post,
        endpoint,
        show,
        drop: () => {
          dropResponse = true;
        },
      });
      assert.deepEqual(errors, []);
      await context.close();
      console.log(await page.video().path());
      break;
    }
    await page.goto(web + "/?performance=midnight&showtime=" + show);
    await button("예매하기").waitFor();
    assert.equal(await seat("A1").count(), 0);
    await pause(1200);
    await button("예매하기").click();
    await seat("A1").waitFor();
    await center();
    await seat("A1").click();
    await seat("A2").click();
    await page.getByText("120,000원", { exact: true }).waitFor();
    await pause(1050);
    const rival = await post(other, endpoint, {
      seatIds: [show + "-A2", show + "-A3"],
    });
    await page.getByText(/A2 좌석은/).waitFor();
    assert.match(await seat("A1").getAttribute("aria-label"), /선택한 좌석/);
    await page.locator(".gridmap .HELD").first().waitFor();
    assert.match(
      await seat("A2").getAttribute("aria-label"),
      /다른 고객이 선택 중/,
    );
    await center();
    await pause(1700);
    await seat("C1").click();
    await page.getByText("110,000원", { exact: true }).waitFor();
    await center();
    await pause(750);
    await button("선택 완료").click();
    await page.waitForURL(/booking=/);
    await button("110,000원 결제하기").waitFor();
    assert.equal(await seat("A1").count(), 0);
    assert.equal(await page.getByText(/선점|선택 후보/).count(), 0);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await pause(1050);
    await page.reload();
    await page.getByRole("timer").waitFor();
    const refreshed = page.waitForResponse(
      (r) => r.url().includes("/seats?booking=") && r.ok(),
    );
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await refreshed;
    await post(other, "/holds/" + rival.hold.id + "/release");
    if (width === 1180) {
      await page.getByText(/결제 시간이 만료되었습니다/).waitFor();
      await seat("A1").waitFor();
      assert.equal(await page.getByRole("timer").count(), 0);
      assert(await seat("A1").isEnabled());
      await center();
      await pause(1200);
    } else {
      await button("좌석 변경").click();
      await seat("A1").waitFor();
      for (const label of ["A1", "A2", "A3", "A4", "A5"])
        await seat(label).click();
      await page.getByText(/최대 4석까지 선택할 수 있습니다/).waitFor();
      await button("선택 완료").click();
      await button("240,000원 결제하기").waitFor();
      await button("좌석 변경").click();
      await seat("A1").waitFor();
    }
    const row = width === 1180 ? "D" : "E";
    await seat(row + "1").click();
    await seat(row + "2").click();
    await button("선택 완료").click();
    await page.getByLabel("간편결제").check();
    await pause(1000);
    await button("100,000원 결제하기").click();
    await page.getByText("예매가 완료되었습니다").waitFor();
    assert.equal(await page.locator(".pass").count(), 2);
    const codes = page.getByRole("img", { name: /입장용 QR 코드/ });
    assert.equal(await codes.count(), 2);
    const patterns = () =>
      codes.evaluateAll((nodes) =>
        nodes.map((svg) => svg.lastElementChild.getAttribute("d")),
      );
    const originalCodes = await patterns();
    assert.equal(new Set(originalCodes).size, 2);
    const tickets = await page.locator(".pass").allTextContents();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await pause(1600);
    await page.reload();
    await page.getByText("예매가 완료되었습니다").waitFor();
    assert.deepEqual(await page.locator(".pass").allTextContents(), tickets);
    assert.deepEqual(await patterns(), originalCodes);
    await pause(600);
    await page.getByText("내 티켓 보기").click();
    await page.locator(".ticketRow").first().waitFor();
    const order = await page.locator(".ticketRow").count();
    assert.equal(order, width === 1180 ? 1 : 2);
    await page.locator(".ticketRow").first().click();
    await page.getByText("예매가 완료되었습니다").waitFor();
    await page.locator(".nameButton").click();
    await page.getByRole("link", { name: "예약 내역" }).click();
    await page.getByRole("heading", { name: "예매 내역" }).waitFor();
    await page
      .getByLabel("결제·공연 상태")
      .selectOption({ label: "승인 거절" });
    await page.getByText("해당하는 예매 내역이 없습니다.").waitFor();
    await page
      .getByLabel("결제·공연 상태")
      .selectOption({ label: "예매 완료" });
    await page
      .locator(".ticketRow")
      .filter({ hasText: row + "1" })
      .click();
    await page.getByText("예매가 완료되었습니다").waitFor();
    assert.deepEqual(await patterns(), originalCodes);
    await page.goBack();
    await page.locator(".ticketRow").first().waitFor();
    await page.goForward();
    await page.getByText("예매가 완료되었습니다").waitFor();
    if (width === 375) {
      await page.goto(
        web + "/?performance=midnight&showtime=" + show + "&step=seats",
      );
      const reserve = async (scenario) => {
        await seat("A4").click();
        await button("선택 완료").click();
        await page.waitForURL(/booking=/);
        await page.getByLabel("모의 결제 결과").selectOption(scenario);
        await button("60,000원 결제하기").click();
      };
      await reserve("DECLINE");
      await page.getByText("결제가 승인되지 않았습니다").waitFor();
      assert.equal(await codes.count(), 0);
      await page.getByText("좌석 다시 선택").click();
      dropResponse = true;
      await reserve("DELAY");
      await page.getByText("결제 확인 중", { exact: true }).waitFor();
      assert(!dropResponse);
      const reference = await page.locator(".reference strong").innerText();
      assert.equal(await codes.count(), 0);
      await page.reload();
      await page.getByText("결제 결과 재확인 중").waitFor();
      await page.getByText("예매가 완료되었습니다").waitFor();
      assert.equal(
        await page.locator(".reference strong").innerText(),
        reference,
      );
      assert.equal(await codes.count(), 1);
      await page.getByText("예매 내역 보기").click();
      const rows = page.locator(".ticketRow");
      await rows.first().waitFor();
      assert.equal(await rows.count(), 4);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page
        .getByLabel("결제·공연 상태")
        .selectOption({ label: "승인 거절" });
      await page.waitForURL(/state=/);
      await rows.first().getByText("승인 거절").waitFor();
      assert.equal(await rows.count(), 1);
      await rows.first().click();
      await page.getByText("결제가 승인되지 않았습니다").waitFor();
      await page.goBack();
      await rows.first().waitFor();
      assert.equal(await rows.count(), 1);
      await page.getByLabel("공연 종료일").fill("2000-01-01");
      await page.getByText(/해당하는 예매 내역이 없습니다/).waitFor();
    }
    assert.deepEqual(errors, []);
    await context.close();
    if (film) console.log(await page.video().path());
    console.log(width, "px holds passed");
  }
} finally {
  await browser.close();
}
