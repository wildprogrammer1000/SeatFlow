# SeatFlow 로컬 개발
Node.js 22.18 이상, pnpm 11.15.1, Docker Compose가 필요합니다. 최초 설치 또는 이전 단계에서 업그레이드 시 프로젝트 루트에서 실행합니다.

~~~sh
cp -n apps/api/.env.example apps/api/.env
pnpm install --frozen-lockfile
pnpm infra:up
pnpm db:push
pnpm dev
~~~

`pnpm db:push`는 호환용 명령으로 `pnpm db:generate` → `pnpm db:migrate` → `pnpm db:seed`를 실행합니다. 기존 P0 테이블은 보존됩니다.

이후에는 pnpm infra:up 후 pnpm dev로 실행합니다. 웹 http://127.0.0.1:3200 · API http://127.0.0.1:4200/health · PostgreSQL 55432 · Redis 56372

- apps/web: Next.js App Router, React, Tailwind CSS
- apps/api: NestJS, Prisma, PostgreSQL. Redis는 회차별 입장 대기열을 관리합니다.
- pnpm test: 인프라 실행 후 TEST-01 초기화, 임시 API 기동, 통합·화면 상태 테스트 후 API 종료 (개발 서버 불필요)
- pnpm test:queue: 로컬 웹 서버에서 관리자 정원 설정, 모바일 순번 유지, 자동 입장 및 우회 차단 검증
- pnpm test:recovery: 테스트 스키마 초기화 후 API 재시작, Redis 장애, 주문 복구, 이전 API 소스 롤백 검증
- pnpm test:load: 로컬 전용 부하 스키마 초기화 후 1만 석 시험. 결과 파일을 갱신하므로 [실행 지침](09-phase8.md)을 먼저 확인하세요.
- pnpm test:operations: 웹 서버 실행 중 격리 결제사·서명 알림·취소와 입장 경합·QR·관리자 원장 대조를 검증합니다. 다른 DB 테스트와 순차 실행하세요.
- pnpm test:live: 웹 서버 실행 중 세 관객 화면의 동기화·재접속·누락 복구와 HTTP 조회량을 검증합니다. 다른 DB 테스트와 순차 실행하세요.
- pnpm test:studio: 격리 DB에서 기획자 편집·게시·판매 및 관객 예매를 검증합니다. 다른 DB 테스트와 순차 실행하세요.
- pnpm test:holds: 웹 서버 실행 중 TEST-01에서 충돌·복구·만료·좌석 변경·모의 결제·티켓 조회를 검증합니다. pnpm test와 동시에 실행하지 마세요.
- pnpm test:reset: TEST-01만 초기화하고 P0 빈 좌석 40개 및 P2 샘플 5회차 복원. 개발 DB의 public 스키마는 유지
- 개발 서버 실행 중 브라우저 테스트: `pnpm exec playwright install chromium` 후 `node tests/catalog.browser.mjs` 및 `node tests/journey.browser.mjs` (설치된 Chrome 사용 시 `BROWSER_CHANNEL=chrome node tests/catalog.browser.mjs`)
- pnpm typecheck / pnpm build: 타입 검사 / 프로덕션 빌드
- Ctrl+C로 개발 서버 종료 후 pnpm infra:down으로 컨테이너 정지 및 제거 (DB 볼륨 유지)

기본 계정과 비밀번호는 로컬 개발용입니다. 공개 환경은 [운영 가이드](../deploy/README.md)와 [체험 계정 격리 정책](10-phase8-5.md)을 참고하세요.

## 검색 및 공유 설정

웹 서버의 `SITE_URL`에 공개 사이트의 전체 원점(예: `https://example.com`)을 지정한 뒤 빌드·실행하세요. 미지정 시 로컬 주소 `http://127.0.0.1:3200`을 사용합니다. 대표 주소, 사이트맵, 공유 이미지에 공통 적용됩니다. 공개 공연 목록·상세는 서버에서 렌더링하며 검색 필터·회차 선택·결제·내 티켓·데모 화면에는 noindex를 지정합니다. 로컬 실행만으로 검색엔진에 등록되지는 않습니다.

## 로컬 시연 순서

기본 시드 계정의 로컬 비밀번호는 `seatflow-demo`입니다.

1. **기획자** — `host`로 로그인해 [공연 관리](http://127.0.0.1:3200/admin)에서 공연을 등록합니다. 게시된 좌석도로 회차와 가격을 설정하고 공개합니다.
2. **대기열** — 회차별 동시 입장 인원을 0(비활성)에서 1로 변경합니다. 서로 다른 브라우저 프로필에서 `guest`와 `guest2`로 같은 회차를 열면 첫 관객이 좌석 선택을 종료하거나 주문을 접수할 때 다음 관객이 자동 입장합니다.
3. **관객** — 좌석을 1~4개 선택하고 ‘선택 완료’를 누릅니다. 모의 결제에서 즉시 승인, 거절, 지연 승인(10초)을 비교합니다. [내 티켓](http://127.0.0.1:3200/?step=tickets)에서 확정 티켓을, [예매 내역](http://127.0.0.1:3200/?step=history)에서 확인 중인 주문과 지난 공연을 조회합니다.
4. **입장 담당자** — 기획자가 담당자로 배정한 `staff`로 로그인해 [입장 관리](http://127.0.0.1:3200/?step=gate)에서 QR 또는 티켓 번호로 입장을 처리합니다.

[예매 시나리오](http://127.0.0.1:3200/journey) · [설계 문서](http://127.0.0.1:3200/docs) · [초기 독립 데모](http://127.0.0.1:3200/demo)

초기 독립 데모는 40석을 1.5초마다 조회하며 사용자별 소유권 없이 60초간 선점합니다. 기본 예매 화면의 회차별 동기화 및 5분 선점과는 별개입니다.
