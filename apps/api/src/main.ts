import "reflect-metadata";
import type { IncomingMessage, ServerResponse } from "node:http";
import "dotenv/config";
import {
  Controller,
  Get,
  Module,
  Post,
  Param,
  ConflictException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { attachLive } from "./live";
import { sweepDemos } from "./demo";
import { expireDue } from "./holds";
import { sessionId, db, CatalogController } from "./catalog";
import { reconcile } from "./orders";
import { secureOperators } from "./operator";
import { seedSeats } from "./seed";
import { redis } from "./queue";
@Controller()
class AppController {
  @Get("health") async health() {
    await db.$queryRaw`SELECT 1`;
    return { database: "ok", redis: await redis.ping() };
  }
  @Get("seats") async seats() {
    return db.$queryRaw`SELECT id, COALESCE("heldUntil" > NOW(),false) AS held FROM "Seat" ORDER BY id`;
  }
  @Post("seats/:id/hold") async hold(@Param("id") id: string) {
    const count =
      await db.$executeRaw`UPDATE "Seat" SET "heldUntil"= NOW()+interval '60 seconds' WHERE id=${id} AND ("heldUntil" IS NULL OR "heldUntil" <= NOW())`;
    if (!count) throw new ConflictException("선점할 수 없는 좌석입니다.");
    return { id };
  }
}
@Module({ controllers: [AppController, CatalogController] })
class AppModule {}
async function bootstrap() {
  const app = await NestFactory.create<
    import("@nestjs/platform-express").NestExpressApplication
  >(AppModule, { rawBody: true });
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    res.setHeader("Cache-Control", "no-store");
    if (
      process.env.SAME_ORIGIN_ONLY === "true" &&
      req.method === "POST" &&
      req.headers.origin !== undefined &&
      req.headers.origin !==
        (process.env.SITE_URL ?? "https://seatflow.seungjuh.com")
    ) {
      res.writeHead(403).end();
      return;
    }
    next();
  });
  app.useBodyParser("json", { limit: "5mb" });
  const port = Number(process.env.PORT);
  if (!process.env.SAME_ORIGIN_ONLY)
    app.enableCors({
      origin: [
        "http://127.0.0.1:" + (port - 1000),
        "http://localhost:" + (port - 1000),
      ],
    });
  await secureOperators(db);
  await seedSeats(db);
  // End legacy shared audience sessions before accepting requests.
  await db.session.deleteMany({
    where: { userId: { in: ["guest", "guest2"] } },
  });
  const sweep = async () => {
    try {
      await sweepDemos(db);
    } catch (error) {
      console.error("체험 세션 정리 실패", error);
    } finally {
      setTimeout(sweep, 5 * 60_000).unref();
    }
  };
  void sweep();
  attachLive(app.getHttpServer(), db, sessionId);
  await app.listen(port, process.env.BIND_HOST || "127.0.0.1");
  const run = async () => {
    try {
      await Promise.all([expireDue(db), reconcile(db)]);
    } catch (error) {
      console.error("결제 조회 실패", error);
    } finally {
      setTimeout(run, 1000).unref();
    }
  };
  void run();
  process.send?.({ url: await app.getUrl() });
}
bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
