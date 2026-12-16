#!/usr/bin/env bash
set -euo pipefail
cd "$HOME/seatflow"
umask 077
exec 9>deploy.lock
flock -w 300 9
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^[0-9a-f]{40}$ ]] || exit 2
export RELEASE="$SSH_ORIGINAL_COMMAND"
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
docker login ghcr.io -u wildprogrammer1000 --password-stdin
docker compose pull api web
docker compose up -d --wait db redis
docker compose run --rm --no-deps api ./node_modules/.bin/prisma migrate deploy
if [[ ! -f current ]]; then
  docker compose run --rm --no-deps api node -e '
    const db = new (require("@prisma/client").PrismaClient)();
    require("./dist/seed").seedCatalog(db).finally(() => db.$disconnect())'
fi

healthy() {
  for i in {1..30}; do
    if curl --max-time 4 -fsS http://127.0.0.1:13200/api/health | grep -q PONG &&
       curl --max-time 5 -fsS http://127.0.0.1:13200/ | grep SeatFlow >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

if ! docker compose up -d --no-deps api web || ! healthy; then
  if [[ -f current ]]; then
    RELEASE=$(cat current) docker compose up -d --no-deps api web
  fi
  exit 1
fi
if [[ -f current && $(cat current) != "$RELEASE" ]]; then
  cp current previous
fi
echo "$RELEASE" > current
for app in api web; do
  repo=ghcr.io/wildprogrammer1000/seatflow-$app
  while read -r tag; do
    if [[ $tag =~ ^[0-9a-f]{40}$ && $tag != "$RELEASE" && $tag != "$(cat previous 2>/dev/null || true)" ]]; then
      docker image rm "$repo:$tag" || true
    fi
  done < <(docker image ls "$repo" --format '{{.Tag}}')
done
