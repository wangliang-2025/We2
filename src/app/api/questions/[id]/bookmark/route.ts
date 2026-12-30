import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const q = await prisma.dailyQuestion.findFirst({
      where: { id: params.id, coupleId: me.coupleId, revealedAt: { not: null } },
      select: { id: true },
    });
    if (!q) throw new ApiError(404, "仅可收藏已揭晓的问答");
    await prisma.questionBookmark.upsert({
      where: { userId_questionId: { userId: me.id, questionId: q.id } },
      create: { userId: me.id, questionId: q.id, coupleId: me.coupleId },
      update: {},
    });
    return { ok: true, bookmarked: true };
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    await prisma.questionBookmark.deleteMany({
      where: { userId: me.id, coupleId: me.coupleId, questionId: params.id },
    });
    return { ok: true, bookmarked: false };
  });
}
