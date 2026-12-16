import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import Redis from "ioredis";
import type { Showtime } from "@prisma/client";

export const redis = new Redis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: 1,
  commandTimeout: 1500,
});
type Config = Pick<Showtime, "id" | "queueLimit" | "queueEpoch">;
type Action = "join" | "check" | "leave" | "stats";
const schema =
  new URL(process.env.DATABASE_URL!).searchParams.get("schema") ?? "public";
const test = process.env.NODE_ENV === "test" && schema === "seatflow_test_01";
const lease =
  test && process.env.TEST_QUEUE_SECONDS
    ? Number(process.env.TEST_QUEUE_SECONDS)
    : 300;

// FIFO sequence, heartbeat expiry and active passes are changed in one Redis turn.
// Reading position never extends an admission deadline.
const script = `
local fifo,expiry,active,seq=unpack(KEYS)
local op,user,cap,ttl=ARGV[1],ARGV[2],tonumber(ARGV[3]),tonumber(ARGV[4])
local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
redis.call('ZREMRANGEBYSCORE',active,'-inf',now)
for _,id in ipairs(redis.call('ZRANGEBYSCORE',expiry,'-inf',now)) do
 redis.call('ZREM',fifo,id)
 redis.call('ZREM',expiry,id)
end
if op=='leave' then
 redis.call('ZREM',fifo,user)
 redis.call('ZREM',expiry,user)
 redis.call('ZREM',active,user)
elseif op=='join' and not redis.call('ZSCORE',active,user) then
 if not redis.call('ZSCORE',fifo,user) then
  redis.call('ZADD',fifo,redis.call('INCR',seq),user)
 end
 redis.call('ZADD',expiry,now+90000,user)
end
local slots=cap-redis.call('ZCARD',active)
if slots>0 then
 for _,id in ipairs(redis.call('ZRANGE',fifo,0,slots-1)) do
   redis.call('ZREM',fifo,id)
   redis.call('ZREM',expiry,id)
   redis.call('ZADD',active,now+ttl*1000,id)
 end
end
for _,k in ipairs(KEYS) do redis.call('EXPIRE',k,600) end
local rank=redis.call('ZRANK',fifo,user)
local deadline=redis.call('ZSCORE',active,user)
return {rank and rank+1 or 0,deadline and tonumber(deadline)-now or 0,redis.call('ZCARD',fifo),redis.call('ZCARD',active)}
`;

export async function line(show: Config, action: Action, user = "") {
  const limit = show.queueLimit;
  if (!limit)
    return {
      limit,
      position: 0,
      remainingMs: 0,
      waiting: 0,
      active: 0,
      admitted: true,
    };
  const prefix =
    "sf:" +
    schema +
    (test ? (process.env.TEST_QUEUE_NAMESPACE ?? "") : "") +
    ":queue:{" +
    show.id +
    ":" +
    show.queueEpoch +
    "}:";
  try {
    const [position, remainingMs, waiting, active] = (await redis.eval(
      script,
      4,
      ...["fifo", "expiry", "active", "seq"].map((k) => prefix + k),
      action,
      user,
      limit,
      lease,
    )) as [number, number, number, number];
    return {
      limit,
      position,
      remainingMs,
      waiting,
      active,
      admitted: remainingMs > 0,
    };
  } catch {
    throw new ServiceUnavailableException(
      "대기열에 연결하지 못했습니다. 잠시 후 다시 시도하세요.",
    );
  }
}

export async function requirePass(show: Config, user: string) {
  const state = await line(show, "check", user);
  if (!state.admitted)
    throw new HttpException(
      { code: "QUEUED", message: "예매 대기 순서를 확인해 주세요." },
      429,
    );
  return state.remainingMs;
}
