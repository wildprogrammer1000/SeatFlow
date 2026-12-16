import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { seedSeats, seedCatalog } from "./src/seed.ts";
const db = new PrismaClient();
try {
  await seedSeats(db);
  await seedCatalog(db);
} finally {
  await db.$disconnect();
}
