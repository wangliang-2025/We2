import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, createSession, hashPassword, verifyPassword, ApiError } from "@/lib/auth";
import { clearRateLimit, consumeRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    if (!consumeRateLimit(`chgpw:user:${me.id}`, 5, 60_000)) {
      throw new ApiError(429, "操作过于频繁，请 1 分钟后重试");
    }
    const { oldPassword, newPassword } = await req.json();

    if (typeof oldPassword !== "string" || typeof newPassword !== "string" || !oldPassword || !newPassword) throw new ApiError(400, "请输入旧密码和新密码");
    if (newPassword.length < 6) throw new ApiError(400, "新密码至少 6 位");
    if (newPassword.length > 128 || oldPassword.length > 128) throw new ApiError(400, "密码最多 128 位");

    const ok = await verifyPassword(oldPassword, me.passwordHash);
    if (!ok) throw new ApiError(403, "旧密码错误");

    const passwordHash = await hashPassword(newPassword);
    const updated = await prisma.user.update({
      where: { id: me.id, tokenVersion: me.tokenVersion },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });

    clearRateLimit(`chgpw:user:${me.id}`);
    await createSession({
      userId: me.id, coupleId: me.coupleId, role: me.role as "you" | "them",
      tokenVersion: updated.tokenVersion,
    });
    publish(me.coupleId, { type: "revoke", actorId: me.id });
    return { ok: true };
  });
}