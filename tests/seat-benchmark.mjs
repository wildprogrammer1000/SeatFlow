// Run against a production web build. Both renderers use the real SeatPicker with synthetic API responses.
import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const web = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
const samples = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  let snapshot;
  await page.route("**/api/**", (route) => {
    const url = route.request().url();
    const show = {
      id: "benchmark",
      venue: "Hall",
      startsAt: "2099-12-31T10:00:00Z",
      status: "OPEN",
      total: snapshot.total,
      remaining: snapshot.total,
    };
    const json = url.includes("/auth/me")
      ? { id: "guest", name: "Test", role: "AUDIENCE" }
      : url.includes("/performances/")
        ? { id: "benchmark", title: "Bench", minutes: 60, shows: [show] }
        : snapshot;
    return route.fulfill({ json });
  });
  await page.addInitScript(() => {
    const original = Response.prototype.json;
    Response.prototype.json = function () {
      if (this.url.endsWith("/seats")) window.started = performance.now();
      return original.call(this);
    };
    window.first = new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        if (!document.querySelector(".gridmap button,.mapSurface canvas"))
          return;
        observer.disconnect();
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve(performance.now() - window.started),
          ),
        );
      });
      observer.observe(document, { subtree: true, childList: true });
    });
  });
  for (const total of [40, 1000, 10000]) {
    const cols = total === 40 ? 8 : total === 1000 ? 40 : 100;
    const seats = Array.from({ length: total }, (_, i) => ({
      id: String(i),
      label: "A" + i,
      grade: "R",
      price: 10000,
      status: "AVAILABLE",
    }));
    for (let pass = 0; pass < 4; pass++)
      for (const mode of ["html", "canvas"]) {
        snapshot = {
          total,
          remaining: total,
          serverNow: new Date().toISOString(),
          status: "OPEN",
          seats,
          plan:
            mode === "html"
              ? null
              : seats.map((s, i) => ({
                  ...s,
                  x: i % cols,
                  y: Math.floor(i / cols),
                  zone: "A",
                  blocked: false,
                })),
        };
        await page.goto(
          web + "/?performance=benchmark&showtime=benchmark&step=seats",
        );
        const first = await page.evaluate(() => window.first);
        await page.waitForTimeout(120);
        const target = page
          .locator(mode === "html" ? ".gridmap button" : ".mapSurface")
          .first();
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        await page.evaluate(() => {
          window.framesMs = [];
          let prev;
          const frame = (t) => {
            if (prev) window.framesMs.push(t - prev);
            prev = t;
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
          window.delays = [];
          document.addEventListener(
            "pointerup",
            () => {
              const start = performance.now();
              const observer = new MutationObserver(() => {
                observer.disconnect();
                requestAnimationFrame(() =>
                  requestAnimationFrame(() =>
                    window.delays.push(performance.now() - start),
                  ),
                );
              });
              observer.observe(document.querySelector(".basket"), {
                subtree: true,
                childList: true,
                characterData: true,
              });
            },
            true,
          );
        });
        for (let j = 0; j < 5; j++) {
          await page.mouse.click(
            box.x + box.width / 2 + 1,
            box.y + box.height / 2 + 1,
          );
          await page.waitForFunction((n) => window.delays.length >= n, j + 1, {
            timeout: 4000,
          });
        }
        const timing = await page.evaluate(() => ({
          frame: window.framesMs,
          delay: window.delays,
        }));
        if (pass) samples.push({ total, mode, first, ...timing });
      }
  }
  const percentile = (a, p) =>
    a.sort((a, b) => a - b)[Math.ceil(a.length * p) - 1].toFixed(1);
  for (const total of [40, 1000, 10000])
    for (const mode of ["html", "canvas"]) {
      const rows = samples.filter((r) => r.total === total && r.mode === mode);
      console.log(
        total,
        mode,
        percentile(
          rows.map((r) => r.first),
          0.5,
        ),
        percentile(
          rows.flatMap((r) => r.frame),
          0.95,
        ),
        percentile(
          rows.flatMap((r) => r.delay),
          0.5,
        ),
      );
    }
  console.log(browser.version());
} finally {
  await browser.close();
}
