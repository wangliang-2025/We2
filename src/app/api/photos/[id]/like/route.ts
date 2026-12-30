import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { resolveInteractableTarget } from "@/lib/interactions";
import { sendNotificationToPartner } from "@/lib/notify";

export const dynamic = "force-dynamic";

async function readLikeState(coupleId: string, photoId: string, myId: string) {
  const rows = await prisma.photoLike.findMany({
    where: { coupleId, photoId },
    select: { userId: true },
  });
  return {
    count: rows.length,
    likedByMe: rows.some(r => r.userId === myId),
    likedByPartner: rows.some(r => r.userId !== myId),
  };
}

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    await resolveInteractableTarget(me, "photo", params.id, "read");
    return readLikeState(me.coupleId, params.id, me.id);
  });
}

// 显式幂等点赞/取消点赞，重试相同操作不会反转状态。
export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as { liked?: unknown };
    if (typeof body.liked !== "boolean") throw new ApiError(400, "点赞状态无效");
    const target = await resolveInteractableTarget(me, "photo", params.id, "write");

    let newlyLiked = false;
    if (body.liked) {
      const existing = await prisma.photoLike.findUnique({
        where: { photoId_userId: { photoId: params.id, userId: me.id } },
        select: { photoId: true },
      });
      if (!existing) {
        try {
          await prisma.photoLike.create({
            data: { photoId: params.id, userId: me.id, coupleId: me.coupleId },
          });
          newlyLiked = true;
        } catch (err) {
          if ((err as { code?: string })?.code !== "P2002") throw err;
        }
      }
    } else {
      await prisma.photoLike.deleteMany({
        where: { photoId: params.id, userId: me.id, coupleId: me.coupleId },
      });
    }

    const state = await readLikeState(me.coupleId, params.id, me.id);
    publish(me.coupleId, { type: "sync", actorId: me.id });

    // 短时间（30秒）内连续点赞/取消同一照片合并推送；取消点赞不产生新通知。
    if (newlyLiked) {
      const bucket = Math.floor(Date.now() / 30_000);
      void sendNotificationToPartner(
        me,
        "like",
        {
          title: `${me.name} 喜欢了这张照片`,
          body: "打开相册查看互动",
          url: target.targetUrl,
          tag: `like-${params.id}`,
        },
        { eventId: `like:${me.id}:${params.id}:${bucket}` }
      ).catch(() => {});
    }
    return state;
  });
}
