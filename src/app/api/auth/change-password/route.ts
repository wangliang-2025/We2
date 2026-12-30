import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, createSession, hashPassword, verifyPassword, ApiError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { oldPassword, newPassword } = await req.json();

    if (typeof oldPassword !== "string" || typeof newPassword !== "string" || !oldPassword || !newPassword) throw new ApiError(400, "请输入旧密码和新密码");
    if (newPassword.length < 6) throw new ApiError(400, "新密码至少 6 位");

    const ok = await verifyPassword(oldPassword, me.passwordHash);
    if (!ok) throw new ApiError(403, "旧密码错误");

    const passwordHash = await hashPassword(newPassword);
    const updated = await prisma.user.update({
      where: { id: me.id, tokenVersion: me.tokenVersion },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });

    await createSession({
      userId: me.id, coupleId: me.coupleId, role: me.role as "you" | "them",
      tokenVersion: updated.tokenVersion,
    });
    publish(me.coupleId, { type: "revoke", actorId: me.id });
    return { ok: true };
  });
}