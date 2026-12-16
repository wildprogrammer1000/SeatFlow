# 운영 계정 초기화

운영에서는 기획자(host)와 입장 담당자(staff)에 공개 체험 비밀번호를 사용할 수 없다. 새 계정과 기존 기본값은 무작위 값으로 잠그며, 이미 설정한 별도 비밀번호는 유지한다.

서버의 배포 디렉터리에서 Bash로 실행한다. 계정마다 서로 다른 12~128자 비밀번호를 사용한다. 명령 인수·기록·환경 변수에 비밀번호를 남기지 않는다.

```bash
(
  set -eo pipefail
  read -rs -p '새 운영 비밀번호: ' secret
  printf '\n'
  printf '%s\n' "$secret" | RELEASE=$(cat current) docker compose exec -T api node dist/operator.js host
)
```

입장 담당자는 마지막 인수를 staff로 바꾼다. 성공 시 해당 운영자의 모든 세션이 만료된다. 변경 후 새 비밀번호로 다시 로그인한다.
