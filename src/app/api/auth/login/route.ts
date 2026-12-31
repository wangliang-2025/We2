import { NextRequest } from "next/server";
import { findAccount, normalizeEmail, apiHandler, createSession, verifyPassword, ApiError } from "@/lib/auth";
import { clearRateLimit, clientIp, consumeRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const { email, password } = await req.json();
    if (!email || typeof password !== "string" || !password) throw new ApiError(400, "请输入邮箱和密码");
    if (password.length > 128) throw new ApiError(401, "邮箱或密码错误");

    const address = normalizeEmail(email);
    const ip = clientIp(req);
    if (!consumeRateLimit(`login:email:${address}`, 5, 60_000) || !consumeRateLimit(`login:ip:${ip}`, 40, 60_000)) {
      throw new ApiError(429, "尝试次数过多，请 1 分钟后重试");
    }

    const user = await findAccount(email);
    if (!user) throw new ApiError(401, "邮箱或密码错误");

    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) throw new ApiError(401, "邮箱或密码错误");

    clearRateLimit(`login:email:${address}`);

    await createSession({
      userId: user.id,
      coupleId: user.coupleId,
      role: user.role as "you" | "them",
      tokenVersion: user.tokenVersion,
    });

    return { user: { id: user.id, name: user.name, email: user.email } };
  });
}
