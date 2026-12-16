import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { hashPassword, verifyPassword } from "./password";
import { randomBytes } from "node:crypto";

export const production =
  process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true";

async function rotate(
  db: PrismaClient,
  id: string,
  password: string,
  previous?: string,
) {
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    const result = await tx.user.updateMany({
      where: {
        id,
        role: { in: ["ORGANIZER", "STAFF"] },
        passwordHash: previous,
      },
      data: { passwordHash },
    });
    if (!result.count) throw Error("운영 계정을 확인하세요.");
    await tx.session.deleteMany({ where: { userId: id } });
  });
}

// Older volumes can still contain the local seed password.
export async function secureOperators(db: PrismaClient) {
  if (!production) return;
  const accounts = await db.user.findMany({
    where: { role: { in: ["ORGANIZER", "STAFF"] } },
    select: { id: true, passwordHash: true },
  });
  for (const account of accounts) {
    if (await verifyPassword("seatflow-demo", account.passwordHash))
      await rotate(
        db,
        account.id,
        randomBytes(32).toString("hex"),
        account.passwordHash,
      );
  }
}

async function main() {
  const id = process.argv[2];
  if (
    (id !== "host" && id !== "staff") ||
    process.argv.length !== 3 ||
    process.stdin.isTTY
  )
    throw Error(
      "host 또는 staff를 지정하고 표준 입력으로 비밀번호를 전달하세요.",
    );
  process.stdin.setEncoding("utf8");
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 130) throw Error("입력이 너무 깁니다.");
  }
  const password = input.replace(/\r?\n$/, "");
  if (
    password.trim().length < 12 ||
    password.length > 128 ||
    /[\r\n]/.test(password) ||
    password.trim() === "seatflow-demo"
  )
    throw Error("기본값이 아닌 12~128자의 비밀번호 한 줄이 필요합니다.");
  const db = new PrismaClient();
  try {
    await rotate(db, id, password);
  } finally {
    await db.$disconnect();
  }
  console.log("운영 계정 비밀번호 변경 및 세션 폐기 완료");
}
if (require.main === module)
  void main().catch(() => {
    console.error(
      "변경 실패: 계정(host/staff), 표준 입력(12~128자), DB 연결을 확인하세요.",
    );
    process.exitCode = 1;
  });
