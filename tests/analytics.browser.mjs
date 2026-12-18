import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

// Serve the production build locally under its expected hostname. Only the
// public tag library may leave the browser; intercept all measurement hits.
const base = process.env.GA_TEST_BASE || "http://127.0.0.1:3212";
const origin = "https://seatflow.seungjuh.com";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  const page = await browser.newPage();
  const hits = [];
  const errors = [];
  let tags = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text());
  });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin || url.origin === base) {
      const response = await route.fetch({
        url: base + url.pathname + url.search,
        headers: { ...req.headers(), host: url.host },
        maxRedirects: 0,
      });
      return route.fulfill({ response });
    }
    if (
      url.hostname === "www.googletagmanager.com" &&
      url.pathname === "/gtag/js"
    ) {
      tags++;
      return route.continue();
    }
    if (url.pathname.endsWith("/collect")) {
      for (const row of (req.postData() || "").split(/\r?\n/)) {
        const values = new URLSearchParams(url.search);
        for (const [key, value] of new URLSearchParams(row))
          values.set(key, value);
        hits.push(values.toString());
      }
      return route.fulfill({ status: 204 });
    }
    return route.abort();
  });
  const views = () =>
    hits
      .map((hit) => new URLSearchParams(hit))
      .filter((p) => p.get("en") === "page_view");
  async function check(path, count) {
    for (let i = 0; i < 60 && views().length < count; i++)
      await page.waitForTimeout(150);
    assert.equal(views().length, count, JSON.stringify({ tags, errors, hits }));
    const hit = views().at(-1);
    assert.equal(hit.get("tid"), "G-MQKDY6ZQ5N");
    assert.equal(hit.get("dl"), origin + path);
    assert.equal(hit.get("npa"), "1");
    assert.doesNotMatch(hits.join(" "), /PRIVATE/);
  }
  await page.goto(base + "/about");
  assert.equal(tags, 0);
  await page.goto(origin + "/about?booking=PRIVATE", {
    referer: origin + "/?q=PRIVATE",
  });
  await check("/about", 1);
  await page.locator('nav a[href="/docs?section=api"]').click();
  await check("/docs?section=api", 2);
  await page.goBack();
  await check("/about", 3);
  assert.equal(tags, 1);
  await page.goto(origin + "/?step=history&booking=PRIVATE&q=PRIVATE");
  await check("/?step=history", 4);
  await page.goto(origin + "/?q=PRIVATE");
  await check("/search", 5);
  assert.deepEqual(errors, []);
  console.log(
    "GA4 production guard, CSP, SPA navigation and URL redaction verified",
  );
} finally {
  await browser.close();
}
