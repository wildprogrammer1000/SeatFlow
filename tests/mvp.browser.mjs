import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
export async function recordMvp({
  page,
  web,
  seat,
  button,
  other,
  post,
  endpoint,
  show,
  drop,
}) {
  const caption = async (text, ms = 3000) => {
    await page.evaluate((text) => {
      let bar = document.querySelector("#demoCaption");
      if (!bar) {
        bar = document.createElement("div");
        bar.id = "demoCaption";
        bar.style.cssText =
          "position:fixed;bottom:0;left:0;right:0;background:#102f30;color:white;padding:19px 50px;text-align:center;font:600 21px system-ui;z-index:99999;pointer-events:none";
        document.body.append(bar);
      }
      bar.textContent = text;
    }, text);
    await wait(ms);
  };
  const text = (s) => page.getByText(s, { exact: true });
  const choose = async () => {
    await button("선택 완료").click();
    await page.waitForURL(/booking=/);
    await page.getByRole("timer").waitFor();
  };
  await page.goto(web);
  await page.locator(".cards a").first().waitFor();
  await caption(
    "SeatFlow    /    두 관객의 좌석 선택부터 모바일 티켓 발급까지",
  );
  await page.getByLabel("공연명 또는 장르").fill("재즈");
  await button("검색").click();
  await page.waitForURL(/q=/);
  await caption("01    공연명이나 장르로 공연을 찾습니다.");
  await text("한밤의 재즈 클럽").click();
  await page.locator(".showrow").nth(1).click();
  await page.waitForURL(/showtime=midnight-2/);
  await caption("한밤의 재즈 클럽   ·   2회차를 선택하고 예매하기를 누릅니다.");
  await button("예매하기").click();
  await seat("A2").waitFor();
  await caption("02    관객 1은 좌석별 등급과 가격을 확인합니다.");
  await seat("A2").click();
  await wait(700);
  await seat("C1").click();
  await caption("A2와 C1 두 자리, 총 110,000원입니다.");
  await post(other, endpoint, { seatIds: [show + "-A2"] }).then(
    async ({ hold }) => {
      if (await seat("A2").isEnabled()) await button("선택 완료").click();
      await page.getByText(/A2 좌석은/).waitFor();
      await caption(
        "관객 2가 A2를 먼저 선택했습니다. C1은 선택한 상태로 남습니다.",
        3700,
      );
      await post(other, "/holds/" + hold.id + "/checkout", { method: "CARD" });
    },
  );
  await seat("A3").click();
  await caption("관객 1은 A2 대신 A3를 선택합니다. 다른 자리는 그대로입니다.");
  await choose();
  await caption(
    "03    좌석과 결제 금액을 확인합니다. 실제로 청구되지 않는 모의 결제입니다.",
  );
  await page.getByLabel("모의 결제 결과").selectOption("DECLINE");
  await caption("첫 번째 시도   /   승인 거절을 재현합니다.", 2300);
  await button("110,000원 결제하기").click();
  await text("결제가 승인되지 않았습니다").waitFor();
  await caption(
    "거절된 주문은 티켓을 발급하지 않습니다. 좌석 선택으로 돌아갑니다.",
  );
  await text("좌석 다시 선택").click();
  await seat("A3").click();
  await seat("C1").click();
  await caption(
    "거절된 A3와 C1은 다시 선택할 수 있고, 판매된 A2는 선택할 수 없습니다.",
  );
  await choose();
  await page.getByLabel("간편결제").check();
  await page.getByLabel("모의 결제 결과").selectOption("DELAY");
  await caption(
    "두 번째 시도   /   승인을 10초 지연시키고 결제 응답을 끊습니다.",
  );
  drop();
  await button("110,000원 결제하기").click();
  await text("결제 확인 중").waitFor();
  const id = await page.locator(".reference strong").innerText();
  await caption(
    "04    응답이 끊겨도 주문 번호로 결제 상태를 다시 확인합니다.",
    2400,
  );
  await page.reload();
  await text("결제 결과 재확인 중").waitFor();
  await caption(
    "새로고침 후에도 같은 주문을 조회합니다. 확인 중인 좌석은 재판매하지 않습니다.",
    4500,
  );
  await text("예매가 완료되었습니다").waitFor();
  assert.equal(await page.locator(".reference strong").innerText(), id);
  await caption("05    승인 완료   /   주문 번호가 그대로 예매 번호가 됩니다.");
  await page
    .locator(".pass")
    .last()
    .evaluate((e) => e.scrollIntoView({ behavior: "smooth", block: "center" }));
  await caption(
    "좌석마다 서로 다른 티켓 번호와 입장용 QR 코드가 발급됩니다.",
    4200,
  );
  await text("내 티켓 보기").click();
  await page.locator(".ticketRow").waitFor();
  await caption("내 티켓   /   공연이 끝나지 않은 확정 예매만 확인합니다.");
  await page.locator(".nameButton").click();
  await text("예약 내역").click();
  await page.locator(".ticketRow").nth(1).waitFor();
  await caption(
    "예매 내역   /   승인과 거절 모두 기록됩니다. 관객 2의 예매는 보이지 않습니다.",
    4000,
  );
  await page.getByLabel("결제·공연 상태").selectOption({ label: "예매 완료" });
  await page.waitForURL(/state=/);
  await caption("공연 날짜와 결제 상태로 필요한 기록을 찾습니다.");
  await page.locator(".ticketRow").click();
  await text("예매가 완료되었습니다").waitFor();
  assert.equal(await page.locator(".reference strong").innerText(), id);
  await caption(
    "기록에서 다시 열어도 같은 예매 번호와 티켓을 확인할 수 있습니다.",
  );
  await text("공연 상세 · 회차 변경").click();
  await page.locator(".showrow").first().click();
  await page.waitForURL(/showtime=midnight-1/);
  await caption("06    같은 공연의 1회차로 이동합니다.");
  await button("예매하기").click();
  await seat("A2").waitFor();
  assert(await seat("A2").isEnabled());
  await seat("A2").click();
  await caption(
    "2회차에 판매된 A2, 1회차에서는 선택할 수 있습니다. 회차마다 재고가 독립적입니다.",
    4300,
  );
  await page.locator(".nameButton").click();
  await text("내 티켓").click();
  await page.locator(".ticketRow").waitFor();
  await caption("SeatFlow    /    한 건의 확정 예매, 두 장의 티켓", 3000);
}
