// [HTTP method, route, purpose, input, successful response]
type Endpoint = [string, string, string, string, string];
export const groups: [string, Endpoint[]][] = [
  [
    "공개 · 공연 검색",
    [
      [
        "GET",
        "/performances",
        "공연 목록",
        "쿼리 q? (제목·장르, 최대 80자), date? (YYYY-MM-DD, 한국 시간)",
        "공연 배열. shows에 회차별 startsAt, venue, remaining, total, minPrice, status를 포함한다. 날짜를 생략하면 미래 회차만 조회한다.",
      ],
      [
        "GET",
        "/performances/:id",
        "공연 상세",
        "공개 공연 ID",
        "공연 정보와 시작 순으로 정렬한 shows. 비공개 또는 삭제된 공연은 404.",
      ],
    ],
  ],
  [
    "계정 · 세션",
    [
      [
        "POST",
        "/auth/check-username",
        "아이디 확인",
        "username (영문·숫자·밑줄 3~24자)",
        "username, available",
      ],
      [
        "POST",
        "/auth/signup",
        "관객 가입",
        "username, name (1~30자), password (8~128자)",
        "201 · 사용자 정보와 새 세션 쿠키",
      ],
      [
        "POST",
        "/auth/login",
        "로그인",
        "username, password",
        "id, username, name, role과 새 세션 쿠키",
      ],
      ["GET", "/auth/me", "내 정보", "세션 쿠키", "id, username, name, role"],
      [
        "POST",
        "/auth/profile",
        "이름 변경",
        "본인 id, name (1~30자)",
        "변경된 사용자 정보",
      ],
      [
        "POST",
        "/auth/password",
        "비밀번호 변경",
        "본인 id, current, password (8~128자). 체험 계정 제외.",
        "ok: true 및 새 세션 쿠키",
      ],
      ["POST", "/auth/logout", "로그아웃", "세션 쿠키", "ok: true, 쿠키 만료"],
    ],
  ],
  [
    "관객 · 좌석과 선점",
    [
      [
        "POST",
        "/showtimes/:id/queue",
        "대기열 참여·이탈",
        "회차 ID, action: join 또는 leave. 대기 중 join을 반복해 순번을 유지한다.",
        "admitted, position, remainingMs, limit, waiting, active. 입장 여부는 admitted로 판단한다.",
      ],
      [
        "GET",
        "/showtimes/:id/seats",
        "좌석 현황",
        "회차 ID, 쿼리 booking? (기존 선점 ID)",
        "seats 배열(id, label, grade, row, col, price, status), plan, revision, serverNow, hold, receipt, remainingMs 등",
      ],
      [
        "POST",
        "/showtimes/:id/holds",
        "좌석 선점",
        "회차 ID, seatIds (서로 다른 ShowSeat ID 1~4개), requestId? (UUID)",
        "201 · hold { id, expiresAt, seatIds }, serverNow. 이미 선점된 좌석이 있으면 409 SEAT_CONFLICT.",
      ],
      [
        "POST",
        "/holds/:id/confirm",
        "선점 유효성 확인",
        "본인 선점 ID. 본문 없음.",
        "hold, amount, serverNow. 결제나 발권은 하지 않는다.",
      ],
      [
        "POST",
        "/holds/:id/release",
        "선점 해제",
        "본인 선점 ID. 본문 없음.",
        "released: true, serverNow. 활성 선점이 아니면 410.",
      ],
    ],
  ],
  [
    "관객 · 주문과 티켓",
    [
      [
        "POST",
        "/holds/:id/checkout",
        "결제 요청",
        "선점 ID, method: CARD 또는 EASY, scenario?: APPROVE(기본) · DECLINE · DELAY. Stripe 테스트는 CARD와 APPROVE만 허용한다.",
        "주문 id, holdId, amount, status, items 등. PENDING이면 주문 ID로 결과를 재조회한다.",
      ],
      [
        "GET",
        "/orders/:id",
        "결제 결과",
        "주문 ID",
        "receipt(주문과 좌석별 ticketId, usedAt 등), serverNow",
      ],
      [
        "GET",
        "/orders",
        "예매 내역",
        "본문 없음",
        "본인 주문 배열. booking은 선점 ID이며 labels, count, used, ended 등을 포함한다.",
      ],
      [
        "GET",
        "/tickets",
        "내 티켓",
        "본문 없음",
        "공연이 끝나지 않은 확정 주문 배열. 개별 티켓 번호는 주문 상세에서 조회한다.",
      ],
      [
        "POST",
        "/orders/:id/cancel",
        "전체 취소",
        "공연 시작 전, 사용한 티켓이 없는 본인 주문 ID",
        "status, refundFailed. REFUND_PENDING은 환불이 아직 확정되지 않은 상태다.",
      ],
    ],
  ],
  [
    "기획자 · 공연 관리",
    [
      [
        "GET",
        "/admin/performances",
        "담당 공연",
        "본문 없음",
        "삭제되지 않은 담당 공연의 id, title 배열",
      ],
      [
        "GET",
        "/admin/studio",
        "기획자 센터",
        "본문 없음",
        "공연장·좌석도, 담당 공연과 회차별 운영 정보",
      ],
      [
        "POST",
        "/admin/studio",
        "공연·좌석도 변경",
        'action에 따라 save(공연 정보), layout(좌석도), schedule(회차), visibility(공개), pause(판매 중단), delete(삭제), assign(담당자), queue(정원)를 사용한다. 예: { "action": "queue", "id": "p1", "showId": "s1", "limit": 30 }',
        "변경 대상 id와 작업별 결과. 대기열 정원은 정수 0~500.",
      ],
      [
        "GET",
        "/admin/showtimes/:id/queue",
        "대기열 현황",
        "담당 회차 ID",
        "active, waiting, limit",
      ],
    ],
  ],
  [
    "현장 직원 · 입장",
    [
      [
        "GET",
        "/staff/showtimes",
        "배정 회차",
        "본문 없음",
        "회차 id, startsAt, performance, layout을 담은 배열",
      ],
      [
        "POST",
        "/staff/showtimes/:id/admit",
        "티켓 검표",
        "배정 회차 ID, ticketId (UUID)",
        "label, usedAt. 미배정이면 403, 이미 사용했거나 유효하지 않은 티켓이면 409.",
      ],
    ],
  ],
  [
    "결제사 · 상태 점검 · 독립 데모",
    [
      [
        "POST",
        "/payments/stripe",
        "Stripe 알림",
        "Stripe 원본 요청 본문과 stripe-signature 헤더",
        "received: true",
      ],
      ["GET", "/health", "연결 점검", "본문 없음", "database: ok, redis: PONG"],
      [
        "GET",
        "/seats",
        "데모 좌석",
        "본문 없음",
        "id, held 배열. 실제 회차 재고와 무관하다.",
      ],
      [
        "POST",
        "/seats/:id/hold",
        "데모 선점",
        "데모 좌석 ID",
        "201 · id. 60초 동안 선점하며 충돌하면 409.",
      ],
    ],
  ],
];

export const decisions = [
  [
    "회차 단위로 재고 변경을 직렬화한다",
    "두 관객이 동시에 A1을 선택하거나, 한 사람이 여러 좌석을 선택할 때 일부만 선점되는 상황을 막아야 한다.",
    "PostgreSQL에서 Showtime 한 행을 FOR UPDATE로 잠근 뒤 DB 시각을 읽는다. 만료 건을 정리하고 선택한 좌석 전체를 한 트랜잭션에서 변경한다.",
    "다른 회차는 독립적으로 처리된다. 같은 회차라면 좌석이 달라도 잠금을 기다리므로 인기 회차에서는 잠금 시간이 처리량을 좌우한다.",
  ],
  [
    "대기 순번과 판매 재고를 분리한다",
    "입장 순서를 자주 확인하는 요청이 좌석 선점과 같은 DB 잠금을 두고 경쟁할 필요는 없다.",
    "Redis 정렬 집합과 Lua 스크립트로 대기자 만료, 선착순 승급, 입장권 확인을 한 번에 처리한다. 정원이 0이면 대기열을 건너뛴다.",
    "대기자는 90초 안에 참여 요청을 갱신해야 한다. 입장 후 5분은 조회해도 연장되지 않는다. 대기열을 사용하는 회차에서 Redis 장애가 나면 새 입장 확인은 503으로 실패한다.",
  ],
  [
    "결제 요청을 먼저 저장하고 결과를 따로 확정한다",
    "응답이 늦거나 서버가 재시작해도 같은 선점으로 주문이 두 번 생성되거나 결제 중인 좌석이 풀려서는 안 된다.",
    "선점을 CONVERTED로 바꾸고 PENDING 주문을 저장한 후 결제사를 호출한다. holdId와 requestKey에 각각 유일 제약을 두고 재요청에는 기존 주문을 사용한다.",
    "결과가 불명확한 동안에는 재고가 HELD로 남는다. 서버는 미결 주문을 다시 확인하며, 화면은 시간 초과만으로 실패를 표시하지 않는다.",
  ],
  [
    "좌석 변경분에 회차별 버전을 붙인다",
    "전체 좌석도를 매번 내려받는 비용을 줄이면서도 재접속 중 놓친 변경을 복구해야 한다.",
    "재고 변경과 함께 revision을 올리고 커밋 후 Socket.IO로 변경 좌석을 전송한다. 클라이언트는 다음 번호만 적용하고 오래된 이벤트를 버린다.",
    "버전이 건너뛰면 전체 현황을 다시 읽는다. 실시간 연결이 불안정하면 3초마다 조회하므로 장애 중 HTTP 요청량이 늘어난다.",
  ],
  [
    "검표와 취소를 같은 회차 잠금으로 보호한다",
    "검표와 환불이 동시에 성공하면 이미 입장한 좌석이 다시 판매될 수 있다.",
    "검표 시 담당 회차, 주문 승인, 좌석 판매 상태와 티켓 사용 여부를 확인하고 usedAt과 usedBy를 기록한다. 취소는 사용한 티켓이 없는 주문 전체에만 허용한다.",
    "중복 검표는 409로 거절된다. 여러 장 중 한 장이라도 사용했다면 나머지 티켓만 따로 취소할 수 없다.",
  ],
];

export const models = [
  [
    "계정과 권한",
    [
      [
        "User",
        "id · username · name · role",
        "username은 유일하다. 관객은 선점, 기획자는 공연, 직원은 배정된 회차와 연결된다.",
      ],
      [
        "Session",
        "digest · userId · expiresAt · displayName?",
        "사용자 한 명이 여러 세션을 갖는다. digest가 기본키이며 사용자 삭제 시 함께 삭제된다.",
      ],
    ],
  ],
  [
    "공연과 좌석",
    [
      [
        "Venue",
        "id · ownerId? · name",
        "공연장 하나에 여러 좌석도 버전을 둔다.",
      ],
      [
        "LayoutVersion",
        "id · venueId · version · plan? · publishedAt?",
        "공연장 안에서 버전 번호는 유일하다. plan은 도면 JSON이다.",
      ],
      [
        "Seat",
        "id · layoutId · label · grade · row · col",
        "좌석도 안에서 이름과 행·열 조합은 각각 유일하다. 실제 테이블명은 LayoutSeat다.",
      ],
      [
        "Performance",
        "id · organizerId · title · minutes · visible · deleted",
        "한 기획자가 여러 공연을 관리한다. 공개 여부와 삭제 여부를 분리한다.",
      ],
      [
        "Showtime",
        "id · performanceId · layoutId · startsAt · opensAt · closesAt? · queueLimit · queueEpoch · revision",
        "공연과 좌석도 버전을 연결한다. 직원과는 다대다 관계다.",
      ],
      [
        "ShowSeat",
        "id · showtimeId · seatId · layoutId · price · status",
        "회차와 좌석 조합당 한 행이다. 두 복합 외래키가 회차와 좌석의 layoutId 일치를 보장한다.",
      ],
    ],
  ],
  [
    "선점과 주문",
    [
      [
        "Hold",
        "id · userId · showtimeId · expiresAt · status",
        "회차별 관객의 선점 묶음. status와 expiresAt에 복합 인덱스를 둔다.",
      ],
      [
        "HoldItem",
        "holdId · showSeatId",
        "두 외래키가 복합 기본키다. 한 선점에 포함된 회차 좌석을 기록한다.",
      ],
      [
        "Order",
        "id · holdId · requestKey · provider · amount · status · paymentId? · refundId?",
        "선점 하나에 주문은 최대 하나다. holdId, requestKey, paymentId, refundId는 각각 유일하다.",
      ],
      [
        "OrderItem",
        "orderId · showSeatId · price · ticketId? · usedAt? · usedBy? · voidedAt?",
        "주문과 회차 좌석이 복합 기본키다. 구매 당시 가격을 보존하며 승인 시 좌석마다 고유한 ticketId를 부여한다.",
      ],
      [
        "DemoSeat",
        "id · heldUntil?",
        "독립 데모 전용이다. 실제 테이블명은 Seat이며 예매 재고와 연결되지 않는다.",
      ],
    ],
  ],
] as const;
