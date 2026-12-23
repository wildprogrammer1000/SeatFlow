# <img src="apps/web/src/app/icon.png" width="36" alt=""> SeatFlow

공연 검색부터 실시간 좌석 예매, 모바일 티켓 발급, 현장 QR 검표까지 지원하는 **공연 예매 플랫폼**입니다. 개인 풀스택 프로젝트로 개발했습니다.

[서비스](https://seatflow.seungjuh.com) · **[체험 계정으로 예매하기](https://seatflow.seungjuh.com/?performance=midnight)** · [90초 예매 시연](portfolio/phase4-mvp.mp4) · [설계 문서](https://seatflow.seungjuh.com/docs)

![Next.js 16](https://img.shields.io/badge/Next.js-16-171717?logo=nextdotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![NestJS 11](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-171717?logo=socketdotio)

![관객 A가 B3·B4를 선택하고 선택 완료를 누르면 관객 B의 화면에서 두 좌석이 선점 상태로 바뀌고, 결제 후 판매 완료로 바뀝니다.](portfolio/screens/live.gif)

**직접 확인하기** · 서로 다른 브라우저 프로필에서 같은 회차를 선택하고 **예매하기 → 체험 계정 로그인**으로 입장하세요. 한쪽에서 좌석을 누를 때는 다른 쪽에서도 선택할 수 있지만, **선택 완료**를 누르면 해당 좌석이 잠깁니다. 모의 결제로 실제 요금은 청구되지 않습니다.

[주요 화면](#주요-화면) · [기술 스택](#기술-스택) · [핵심 기능](#핵심-기능) · [화면 흐름](#화면-흐름) · [아키텍처](#아키텍처) · [ERD](#데이터베이스-구조) · [설계 결정](#설계-결정) · [성능 측정](#성능-측정) · [로컬 실행](#로컬-실행)

## 주요 화면

| 공연 찾기 · 장르와 날짜 검색 | 공연 상세 · 회차별 잔여 좌석 |
| :---: | :---: |
| ![공연 목록](portfolio/screens/catalog.jpg) | ![회차 선택](portfolio/screens/show.jpg) |
| **실시간 좌석 선택** | **주문 및 모의 결제** |
| ![좌석별 등급과 선택 금액](portfolio/screens/seats.jpg) | ![선점 시간과 결제 수단](portfolio/screens/checkout.jpg) |
| **기획자 센터 · 공연과 회차 관리** | **좌석 편집기 · 구역과 통로 배치** |
| ![공연 관리](portfolio/screens/studio.jpg) | ![통로를 두고 40석을 배치한 편집기](portfolio/screens/editor.jpg) |

[예매 대기열 화면](portfolio/screens/queue.jpg) · [모바일 QR 티켓](portfolio/screens/ticket.png) · [입장 처리 영상](portfolio/phase7-entry.mp4)

## 기술 스택

| 영역 | 기술 | 역할 |
| --- | --- | --- |
| 웹 | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4 | 공연 목록·상세 서버 렌더링, 반응형 예매 화면과 좌석 편집기 |
| API | NestJS 11, Prisma 6 | 세션·역할 검사, 선점과 주문 트랜잭션, 스키마 마이그레이션 |
| 데이터 | PostgreSQL 16, Redis 7 · Lua | PostgreSQL은 판매 여부를 결정하고 Redis는 입장 순번과 기한을 관리 |
| 실시간 통신 | Socket.IO | 회차별 좌석 변경 전송, 연결 장애 시 HTTP 조회로 전환 |
| 결제 | 모의 결제, Stripe 테스트 모드 | 승인·거절·지연과 환불 시나리오 검증 |
| 운영 | AWS Lightsail, Nginx, Docker Compose | HTTPS와 요청 제한, 단일 서버 배포 |
| 개발·검증 | pnpm Workspace, Vitest 4, Playwright, GitHub Actions | 모노레포 관리, API 통합 시험, 브라우저 검증, CI/CD |

## 핵심 기능

| 사용자 | 할 수 있는 일 | 시연 |
| --- | --- | --- |
| 관객 | 공연 검색, 회차 선택, 대기 순번 확인, 1~4석 선점, 테스트 결제, 티켓 조회와 취소 | [대기열부터 예매까지](portfolio/phase8-queue.mp4) |
| 공연 기획자 | 좌석도 편집·게시, 회차별 가격과 입장 정원 설정, 담당자 배정, 판매·환불·입장 집계 | [좌석도 편집](portfolio/phase5-editor.mp4) |
| 입장 담당자 | 담당 회차 선택, QR 스캔 또는 티켓 번호 조회, 사용 처리와 중복 입장 차단 | [모바일 입장](portfolio/phase7-entry.mp4) |

## 화면 흐름

**관객** · 로그인 후 회차별 정원에 따라 입장합니다. 선점에 성공하면 최대 **5분** 안에 결제를 진행할 수 있습니다.

```mermaid
flowchart LR
    A[회차 선택] --> B{입장 가능?}
    B -->|정원 초과| C[순번 표시]
    C -->|자동 입장| D[좌석 선택]
    B -->|바로 입장| D
    D -->|선점 성공| E[주문 · 결제]
    E -->|만료 · 재선택| D
    E -->|승인| F[내 티켓]
    F -->|현장 QR 확인| G[입장 완료]
    F -->|시작 전 미사용| H[전체 취소 · 환불]
```

**기획자와 입장 담당자**

```mermaid
flowchart LR
    A[공연장 · 좌석도 게시] --> C[회차와 가격 설정]
    B[공연 등록] --> C
    C --> D[공연 공개]
    D --> E[판매 · 환불 집계]
    C --> F[입장 담당자 배정]
    F --> G[담당 회차 QR 검표]
    G --> H[입장 현황 확인]
```

## 아키텍처

```mermaid
flowchart LR
    U[브라우저] -->|HTTPS / WSS| N
    subgraph Lightsail
        N[Nginx] --> W[Next.js]
        W -->|HTTP / Socket.IO| A[NestJS]
        A -->|좌석 · 주문 · 티켓| P[(PostgreSQL)]
        A -->|대기 순번 · 입장 기한| R[(Redis)]
    end
    A -. 선택 연동 .-> S[Stripe 테스트]
```

Redis는 **누가 좌석 선택 화면에 입장할 수 있는지**를 관리합니다. 실제로 **누가 좌석을 확보했는지**는 PostgreSQL이 결정합니다. Socket.IO는 확정된 변경을 같은 회차의 관객에게 전달합니다.

## 데이터베이스 구조

같은 공연장의 **A1**이라도 1회차에는 판매 완료, 2회차에는 예매 가능할 수 있습니다. 좌석도에 정의한 위치는 `Seat`에, 회차별 가격과 판매 상태는 `ShowSeat`에 저장합니다. 회차는 게시된 좌석도 버전을 참조하므로 이후 편집과 기존 판매 좌석을 분리할 수 있습니다.

```mermaid
erDiagram
    Venue ||--o{ LayoutVersion : versions
    LayoutVersion ||--o{ Seat : defines
    LayoutVersion ||--o{ Showtime : applies
    Performance ||--o{ Showtime : schedules
    Showtime ||--o{ ShowSeat : contains
    Seat ||--o{ ShowSeat : maps
    User ||--o{ Hold : reserves
    Showtime ||--o{ Hold : scopes
    Hold ||--|{ HoldItem : includes
    ShowSeat ||--o{ HoldItem : attempts
    Hold ||--o| Order : converts
    Order ||--|{ OrderItem : includes
    ShowSeat ||--o{ OrderItem : references
```

- **임시 선점** — `Hold`는 관객과 회차, 만료 시각을 기록하고 `HoldItem`은 함께 확보한 좌석을 묶습니다.
- **주문과 발권** — 한 선점에서 최대 한 주문만 생성합니다. `OrderItem`에 좌석별 티켓 번호와 사용 상태를 기록합니다. 취소 이력은 남기되 같은 회차·좌석에 유효한 티켓이 중복되지 않도록 제한합니다.

[전체 Prisma 스키마](apps/api/prisma/schema.prisma) · [제약 조건과 마이그레이션](apps/api/prisma/migrations) · [권한을 포함한 ERD](portfolio/09-phase8.md)

## 설계 결정

| 문제 | 구현 방식 | 검증 근거 |
| --- | --- | --- |
| 두 관객이 A1·A2와 A2·A3를 동시에 요청하면? | [회차 잠금과 조건부 갱신](apps/api/src/holds.ts)으로 한 묶음만 선점합니다. 실패한 요청은 나머지 한 자리도 점유하지 않습니다. | [좌석 경합 테스트](tests/holds.test.ts) |
| 마지막 좌석 변경 알림을 놓치면? | [서버의 회차별 변경 번호](apps/api/src/live.ts)와 [화면의 번호](apps/web/src/app/SeatPicker.tsx)를 비교하고, 누락되면 다시 조회합니다. 연결 장애 중에는 3초마다 조회합니다. | [세 관객 재접속 테스트](tests/live.browser.mjs) |
| 결제 응답이 선점 기한보다 늦게 도착하면? | [확인 중인 주문](apps/api/src/orders.ts)은 일반 선점 만료에서 제외하고 기존 주문의 결제 결과를 재확인합니다. | [지연 승인·중복 요청 테스트](tests/holds.test.ts) |
| 환불과 QR 입장 요청이 겹치면? | [취소와 입장 처리](apps/api/src/orders.ts)에서 주문 상태를 검사해 한쪽만 성공하도록 합니다. | [동시 검표·취소 테스트](tests/operations.browser.mjs) |
| 대기열 저장소가 중단되면? | [대기열 적용 회차](apps/api/src/queue.ts)의 신규 선점을 중단합니다. 확정 주문은 보존되지만 Redis 데이터가 사라지면 순번은 복구되지 않습니다. | [장애 복구 시험](apps/api/recovery.mjs) |

## 성능 측정

1만 석 회차에 500명이 서로 다른 좌석을 한꺼번에 요청하자 **451건이 DB 트랜잭션 시작을 기다리다 실패**했습니다. 대기열로 동시 입장을 12명으로 제한하고, 회차 잠금 중 실행하던 조회 4개를 SQL 한 문장으로 합쳤습니다.

| 500명 · 서로 다른 좌석 | 대기열 미적용 (1회) | 대기열 적용 및 SQL 개선 후 (3회) |
| --- | ---: | ---: |
| 회당 서버 오류(5xx) | 451건 | 0건 |
| 회당 판매 성공 | 49석 | 500석 |
| 대기 p95 | 대기열 없음 | 4.31~4.67초 |
| 선점 API p95 (대기 제외) | 2,895.24ms | 73.43~83.62ms |

**대기열을 적용한 24회 시험에서 중복 판매와 5xx는 모두 0건**이었습니다. 500명이 같은 한 좌석을 요청한 재시험에서는 매번 1명만 구매하고 나머지 499명은 좌석 충돌 응답(409)을 받았습니다.

대기열은 서버 오류를 줄이는 대신 입장 전 대기 시간을 늘립니다. 두 조건의 동시 요청 수가 다르므로 응답시간 차이를 SQL 개선만의 효과로 볼 수 없습니다.

**측정 범위** · 로컬 Docker, API 1개, Prisma 연결 4개, 1만 석, 모의 결제. 대기열 시험의 100·500·1,000명은 전체 참여자 수이며 동시 선점 요청 수가 아닙니다. 화면 렌더링과 전체 대기자의 주기적 조회는 제외했습니다. 표는 재시험별 p95의 최솟값과 최댓값이며 운영 서비스의 응답시간이 아닙니다.

[시험 설계와 한계](portfolio/09-phase8.md) · [초기 결과](portfolio/load-summary.json) · [재시험 결과](portfolio/load-repeat-summary.json) · [부하 시험 코드](apps/api/load.mjs)

## 프로젝트 구조

| 경로 | 내용 |
| --- | --- |
| [apps/web](apps/web) | 관객 예매, 기획자 센터, 입장 관리 화면 |
| [apps/api](apps/api) | NestJS API, 데이터 모델과 부하·복구 시험 |
| [tests](tests) | 브라우저 시나리오 및 통합 검증 |
| [deploy](deploy) | 단일 서버 배포와 Nginx 설정 |
| [portfolio](portfolio/README.md) | 단계별 설계 기록, 시연 영상, 성능 측정 및 보안 검증 |

## 로컬 실행

Node.js 22.18 이상, pnpm 11.15.1, Docker Compose가 필요합니다.

```sh
cp -n apps/api/.env.example apps/api/.env
pnpm install --frozen-lockfile
pnpm infra:up
pnpm db:push
pnpm dev
```

[웹 앱](http://127.0.0.1:3200) · [API 상태](http://127.0.0.1:4200/health) · [계정별 시연과 테스트 명령](portfolio/local.md)

<details>
<summary>검증 및 종료 명령</summary>

로컬 인프라를 실행한 상태에서 DB를 사용하는 테스트는 하나씩 실행합니다. 브라우저 테스트에는 실행 중인 웹 서버와 Chromium이 필요합니다.

```sh
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:live
pnpm test:queue
pnpm test:studio
pnpm test:operations
```

개발 서버를 Ctrl+C로 종료한 뒤 `pnpm infra:down`으로 컨테이너를 정리합니다. DB 볼륨은 유지됩니다. 부하 시험은 결과 파일을 변경하므로 [실행 지침](portfolio/09-phase8.md)을 먼저 확인하세요.

</details>

## 상세 문서

[좌석 선점](portfolio/04-phase3.md) · [결제와 주문 복구](portfolio/05-phase4.md) · [좌석 편집기](portfolio/06-phase5.md) · [실시간 동기화](portfolio/07-phase6.md) · [QR 입장과 환불](portfolio/08-phase7.md) · [대기열과 부하 시험](portfolio/09-phase8.md) · [공개 체험 보안](portfolio/10-phase8-5.md) · [전체 문서](portfolio/README.md)
