# Phase 2 · 인증과 회차별 재고

[기획서](01-phase-plan.md) · [실행 가이드](../README.md) · [Prisma 모델](../apps/api/prisma/schema.prisma) · [API](../apps/api/src/catalog.ts) · [공연 탐색](../apps/web/src/app/page.tsx)

## 재현

1. 공연 찾기에서 ‘재즈’를 검색하고 한밤의 재즈 클럽을 연다. 날짜까지 지정한 경우 해당 날짜의 첫 회차가 선택된다.
2. 1회차를 선택하고 ‘예매하기’를 누른 뒤 체험용 관객으로 로그인한다. 40석 중 36석이 남고 A1은 판매 완료(55,000원)다.
3. 공연 상세로 돌아가 2회차에서 ‘예매하기’를 누른다. 2회차는 40석 모두 판매 중이며 A1은 60,000원이다. 새로고침하면 같은 회차가, 브라우저 뒤로 가기에서는 선택한 회차의 공연 상세가 보인다. 공연 목록으로 가면 검색 조건이 복원된다.
4. ‘오르빗 라이브’에서 판매 전 안내를, ‘겨울의 피아노’에서 매진 안내를 확인한다. 최초 시드 시점 기준으로 각각 5일 뒤 판매 시작, 전석 판매 완료다.

샘플 날짜는 최초 생성일(한국 시간)에서 10~18일 뒤다. 다시 시드해도 기존 일정·가격·재고·사용자 비밀번호를 덮어쓰지 않는다. 날짜가 지난 회차는 종료로 처리한다. 테스트 스키마는 매번 새 일정으로 초기화한다. 기존 60초 데모의 물리 테이블 Seat는 DemoSeat로 매핑되며 아래 재고와 연결하지 않는다.

## ERD

```mermaid
erDiagram
  User ||--o{ Session : authenticates
  User ||--o{ Performance : organizes
  User }o--o{ Showtime : assigned
  Venue ||--o{ LayoutVersion : versions
  LayoutVersion ||--o{ Seat : contains
  LayoutVersion ||--o{ Showtime : published_layout
  Performance ||--o{ Showtime : schedules
  Showtime ||--o{ ShowSeat : inventory
  Seat ||--o{ ShowSeat : source
  User ||--o{ Hold : owns
  Showtime ||--o{ Hold : scopes
  Hold ||--|{ HoldItem : includes
  ShowSeat ||--o{ HoldItem : history
  Hold ||--o| Order : converts
  Order ||--|{ OrderItem : includes
  ShowSeat ||--o{ OrderItem : history
```

원본 Seat(물리명 LayoutSeat)는 표시 번호·등급·행·열을 보관한다. ShowSeat는 회차 가격과 판매 상태를 가진다. 두 복합 외래 키가 같은 layoutId를 사용해 다른 배치의 좌석 혼입을 막는다. 게시 후 좌석 변경·버전 변경, 미게시 배치의 회차 생성, 회차 배치 교체, 가격 변경과 재고 삭제는 DB 트리거가 거부한다. 수정하려면 새 게시본과 회차를 만든다.

Hold와 Order는 후속 단계의 관계만 정의했다. 주문 소유자는 Hold로 추적한다. 선점·주문 항목은 과거 이력을 위해 좌석별로 여러 건 가능하다. 한 묶음 안에서의 중복은 복합 기본 키로 막는다. 유효 선점의 배타적 갱신과 항목의 회차 일치 검증은 P3, 결제 금액 검증과 티켓 발급은 P4 범위다. 시드의 판매 완료 표시는 주문·티켓 발급 기록이 아니다.

## 인덱스 근거

| 키 | 목적 |
|---|---|
| User.username 고유 / Session.digest 기본 키 / expiresAt | 로그인 식별, 쿠키 해시 조회, 만료 세션 정리 |
| Venue별 version, layoutId별 label 및 (row,col) 고유 | 버전·좌석 번호·물리 위치 중복 차단 |
| Showtime.startsAt / (performanceId, startsAt) | 날짜 범위 검색과 공연 상세의 시간순 조회 |
| Performance.organizerId | 기획자가 소유한 공연만 조회 |
| ShowSeat(showtimeId, seatId) 고유 / (showtimeId, status) | 회차 내 중복 방지, 회차별 상태 필터 지원 |
| Hold(userId, showtimeId, status) / (status, expiresAt) | 본인 활성 선점 복구, 만료 대상 탐색용 |
| Order.holdId 및 requestKey 각각 고유 | 같은 선점의 주문 중복과 키 재사용 방지 |

현재 4개 공연은 제목·장르 부분 문자열 검색을 사용한다. 일반 B-tree로 중간 문자열이 빨라진다고 가정하지 않는다. 목록은 회차별 요약에 필요한 가격·상태를 읽어 집계한다. 대형 공연장 전환 전 DB 집계 비용을 측정한다.

## 역할과 세션

| API | 비로그인 | 관객 | 기획자 | 입장 담당자 |
|---|---|---|---|---|
| 공연 목록·상세 | 허용 | 허용 | 허용 | 허용 |
| 회차별 좌석 | 401 | 허용 | 403 | 403 |
| GET /admin/performances | 401 | 403 | 본인 공연 | 403 |
| GET /staff/showtimes | 401 | 403 | 403 | 배정 회차 |

로컬 아이디는 guest, guest2(관객), host(기획자), staff(입장 담당자)이다. 공통 체험 비밀번호는 seatflow-demo다. 실제 역할은 요청 본문이 아니라 DB에서 읽는다. P1 역할 탭은 시뮬레이션이며 이 권한을 부여하지 않는다.

- POST /auth/check-username: JSON username. 영문·숫자·밑줄 3~24자, 소문자로 정규화한다. 200은 username과 available, 형식 오류는 400이다. 중복 확인은 계정을 예약하지 않는다.
- POST /auth/signup: JSON username, name(1~30자), password(8~128자). 관객 계정과 세션을 한 트랜잭션에서 생성한다. 201은 로그인과 같은 프로필과 쿠키, 중복은 409다.
- POST /auth/login: JSON username, password. 성공 200은 id, name, username, role 및 8시간 HttpOnly·SameSite=Lax 쿠키. 잘못된 형식 400, 인증 실패 401. 비밀번호는 개별 salt와 scrypt, 32바이트 무작위 세션 토큰은 SHA-256 해시만 저장한다.
- GET /auth/me: 같은 프로필 또는 401. POST /auth/logout: 세션 폐기·쿠키 삭제, 200. HTTPS에서는 COOKIE_SECURE=true 사용.
- 웹은 같은 출처의 /api 접두어로 API에 프록시한다. 아래 경로는 API 서버 기준이다.

## 목록·상세 API

| GET | 조건 및 결과 |
|---|---|
| /performances?q=재즈&date=2026-12-26 | q 선택, 제목 또는 장르 부분 일치(최대 80자). date 선택, YYYY-MM-DD 한국 시간 자정 이상 다음 자정 미만. 없으면 미래 회차만 조회. 해당 회차만 포함한 공연 배열을 첫 회차순으로 반환. 빈 결과는 200과 빈 배열, 형식 오류는 400. |
| /performances/midnight | 해당 공연과 전체 회차를 시작순으로 반환. 없는 공연 404. |
| /showtimes/midnight-1/seats | 관객 인증 필요. 회차 요약과 performanceId, 행·열순 seats 배열(id, label, grade, row, col, price, status). 없는 회차 404. 좌석 상태는 AVAILABLE, HELD, SOLD. |

공연 객체는 id, title, genre, description, minutes, shows를 포함한다. 회차 요약 예시(시드 날짜에 따라 달라짐):

```json
{"id":"midnight-1","venue":"서울 루프홀","startsAt":"2026-12-26T10:00:00.000Z","opensAt":"2026-12-08T15:00:00.000Z","remaining":36,"total":40,"minPrice":45000,"status":"OPEN"}
```

시각은 UTC ISO 8601, 화면 표시는 한국 시간, 가격은 원 단위다. 서버 시각 기준 시작 이후 CLOSED, 오픈 전 UPCOMING, 그 외 판매 가능 좌석이 있으면 OPEN, 없으면 SOLD_OUT이다. minPrice는 좌석 전체 중 최저가다. 웹 쿼리 q, date, performance, showtime은 탐색 상태만 보존하며 세션이나 권한은 담지 않는다.

[API 검증](../tests/catalog.test.ts) · [DB 제약 검증](../apps/api/tests/inventory.test.ts) · [브라우저 회귀](../tests/catalog.browser.mjs)
