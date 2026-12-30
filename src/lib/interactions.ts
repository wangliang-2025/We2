import { ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { visibleDiary } from "@/lib/diary";

export type InteractTargetType = "photo" | "diary";

export function isInteractTargetType(v: unknown): v is InteractTargetType {
  return v === "photo" || v === "diary";
}

// 统一复用照片和日记的可见性权限检查：仅双方可见且已解锁的内容开放共同评论与点赞。
export async function resolveInteractableTarget(
  me: { id: string; coupleId: string },
  targetType: InteractTargetType,
  targetId: string,
  mode: "read" | "write"
): Promise<{ allowed: boolean; targetUrl: string }> {
  if (targetType === "photo") {
    const photo = await prisma.photo.findUnique({
      where: { id: targetId, coupleId: me.coupleId },
      select: { id: true },
    });
    if (!photo) throw new ApiError(404, "照片不存在或已在回收站中");
    return { allowed: true, targetUrl: `/album?entry=${encodeURIComponent(photo.id)}` };
  }

  const diary = await prisma.diary.findUnique({
    where: { id: targetId, coupleId: me.coupleId },
  });
  if (!diary) throw new ApiError(404, "日记不存在或已在回收站中");
  if (diary.privacy === "private") {
    if (diary.authorId !== me.id) throw new ApiError(404, "日记不存在或不可见");
    if (mode === "write") throw new ApiError(403, "私密日记不开放共同评论");
    return { allowed: false, targetUrl: `/diary?entry=${encodeURIComponent(diary.id)}` };
  }
  if (diary.privacy === "capsule" && visibleDiary(diary).locked) {
    if (mode === "write") throw new ApiError(403, "时间胶囊尚未解锁，暂不可评论");
    return { allowed: false, targetUrl: `/diary?entry=${encodeURIComponent(diary.id)}` };
  }
  return { allowed: true, targetUrl: `/diary?entry=${encodeURIComponent(diary.id)}` };
}
