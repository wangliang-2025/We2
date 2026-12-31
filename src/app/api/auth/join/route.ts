import { publish } from "@/lib/event-bus";
import { normalizeEmail, findAccount, getSecret } from "@/lib/auth";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, createSession, hashPassword, ApiError } from "@/lib/auth";
import { clearRateLimit, clientIp, consumeRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    getSecret();
    const { inviteCode, email, password, name } = await req.json();

    if (!inviteCode || !email || !password || !name) {
      throw new ApiError(400, "邀请码、邮箱、密码、昵称都要填");
    }
    if (typeof name !== "string" || !name.trim()) throw new ApiError(400, "昵称必填");
    const address = normalizeEmail(email);
    const ip = clientIp(req);
    if (!consumeRateLimit(`join:email:${address}`, 8, 60_000) || !consumeRateLimit(`join:ip:${ip}`, 40, 60_000)) {
      throw new ApiError(429, "尝试次数过多，请 1 分钟后重试");
    }
    if (typeof password !== "string" || password.length < 6) throw new ApiError(400, "密码至少 6 位");

    if (await findAccount(address)) throw new ApiError(409, "这个邮箱已经被注册了");
    const passwordHash = await hashPassword(password);
    const user = await prisma.$transaction(async (tx) => {
      const couple = await tx.couple.findUnique({
        where: { inviteCode: String(inviteCode).trim().toUpperCase() },
        include: { _count: { select: { users: true } } },
      });
      if (!couple || couple.closed || couple.archivedAt || couple._count.users === 0 || (couple.inviteExpiresAt && couple.inviteExpiresAt <= new Date())) throw new ApiError(404, "邀请码无效或已过期");
      if (couple._count.users >= 2) throw new ApiError(409, "这个小屋已经满员啦");
      return tx.user.create({
        data: { coupleId: couple.id, email: address, passwordHash, name: name.trim(), role: "them", avatar: "🦁" },
      });
    });

    clearRateLimit(`join:email:${address}`);
    await createSession({ userId: user.id, coupleId: user.coupleId, role: "them", tokenVersion: user.tokenVersion });

    publish(user.coupleId, { type: "sync", actorId: user.id });
    return {
      user: { id: user.id, name: user.name, email: user.email },
      couple: { id: user.coupleId },
    };
  });
}
