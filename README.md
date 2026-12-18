# SeatFlow

[공개 체험](https://seatflow.seungjuh.com) · [설계 문서](http://127.0.0.1:3200/docs) · [포트폴리오 색인](portfolio/README.md) · [Phase 8 대기열·부하 시험·복구](portfolio/09-phase8.md) · [모바일 대기열 영상](portfolio/phase8-queue.mp4)

기획자 센터의 회차별 대기열 정원은 기본 0명(비활성)입니다. 1명으로 설정한 후 별도 브라우저 프로필에서 guest, guest2로 같은 회차를 열면 순번 유지와 자동 입장을 확인할 수 있습니다. 같은 세션은 한 순번을 공유하지만 체험 관객은 로그인마다 순번과 예매 내역이 분리됩니다.

[Phase 7 테스트 결제·환불·입장 관리](portfolio/08-phase7.md) · [모바일 QR 시연](portfolio/phase7-entry.mp4) · [입장 관리](http://127.0.0.1:3200/?step=gate)

내 티켓에서 공연 시작 전 미사용 예매를 전체 취소할 수 있습니다. 로컬에서 **staff / seatflow-demo**로 로그인해 담당 회차를 선택하고 QR 또는 티켓 번호로 입장 처리하세요. 기획자는 회차별 담당자 배정과 판매·환불·입장 집계를 관리할 수 있습니다.

[Phase 6 실시간 좌석 동기화 · 장애 복구 및 요청량 비교](portfolio/07-phase6.md)

[Phase 5 기획자 센터](http://127.0.0.1:3200/admin) · [좌석 편집기 영상](portfolio/phase5-editor.mp4) · [버전 모델·벤치마크](portfolio/06-phase5.md)

로컬 홈에서 **host / seatflow-demo**로 로그인한 뒤 **공연 관리**를 여세요. 공연을 등록하고 게시된 좌석도로 회차를 추가한 다음 공개하면 관객 목록에 표시됩니다. 좌석 편집기에서 새 공연장을 만들거나 공용 샘플 좌석도를 사용할 수 있습니다. 판매 현황은 회차별로 펼쳐 확인하세요.

[Phase 4 주문·모의 결제 MVP](portfolio/05-phase4.md) · [90초 시연](portfolio/phase4-mvp.mp4) · [예매 내역](http://127.0.0.1:3200/?step=history)

[공연 찾기](http://127.0.0.1:3200/) · [Phase 3 다중 좌석 선점](portfolio/04-phase3.md) · [충돌·만료 영상](portfolio/phase3-holds.mp4) · [Phase 2 ERD·API·권한](portfolio/03-phase2.md)

[Phase 1 예매 시나리오](http://127.0.0.1:3200/journey) · [상태 전이·오류 명세](portfolio/02-phase1.md) · [시연 영상](portfolio/phase1-demo.mp4)

첫 화면에서 공연명·장르와 날짜로 검색하고 공연 상세에서 회차를 선택한 뒤 **예매하기**를 누르세요. 로그인하면 별도 좌석 선택 화면이 열리고, ‘공연 상세 · 회차 변경’으로 돌아가도 검색 조건과 회차가 유지됩니다. 로그인 창에는 체험용 관객 계정(guest / seatflow-demo)이 입력되어 있습니다. 회원가입은 이메일 없이 아이디(영문·숫자·밑줄 3~24자, 대소문자 구분 없음) 중복 확인 후 이름과 비밀번호를 입력하면 됩니다. **한밤의 재즈 클럽** 1회차 A1은 판매 완료, 2회차 A1은 판매 가능입니다. 좌석을 1~4개 고르고 **선택 완료**를 누르면 예매 및 결제 화면으로 이동합니다. 최대 5분 안에 신용카드 또는 간편결제로 모의 결제하세요. 실제 요금은 청구되지 않습니다. 좌석 변경 시 다시 선택할 수 있고, 시간이 끝나면 좌석 선택 화면으로 돌아갑니다. 모의 결제 결과는 즉시 승인, 승인 거절, 지연 승인(10초) 중 선택합니다. 결제 확인 중에는 다시 결제할 필요가 없습니다. [내 티켓](http://127.0.0.1:3200/?step=tickets)에서는 공연 종료 전의 확정 티켓을, [예매 내역](http://127.0.0.1:3200/?step=history)에서는 지난 공연과 거절·확인 중인 주문까지 공연일과 상태별로 확인할 수 있습니다.

[기존 독립 데모](http://127.0.0.1:3200/demo)는 40개 좌석을 1.5초마다 조회합니다. PostgreSQL 조건부 UPDATE로 60초 선점을 처리합니다. 테스트는 빈 좌석 하나에 10개 요청을 동시에 보냅니다. 이 독립 데모에는 사용자별 소유권이 없습니다. 기본 예매 화면은 회차별 Socket.IO로 변경 좌석을 반영하고 연결이 불안정할 때 3초 간격 조회로 전환합니다. 기본은 모의 결제이며 API에 Stripe 테스트 키를 설정하면 테스트 카드로 전환됩니다.

## 로컬 개발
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
- pnpm test:load: 로컬 전용 부하 스키마 초기화 후 1만 석 시험. 결과 파일을 갱신하므로 [실행 지침](portfolio/09-phase8.md)을 먼저 확인하세요.
- pnpm test:operations: 웹 서버 실행 중 격리 결제사·서명 알림·취소와 입장 경합·QR·관리자 원장 대조를 검증합니다. 다른 DB 테스트와 순차 실행하세요.
- pnpm test:live: 웹 서버 실행 중 세 관객 화면의 동기화·재접속·누락 복구와 HTTP 조회량을 검증합니다. 다른 DB 테스트와 순차 실행하세요.
- pnpm test:studio: 격리 DB에서 기획자 편집·게시·판매 및 관객 예매를 검증합니다. 다른 DB 테스트와 순차 실행하세요.
- pnpm test:holds: 웹 서버 실행 중 TEST-01에서 충돌·복구·만료·좌석 변경·모의 결제·티켓 조회를 검증합니다. pnpm test와 동시에 실행하지 마세요.
- pnpm test:reset: TEST-01만 초기화하고 P0 빈 좌석 40개 및 P2 샘플 5회차 복원. 개발 DB의 public 스키마는 유지
- 개발 서버 실행 중 브라우저 테스트: `pnpm exec playwright install chromium` 후 `node tests/catalog.browser.mjs` 및 `node tests/journey.browser.mjs` (설치된 Chrome 사용 시 `BROWSER_CHANNEL=chrome node tests/catalog.browser.mjs`)
- pnpm typecheck / pnpm build: 타입 검사 / 프로덕션 빌드
- Ctrl+C로 개발 서버 종료 후 pnpm infra:down으로 컨테이너 정지 및 제거 (DB 볼륨 유지)

로컬 전용 데모입니다. 공개 배포 전 체험 계정과 자동 입력을 제거하고 HTTPS, Secure 쿠키, 로그인 요청 제한 및 별도 비밀값을 설정하세요.

## 검색 및 공유 설정

웹 서버의 `SITE_URL`에 공개 사이트의 전체 원점(예: `https://example.com`)을 지정한 뒤 빌드·실행하세요. 미지정 시 로컬 주소 `http://127.0.0.1:3200`을 사용합니다. 대표 주소, 사이트맵, 공유 이미지에 공통 적용됩니다. 공개 공연 목록·상세는 서버에서 렌더링하며 검색 필터·회차 선택·결제·내 티켓·데모 화면에는 noindex를 지정합니다. 로컬 실행만으로 검색엔진에 등록되지는 않습니다.
