import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError, createSession } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    await prisma.user.update({
      where: { id: me.id },
      data: { tokenVersion: { increment: 1 } },
    });
    await createSession({
      userId: me.id,
      coupleId: me.coupleId,
      role: me.role as "you" | "them",
      tokenVersion: (me.tokenVersion || 0) + 1,
    });
    return { ok: true, message: "所有其他设备已登出" };
  });
}