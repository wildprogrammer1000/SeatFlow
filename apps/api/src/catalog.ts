import { production } from "./operator";
import { line, requirePass } from "./queue";
import { change, studio } from "./studio";
import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma, PrismaClient, type Role } from "@prisma/client";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { provider } from "./payments";
import {
  orderStatus,
  admit,
  cancel,
  wake,
  checkout,
  receipt,
  bookings,
} from "./orders";
import { acquire, expireDue, inspectHold, mine, withShow } from "./holds";
import { hashPassword, verifyPassword } from "./password";
export const db = new PrismaClient();
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const usernameSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_]{3,24}$/)
  .toLowerCase();
const usernameHint = "아이디는 영문, 숫자, 밑줄(_)로 3~24자까지 입력하세요.";
const demoIds = new Set(["guest", "guest2", "host", "staff"]);
const publicUser = { id: true, name: true, username: true, role: true };
type ResponseHeaders = { setHeader(name: string, value: string): void };
function setCookie(res: ResponseHeaders, value: string) {
  res.setHeader(
    "Set-Cookie",
    `sf_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${value ? 28800 : 0}${production ? "; Secure" : ""}`,
  );
}
export function sessionId(cookie = "") {
  return digest(
    cookie.match(/(?:^|;\s*)sf_session=([a-f0-9]{64})(?:;|$)/)?.[1] ?? "",
  );
}
async function authorize(cookie: string, role?: Role) {
  const session = await db.session.findUnique({
    where: { digest: sessionId(cookie) },
    select: {
      displayName: true,
      expiresAt: true,
      user: { select: publicUser },
    },
  });
  if (!session || session.expiresAt <= new Date())
    throw new UnauthorizedException("로그인이 필요합니다.");
  if (role && session.user.role !== role)
    throw new ForbiddenException("권한이 없습니다.");
  const username = session.user.id.startsWith("demo:")
    ? session.user.id.split(":")[1]!
    : session.user.username;
  return {
    ...session.user,
    username,
    name: session.displayName ?? session.user.name,
  };
}
const summary = {
  layout: { select: { venue: { select: { name: true } } } },
  seats: { select: { price: true, status: true } },
};
type Show = {
  queueLimit: number;
  id: string;
  startsAt: Date;
  opensAt: Date;
  paused: boolean;
  closesAt: Date | null;
  layout: { venue: { name: string } };
  seats: { price: number; status: string }[];
};
function describe(show: Show, now: Date) {
  const remaining = show.seats.filter((s) => s.status === "AVAILABLE").length;
  return {
    id: show.id,
    queueLimit: show.queueLimit,
    venue: show.layout.venue.name,
    startsAt: show.startsAt,
    opensAt: show.opensAt,
    remaining,
    total: show.seats.length,
    minPrice: show.seats.length
      ? show.seats.reduce((min, s) => Math.min(min, s.price), Infinity)
      : null,
    status:
      show.paused || now >= (show.closesAt ?? show.startsAt)
        ? "CLOSED"
        : now < show.opensAt
          ? "UPCOMING"
          : remaining || show.seats.some((s) => s.status === "HELD")
            ? "OPEN"
            : "SOLD_OUT",
  };
}
async function startSession(
  tx: Prisma.TransactionClient,
  userId: string,
  cookie: string,
) {
  const token = randomBytes(32).toString("hex");
  await tx.session.deleteMany({
    where: {
      OR: [{ digest: sessionId(cookie) }, { expiresAt: { lte: new Date() } }],
    },
  });
  await tx.session.create({
    data: {
      digest: digest(token),
      userId,
      expiresAt: new Date(Date.now() + 28800000),
    },
  });
  return token;
}
@Controller()
export class CatalogController {
  @Post("auth/check-username")
  @HttpCode(200)
  async checkUsername(@Body() body: unknown) {
    const input = z.object({ username: usernameSchema }).safeParse(body);
    if (!input.success) throw new BadRequestException(usernameHint);
    const { username } = input.data;
    const existing = await db.user.findUnique({
      where: { username },
      select: { id: true },
    });
    return { username, available: !existing };
  }
  @Post("auth/signup")
  async signup(
    @Body() body: unknown,
    @Headers("cookie") cookie: string,
    @Res({ passthrough: true }) res: ResponseHeaders,
  ) {
    const input = z
      .object({
        username: usernameSchema,
        password: z
          .string()
          .min(8)
          .max(128)
          .refine((value) => value.trim().length > 0),
        name: z.string().trim().min(1).max(30),
      })
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException(
        input.error.issues[0]?.path[0] === "username"
          ? usernameHint
          : "이름(1~30자)과 비밀번호(8~128자)를 확인하세요.",
      );
    const { username, name, password } = input.data;
    const passwordHash = await hashPassword(password);
    const { profile, token } = await db
      .$transaction(async (tx) => {
        const profile = await tx.user.create({
          data: {
            id: randomUUID(),
            username,
            name,
            passwordHash,
            role: "AUDIENCE",
          },
          select: publicUser,
        });
        return { profile, token: await startSession(tx, profile.id, cookie) };
      })
      .catch((error) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
          throw new ConflictException("이미 사용 중인 아이디입니다.");
        throw error;
      });
    setCookie(res, token);
    return profile;
  }
  @Post("auth/login")
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Headers("cookie") cookie: string,
    @Res({ passthrough: true }) res: ResponseHeaders,
  ) {
    const input = z
      .object({
        username: usernameSchema,
        password: z.string().min(1).max(128),
      })
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException("아이디와 비밀번호를 확인하세요.");
    const user = await db.user.findUnique({
      where: { username: input.data.username },
      select: { ...publicUser, passwordHash: true },
    });
    if (
      !user ||
      (production &&
        user.role !== "AUDIENCE" &&
        input.data.password === "seatflow-demo") ||
      !(await verifyPassword(input.data.password, user.passwordHash))
    )
      throw new UnauthorizedException("아이디 또는 비밀번호가 맞지 않습니다.");
    if (user.id === "guest" || user.id === "guest2") {
      const id = "demo:" + user.id + ":" + randomUUID();
      const token = await db.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id,
            username: "d_" + randomBytes(11).toString("hex"),
            name: user.name,
            role: "AUDIENCE",
            passwordHash: "!",
          },
        });
        return startSession(tx, id, cookie);
      });
      setCookie(res, token);
      return { id, username: user.username, name: user.name, role: "AUDIENCE" };
    }
    setCookie(
      res,
      await db.$transaction(async (tx) => {
        // Serialize session issuance with password changes, including CLI resets.
        const matching = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM "User" WHERE id=${user.id} AND "passwordHash"=${user.passwordHash} FOR UPDATE`;
        if (!matching.length)
          throw new UnauthorizedException("다시 로그인하세요.");
        return startSession(tx, user.id, cookie);
      }),
    );
    const { passwordHash, ...profile } = user;
    return profile;
  }
  @Post("auth/profile")
  @HttpCode(200)
  async updateProfile(
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    const user = await authorize(cookie);
    const input = z
      .strictObject({
        id: z.literal(user.id),
        name: z.string().trim().min(1).max(30),
      })
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException("계정과 이름(1~30자)을 확인하세요.");
    const { name } = input.data;
    if (demoIds.has(user.id) || user.id.startsWith("demo:")) {
      // Shared demo credentials must not let one visitor rename everyone's account.
      await db.session.update({
        where: { digest: sessionId(cookie) },
        data: { displayName: name },
      });
      return { ...user, name };
    }
    return db.user.update({
      where: { id: user.id },
      data: { name },
      select: publicUser,
    });
  }

  @Post("auth/password")
  @HttpCode(200)
  async changePassword(
    @Res({ passthrough: true }) res: ResponseHeaders,
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    const user = await authorize(cookie);
    if (demoIds.has(user.id) || user.id.startsWith("demo:"))
      throw new ForbiddenException(
        "체험 계정의 비밀번호는 변경할 수 없습니다.",
      );
    const input = z
      .strictObject({
        id: z.literal(user.id),
        current: z.string().min(1).max(128),
        password: z
          .string()
          .min(8)
          .max(128)
          .refine((value) => !!value.trim()),
      })
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException("새 비밀번호는 8~128자로 입력하세요.");
    const { current, password } = input.data;
    const { passwordHash } = await db.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (!(await verifyPassword(current, passwordHash)))
      throw new BadRequestException("현재 비밀번호가 맞지 않습니다.");
    if (current === password)
      throw new BadRequestException("현재와 다른 비밀번호를 입력하세요.");
    const next = await hashPassword(password);
    const token = await db.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: user.id, passwordHash },
        data: { passwordHash: next },
      });
      if (!updated.count)
        throw new ConflictException("비밀번호가 이미 변경되었습니다.");
      const active = await tx.session.deleteMany({
        where: {
          userId: user.id,
          digest: sessionId(cookie),
          expiresAt: { gt: new Date() },
        },
      });
      if (!active.count) throw new UnauthorizedException("다시 로그인하세요.");
      await tx.session.deleteMany({ where: { userId: user.id } });
      return startSession(tx, user.id, cookie);
    });
    setCookie(res, token);
    return { ok: true };
  }
  @Post("auth/logout")
  @HttpCode(200)
  async logout(
    @Headers("cookie") cookie: string,
    @Res({ passthrough: true }) res: ResponseHeaders,
  ) {
    await db.session.deleteMany({ where: { digest: sessionId(cookie) } });
    setCookie(res, "");
    return { ok: true };
  }
  @Get("auth/me") me(@Headers("cookie") cookie: string) {
    return authorize(cookie);
  }
  @Get("admin/studio") async workspace(@Headers("cookie") cookie: string) {
    return studio(db, (await authorize(cookie, "ORGANIZER")).id);
  }
  @Post("admin/studio") @HttpCode(200) async edit(
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    return change(db, (await authorize(cookie, "ORGANIZER")).id, body);
  }
  @Get("admin/performances") async admin(@Headers("cookie") cookie: string) {
    const user = await authorize(cookie, "ORGANIZER");
    return db.performance.findMany({
      where: { organizerId: user.id, deleted: false },
      select: { id: true, title: true },
    });
  }
  @Get("staff/showtimes") async assigned(@Headers("cookie") cookie: string) {
    const user = await authorize(cookie, "STAFF");
    return db.showtime.findMany({
      where: { staff: { some: { id: user.id } } },
      select: {
        id: true,
        startsAt: true,
        performance: { select: { title: true, minutes: true } },
        layout: { select: { venue: { select: { name: true } } } },
      },
      orderBy: { startsAt: "asc" },
    });
  }
  @Get("performances") async list(@Query() query: unknown) {
    const input = z
      .object({
        q: z.string().trim().max(80).default(""),
        date: z.iso.date().optional(),
      })
      .safeParse(query);
    if (!input.success)
      throw new BadRequestException("검색어 또는 날짜를 확인하세요.");
    const { q, date } = input.data;
    const start = date ? new Date(date + "T00:00:00+09:00") : null;
    const now = new Date();
    const where = {
      startsAt: start
        ? { gte: start, lt: new Date(start.getTime() + 86400000) }
        : { gt: now },
    };
    await expireDue(db);
    const results = await db.performance.findMany({
      where: {
        visible: true,
        deleted: false,
        shows: { some: where },
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { genre: { contains: q, mode: "insensitive" } },
        ],
      },
      include: {
        shows: { where, include: summary, orderBy: { startsAt: "asc" } },
      },
    });
    return results
      .map(({ organizerId, shows, ...item }) => ({
        ...item,
        shows: shows.map((s) => describe(s, now)),
      }))
      .sort(
        (a, b) =>
          a.shows[0]!.startsAt.getTime() - b.shows[0]!.startsAt.getTime(),
      );
  }
  @Get("performances/:id") async detail(@Param("id") id: string) {
    await expireDue(db);
    const item = await db.performance.findUnique({
      where: { id, visible: true, deleted: false },
      include: { shows: { include: summary, orderBy: { startsAt: "asc" } } },
    });
    if (!item) throw new NotFoundException("공연을 찾을 수 없습니다.");
    const { organizerId, shows, ...info } = item;
    const now = new Date();
    return { ...info, shows: shows.map((s) => describe(s, now)) };
  }
  @Post("payments/stripe")
  @HttpCode(200)
  notify(
    @Req() req: { rawBody: Buffer },
    @Headers("stripe-signature") signature: string,
  ) {
    return wake(db, req.rawBody, signature);
  }
  @Post("orders/:id/cancel")
  @HttpCode(200)
  async cancelOrder(
    @Param("id") id: string,
    @Headers("cookie") cookie: string,
  ) {
    return cancel(db, id, (await authorize(cookie, "AUDIENCE")).id);
  }
  @Post("staff/showtimes/:id/admit")
  @HttpCode(200)
  async scan(
    @Param("id") id: string,
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    return admit(db, id, (await authorize(cookie, "STAFF")).id, body);
  }
  @Get("tickets")
  async tickets(@Headers("cookie") cookie: string) {
    const { id: userId } = await authorize(cookie, "AUDIENCE");
    return bookings(db, userId, true);
  }
  @Get("orders/:id")
  async status(@Param("id") id: string, @Headers("cookie") cookie: string) {
    return orderStatus(db, id, (await authorize(cookie, "AUDIENCE")).id);
  }
  @Get("orders")
  async history(@Headers("cookie") cookie: string) {
    return bookings(db, (await authorize(cookie, "AUDIENCE")).id, false);
  }
  @Post("holds/:id/checkout")
  @HttpCode(200)
  async pay(
    @Param("id") id: string,
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    return checkout(db, id, (await authorize(cookie, "AUDIENCE")).id, body);
  }
  @Post("showtimes/:id/queue")
  @HttpCode(200)
  async queue(
    @Param("id") id: string,
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    const user = await authorize(cookie, "AUDIENCE");
    const input = z
      .object({ action: z.enum(["join", "leave"]) })
      .safeParse(body);
    if (!input.success)
      throw new BadRequestException("대기 요청을 확인하세요.");
    const show = await db.showtime.findFirst({
      where: { id, performance: { visible: true, deleted: false } },
    });
    if (!show) throw new NotFoundException("회차를 찾을 수 없습니다.");
    if (
      input.data.action === "join" &&
      (show.paused ||
        show.opensAt > new Date() ||
        (show.closesAt ?? show.startsAt) <= new Date())
    )
      throw new ConflictException("판매 중인 회차가 아닙니다.");
    return line(show, input.data.action, user.id);
  }
  @Get("admin/showtimes/:id/queue")
  async monitor(@Param("id") id: string, @Headers("cookie") cookie: string) {
    const owner = await authorize(cookie, "ORGANIZER");
    const show = await db.showtime.findFirst({
      where: { id, performance: { organizerId: owner.id, deleted: false } },
    });
    if (!show) throw new NotFoundException("담당 회차를 찾을 수 없습니다.");
    const { active, waiting, limit } = await line(show, "stats");
    return { active, waiting, limit };
  }
  @Get("showtimes/:id/seats") async seats(
    @Query("booking") booking: string | undefined,
    @Param("id") id: string,
    @Headers("cookie") cookie: string,
  ) {
    const user = await authorize(cookie, "AUDIENCE");
    return withShow(db, id, async (tx, serverNow, schedule, apply) => {
      const result = await receipt(
        tx,
        apply,
        user.id,
        id,
        typeof booking === "string" ? booking : undefined,
      );
      const hold = await mine(tx, id, user.id);
      const remainingMs =
        result || hold ? 0 : await requirePass(schedule, user.id);
      const show = await tx.showtime.findUnique({
        where: { id },
        include: {
          layout: { select: { plan: true, venue: { select: { name: true } } } },
          performance: { select: { visible: true } },
        },
      });
      if (!show?.performance.visible)
        throw new NotFoundException("회차를 찾을 수 없습니다.");
      // A single join avoids a composite-key OR expression per seat on large layouts.
      const seats = await tx.$queryRaw<
        Array<{
          id: string;
          label: string;
          grade: string;
          row: number;
          col: number;
          price: number;
          status: string;
        }>
      >`
        SELECT s.id,l.label,l.grade,l.row,l.col,s.price,s.status
        FROM "ShowSeat" s JOIN "LayoutSeat" l ON l.id=s."seatId" AND l."layoutId"=s."layoutId"
        WHERE s."showtimeId"=${id} ORDER BY l.row,l.col`;
      return {
        ...describe({ ...show, seats }, serverNow),
        serverNow,
        hold,
        remainingMs,
        receipt: result,
        provider: provider(),
        revision: show.revision,
        closesAt: show.closesAt ?? show.startsAt,
        plan: show.layout.plan,
        performanceId: show.performanceId,
        seats,
      };
    });
  }
  @Post("showtimes/:id/holds")
  async hold(
    @Param("id") id: string,
    @Headers("cookie") cookie: string,
    @Body() body: unknown,
  ) {
    return acquire(db, id, (await authorize(cookie, "AUDIENCE")).id, body);
  }
  @Post("holds/:id/release")
  @HttpCode(200)
  async release(@Param("id") id: string, @Headers("cookie") cookie: string) {
    return inspectHold(db, id, (await authorize(cookie, "AUDIENCE")).id, true);
  }
  @Post("holds/:id/confirm")
  @HttpCode(200)
  async confirm(@Param("id") id: string, @Headers("cookie") cookie: string) {
    return inspectHold(db, id, (await authorize(cookie, "AUDIENCE")).id, false);
  }
}
