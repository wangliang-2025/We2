import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

// 删除本人评论：若父评论下仍有其他合法回复，则软删除为空占位，保留回复结构。
export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const outcome = await prisma.$transaction(async tx => {
      const row = await tx.entryComment.findUnique({
        where: { id: params.id, coupleId: me.coupleId },
      });
      if (!row || row.deleted) throw new ApiError(404, "评论不存在");
      if (row.authorId !== me.id) throw new ApiError(403, "只能删除自己的评论");

      if (row.parentId === null) {
        const replyCount = await tx.entryComment.count({
          where: { coupleId: me.coupleId, parentId: row.id, deleted: false },
        });
        if (replyCount > 0) {
          await tx.entryComment.update({
            where: { id: row.id },
            data: { deleted: true, content: "" },
          });
          return { mode: "soft_deleted" as const };
        }
      }

      await tx.entryComment.delete({ where: { id: row.id } });

      // 若删除的是软删除父评论下的最后一条回复，一并清除父占位
      if (row.parentId) {
        const parent = await tx.entryComment.findUnique({
          where: { id: row.parentId, coupleId: me.coupleId },
          select: { id: true, deleted: true },
        });
        if (parent?.deleted) {
          const remaining = await tx.entryComment.count({
            where: { coupleId: me.coupleId, parentId: parent.id, deleted: false },
          });
          if (remaining === 0) {
            await tx.entryComment.delete({ where: { id: parent.id } });
          }
        }
      }
      return { mode: "deleted" as const };
    });

    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true, mode: outcome.mode };
  });
}
