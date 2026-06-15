import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, createSession, verifyPassword, ApiError } from "@/lib/auth";

const loginAttempts = new Map<string, { count: number; lastAttempt: number }>();

function checkRateLimit(key: string): boolean {
  const entry = loginAttempts.get(key);
  const now = Date.now();
  if (!entry || now - entry.lastAttempt > 60000) {
    loginAttempts.set(key, { count: 1, lastAttempt: now });
    return true;
  }
  if (entry.count >= 5) return false;
  entry.count++;
  entry.lastAttempt = now;
  return true;
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const { email, password } = await req.json();
    if (!email || !password) throw new ApiError(400, "请输入邮箱和密码");

    if (!checkRateLimit(email.trim().toLowerCase())) {
      throw new ApiError(429, "尝试次数过多，请 1 分钟后重试");
    }

    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) throw new ApiError(401, "邮箱或密码错误");

    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) throw new ApiError(401, "邮箱或密码错误");

    loginAttempts.delete(email.trim().toLowerCase());

    await createSession({
      userId: user.id,
      coupleId: user.coupleId,
      role: user.role as "you" | "them",
      tokenVersion: user.tokenVersion,
    });

    return { user: { id: user.id, name: user.name, email: user.email } };
  });
}
