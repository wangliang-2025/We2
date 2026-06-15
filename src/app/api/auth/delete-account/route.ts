import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, clearSession, ApiError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { confirm } = await req.json();
    if (confirm !== "DELETE") throw new ApiError(400, "请输入 DELETE 确认删除");

    if (me.role === "you") {
      await prisma.couple.delete({ where: { id: me.coupleId } });
    } else {
      await prisma.user.delete({ where: { id: me.id } });
    }

    await clearSession();
    return { ok: true };
  });
}