import { visibleDiary, validateDiary } from "@/lib/diary";
import { homeToday } from "@/lib/calendar";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { publish } from "@/lib/event-bus";
import { sendNotificationToPartner } from "@/lib/notify";

const PAGE_SIZE = 50;

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const before = req.nextUrl.searchParams.get("before");
    const beforeAt = req.nextUrl.searchParams.get("beforeAt");
    const cursor = req.nextUrl.searchParams.get("cursor");
    const take = parseInt(req.nextUrl.searchParams.get("take") || String(PAGE_SIZE), 10);
    if (!Number.isInteger(take) || take < 1) throw new ApiError(400, "分页参数无效");
    if (cursor && !Number.isFinite(Date.parse(cursor))) throw new ApiError(400, "时间无效");
    if (beforeAt && !Number.isFinite(Date.parse(beforeAt))) throw new ApiError(400, "时间无效");

    // 权限过滤必须放在 AND 中，防止游标 OR 条件覆盖隐私限制。
    const filters: Record<string, unknown>[] = [
      { coupleId: me.coupleId },
      { OR: [{ privacy: { not: "private" } }, { authorId: me.id }] },
    ];
    if (cursor) filters.push({ createdAt: { lt: new Date(cursor) } });

    let usePrismaCursor = false;
    if (before) {
      const row = await prisma.diary.findUnique({
        where: { id: before, coupleId: me.coupleId },
        select: { createdAt: true },
      });
      const pivot = row?.createdAt ?? (beforeAt ? new Date(beforeAt) : null);
      if (pivot) {
        filters.push({ OR: [{ createdAt: { lt: pivot } }, { createdAt: pivot, id: { lt: before } }] });
      } else {
        usePrismaCursor = true;
      }
    }

    const all = await prisma.diary.findMany({
      where: { AND: filters },
      ...(usePrismaCursor && before ? { cursor: { id: before, coupleId: me.coupleId }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: Math.min(take, 200),
    });
    const today = homeToday();
    return all.map(d => visibleDiary(d, today));
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const content = String(body.content || "").trim();
    if (!content) throw new ApiError(400, "日记不能为空");
    if (content.length > 10000) throw new ApiError(400, "日记不能超过 10000 字");
    validateDiary(body.privacy || "public", body.unlockAt, body.mood ?? 3);
    const [created] = await prisma.$transaction([
      prisma.diary.create({
        data: {
          coupleId: me.coupleId,
          authorId: me.id,
          title: (body.title || "").slice(0, 200),
          content,
          mood: body.mood ?? 3,
          weather: body.weather || null,
          privacy: body.privacy || "public",
          unlockAt: body.privacy === "capsule" ? body.unlockAt || null : null,
        },
      }),
      prisma.diaryDraft.upsert({
        where: { userId_coupleId_key: { userId: me.id, coupleId: me.coupleId, key: "new" } },
        create: { userId: me.id, coupleId: me.coupleId, key: "new", content: "", deleted: true, version: 1 },
        update: { content: "", deleted: true, version: { increment: 1 } },
      }),
    ]);
    if (created.privacy !== "private") publish(me.coupleId, {
      type: "diary",
      actorId: me.id,
      payload: { id: created.id },
    });
    if (created.privacy !== "private") {
      sendNotificationToPartner(me, "diary", {
        title: `${me.name} 写了新日记 📖`,
        body: created.privacy === "capsule" ? "收到一个新的时间胶囊" : created.title || created.content.slice(0, 80),
        tag: "diary",
      }).catch(() => {});
    }
    return visibleDiary(created);
  });
}
