import { publish } from "@/lib/event-bus";
import path from "node:path";
import { rm } from "node:fs/promises";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { generateInviteCode, apiHandler, requireUser, clearSession, ApiError } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { confirm } = await req.json();
    if (confirm !== "DELETE") throw new ApiError(400, "请输入 DELETE 确认删除");

    const owner = me.role === "you";
    const previousHomes = await prisma.$transaction(async tx => {
      const current = await tx.user.findUnique({ where: { id: me.id, coupleId: me.coupleId } });
      if (!current) throw new ApiError(409, "空间已变更，请重新登录");
      if (owner && await tx.user.count({ where: { coupleId: me.coupleId } }) > 1) {
        throw new ApiError(409, "请先在关系管理中由双方确认解除绑定，再注销个人账号");
      }
      // 保留对方的账号与归档，只清理注销者发布的内容。
      const authored = { authorId: me.id };
      await tx.photo.deleteMany({ where: authored });
      await tx.diary.deleteMany({ where: authored });
      await tx.message.deleteMany({ where: authored });
      await tx.bottle.deleteMany({ where: authored });
      await tx.complaint.deleteMany({ where: authored });
      await tx.dailyAnswer.deleteMany({ where: { userId: me.id } });
      await tx.questionBookmark.deleteMany({ where: { userId: me.id } });
      await tx.eventReminderPref.deleteMany({ where: { userId: me.id } });
      await tx.moodReaction.deleteMany({
        where: { OR: [{ senderId: me.id }, { targetUserId: me.id }] },
      });
      await tx.favorite.deleteMany({ where: { userId: me.id } });
      await tx.photoLike.deleteMany({ where: { userId: me.id } });
      await tx.entryComment.deleteMany({ where: { authorId: me.id } });
      await tx.preferenceItem.deleteMany({ where: { userId: me.id } });
      await tx.homeLayout.deleteMany({ where: { userId: me.id } });
      await tx.reviewAlbum.deleteMany({ where: { userId: me.id } });
      await tx.stickyNote.deleteMany({ where: { authorId: me.id } });
      await tx.habitCheckin.deleteMany({ where: { userId: me.id } });
      await tx.savingsDeposit.deleteMany({ where: { userId: me.id } });
      await tx.trash.deleteMany({ where: { ownerId: me.id } });
      const archives = await tx.archiveMember.findMany({ where: { userId: me.id } });
      for (const archive of archives) {
        await tx.mood.updateMany({ where: { coupleId: archive.coupleId },
          data: archive.role === "you" ? { yourMood: null } : { theirMood: null } });
      }
      if (owner) {
        await tx.couple.delete({ where: { id: me.coupleId } });
      } else {
        await tx.mood.updateMany({ where: { coupleId: me.coupleId }, data: { theirMood: null } });
        await tx.user.delete({ where: { id: me.id } });
        await tx.couple.update({
          where: { id: me.coupleId }, data: { inviteCode: generateInviteCode(), secret: null, closed: true, separationBy: null },
        });
      }
      return archives.map(a => a.coupleId);
    });

    for (const id of [...previousHomes, me.coupleId]) {
      const originals = path.resolve(process.env.UPLOAD_DIR || "./uploads", id, "originals", me.id);
      await rm(originals, { recursive: true, force: true }).catch(() => console.warn("Original cleanup failed"));
    }
    publish(me.coupleId, { type: "revoke", actorId: owner ? undefined : me.id });
    publish(me.coupleId, { type: "sync" });
    if (owner && /^[a-z0-9]+$/i.test(me.coupleId)) {
      const dir = path.resolve(process.env.UPLOAD_DIR || "./uploads", me.coupleId);
      await rm(dir, { recursive: true, force: true }).catch(() => console.error("小屋图片目录清理失败"));
    }
    await clearSession();
    return { ok: true };
  });
}