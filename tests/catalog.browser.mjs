import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL });
const base = process.env.CATALOG_TEST_BASE || "http://127.0.0.1:3200";
try {
  for (const width of [1280, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const fits = async () =>
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await page.goto(base);
    await page.locator(".cards a").first().waitFor();
    assert.equal(await page.locator(".cards a").count(), 4);
    await fits();
    const item = await (
      await page.request.get(base + "/api/performances/midnight")
    ).json();
    const day = new Date(item.shows[0].startsAt).toLocaleDateString("sv-SE", {
      timeZone: "Asia/Seoul",
    });
    await page.getByLabel("공연명 또는 장르").fill("재즈");
    await page.getByLabel("공연 날짜").fill(day);
    await page.getByRole("button", { name: "검색" }).click();
    await page.waitForURL(/date=/);
    await page.getByText("한밤의 재즈 클럽", { exact: true }).click();
    await page.waitForURL(/showtime=midnight-1/);
    const book = page.getByRole("button", { name: "예매하기", exact: true });
    await book.waitFor();
    assert.equal(await page.locator("[data-seat]").count(), 0);
    await book.click();
    await page.getByLabel("닫기").click();
    assert(!page.url().includes("step=seats"));
    await book.click();
    await page.locator("dialog .primary").click();
    const a1 = page.locator('[data-seat="A1"]');
    await a1.waitFor();
    assert.match(await a1.getAttribute("aria-label"), /판매 완료/);
    assert.equal(await page.locator("[data-seat]").count(), 40);
    assert(page.url().includes("step=seats"));
    assert.equal(await page.locator(".showrow").count(), 0);
    await page.goBack();
    await book.waitFor();
    await page.locator(".showrow").nth(1).click();
    await page.waitForURL(/showtime=midnight-2/);
    assert.equal(await a1.count(), 0);
    await book.click();
    await page.waitForURL(/step=seats/);
    await page.reload();
    await a1.waitFor();
    assert.match(await a1.getAttribute("aria-label"), /판매 가능/);
    await fits();
    await page.getByText("공연 상세 · 회차 변경").click();
    await book.waitFor();
    assert.match(
      await page.locator(".showrow[aria-current]").innerText(),
      /2회차/,
    );
    assert.equal(await a1.count(), 0);
    await page.locator(".return").click();
    assert.equal(await page.getByLabel("공연 날짜").inputValue(), day);
    assert.equal(
      await page.getByLabel("공연명 또는 장르").inputValue(),
      "재즈",
    );
    await page.getByText("필터 초기화").click();
    await page.getByText("오르빗 라이브", { exact: true }).click();
    await page.locator(".showrow").click();
    await page.getByText(/판매 시작/).waitFor();
    assert(await book.isDisabled());
    await page.locator(".return").click();
    await page.getByText("겨울의 피아노", { exact: true }).click();
    await page.locator(".showrow").click();
    await page.getByText("매진된 회차입니다.").waitFor();
    assert(await book.isDisabled());
    const account = page.locator(".nameButton");
    await account.click();
    await page.getByRole("link", { name: "예약 내역" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".accountMenu").waitFor({ state: "hidden" });
    await account.click();
    await page.getByRole("button", { name: "로그아웃", exact: true }).click();
    await page.getByRole("button", { name: "로그인", exact: true }).waitFor();
    assert.equal((await page.request.get(base + "/api/auth/me")).status(), 401);
    await page.getByRole("button", { name: "회원가입", exact: true }).click();
    const username = page.locator("#account-id");
    const check = page.locator(".idrow button");
    const submit = page.locator("dialog .primary");
    await username.fill("Guest");
    await check.click();
    await page.getByText("이미 사용 중인 아이디입니다.").waitFor();
    assert(await submit.isDisabled());
    const unique = "sf_" + width + "_" + Date.now();
    await username.fill(unique);
    await check.click();
    await page.getByText("사용 가능한 아이디입니다.").waitFor();
    await username.fill(unique + "a");
    assert(await submit.isDisabled());
    await fits();
    if (process.env.SIGNUP_E2E === "1") {
      await username.fill(unique);
      await check.click();
      await page.getByText("사용 가능한 아이디입니다.").waitFor();
      await page.locator('[name="name"]').fill("가입테스트");
      await page.locator('[name="password"]').fill("test_password");
      await page.locator('[name="confirm"]').fill("different");
      await submit.click();
      await page.getByText("비밀번호가 일치하지 않습니다.").waitFor();
      await page.locator('[name="confirm"]').fill("test_password");
      await submit.click();
      await page.getByRole("button", { name: "가입테스트님" }).click();
      await page.getByRole("link", { name: "마이페이지" }).click();
      await page
        .getByLabel("이름", { exact: true })
        .filter({ visible: true })
        .fill("수정테스트");
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await page.getByText("이름을 저장했습니다.").waitFor();
      await fits();
      await page.reload();
      await page.getByText("비밀번호 변경", { exact: true }).click();
      await page
        .getByLabel("현재 비밀번호", { exact: true })
        .fill("test_password");
      await page
        .getByLabel("새 비밀번호", { exact: true })
        .fill("changed_password");
      await page
        .getByLabel("새 비밀번호 확인", { exact: true })
        .fill("changed_password");
      await page.getByRole("button", { name: "비밀번호 저장" }).click();
      await page.getByText(/비밀번호를 변경하고/).waitFor();
      await page.getByRole("button", { name: "수정테스트님" }).click();
      await page
        .getByRole("group", { name: "계정 메뉴" })
        .getByText("예약 내역")
        .click();
      await page.getByRole("heading", { name: "예매 내역" }).waitFor();
      await page.getByText("해당하는 예매 내역이 없습니다.").waitFor();
      await fits();
      await account.click();
      await page.getByRole("button", { name: "로그아웃", exact: true }).click();
      await page.getByRole("button", { name: "로그인", exact: true }).click();
      await username.fill(unique.toUpperCase());
      await page.locator('[name="password"]').fill("changed_password");
      await submit.click();
      await page.getByRole("button", { name: "수정테스트님" }).click();
      await page
        .getByRole("button", { name: "로그아웃", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "로그아웃", exact: true }).click();
      await page.getByRole("button", { name: "로그인", exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(
      width,
      "px: catalog, login, inventory, URL recovery, logout passed",
    );
    await page.close();
  }
} finally {
  await browser.close();
}
