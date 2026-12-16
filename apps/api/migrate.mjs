import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { execFileSync } from "node:child_process";
const db = new PrismaClient();
const migrate = (...args) =>
  execFileSync("pnpm", ["exec", "prisma", "migrate", ...args], {
    stdio: "inherit",
  });
try {
  // P0 used db push. Adopt only the known legacy schema, without resetting its seats.
  const tables =
    await db.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema()`;
  if (tables.length === 1 && tables[0].table_name === "Seat") {
    await db.$queryRaw`SELECT id,"heldUntil" FROM "Seat" LIMIT 0`;
    migrate("resolve", "--applied", "0001_baseline");
  }
} finally {
  await db.$disconnect();
}
migrate("deploy");
