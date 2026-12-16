import "dotenv/config";
import { execFileSync, fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const url = new URL(process.env.DATABASE_URL);
for (const u of [url, new URL(process.env.REDIS_URL)])
  assert(["localhost", "127.0.0.1"].includes(u.hostname));
url.searchParams.set("schema", "seatflow_test_01");
Object.assign(process.env, {
  DATABASE_URL: url.href,
  NODE_ENV: "test",
  BIND_HOST: "127.0.0.1",
  PORT: "0",
  TEST_QUEUE_SECONDS: "4",
  TEST_QUEUE_NAMESPACE: randomUUID(),
  STRIPE_TEST_SECRET_KEY: "",
  STRIPE_TEST_WEBHOOK_SECRET: "",
});
const db = new PrismaClient();
const dir = mkdtempSync("./.rollback-");
let child, base;
async function start(file = "src/main.ts", redis = process.env.REDIS_URL) {
  child = fork(file, [], {
    env: {
      ...process.env,
      REDIS_URL: redis,
      ...(file.startsWith(dir)
        ? { TSX_TSCONFIG_PATH: dir + "/tsconfig.json" }
        : {}),
    },
  });
  const [msg] = await Promise.race([
    once(child, "message"),
    once(child, "exit").then(() => {
      throw Error("API startup failed");
    }),
  ]);
  base = msg.url;
}
async function stop() {
  const exit = once(child, "exit");
  child.kill("SIGKILL");
  await exit;
  child = null;
}
const request = (cookie, path, body) =>
  fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
async function json(response) {
  const res = await response;
  assert.equal(res.ok, true, res.status + " " + res.url);
  return res.json();
}
const login = async (username) =>
  (
    await request("", "/auth/login", { username, password: "seatflow-demo" })
  ).headers
    .get("set-cookie")
    .split(";")[0];
const path = "/showtimes/midnight-2";
const join = (cookie) =>
  json(request(cookie, path + "/queue", { action: "join" }));
const hold = (cookie) =>
  request(cookie, path + "/holds", {
    seatIds: ["midnight-2-A1"],
    requestId: randomUUID(),
  });
try {
  await start();
  const [a, b, host] = await Promise.all(
    ["guest", "guest2", "host"].map(login),
  );
  const configure = (limit) =>
    json(
      request(host, "/admin/studio", {
        action: "queue",
        id: "midnight",
        showId: "midnight-2",
        limit,
      }),
    );
  await configure(1);
  assert((await join(a)).admitted);
  assert.equal((await join(b)).position, 1);
  await stop();
  await start();
  assert.equal((await join(b)).position, 1);
  await wait(4200);
  assert.equal((await hold(a)).status, 429);
  assert((await join(b)).admitted);
  console.log(
    "Restart retained queue; expired grant rejected; next user admitted",
  );
  const { hold: current } = await json(hold(b));
  const order = await json(
    request(b, "/holds/" + current.id + "/checkout", {
      method: "CARD",
      scenario: "DELAY",
    }),
  );
  assert.equal(order.status, "PENDING");
  await stop();
  await start("src/main.ts", "redis://127.0.0.1:1");
  assert.equal((await hold(a)).status, 503);
  assert.equal(
    (await json(request(b, "/orders/" + order.id))).receipt.status,
    "PENDING",
  );
  console.log(
    "Redis unavailable: new hold failed closed, order still readable",
  );
  await stop();
  await start();
  for (let i = 0; i < 30; i++) {
    if (
      (await json(request(b, "/orders/" + order.id))).receipt.status === "PAID"
    )
      break;
    await wait(500);
  }
  const paid = await json(request(b, "/orders/" + order.id));
  assert.equal(paid.receipt.status, "PAID");
  assert.equal(
    await db.orderItem.count({
      where: { orderId: order.id, ticketId: { not: null } },
    }),
    1,
  );
  console.log(
    "Worker recovered delayed payment after kill, exactly one ticket",
  );
  await configure(0);
  await stop();
  // Run Phase 7 API source against the forward-compatible migrated test schema.
  const ref = "0fc0f6a";
  writeFileSync(
    dir + "/tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        target: "ES2022",
      },
      include: ["*.ts"],
    }),
  );
  const names = execFileSync(
    "git",
    ["ls-tree", "--full-tree", "--name-only", ref + ":apps/api/src"],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n");
  for (const name of names.filter((n) => n.endsWith(".ts")))
    writeFileSync(
      dir + "/" + name,
      execFileSync("git", ["show", ref + ":apps/api/src/" + name]),
    );
  await start(dir + "/main.ts");
  assert.equal((await json(request("", "/health"))).database, "ok");
  const previous = await json(
    request(b, path + "/seats?booking=" + current.id),
  );
  assert.equal(
    previous.receipt.items[0].ticketId,
    paid.receipt.items[0].ticketId,
  );
  await stop();
  await start();
  assert.equal(
    (await json(request(b, "/orders/" + order.id))).receipt.items[0].ticketId,
    paid.receipt.items[0].ticketId,
  );
  console.log("Phase 7 API rollback and Phase 8 restart retained ticket");
} finally {
  child?.kill();
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
}
