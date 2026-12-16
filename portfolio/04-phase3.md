# Phase 3 · 좌석 선택과 선점 소유권

[기획서](01-phase-plan.md) · [화면 녹화](phase3-holds.mp4) · [좌석 선택 화면](../apps/web/src/app/SeatPicker.tsx) · [선점 로직](../apps/api/src/holds.ts) · [DB 제약](../apps/api/prisma/migrations/0005_holds/migration.sql)

## 두 관객으로 확인하기

1. 일반 창과 시크릿 창에서 [한밤의 재즈 클럽 2회차](http://127.0.0.1:3200/?performance=midnight&showtime=midnight-2)를 연다. 각 창에서 **예매하기**를 누르고 각각 guest, guest2로 로그인한다. 별도 좌석 선택 화면이 열린다. 체험 비밀번호는 seatflow-demo다. 1회차의 A1은 기획서 P2 시연용으로 이미 판매되어 있다.
2. 한쪽은 A1+A2, 다른 쪽은 A2+A3을 선택한다. **선택 완료**를 누르기 전에는 브라우저에서만 선택된다. 먼저 성공한 쪽은 예매 및 결제로 이동한다. 다른 쪽은 A2만 제외되고 나머지 좌석은 선택한 상태로 남는다.
3. 남은 좌석에 C1을 더하면 R석 60,000원 + S석 50,000원 = 110,000원이다. **선택 완료** 후 결제 남은 시간을 확인한다. 새로고침해도 시간이 늘어나지 않는다.
4. ‘좌석 변경’을 누르거나 기한이 지나면 좌석 선택 화면으로 돌아간다. 영상은 테스트 DB에서 기한을 10초로 단축했다.
5. 모의 결제 수단을 고르고 금액이 표시된 결제 버튼을 누르면 예매 번호와 좌석별 티켓이 발급된다. **내 티켓**에서 본인 내역을 다시 열 수 있다. 실결제는 없으며 지연·거절·대사 시나리오는 별도 P4 범위다.

## 선점 시퀀스

```mermaid
sequenceDiagram
  participant A as 관객 A
  participant B as 관객 B
  participant API as NestJS
  participant DB as PostgreSQL
  A->>API: A1, A2 요청
  B->>API: A2, A3 요청
  API->>DB: A 트랜잭션에서 회차 행 잠금
  API->>DB: DB 시각 확인, 만료 정리, 기존 선점 검사
  API->>DB: A1, A2 조건부 변경 + Hold, HoldItem 생성
  DB-->>API: 커밋 및 잠금 해제
  API-->>A: 201 내 선점, 만료 시각, 서버 시각
  API->>DB: B 잠금 획득 후 새 DB 시각으로 검사
  API->>DB: A2 변경 0건, A3 변경 1건
  DB-->>API: B 전체 롤백
  API-->>B: 409 충돌 A2만 반환
  B->>API: A3과 대체 좌석 재요청
  A->>API: 새로고침 또는 백그라운드 복귀
  API-->>A: 현재 좌석과 본인 활성 선점만 반환
```

어느 관객이 먼저 잠금을 획득할지는 보장하지 않는다. 같은 회차에서는 좌석 조회와 변경을 회차 행 잠금으로 직렬화한다. 다른 회차의 잠금은 독립적이다. 이 방식은 40석 데모에서 만료 정리와 동시 변경의 순서를 단순화하지만 같은 회차의 요청량이 커지면 병목이 될 수 있다. P8 성능 목표를 검증한 것은 아니다.

- 좌석 ID를 정렬한 후 같은 회차의 AVAILABLE 행만 HELD로 갱신한다. 한 자리라도 변경할 수 없으면 예외로 전체 트랜잭션을 취소한다. HoldItem은 유효한 회차 재고에 대해서만 만든다.
- 계정·회차당 ACTIVE 묶음은 부분 고유 인덱스로 한 개만 허용한다. 같은 좌석을 반복 요청하면 남은 시간을 늘리지 않고 기존 묶음을 반환한다. 다른 묶음은 해제 후 요청한다. 원래 요청 키를 해제·만료 후 다시 보내도 새 묶음을 만들지 않는다.
- 기한은 DB 시각 기준 300초와 공연 시작 중 더 이른 시점이다. 만료 시각과 같아도 무효다. 목록·상세·좌석 조회와 선점 처리 시 만료를 정리한다. 요청이 없는 동안에는 별도 작업이 DB 상태를 바꾸지 않는다.
- 화면은 서버가 보낸 만료 시각과 현재 시각의 차이를 사용한다. 네트워크 왕복 중간점과 브라우저의 단조 시계를 기준으로 보정한다. 3초 폴링, 기한 도달, 브라우저 복귀 시 다시 조회한다. 탭 저장소의 만료 기록은 안내 문구에만 쓰며 권한 근거로 사용하지 않는다.

## API · 관객 세션 필요

| 경로 | 처리 |
|---|---|
| GET /showtimes/:id/seats | 좌석 현황, serverNow, 본인 hold 또는 null. 다른 사람의 선점 ID·신원은 노출하지 않는다. |
| POST /showtimes/:id/holds | 본문 예: `{"seatIds":["midnight-2-A1","midnight-2-A2"],"requestId":"a0c25516-f5dd-4b4d-a259-bec03f51c187"}`. 좌석 1~4개, requestId는 선택 UUID. 201은 hold(id, seatIds, expiresAt)와 serverNow. |
| POST /holds/:id/release | 소유자만 활성 묶음 전부 해제. 성공 200. |
| POST /holds/:id/confirm | 주문 확인용 재검증. 200은 hold, serverNow, 서버 계산 amount. 화면에서는 별도 확인 단계를 거치지 않는다. |
| POST /holds/:id/checkout | method는 CARD 또는 EASY. 서버가 소유자·기한·금액을 재검증한다. 주문 생성, 좌석 판매, 좌석별 티켓 번호 발급을 한 트랜잭션에서 처리하고 동일 요청에는 같은 결과를 반환한다. |
| GET /tickets | 로그인한 관객의 결제 완료 목록. 좌석 조회에 booking을 포함하면 해당 관객과 회차의 완료 내역만 receipt로 반환한다. |

400 잘못된 좌석·회차 조합 / 401 로그인 필요 / 403 역할·소유권 불일치 / 404 회차·선점 없음 / 409 판매 불가·기존 묶음·좌석 충돌(마지막의 경우 SEAT_CONFLICT와 conflicts 배열) / 410 만료·해제.

## 검증

- [통합 테스트](../tests/holds.test.ts): 인프라 실행 후 `pnpm test`. 선점 2초. 두 관객의 경합, 부분 롤백, 다른 사람의 해제·확인, 중복 요청, 입력과 판매 상태, 만료 후 확인과 재선점을 검증한다.
- [브라우저 테스트](../tests/holds.browser.mjs): 웹 서버를 실행하고 `pnpm test:holds`. 1180px와 375px에서 격리 API에 연결한다. 설치된 Chrome으로 녹화하려면 `BROWSER_CHANNEL=chrome HOLD_VIDEO=/tmp/seatflow-video pnpm test:holds`를 사용한다.
- 두 명령은 같은 TEST-01 스키마를 초기화하므로 순서대로 실행한다. 단축 시간은 테스트 모드이면서 해당 스키마일 때만 적용된다. [P0 데모](http://127.0.0.1:3200/demo)는 별도 테이블과 기존 60초 정책을 유지한다.
