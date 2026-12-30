import { recycle } from "@/lib/trash";
import { requiredText } from "@/lib/record-input";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { publish } from "@/lib/event-bus";
import { sendNotificationToPartner } from "@/lib/notify";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const c = await prisma.complaint.findUnique({ where: { id: params.id } });
    if (!c || c.coupleId !== me.coupleId) throw new ApiError(404, "找不到");

    const body = await req.json();
    if (c.apologized) throw new ApiError(409, "这条吐槽已经解决了");
    if (body.action === "hammer") {
      const changed = await prisma.complaint.updateMany({
        where: { id: c.id, apologized: false },
        data: { hammered: { increment: 1 } },
      });
      if (!changed.count) throw new ApiError(409, "这条吐槽已经解决了");
      const updated = await prisma.complaint.findUniqueOrThrow({ where: { id: c.id } });
      publish(me.coupleId, {
        type: "hammer",
        actorId: me.id,
        payload: { id: updated.id },
      });
      // 锤的是对方创建的吐槽 → 通知吐槽的作者
      if (c.authorId !== me.id) {
        sendNotificationToPartner(me, "hammer", {
          title: `${me.name} 拿小锤锤砸了你 🔨`,
          body: "回去看看发生了什么～",
          tag: "hammer",
        }).catch(() => {});
      }
      return updated;
    }
    if (body.action === "apologize") {
      if (c.authorId === me.id) throw new ApiError(403, "不能代替对方道歉");
      const apology = requiredText(body.apology, "道歉内容", 3000);
      const changed = await prisma.complaint.updateMany({
        where: { id: params.id, apologized: false },
        data: {
          apologized: true,
          apology,
          apologizedAt: new Date(),
        },
      });
      if (!changed.count) throw new ApiError(409, "这条吐槽已经解决了");
      const updated = await prisma.complaint.findUniqueOrThrow({ where: { id: c.id } });
      publish(me.coupleId, {
        type: "apology",
        actorId: me.id,
        payload: { id: updated.id },
      });
      sendNotificationToPartner(me, "apology", {
        title: `${me.name} 道歉啦 🥺`,
        body: updated.apology || "",
        tag: "apology",
      }).catch(() => {});
      return updated;
    }
    throw new ApiError(400, "未知操作");
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "complaint", params.id));
}
