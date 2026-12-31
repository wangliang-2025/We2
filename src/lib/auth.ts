import { randomBytes, randomInt } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { NextResponse } from "next/server";

const COOKIE_NAME = "ld_session";
const COOKIE_DAYS = 30;

export function getSecret() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16 || s.startsWith("please_generate_")) {
    throw new Error("JWT_SECRET environment variable is missing or too short (>=16 chars)");
  }
  return new TextEncoder().encode(s);
}

export type SessionPayload = {
  userId: string;
  coupleId: string;
  role: "you" | "them";
  tokenVersion: number;
};

export async function createSession(payload: SessionPayload) {
  const token = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${COOKIE_DAYS}d`)
    .sign(getSecret());

  cookies().set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: COOKIE_DAYS * 24 * 60 * 60,
    path: "/",
  });
}

async function readSession(): Promise<SessionPayload | null> {
  const c = cookies().get(COOKIE_NAME);
  if (!c) return null;
  try {
    const { payload } = await jwtVerify(c.value, getSecret());
    const p = payload as unknown as SessionPayload;
    if (!Number.isInteger(p.tokenVersion)) return null;
    return p;
  } catch {
    return null;
  }
}

export async function clearSession() {
  cookies().delete(COOKIE_NAME);
}

export async function getCurrentUser() {
  const session = await readSession();
  if (!session) return null;
  // 同源标签页共享 Cookie。旧页面不得在另一个账号的会话下继续操作。
  const expected = headers().get("x-ld-viewer");
  if (expected && expected !== session.userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId, coupleId: session.coupleId, role: session.role, tokenVersion: session.tokenVersion },
    include: { couple: true },
  });
  return user;
}

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) {
    throw new ApiError(401, "未登录");
  }
  return u;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;
  constructor(status: number, message: string, code?: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function assertSameOrigin() {
  const hdrs = headers();
  const origin = hdrs.get("origin");
  if (!origin) return;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw new ApiError(403, "请求来源无效", "ORIGIN_MISMATCH");
  }
  const rawHost = (hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? "").split(",")[0]?.trim().toLowerCase();
  if (!rawHost || originHost !== rawHost) {
    throw new ApiError(403, "禁止跨站请求", "ORIGIN_MISMATCH");
  }
}

export function apiHandler<T>(
  handler: () => Promise<T>
): Promise<NextResponse> {
  return Promise.resolve()
    .then(() => {
      assertSameOrigin();
      return handler();
    })
    .then((data) => NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "private, no-store" } }))
    .catch((err) => {
      if (err instanceof ApiError) {
        return NextResponse.json(
          {
            ok: false,
            error: err.message,
            ...(err.code ? { code: err.code } : {}),
            ...(err.details ? { details: err.details } : {}),
          },
          { status: err.status }
        );
      }
      if (err instanceof SyntaxError) {
        return NextResponse.json({ ok: false, error: "请求格式错误" }, { status: 400 });
      }
      const reqId = randomBytes(4).toString("hex");
      if (err?.code === "P2021" || err?.code === "P2022") {
        console.error(
          `Database schema outdated (${err.code}, reqId=${reqId}): run "npm run upgrade" or "npx prisma migrate deploy"`
        );
        return NextResponse.json(
          {
            ok: false,
            code: "SCHEMA_OUTDATED",
            error: "数据库版本需要升级，请在服务端执行 npm run upgrade（或 npx prisma migrate deploy）",
            reqId,
          },
          { status: 503 }
        );
      }
      console.error("API error", reqId, err?.name, err?.code);
      return NextResponse.json(
        { ok: false, error: "服务器错误，请稍后重试", reqId },
        { status: 500 }
      );
    });
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export function generateInviteCode() {
  // 6 位易读邀请码
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[randomInt(chars.length)];
  }
  return code;
}

export function normalizeEmail(input: unknown) {
  if (typeof input !== "string" || !/^[^@\s]+@[^@\s]+$/.test(input.trim())) {
    throw new ApiError(400, "请输入有效的邮箱");
  }
  return input.trim().toLowerCase();
}

// 兼容旧版保留大小写的邮箱，优先匹配原始地址。
export async function findAccount(input: string) {
  const email = normalizeEmail(input);
  const exact = await prisma.user.findUnique({ where: { email: input.trim() } });
  if (exact) return exact;
  const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM User WHERE lower(email) = ${email} LIMIT 2`;
  if (rows.length !== 1) return null;
  return prisma.user.findUnique({ where: { id: rows[0].id } });
}
