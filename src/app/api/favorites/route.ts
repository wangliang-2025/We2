import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { messageImage, messagePreview } from "@/lib/media";

export const dynamic = "force-dynamic";

type FavType = "message" | "question";

function validType(t: unknown): t is FavType {
  return t === "message" || t === "question";
}

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const filter = req.nextUrl.searchParams.get("type") ?? "all";
    if (filter !== "all" && filter !== "message" && filter !== "question") {
      throw new ApiError(400, "筛选类型无效");
    }
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();

    const favs = await prisma.favorite.findMany({
      where: {
        userId: me.id,
        coupleId: me.coupleId,
        ...(filter === "all" ? {} : { targetType: filter }),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    if (!favs.length) return [];

    const msgIds = favs.filter(f => f.targetType === "message").map(f => f.targetId);
    const qIds = favs.filter(f => f.targetType === "question").map(f => f.targetId);

    const [messages, questions] = await Promise.all([
      msgIds.length
        ? prisma.message.findMany({
            where: { coupleId: me.coupleId, id: { in: msgIds } },
            select: { id: true, authorId: true, text: true, type: true, createdAt: true },
          })
        : [],
      qIds.length
        ? prisma.dailyQuestion.findMany({
            where: { coupleId: me.coupleId, id: { in: qIds }, revealedAt: { not: null } },
            include: { answers: { select: { userId: true, content: true } } },
          })
        : [],
    ]);

    const msgMap = new Map(messages.map(m => [m.id, m]));
    const qMap = new Map(questions.map(item => [item.id, item]));

    const staleIds: string[] = [];
    const results: Array<{
      id: string;
      targetType: FavType;
      targetId: string;
      preview: string;
      previewEn?: string;
      subtext?: string;
      authorId?: string;
      isImage?: boolean;
      date?: string;
      createdAt: string;
      href: string;
    }> = [];

    for (const f of favs) {
      if (f.targetType === "message") {
        const m = msgMap.get(f.targetId);
        if (!m) {
          staleIds.push(f.id);
          continue;
        }
        const isImage = Boolean(messageImage(m.text));
        const preview = messagePreview(m.text, 200);
        if (q && !m.text.toLowerCase().includes(q) && !preview.toLowerCase().includes(q)) continue;
        results.push({
          id: f.id,
          targetType: "message",
          targetId: m.id,
          preview,
          authorId: m.authorId,
          isImage,
          createdAt: f.createdAt.toISOString(),
          href: `/chat?locate=${encodeURIComponent(m.id)}`,
        });
      } else if (f.targetType === "question") {
        const dq = qMap.get(f.targetId);
        if (!dq || dq.answers.length < 2) {
          staleIds.push(f.id);
          continue;
        }
        const joined = dq.answers.map(a => a.content).join(" ");
        const match =
          !q ||
          dq.questionZh.toLowerCase().includes(q) ||
          dq.questionEn.toLowerCase().includes(q) ||
          joined.toLowerCase().includes(q);
        if (!match) continue;
        results.push({
          id: f.id,
          targetType: "question",
          targetId: dq.id,
          preview: dq.questionZh,
          previewEn: dq.questionEn,
          subtext: dq.answers.map(a => a.content.slice(0, 60)).join(" / "),
          date: dq.date,
          createdAt: f.createdAt.toISOString(),
          href: `/`,
        });
      }
    }

    if (staleIds.length) {
      await prisma.favorite.deleteMany({
        where: { id: { in: staleIds }, userId: me.id, coupleId: me.coupleId },
      });
    }
    return results;
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as { targetType?: unknown; targetId?: unknown };
    if (!validType(body.targetType) || typeof body.targetId !== "string" || !body.targetId.trim()) {
      throw new ApiError(400, "收藏目标无效");
    }
    const targetId = body.targetId.trim();
    if (body.targetType === "message") {
      const msg = await prisma.message.findUnique({
        where: { id: targetId, coupleId: me.coupleId },
        select: { id: true },
      });
      if (!msg) throw new ApiError(404, "消息不存在或不可见");
    } else {
      const dq = await prisma.dailyQuestion.findUnique({
        where: { id: targetId, coupleId: me.coupleId },
        include: { _count: { select: { answers: true } } },
      });
      if (!dq || !dq.revealedAt || dq._count.answers < 2) {
        throw new ApiError(403, "仅已揭晓的问答可以收藏");
      }
    }
    const fav = await prisma.favorite.upsert({
      where: {
        userId_coupleId_targetType_targetId: {
          userId: me.id,
          coupleId: me.coupleId,
          targetType: body.targetType,
          targetId,
        },
      },
      create: {
        userId: me.id,
        coupleId: me.coupleId,
        targetType: body.targetType,
        targetId,
      },
      update: {},
    });
    return fav;
  });
}

export async function DELETE(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as { targetType?: unknown; targetId?: unknown };
    if (!validType(body.targetType) || typeof body.targetId !== "string" || !body.targetId.trim()) {
      throw new ApiError(400, "收藏目标无效");
    }
    await prisma.favorite.deleteMany({
      where: {
        userId: me.id,
        coupleId: me.coupleId,
        targetType: body.targetType,
        targetId: body.targetId.trim(),
      },
    });
    return { ok: true };
  });
}
