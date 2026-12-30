import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, hashPassword, verifyPassword, ApiError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { password } = await req.json();
    if (typeof password !== "string" || !(await verifyPassword(password, me.passwordHash))) {
      throw new ApiError(403, "当前密码错误");
    }
    const code = randomBytes(18).toString("base64url");
    await prisma.user.update({
      where: { id: me.id, tokenVersion: me.tokenVersion },
      data: { recoveryHash: await hashPassword(code) },
    });
    return { code };
  });
}
