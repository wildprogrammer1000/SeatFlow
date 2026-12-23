import assert from "node:assert/strict";
const base = process.env.SEO_TEST_BASE || "http://127.0.0.1:3200";
const origin = new URL(process.env.SITE_URL || "http://127.0.0.1:3200").origin;
async function read(path) {
  const res = await fetch(base + path, {
    headers: { "user-agent": "Twitterbot" },
  });
  assert.equal(res.status, 200, path);
  return res.text();
}
async function verifyPolicy(path) {
  const res = await fetch(base + path);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.match(res.headers.get("permissions-policy"), /camera=\(self\)/);
  const policy = res.headers.get("content-security-policy");
  assert.match(policy, /frame-ancestors 'none'/);
  const script = policy
    .split(";")
    .find((part) => part.trim().startsWith("script-src"));
  assert(!script.includes("unsafe-inline"));
  const nonce = script.match(/'nonce-([^']+)'/)[1];
  const html = await res.text();
  assert(html.includes('nonce="' + nonce + '"'));
  return nonce;
}
assert.notEqual(await verifyPolicy("/"), await verifyPolicy("/"));
await verifyPolicy("/journey");
const home = await read("/");
assert.match(home, /<title>SeatFlow\(시트플로우\).*좌석 예매 시스템<\/title>/);
assert(home.includes('"alternateName":"시트플로우"'));
assert(home.includes('href="/about"'));
for (const [name, token] of [
  ["google", process.env.GOOGLE_SITE_VERIFICATION],
  ["naver", process.env.NAVER_SITE_VERIFICATION],
]) {
  if (token)
    assert(
      home.includes(`name="${name}-site-verification" content="${token}"`),
    );
}
assert.match(home, /<meta name="robots" content="index, follow"/);
assert.match(home, /<h3>한밤의 재즈 클럽<\/h3>/);
assert(
  home.includes(
    'property="og:image" content="' + origin + '/seatflow-share.png"',
  ),
);
assert(home.includes('name="twitter:card" content="summary_large_image"'));
assert(home.includes('rel="apple-touch-icon"'));
assert(home.includes('rel="icon"'));
for (const path of [
  "/favicon.ico",
  "/icon.png",
  "/logo.png",
  "/apple-icon.png",
  "/seatflow-share.png",
]) {
  const res = await fetch(base + path);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /^image\//);
}
const detail = await read("/?performance=midnight");
assert.match(detail, /<title>한밤의 재즈 클럽[^<]+SeatFlow<\/title>/);
assert.match(detail, /<h1>한밤의 재즈 클럽<\/h1>/);
assert(
  detail.includes(
    'rel="canonical" href="' + origin + '/?performance=midnight"',
  ),
);
assert(detail.includes("application/ld+json"));
for (const path of [
  "/?step=tickets",
  "/?step=history",
  "/?performance=midnight&step=seats&booking=private",
  "/?q=test",
  "/admin",
  "/demo",
  "/journey",
]) {
  const html = await read(path);
  assert.match(html, /<meta name="robots" content="noindex/);
  assert(!html.match(/<meta [^>]*booking=private/));
}
assert(
  (await read("/robots.txt")).includes("Sitemap: " + origin + "/sitemap.xml"),
);
const xml = await read("/sitemap.xml");
assert(xml.includes(origin + "/?performance=midnight"));
assert.doesNotMatch(xml, /step=|booking=|showtime=|journey|demo/);
const titles = new Set();
for (const path of [
  "/about",
  "/docs",
  "/docs?section=adr",
  "/docs?section=api",
  "/docs?section=data",
]) {
  await verifyPolicy(path);
  const html = await read(path);
  assert(xml.includes("<loc>" + origin + path + "</loc>"), path);
  assert(html.includes('rel="canonical" href="' + origin + path + '"'), path);
  assert(html.includes('name="robots" content="index, follow"'), path);
  assert(html.includes('name="description" content="'), path);
  const schema = JSON.parse(
    html.match(
      /<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/s,
    )[1],
  );
  assert.equal(schema.url, origin + path);
  assert.equal(
    schema["@type"],
    path === "/about" ? "AboutPage" : "TechArticle",
  );
  titles.add(html.match(/<title>([^<]+)<\/title>/)[1]);
}
assert.equal(titles.size, 5);
console.log("SSR, metadata, icons and public sitemap verified");
