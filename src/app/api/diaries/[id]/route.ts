import { recycle } from "@/lib/trash";
import { publish } from "@/lib/event-bus";
import { visibleDiary, validateDiary } from "@/lib/diary";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const item = await prisma.diary.findFirst({
      where: { id: params.id, coupleId: me.coupleId, OR: [{ privacy: { not: "private" } }, { authorId: me.id }] },
    });
    if (!item) throw new ApiError(404, "日记不存在或不可见");
    return visibleDiary(item);
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const d = await prisma.diary.findUnique({ where: { id: params.id } });
    if (!d || d.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    if (d.authorId !== me.id) throw new ApiError(403, "只能编辑自己的日记");
    if (visibleDiary(d).locked) throw new ApiError(403, "时间胶囊尚未解锁");
    const body = await req.json();
    const { baseVersion } = body;
    if (baseVersion !== undefined && (!Number.isInteger(baseVersion) || baseVersion < 1)) {
      throw new ApiError(400, "日记版本号无效");
    }
    if (baseVersion !== undefined && d.version !== baseVersion) {
      throw new ApiError(409, "另一台设备已修改这篇日记", "CONFLICT", {
        current: visibleDiary(d),
      });
    }
    const content = body.content !== undefined ? String(body.content).trim() : undefined;
    if (content !== undefined && content.length > 10000) throw new ApiError(400, "内容过长");
    if (content === "" || body.content === null) throw new ApiError(400, "日记不能为空");
    const privacy = body.privacy ?? d.privacy;
    const unlockAt = privacy === "capsule" ? body.unlockAt ?? d.unlockAt : null;
    validateDiary(privacy, unlockAt, body.mood ?? d.mood, privacy === d.privacy && unlockAt === d.unlockAt);
    const updated = await prisma.$transaction(async tx => {
      const res = await tx.diary.updateMany({
        where: {
          id: params.id,
          coupleId: me.coupleId,
          authorId: me.id,
          ...(baseVersion !== undefined ? { version: baseVersion } : {}),
        },
        data: {
          title: body.title !== undefined ? String(body.title).slice(0, 200) : undefined,
          content: content,
          mood: body.mood ?? undefined,
          weather: body.weather !== undefined ? body.weather : undefined,
          privacy,
          unlockAt,
          version: { increment: 1 },
        },
      });
      if (res.count !== 1) {
        const latest = await tx.diary.findUnique({ where: { id: params.id, coupleId: me.coupleId } });
        throw new ApiError(409, "另一台设备已修改这篇日记", "CONFLICT", {
          current: latest ? visibleDiary(latest) : null,
        });
      }
      await tx.diaryDraft.upsert({
        where: { userId_coupleId_key: { userId: me.id, coupleId: me.coupleId, key: params.id } },
        create: { userId: me.id, coupleId: me.coupleId, key: params.id, content: "", deleted: true, version: 1 },
        update: { content: "", deleted: true, version: { increment: 1 } },
      });
      return tx.diary.findUniqueOrThrow({ where: { id: params.id } });
    });
    if (d.privacy !== "private" || updated.privacy !== "private") publish(me.coupleId, { type: "sync", actorId: me.id });
    return visibleDiary(updated);
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "diary", params.id));
}
