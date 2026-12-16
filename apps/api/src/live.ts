import { requirePass } from "./queue";
import { EventEmitter } from "node:events";
import type { Server as HttpServer } from "node:http";
import type { Inventory, PrismaClient } from "@prisma/client";
import { Server } from "socket.io";

type Change = {
  showId: string;
  revision: number;
  changes: { id: string; status: Inventory }[];
};
const events = new EventEmitter();
export function committed(change: Change) {
  events.emit("inventory", change);
}

export function attachLive(
  http: HttpServer,
  db: PrismaClient,
  digest: (cookie: string) => string,
) {
  const io = new Server(http, {
    path: "/live",
    addTrailingSlash: false,
    transports: ["websocket"],
    serveClient: false,
    maxHttpBufferSize: 2048,
    pingInterval: 10000,
    pingTimeout: 6000,
    allowRequest(req, done) {
      const origin = req.headers.origin;
      const allowed = process.env.SAME_ORIGIN_ONLY
        ? origin === (process.env.SITE_URL ?? "https://seatflow.seungjuh.com")
        : !!origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
      done(null, allowed);
    },
  });
  const room = (id: string) => "show:" + id;
  io.use(async (socket, next) => {
    try {
      const id = socket.handshake.auth.showId;
      if (typeof id !== "string" || !id || id.length > 128) throw Error();
      const session = digest(socket.request.headers.cookie ?? "");
      const viewer = await db.session.findFirst({
        where: {
          digest: session,
          expiresAt: { gt: new Date() },
          user: { role: "AUDIENCE" },
        },
        select: { userId: true },
      });
      if (!viewer) throw Error();
      socket.data.session = session;
      const show = await db.showtime.findFirst({
        where: { id, performance: { visible: true, deleted: false } },
        select: { id: true, queueLimit: true, queueEpoch: true },
      });
      if (!show) throw Error();
      const ms = await requirePass(show, viewer.userId);
      socket.data.expires = ms ? Date.now() + ms : Infinity;
      socket.data.epoch = show.queueEpoch;
      socket.data.showId = id;
      next();
    } catch {
      next(Error("회차에 연결할 수 없습니다."));
    }
  });
  io.on("connection", async (socket) => {
    const id: string = socket.data.showId;
    try {
      // Join before reading the head so the initial HTTP/subscribe gap is covered.
      await socket.join(room(id));
      const head = await db.showtime.findUniqueOrThrow({
        where: { id },
        select: { revision: true },
      });
      socket.emit("head", { showId: id, revision: head.revision });
    } catch {
      socket.disconnect(true);
    }
  });
  const send = (event: Change) =>
    io.to(room(event.showId)).emit("seats", event);
  events.on("inventory", send);
  // A small high-water mark detects even a lost final event, without seat polling.
  const check = async () => {
    const sockets = [...io.sockets.sockets.values()];
    const ids = [...new Set(sockets.map((s) => s.data.showId as string))];
    if (!ids.length) return;
    const sessions = await db.session.findMany({
      where: {
        digest: {
          in: [...new Set(sockets.map((s) => s.data.session as string))],
        },
        expiresAt: { gt: new Date() },
        user: { role: "AUDIENCE" },
      },
      select: { digest: true },
    });
    const valid = new Set(sessions.map((s) => s.digest));
    for (const socket of sockets)
      if (!valid.has(socket.data.session)) socket.disconnect(true);
    const shows = await db.showtime.findMany({
      where: {
        id: { in: ids },
        performance: { visible: true, deleted: false },
      },
      select: { id: true, revision: true, queueEpoch: true },
    });
    const epochs = new Map(shows.map((s) => [s.id, s.queueEpoch]));
    for (const socket of sockets)
      if (
        socket.data.expires <= Date.now() ||
        epochs.get(socket.data.showId) !== socket.data.epoch
      )
        socket.disconnect(true);
    const active = new Set(shows.map((s) => s.id));
    for (const id of ids)
      if (!active.has(id)) io.in(room(id)).disconnectSockets();
    for (const { id, revision } of shows)
      io.to(room(id)).emit("head", { showId: id, revision });
  };
  const timer = setInterval(
    () => void check().catch((e) => console.error("회차 동기화 실패", e)),
    5000,
  );
  timer.unref();
  http.once("close", () => {
    clearInterval(timer);
    events.off("inventory", send);
  });
}
