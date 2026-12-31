import path from "node:path";
import { rm } from "node:fs/promises";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { audioFileName, messageAudio } from "@/lib/media";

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

    // 若该消息是语音便签且小屋内已无其他引用，清理孤儿音频文件
    const audio = messageAudio(msg.text);
    if (audio) {
      const filename = audioFileName(audio.url, me.coupleId);
      if (filename) {
        const refs = await prisma.message.count({
          where: { coupleId: me.coupleId, text: { contains: filename } },
        });
        if (refs === 0) {
          const target = path.resolve(process.env.UPLOAD_DIR || "./uploads", me.coupleId, filename);
          await rm(target, { force: true }).catch(() => {});
        }
      }
    }

    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
