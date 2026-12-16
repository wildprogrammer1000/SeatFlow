// P1 화면 계약. 시각은 서버 판정을 설명하기 위한 고정 예시이며 실제 재고를 변경하지 않는다.
export type Step = {
  screen: string;
  message: string;
  action: string;
  candidate?: string;
  other?: string;
  held?: string;
  sold?: string;
  deadline?: string;
  order?: "확인 중" | "승인" | "환불 확인 중" | "취소" | "실패";
  ticket?: "유효" | "정지" | "무효";
  code?: string;
};
const list: Step = {
  screen: "공연 목록",
  message:
    "서울의 밤을 재즈로 만나는 한 시간. 공연을 선택해 예매 가능한 회차를 확인하세요.",
  action: "공연 상세 보기",
};
const show: Step = {
  screen: "상세 · 회차",
  message: "12월 26일 토요일 19:00 · 1회차 판매 중. 전석 55,000원입니다.",
  action: "1회차 좌석 보기",
};
const pick: Step = {
  screen: "좌석 선택",
  candidate: "A1 A2",
  message: "A1과 A2를 골랐습니다. 아직 확보한 좌석은 없습니다.",
  action: "2석 선점 요청",
};
const hold: Step = {
  screen: "주문 확인",
  held: "A1 A2",
  deadline: "05:00",
  message: "두 좌석을 확보했습니다. 선점이 끝나기 전에 결제를 시작하세요.",
  action: "110,000원 모의 결제",
};
const pending: Step = {
  screen: "결제 확인 중",
  held: "A1 A2",
  order: "확인 중",
  message:
    "주문 SF-001의 승인 결과를 기다립니다. 좌석은 보호 중입니다. 이 화면을 닫아도 내 티켓에서 확인할 수 있습니다.",
  action: "승인 결과 확인",
};
const paid: Step = {
  screen: "결제 결과",
  sold: "A1 A2",
  order: "승인",
  ticket: "유효",
  message: "예매가 완료되었습니다. 주문 SF-001에 티켓 2장이 발급되었습니다.",
  action: "내 티켓 보기",
};
const ticket: Step = {
  ...paid,
  screen: "내 티켓",
  message: "예매 번호 SF-001 · A1, A2 각 1장. 입장할 때 티켓을 제시하세요.",
  action: "처음부터 다시 보기",
};
const expired: Step = {
  screen: "선점 만료",
  code: "410 HOLD_EXPIRED",
  message:
    "서버에서 선점 만료를 확인했습니다. 주문은 생성되지 않았습니다. 같은 회차에서 다시 선택하세요.",
  action: "좌석 다시 고르기",
};
const retry: Step = {
  screen: "좌석 선택",
  message:
    "같은 회차의 최신 좌석도입니다. 새로 선택하면 선점을 다시 요청할 수 있습니다.",
  action: "처음부터 다시 보기",
};
export const journeys: { name: string; steps: Step[] }[] = [
  { name: "정상 예매", steps: [list, show, pick, hold, pending, paid, ticket] },
  {
    name: "일부 좌석 충돌",
    steps: [
      pick,
      {
        screen: "좌석 선택",
        candidate: "A1",
        other: "A2",
        code: "409 SEAT_CONFLICT",
        message:
          "다른 관객이 A2를 먼저 확보했습니다. A1도 선점되지 않았습니다. A1은 후보로 두고 A3으로 바꿔보세요.",
        action: "A3으로 대체",
      },
      {
        ...pick,
        candidate: "A1 A3",
        other: "A2",
        message:
          "A1과 A3을 함께 요청합니다. 한 자리라도 실패하면 두 자리 모두 확보되지 않습니다.",
      },
      ...[hold, pending, paid, ticket].map((s) => ({
        ...s,
        other: "A2",
        held: s.held && "A1 A3",
        sold: s.sold && "A1 A3",
        message: s.message.replace("A2", "A3"),
      })),
    ],
  },
  {
    name: "만료 직전 결제",
    steps: [
      {
        ...hold,
        deadline: "00:01",
        message:
          "화면에는 1초가 남았습니다. 서버에서 만료 전에 접수한 경우를 확인하세요.",
      },
      {
        ...pending,
        message:
          "만료 0.2초 전 서버 접수 성공. 기존 선점 시간이 지나도 승인 확인까지 좌석을 보호합니다.",
      },
      paid,
      ticket,
    ],
  },
  {
    name: "응답 유실",
    steps: [
      hold,
      {
        ...pending,
        screen: "결제 확인 중",
        code: "TIMEOUT",
        message:
          "결제 응답을 받지 못했습니다. 다시 결제하지 말고 내 티켓에서 기존 주문의 상태를 확인하세요.",
        action: "SF-001 다시 조회",
      },
      {
        ...pending,
        code: "202 RECONCILING",
        message:
          "확인 기한이 지나도 결과가 불명확해 좌석을 보호합니다. 같은 주문 번호로 다시 조회하세요.",
        action: "같은 주문 다시 조회",
      },
      paid,
      ticket,
    ],
  },
  {
    name: "취소 후 재판매",
    steps: [
      { ...ticket, action: "예매 취소 요청" },
      {
        screen: "취소 처리 중",
        sold: "A1 A2",
        order: "환불 확인 중",
        ticket: "정지",
        message:
          "환불 확인 전까지 입장과 재판매가 중지됩니다. 내 티켓에서 결과를 확인하세요.",
        action: "환불 결과 확인",
      },
      {
        screen: "취소 완료",
        order: "취소",
        ticket: "무효",
        message:
          "환불이 확인되어 기존 티켓이 무효화됐습니다. 두 좌석 모두 다시 판매 가능합니다.",
        action: "같은 회차 좌석 보기",
      },
      retry,
    ],
  },
  {
    name: "선점 만료",
    steps: [
      {
        ...hold,
        deadline: "00:01",
        message: "남은 시간 1초. 이번에는 요청이 서버 만료 시각에 도착합니다.",
      },
      expired,
      retry,
    ],
  },
  {
    name: "승인 실패",
    steps: [
      hold,
      pending,
      {
        screen: "결제 실패",
        code: "422 PAYMENT_DECLINED",
        order: "실패",
        message:
          "승인이 거절되어 좌석을 해제했습니다. 같은 회차에서 좌석을 다시 선택하세요.",
        action: "좌석 선택으로 돌아가기",
      },
      retry,
    ],
  },
  {
    name: "입장 대기",
    steps: [
      show,
      {
        screen: "예매 대기",
        message:
          "현재 12번째입니다. 새로고침해도 순번이 유지됩니다. 차례가 오면 선택한 회차로 이동합니다.",
        action: "차례가 오면 입장",
      },
      pick,
      hold,
      pending,
      paid,
      ticket,
    ],
  },
];

export function seatState(s: Step, id: string) {
  for (const key of ["sold", "held", "other", "candidate"] as const)
    if (s[key]?.split(" ").includes(id)) return key;
  return "available";
}
export const operations = {
  기획자: [
    [
      "공연장 편집",
      "좌석 번호와 등급을 지정합니다. 초안은 관객에게 보이지 않습니다.",
    ],
    [
      "좌석도 게시",
      "중복 번호·겹침·가격 누락을 검사하고 게시 버전을 고정합니다.",
    ],
    [
      "공연 · 회차 생성",
      "게시한 좌석도에 회차별 가격과 판매 일정을 지정합니다.",
    ],
    [
      "판매 현황",
      "회차별 판매·취소·입장 수와 미확정 주문을 확인합니다. 입장 처리는 할 수 없습니다.",
    ],
  ],
  "입장 담당자": [
    [
      "입장 확인",
      "배정된 회차에서 티켓을 확인합니다. 좌석도 편집과 매출 조회는 할 수 없습니다.",
    ],
    [
      "입장 처리",
      "유효한 미사용 티켓만 사용 처리합니다. 취소·정지·이미 사용한 티켓은 거절하고 스캔 화면으로 돌아갑니다.",
    ],
  ],
};
