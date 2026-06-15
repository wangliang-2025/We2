import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, hashPassword, ApiError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const { email, secret } = await req.json();
    if (!email || !secret) throw new ApiError(400, "邮箱和暗号必填");

    const user = await prisma.user.findUnique({
      where: { email },
      include: { couple: true },
    });
    if (!user) throw new ApiError(404, "邮箱未注册");
    if (!user.couple.secret) throw new ApiError(400, "未设置暗号，无法重置密码");

    if (secret.trim() !== user.couple.secret.trim()) {
      throw new ApiError(403, "暗号错误");
    }

    const newPassword = Math.random().toString(36).slice(2, 10);
    const passwordHash = await hashPassword(newPassword);

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });

    return { ok: true, newPassword, message: "密码已重置，请使用新密码登录后修改" };
  });
}