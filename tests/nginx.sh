set -eu
dir=$(mktemp -d)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
container=sf85-$$
openssl req -new -x509 -nodes -newkey rsa:2048 -days 1 -subj /CN=localhost -keyout "$dir/privkey.pem" -out "$dir/fullchain.pem" 2>/dev/null
cp deploy/seatflow.nginx "$dir/default.conf"
echo 'server { listen 127.0.0.1:13200; return 200 ok; }' >>"$dir/default.conf"
docker run --name "$container" -p 127.0.0.1::443 -v "$dir:/etc/letsencrypt/live/seatflow.seungjuh.com:ro" -v "$dir/default.conf:/etc/nginx/conf.d/default.conf:ro" -d nginx:alpine >/dev/null
docker exec "$container" nginx -t
port=$(docker port "$container" 443/tcp|cut -d: -f2)
request(){ curl -ksS -o /dev/null -w '%{http_code}' -X POST "https://127.0.0.1:$port/api/$1"; }
test "$(request auth/login)" = 200
for n in $(seq 1 12); do request auth/signup >/dev/null; done
test "$(request auth/password)" = 429
test "$(request showtimes/x/queue)" = 200
test "$(request health)" = 200
echo 'nginx limits OK'
