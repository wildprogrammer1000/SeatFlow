# SeatFlow 공개 체험 환경

- 서비스: https://seatflow.seungjuh.com · 상태: https://seatflow.seungjuh.com/api/health
- Route 53의 A 레코드가 서울 Lightsail 인스턴스를 가리킨다. 고정 IP가 아니므로 **중지 후 재시작**으로 주소가 바뀌면 A 레코드와 SSH 접속 설정을 확인한다. 기존 도메인들도 같은 인스턴스를 사용한다.
- 호스트 Nginx가 TLS를 종료하고 127.0.0.1:13200으로 전달한다. Next.js가 같은 출처의 /api 요청과 SSR 조회를 내부 api:4200으로 보낸다. DB와 Redis는 호스트 포트를 열지 않는다.
- PostgreSQL 볼륨은 seatflow_data다. 실제 결제나 개인 정보 수집용이 아닌 데모 서비스다. guest·guest2는 로그인마다 별도 관객을 발급한다. 5분마다 종료된 체험의 미사용 모의 주문과 좌석을 정리한다. 사용한 티켓·외부 결제·처리 중인 주문은 보존한다.

## 릴리스

PR은 CI 검증만 수행한다. main 푸시(병합 포함) 시 GitHub Actions가 Linux 이미지를 GHCR에 커밋 SHA로 게시한다. 검증과 게시가 모두 성공하면 전용 SSH 키로 해당 SHA만 서버에 보낸다. 서버는 공개 이미지를 내려받아 마이그레이션, 최초 데모 데이터 생성, 앱 교체, HTTP 점검을 순서대로 수행한다. 단일 인스턴스라 교체 중 잠시 응답이 끊길 수 있다.

서버의 ~/seatflow에 [compose.yaml](compose.yaml), 실행 가능한 [release.sh](release.sh), 권한 600인 .env(POSTGRES_PASSWORD는 무작위 32바이트 hex)가 있다. 전용 공개키는 authorized_keys에서 restrict와 강제 명령으로 release.sh에만 연결한다. GitHub Secrets에는 SEATFLOW_SSH_KEY와 신뢰된 서버에서 확인한 SEATFLOW_KNOWN_HOSTS만 등록한다. 앱 코드는 자동 반영되지만 서버 제어 파일과 [Nginx 설정](seatflow.nginx)은 변경 시 별도로 검토하고 서버에 동기화한다.

인증서는 Certbot webroot 방식(/var/www/seatflow)으로 발급했다. certbot.timer와 해당 도메인 전용 deploy hook이 갱신 후 Nginx를 다시 읽는다.

## 실시간 좌석 연결

Phase 6의 [Nginx 설정](seatflow.nginx)은 /api/live 요청을 WebSocket으로 업그레이드한다. 호스트 설정은 이미지 배포와 별개다. 해당 도메인의 설정을 동기화한 뒤 nginx -t 통과 시 reload한다. 관객으로 좌석 선택 화면에 접속해 /api/live 응답이 101이고 ‘실시간 좌석 현황’이 표시되는지 확인한다. 업그레이드가 차단되면 3초 간격 HTTP 조회로 대체된다. 다른 도메인에서 운영할 경우 API의 SITE_URL도 해당 HTTPS 출처로 설정한다.

## 점검 및 복구

서버에서 실행:

~~~sh
cd ~/seatflow
export RELEASE=$(cat current)
docker compose ps
docker compose logs --tail 50 api web
curl -fsS https://seatflow.seungjuh.com/api/health
sudo certbot renew --cert-name seatflow.seungjuh.com --dry-run
~~~

앱 시작이나 로컬 상태 점검에 실패하면 직전 앱 이미지로 복귀한다. DB 변경은 자동으로 되돌리지 않으므로 이전 앱과 호환되는 마이그레이션을 사용한다. 수동 복귀는 previous가 있을 때만 실행한다.

~~~sh
SSH_ORIGINAL_COMMAND=$(cat previous) ./release.sh
~~~

앱 이미지는 서버에 현재와 직전 버전만 유지한다. DB는 같은 서버의 단일 볼륨이므로 운영 데이터 도입 전 외부 백업 및 복구 검증이 필요하다.

## 공연 포스터

API가 기획자 권한과 이미지 형식(JPEG·PNG·WebP, 최대 500KB 및 1,600만 화소)을 확인하고 서울 리전 공용 S3 버킷 `seungjuh`에 업로드한다. DB에는 `https://storage.seungjuh.com/<prefix>/posters/<sha256>.<ext>` 주소만 저장한다. 기존 Base64 포스터는 다음 저장 시 업로드한다.

- 로컬: [환경 변수 예시](../apps/api/.env.example)를 참고해 API 환경에 `POSTER_ENV=local`과 `POSTER_S3_ACCESS_KEY_ID`, `POSTER_S3_SECRET_ACCESS_KEY`를 설정한다. 쓰기 범위는 `seatflow-local/posters/*`이다.
- 운영: [Compose](compose.yaml)가 API에만 `POSTER_ENV=production`과 서버의 `~/seatflow/posters.env`(권한 600)에 있는 두 키를 전달한다. 쓰기 범위는 `seatflow/posters/*`이다.
- 두 IAM 사용자는 각자 지정한 경로의 HTTPS `s3:PutObject`만 허용한다. 서버에서 키를 교체하면 API 컨테이너를 다시 생성한다. 브라우저나 GitHub 저장소에는 키를 넣지 않는다.
- 같은 파일은 같은 키를 사용한다. 여러 공연이 같은 파일을 참조할 수 있어 포스터 제거·교체 시 객체를 삭제하지 않는다. 비공개 공연이라도 포스터 URL 자체는 공개 CDN에서 접근 가능하다.
- CI의 기획자 테스트는 로컬 S3 대역과 브라우저 CDN 응답을 사용하며 AWS 계정이 필요 없다.

## 검색엔진 소유권 확인

운영 사이트는 Google Search Console(URL 접두어)과 네이버 서치어드바이저 모두 **HTML 파일 방식**으로 소유권을 확인했다. 두 서비스에서 받은 원본 파일을 서버의 `/var/www/seatflow/verification/`에 유지한다. [Nginx 설정](seatflow.nginx)은 해당 파일 두 개만 정확한 경로로 제공한다. 호스트 이전 시 파일도 복원하고 두 주소에서 HTTP 200과 원본 내용 일치를 확인한다. 앱 배포나 인증 완료 후에도 파일을 삭제하지 않는다.

대안으로 HTML 태그 방식을 사용할 수 있다. 서버의 `~/seatflow/.env`에 발급된 태그의 content 값만 각각 `GOOGLE_SITE_VERIFICATION`, `NAVER_SITE_VERIFICATION`으로 설정한다. [Compose 설정](compose.yaml)의 web 환경 변수 두 항목도 서버에 반영하고 해당 버전의 web 컨테이너를 재생성한다. 빈 값은 태그를 출력하지 않는다. 운영 홈 HTML에서 값을 확인한 뒤 각 도구에서 인증을 완료하고 [사이트맵](https://seatflow.seungjuh.com/sitemap.xml)을 제출한다. 인증 후에도 값을 유지한다.

## GA4 방문 통계

운영 호스트와 SITE_URL이 모두 seatflow.seungjuh.com인 프로덕션 빌드에서만 SeatFlow Web 스트림을 사용한다. 자동 페이지 조회와 향상된 측정은 끈 상태로 유지한다. 화면 전환은 허용된 경로로 변환해 직접 집계하며, 공연 상세와 검색은 통계에서 각각 `/performance`, `/search`로 표시된다. 같은 화면에서 필터나 예매 번호만 변경되면 다시 기록하지 않는다.

로컬에서 `pnpm --filter web build` 후 `SITE_URL=https://seatflow.seungjuh.com pnpm --filter web exec next start -H 127.0.0.1 -p 3212`를 실행하고 다른 터미널에서 `BROWSER_CHANNEL=chrome node tests/analytics.browser.mjs`로 확인한다. 테스트는 실제 Google 태그를 로드하지만 수집 요청은 가로채 운영 통계에 기록하지 않는다.
