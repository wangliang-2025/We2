import { randomBytes } from "node:crypto";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, findAccount, hashPassword, normalizeEmail, verifyPassword, ApiError } from "@/lib/auth";
import { clearRateLimit, clientIp, consumeRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const { email, code } = await req.json();
    const invalid = new ApiError(403, "邮箱或个人恢复码无效");
    const address = typeof email === "string" && email.includes("@") ? normalizeEmail(email) : "invalid";
    const ip = clientIp(req);
    if (!consumeRateLimit(`reset:email:${address}`, 5, 60_000) || !consumeRateLimit(`reset:ip:${ip}`, 30, 60_000)) {
      throw new ApiError(429, "尝试次数过多，请 1 分钟后重试");
    }
    if (typeof code !== "string" || code.trim().length !== 24) throw invalid;
    const user = await findAccount(email);
    if (!user?.recoveryHash || !(await verifyPassword(code.trim(), user.recoveryHash))) throw invalid;

    const newPassword = randomBytes(15).toString("base64url");
    const result = await prisma.user.updateMany({
      where: { id: user.id, recoveryHash: user.recoveryHash, tokenVersion: user.tokenVersion },
      data: { passwordHash: await hashPassword(newPassword), recoveryHash: null, tokenVersion: { increment: 1 } },
    });
    if (result.count !== 1) throw invalid;
    clearRateLimit(`reset:email:${address}`);
    publish(user.coupleId, { type: "revoke", actorId: user.id });
    return { ok: true, newPassword, message: "密码已重置，请登录后修改密码并生成新的恢复码" };
  });
}
