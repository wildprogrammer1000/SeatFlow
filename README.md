# SeatFlow · 실시간 공연 예매 플랫폼

관객은 좌석을 고르고 모바일 티켓을 받습니다. 기획자는 좌석도와 판매 회차를 관리하고, 입장 담당자는 현장에서 QR로 티켓을 확인합니다.

**개인 풀스택 프로젝트** · TypeScript · Next.js · NestJS · PostgreSQL · Redis · Socket.IO

[공개 체험](https://seatflow.seungjuh.com) · [90초 예매 시연](portfolio/phase4-mvp.mp4) · [설계 문서](https://seatflow.seungjuh.com/docs) · [부하 시험 보고서](portfolio/09-phase8.md)

![한밤의 재즈 클럽 실시간 좌석 선택 화면. A2와 A3 두 좌석의 등급과 합계를 확인할 수 있습니다.](portfolio/screens/seats.jpg)

**여러 사람이 같은 자리를 선택하면 누가 티켓을 받을까요?** 화면에서 좌석을 누르는 것만으로는 확보되지 않습니다. ‘선택 완료’ 시 PostgreSQL이 선택한 좌석 전체를 한 번에 선점하고, 다른 관객에게는 변경된 좌석만 실시간으로 전달합니다.

> 1만 석 회차에서 대기열을 적용한 로컬 부하 시험 **24회 모두 중복 판매 0건, 서버 오류(5xx) 0건**을 기록했습니다. [시험 조건과 결과](#부하-시험)

[주요 기능](#주요-기능) · [화면 흐름](#화면-흐름) · [기술 스택](#기술-스택) · [데이터베이스](#데이터베이스) · [문제 해결](#문제-해결) · [로컬 실행](#로컬-실행)

## 주요 기능

| 사용자 | 할 수 있는 일 | 시연 |
| --- | --- | --- |
| 관객 | 공연 검색, 회차 선택, 대기 순번 확인, 1~4석 선점, 테스트 결제, 티켓 조회와 취소 | [대기열부터 예매까지](portfolio/phase8-queue.mp4) |
| 공연 기획자 | 좌석도 편집·게시, 회차별 가격과 입장 정원 설정, 담당자 배정, 판매·환불·입장 집계 | [좌석도 편집](portfolio/phase5-editor.mp4) |
| 입장 담당자 | 담당 회차 선택, QR 스캔 또는 티켓 번호 조회, 사용 처리와 중복 입장 차단 | [모바일 입장](portfolio/phase7-entry.mp4) |

| ① 공연명·장르·날짜로 검색 | ② 회차별 잔여 좌석 확인 |
| :---: | :---: |
| ![공연 찾기와 포스터 목록](portfolio/screens/catalog.jpg) | ![공연 상세에서 첫 번째 회차를 선택한 모습](portfolio/screens/show.jpg) |

**직접 체험하기** · [공연 찾기](https://seatflow.seungjuh.com)에서 공연과 회차를 고른 뒤 **예매하기**를 누르세요. 로그인 창에 입력된 체험 계정을 사용할 수 있습니다. 로그인마다 예매 내역이 분리되며 실제 요금은 청구되지 않습니다.

## 화면 흐름

로그인 후 회차별 정원에 따라 입장합니다. 선점에 성공하면 최대 **5분** 안에 결제를 진행할 수 있습니다.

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

**기획자 센터** · 공연장 생성 → 좌석도 편집·게시 → 공연 등록 → 회차·가격 설정 → 공개 → 판매 및 입장 현황 확인

## 기술 스택

| 영역 | 기술 | 역할 |
| --- | --- | --- |
| 웹 | Next.js App Router, React, Tailwind CSS | 공연 목록·상세 서버 렌더링, 반응형 예매 화면과 좌석 편집기 |
| API | NestJS, Prisma | 세션·역할 검사, 선점과 주문 트랜잭션, 스키마 마이그레이션 |
| 데이터 | PostgreSQL, Redis · Lua | PostgreSQL은 판매 여부를 결정하고 Redis는 입장 순번과 기한을 관리 |
| 실시간 통신 | Socket.IO | 회차별 좌석 변경 전송, 연결 장애 시 HTTP 조회로 전환 |
| 결제 | 모의 결제, Stripe 테스트 모드 | 승인·거절·지연과 환불 시나리오 검증 |
| 운영 | AWS Lightsail, Nginx, Docker Compose, GitHub Actions | HTTPS와 요청 제한, 단일 서버 배포 및 CI 검증 |

### 시스템 구성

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

## 데이터베이스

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

## 문제 해결

| 문제 | 설계와 검증 |
| --- | --- |
| 두 관객이 겹치는 좌석을 동시에 요청 | 회차 행을 잠그고 조건부 갱신으로 전체 좌석을 검사합니다. 한 자리라도 확보할 수 없으면 일부만 선점하지 않고 요청 전체를 취소합니다. [경합 시험](portfolio/04-phase3.md) |
| 실시간 알림이 누락돼 화면과 DB가 불일치 | 회차별 변경 번호가 건너뛰면 좌석을 다시 조회합니다. 연결 장애 중에는 3초 간격으로 조회합니다. [세 관객 화면 비교](portfolio/07-phase6.md) |
| 결제 응답이 늦어져 재결제할 위험 | 확인 중인 주문을 일반 선점 만료에서 제외하고 기존 주문의 승인 결과를 재확인합니다. [주문 상태 전이](portfolio/05-phase4.md) |
| 환불 요청과 QR 입장이 동시에 발생 | 같은 주문의 상태를 확인해 한쪽만 성공하도록 처리하고, 티켓과 집계 결과를 대조합니다. [경합 검증](portfolio/08-phase7.md) |
| Redis 연결 장애 | 대기열이 켜진 회차의 신규 선점은 중단합니다. 확정 주문은 PostgreSQL에 남지만 Redis 데이터가 유실되면 대기 순번은 복구되지 않습니다. [복구 시험](portfolio/09-phase8.md) |

### 부하 시험

대기열 없이 500명이 서로 다른 좌석을 한꺼번에 요청했을 때 **451건이 DB 트랜잭션 시작을 기다리다 실패**했습니다. 동시 입장을 12명으로 제한하고, 회차 잠금 중 실행하던 조회 4개를 SQL 한 문장으로 합쳤습니다.

| 500명 재시험 · 조건별 3회 | 대기 p95 | 입장 후 선점 API p95 | 회당 판매 |
| --- | ---: | ---: | ---: |
| 같은 좌석에 집중 | 2.64~2.91초 | 40.02~42.58ms | 1석 |
| 서로 다른 좌석에 분산 | 4.31~4.67초 | 73.43~83.62ms | 500석 |

같은 좌석에 몰린 경우 나머지 499명은 정상적인 좌석 충돌 응답(409)을 받았습니다. 대기열은 서버 오류를 줄이는 대신 관객이 입장 전에 기다리는 시간을 늘립니다.

**측정 범위** · 로컬 Docker, API 1개, Prisma 연결 4개, 1만 석, 모의 결제. 대기열 시험의 100·500·1,000명은 전체 참여자 수이며 동시 선점 요청 수가 아닙니다. 화면 렌더링과 전체 대기자의 주기적 조회는 제외했습니다. 표는 재시험별 p95의 최솟값과 최댓값이며 운영 서비스의 응답시간이 아닙니다.

[시험 설계와 한계](portfolio/09-phase8.md) · [초기 결과](portfolio/load-summary.json) · [재시험 결과](portfolio/load-repeat-summary.json) · [부하 시험 코드](apps/api/load.mjs)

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

### 저장소 안내

| 경로 | 내용 |
| --- | --- |
| [apps/web](apps/web) | 관객 예매, 기획자 센터, 입장 관리 화면 |
| [apps/api](apps/api) | NestJS API, 데이터 모델과 부하·복구 시험 |
| [tests](tests) | 브라우저 시나리오 및 통합 검증 |
| [deploy](deploy) | 단일 서버 배포와 Nginx 설정 |
| [portfolio](portfolio/README.md) | 단계별 설계 기록, 시연 영상, 성능 측정 및 보안 검증 |
