import { randomBytes } from "node:crypto";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, findAccount, hashPassword, verifyPassword, ApiError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const { email, code } = await req.json();
    const invalid = new ApiError(403, "邮箱或个人恢复码无效");
    if (typeof code !== "string" || code.trim().length !== 24) throw invalid;
    const user = await findAccount(email);
    if (!user?.recoveryHash || !(await verifyPassword(code.trim(), user.recoveryHash))) throw invalid;

    const newPassword = randomBytes(15).toString("base64url");
    const result = await prisma.user.updateMany({
      where: { id: user.id, recoveryHash: user.recoveryHash, tokenVersion: user.tokenVersion },
      data: { passwordHash: await hashPassword(newPassword), recoveryHash: null, tokenVersion: { increment: 1 } },
    });
    if (result.count !== 1) throw invalid;
    publish(user.coupleId, { type: "revoke", actorId: user.id });
    return { ok: true, newPassword, message: "密码已重置，请登录后修改密码并生成新的恢复码" };
  });
}
