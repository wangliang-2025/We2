import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { id } = await req.json();
    if (typeof id !== "string") throw new ApiError(400, "消息编号无效");
    const message = await prisma.message.findUnique({ where: { id, coupleId: me.coupleId } });
    if (!message) throw new ApiError(404, "消息不存在");
    const { count } = await prisma.user.updateMany({
      where: { id: me.id, coupleId: me.coupleId, OR: [
        { readAt: null }, { readAt: { lt: message.createdAt } },
        { readAt: message.createdAt, readId: { lt: id } },
      ] },
      data: { readAt: message.createdAt, readId: id },
    });
    if (count) publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
