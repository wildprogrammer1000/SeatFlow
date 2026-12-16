import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { execFileSync, fork } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

const url = new URL(process.env.DATABASE_URL);
for (const u of [url, new URL(process.env.REDIS_URL)])
  assert(["localhost", "127.0.0.1"].includes(u.hostname), "local only");
url.searchParams.set("schema", "seatflow_load_01");
url.searchParams.set("connection_limit", "4");
Object.assign(process.env, {
  DATABASE_URL: url.href,
  NODE_ENV: "test",
  BIND_HOST: "127.0.0.1",
  PORT: "0",
  LOAD_METRICS: "1",
  STRIPE_TEST_SECRET_KEY: "",
  STRIPE_TEST_WEBHOOK_SECRET: "",
});
execFileSync(process.execPath, ["migrate.mjs"], { stdio: "inherit" });
const db = new PrismaClient();
let child,
  locks = [];
const rows = [],
  summaries = [];
const repeat = process.argv.includes("--repeat");
const prefix = "../../portfolio/load" + (repeat ? "-repeat" : "");
const tokens = Array.from({ length: 1000 }, () =>
  randomBytes(32).toString("hex"),
);
const pct = (sample, p = 0.95) =>
  Math.round(
    [...sample].sort((a, b) => a - b)[Math.ceil(sample.length * p) - 1] * 100,
  ) / 100;
const pool = async (list, count, fn) => {
  let next = 0;
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (next < list.length) await fn(list[next++]);
    }),
  );
};
try {
  const [target] = await db.$queryRaw`SELECT current_schema() AS name`;
  assert.equal(target.name, "seatflow_load_01");
  await db.$executeRaw`TRUNCATE seatflow_load_01."User",seatflow_load_01."Venue" CASCADE`;
  await db.user.createMany({
    data: tokens.map((_, i) => ({
      id: "u" + i,
      username: "loaduser" + i,
      name: "load",
      passwordHash: "disabled",
    })),
  });
  await db.session.createMany({
    data: tokens.map((t, i) => ({
      digest: createHash("sha256").update(t).digest("hex"),
      userId: "u" + i,
      expiresAt: new Date(Date.now() + 3600000),
    })),
  });
  await db.performance.create({
    data: {
      id: "load",
      title: "load",
      description: "",
      genre: "load",
      minutes: 60,
      organizerId: "u0",
    },
  });
  await db.venue.create({
    data: {
      id: "load",
      name: "load",
      layouts: { create: { id: "load", version: 1 } },
    },
  });
  await db.$executeRaw`INSERT INTO "LayoutSeat"(id,"layoutId",label,grade,row,col) SELECT i::text,'load',i::text,'A',i/100+1,i%100+1 FROM generate_series(0,9999) AS i`;
  await db.layoutVersion.update({
    where: { id: "load" },
    data: { publishedAt: new Date() },
  });
  child = fork("src/main.ts");
  child.on("message", (msg) => {
    if (msg.lockMs !== undefined) locks.push(msg.lockMs);
  });
  const [{ url: base }] = await once(child, "message");
  assert.equal(new URL(base).hostname, "127.0.0.1");
  const run = async (n, pattern, round, limit) => {
    const id = randomUUID(),
      path = "/showtimes/" + id;
    await db.showtime.create({
      data: {
        id,
        queueLimit: limit,
        layoutId: "load",
        performanceId: "load",
        opensAt: new Date(Date.now() - 1000),
        startsAt: new Date(Date.now() + 3600000),
      },
    });
    await db.$executeRaw`INSERT INTO "ShowSeat"(id,"showtimeId","layoutId","seatId",price) SELECT ${id}||'-'||id,${id},'load',id,10000 FROM "LayoutSeat"`;
    async function post(i, route, body) {
      const res = await fetch(base + route, {
        method: "POST",
        headers: {
          cookie: "sf_session=" + tokens[i],
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    }
    const sample = Array.from({ length: n }, (_, i) => ({ i }));
    const queue = (i, action) => post(i, path + "/queue", { action });
    locks = [];
    const start = performance.now();
    if (limit) {
      await pool(sample, 32, async (v) => {
        const r = await queue(v.i, "join");
        assert.equal(r.status, 200);
        v.rank = r.body.position;
      });
      sample.sort((a, b) => a.rank - b.rank);
    }
    // All users are registered before the first slot is released. Poll only the
    // front of the FIFO to isolate admission wait from background polling load.
    await pool(sample, limit || n, async (v) => {
      if (limit && v.rank) {
        const deadline = performance.now() + 90000;
        while (true) {
          const attempt = await queue(v.i, "join");
          assert.equal(attempt.status, 200);
          if (attempt.body.admitted) break;
          assert(performance.now() < deadline, "queue timeout");
          await wait(25);
        }
      }
      const before = performance.now();
      v.wait = limit ? Math.round(before - start) : 0;
      const r = await post(v.i, path + "/holds", {
        seatIds: [id + "-" + (pattern === "hot" ? 0 : v.i)],
        requestId: randomUUID(),
      });
      v.ms = Math.round((performance.now() - before) * 100) / 100;
      v.status = r.status;
      if (r.status === 201) v.hold = r.body.hold.id;
      if (limit) assert.equal((await queue(v.i, "leave")).status, 200);
    });
    const lockSample = locks;
    locks = [];
    const won = sample.filter((v) => v.hold);
    await pool(won, 8, async (v) => {
      const r = await post(v.i, "/holds/" + v.hold + "/checkout", {
        method: "CARD",
      });
      assert.equal(r.body.status, "PAID");
    });
    const issued = await db.orderItem.findMany({
      where: { order: { hold: { showtimeId: id } }, ticketId: { not: null } },
      select: { showSeatId: true },
    });
    const duplicates =
      issued.length - new Set(issued.map((i) => i.showSeatId)).size;
    const summary = {
      n,
      pattern,
      round,
      limit,
      wait95: pct(sample.map((v) => v.wait)),
      hold95: pct(sample.map((v) => v.ms)),
      lock95: pct(lockSample),
      conflicts: sample.filter((v) => v.status === 409).length,
      errors: sample.filter((v) => v.status >= 500).length,
      sold: issued.length,
      duplicates,
    };
    console.log(JSON.stringify(summary));
    summaries.push(summary);
    rows.push({
      summary,
      lockSample,
      requests: sample.map(({ hold, ...v }) => v),
    });
    writeFileSync(prefix + "-raw.json.gz", gzipSync(JSON.stringify(rows)));
    writeFileSync(
      prefix + "-summary.json",
      JSON.stringify(summaries, null, 2) + "\n",
    );
    assert.equal(duplicates, 0);
    assert.equal(won.length, issued.length);
    if (limit) {
      assert.equal(issued.length, pattern === "hot" ? 1 : n);
      assert.equal(summary.conflicts + issued.length, n);
    }
  };
  if (!repeat) await run(500, "spread", 0, 0);
  for (const n of repeat ? [500] : [100, 500, 1000])
    for (const pattern of ["hot", "spread"])
      for (let round = 1; round <= 3; round++) await run(n, pattern, round, 12);
} finally {
  child?.kill();
  await db.$disconnect();
}
