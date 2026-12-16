import "dotenv/config";
import { execFileSync, fork, spawnSync } from "node:child_process";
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

const browser = process.argv.includes("--browser");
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
  const result = spawnSync(
    browser ? process.execPath : "pnpm",
    browser
      ? [
          process.argv.includes("--live")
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
  process.exitCode = result.status ?? 1;
} finally {
  api.kill();
}
