import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const msg = await prisma.message.findUnique({ where: { id: params.id } });
    if (!msg || msg.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    if (msg.authorId !== me.id) throw new ApiError(403, "只能删除自己的消息");
    await prisma.$transaction(async tx => {
      await tx.message.delete({ where: { id: params.id } });
      await tx.favorite.deleteMany({
        where: { coupleId: me.coupleId, targetType: "message", targetId: params.id },
      });
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}