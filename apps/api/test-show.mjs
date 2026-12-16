import "dotenv/config";
import { execFileSync, fork, spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { PrismaClient } from "@prisma/client";
import { seedSeats, seedCatalog } from "./src/seed.ts";

const url = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(url.hostname))
  throw Error("로컬 DB만 지원합니다.");
url.searchParams.set("schema", "seatflow_test_01");
process.env.DATABASE_URL = url.href;
execFileSync(process.execPath, ["migrate.mjs"], {
  stdio: "inherit",
});
const db = new PrismaClient();
try {
  await db.$executeRaw`TRUNCATE seatflow_test_01."User", seatflow_test_01."Venue" CASCADE`;
  await seedSeats(db, true);
  await seedCatalog(db);
  await seedCatalog(db);
  console.log("TEST-01: 40석 초기화 완료");
} finally {
  await db.$disconnect();
}
if (process.argv.includes("--reset-only")) process.exit(0);

process.env.STRIPE_TEST_SECRET_KEY = "";
process.env.STRIPE_TEST_WEBHOOK_SECRET = "";
const queue = process.argv.includes("--queue");
if (
  !["localhost", "127.0.0.1"].includes(new URL(process.env.REDIS_URL).hostname)
)
  throw Error("로컬 Redis 전용");
process.env.TEST_QUEUE_NAMESPACE = crypto.randomUUID();
process.env.TEST_QUEUE_SECONDS = queue ? "20" : "";
const operations = process.argv.includes("--operations");
const fixture = operations
  ? await (await import("./tests/stripe-fixture.mjs")).paymentFixture()
  : null;
const browser = process.argv.includes("--browser");
// Exercise the real S3 request without touching the shared bucket or using AWS keys.
const storage = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  const valid =
    req.method === "PUT" &&
    /^\/seungjuh\/seatflow-local\/posters\/[a-f0-9]{64}\.png$/.test(
      req.url.split("?")[0],
    ) &&
    req.headers["content-type"] === "image/png" &&
    bytes.subarray(1, 4).toString() === "PNG";
  res.writeHead(valid ? 200 : 403).end();
});
storage.listen(0, "127.0.0.1");
await once(storage, "listening");
Object.assign(process.env, {
  POSTER_ENV: "local",
  POSTER_S3_ACCESS_KEY_ID: "test",
  POSTER_S3_SECRET_ACCESS_KEY: "test",
  AWS_ENDPOINT_URL_S3: "http://127.0.0.1:" + storage.address().port,
});
const api = fork("src/main.ts", [], {
  env: {
    ...process.env,
    PORT: "0",
    NODE_ENV: "test",
    TEST_HOLD_SECONDS: process.argv.includes("--live")
      ? "6"
      : browser
        ? "10"
        : "2",
  },
});
try {
  const [{ url: endpoint }] = await Promise.race([
    once(api, "message"),
    once(api, "exit").then(() => {
      throw Error("테스트 API 시작 실패");
    }),
    new Promise((_, reject) =>
      setTimeout(() => reject(Error("테스트 API 시간 초과")), 20000).unref(),
    ),
  ]);
  const result = spawn(
    browser ? process.execPath : "pnpm",
    browser
      ? [
          queue
            ? "tests/queue.browser.mjs"
            : operations
              ? "tests/operations.browser.mjs"
              : process.argv.includes("--live")
                ? "tests/live.browser.mjs"
                : process.argv.includes("--studio")
                  ? "tests/studio.browser.mjs"
                  : "tests/holds.browser.mjs",
        ]
      : ["exec", "vitest", "run"],
    {
      cwd: "../..",
      stdio: "inherit",
      env: { ...process.env, TEST_API: endpoint },
    },
  );
  const [code] = await once(result, "exit");
  process.exitCode = code ?? 1;
  if (!browser && code === 0) {
    const { verifyCleanup } = await import("./tests/demo.mjs");
    try {
      await verifyCleanup(db);
    } finally {
      (await import("./src/queue.ts")).redis.disconnect();
      await db.$disconnect();
    }
  }
} finally {
  api.kill();
  fixture?.close();
  storage.close();
}
