import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

const frames = process.env.DEMO_FRAMES;
if (frames) mkdirSync(frames, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
try {
  for (const width of [1280, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("http://127.0.0.1:3200/journey", {
      waitUntil: "networkidle",
    });
    let frame = 0;
    async function check() {
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (frames && width === 1280)
        await page.screenshot({
          path: frames + "/" + String(frame++).padStart(3, "0") + ".png",
        });
    }
    const tabs = page.locator(".tabs button");
    assert.equal(await tabs.count(), 8);
    for (const tab of await tabs.all()) {
      await tab.click();
      const count = await page.locator(".progress button").count();
      for (let i = 0; i < count; i++) {
        await page
          .locator(".progress button")
          .nth(i)
          .and(page.locator('[aria-current="step"]'))
          .waitFor();
        await check();
        await page.locator(".next").click();
      }
      assert.equal(
        await page.locator(".actions button").first().isDisabled(),
        true,
      );
    }
    for (const role of ["기획자", "입장 담당자"]) {
      await page.getByRole("button", { name: role }).click();
      assert.equal(
        await page.locator(".ops section").count(),
        role === "기획자" ? 4 : 2,
      );
      await check();
    }
    assert.deepEqual(errors, []);
    console.log(width, "px: 8 journeys + 2 roles passed");
    await page.close();
  }
} finally {
  await browser.close();
}
