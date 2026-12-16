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
const home = await read("/");
assert.match(home, /<title>[^<]*SeatFlow<\/title>/);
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
  "/icon.svg",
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
console.log("SSR, metadata, icons and public sitemap verified");
