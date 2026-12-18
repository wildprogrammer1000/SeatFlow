import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const base = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
const source = (file) =>
  readFileSync(new URL("../apps/api/" + file, import.meta.url), "utf8");
const routes = [
  ...(source("src/main.ts") + source("src/catalog.ts")).matchAll(
    /@(Get|Post)\("([^"]+)"\)/g,
  ),
].map(([, method, path]) => method.toUpperCase() + "/" + path);
const models = [
  ...source("prisma/schema.prisma").matchAll(/^model (\w+)/gm),
].map(([, name]) => name);
try {
  for (const width of [1280, 375, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base);
    await page.locator('footer a[href="/docs"]').click();
    for (const title of ["다이어그램", "ADR", "API 설계서", "데이터 모델"]) {
      if (title !== "다이어그램")
        await page.getByRole("link", { name: title, exact: true }).click();
      await page
        .getByRole("heading", { name: title, exact: true, level: 1 })
        .waitFor();
      assert.equal(
        await page.locator('nav [aria-current="page"]').innerText(),
        title,
      );
      if (title === "API 설계서") {
        const actual = await page
          .locator("summary")
          .evaluateAll((rows) =>
            rows.map(
              (row) =>
                row.querySelector("b").textContent +
                row.querySelector("code").textContent,
            ),
          );
        assert.deepEqual(actual.sort(), routes.sort());
        await page.locator("summary").filter({ hasText: "좌석 선점" }).click();
        await page.locator("details[open] dd").first().waitFor();
      }
      if (title === "데이터 모델") {
        await page.reload();
        assert.deepEqual(
          (await page.locator("article strong").allTextContents()).sort(),
          models.sort(),
        );
      }
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        title,
      );
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width, routes.length, models.length, "OK");
  }
} finally {
  await browser.close();
}
