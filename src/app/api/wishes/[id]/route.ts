import { recycle } from "@/lib/trash";
import { wishFields } from "@/lib/record-input";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    // 兼容旧版无请求体的切换动作。新客户端明确传递完成状态，重试不会反向切换。
    const raw = await req.text();
    const body = raw ? JSON.parse(raw) : null;
    if (raw && (!body || typeof body !== "object" || Array.isArray(body))) throw new ApiError(400, "无效的心愿修改");
    const saved = await prisma.$transaction(async tx => {
      const w = await tx.wish.findUnique({ where: { id: params.id, coupleId: me.coupleId } });
      if (!w) throw new ApiError(404, "找不到");
      if (!body || "done" in body) {
        const done = body ? body.done : !w.done;
        if (typeof done !== "boolean") throw new ApiError(400, "心愿状态无效");
        if (done === w.done) return w;
        return tx.wish.update({
          where: { id: w.id },
          data: { done, doneAt: done ? new Date() : null },
        });
      }
      if (!["text", "category", "description", "photo", "dueDate"].some(key => key in body)) {
        throw new ApiError(400, "请提供要修改的内容");
      }
      return tx.wish.update({
        where: { id: params.id },
        data: wishFields({ ...w, ...body }, me.coupleId),
      });
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "wish", params.id));
}
