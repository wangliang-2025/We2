import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { getQuestionsPayload } from "@/lib/questions";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => getQuestionsPayload(await requireUser()));
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as {
      action?: string;
      questionId?: string;
      questionZh?: string;
      questionEn?: string;
    };
    if (body.action === "skip") {
      if (typeof body.questionId !== "string") throw new ApiError(400, "问题编号无效");
      const updated = await prisma.dailyQuestion.updateMany({
        where: { id: body.questionId, coupleId: me.coupleId, revealedAt: null },
        data: { skipped: true },
      });
      if (!updated.count) throw new ApiError(409, "当前问题已揭晓或不存在");
      publish(me.coupleId, { type: "sync", actorId: me.id });
      return { ok: true };
    }
    if (body.action === "custom") {
      const zh = typeof body.questionZh === "string" ? body.questionZh.trim() : "";
      const en = typeof body.questionEn === "string" ? body.questionEn.trim() : zh;
      if (!zh || zh.length > 200 || en.length > 240) {
        throw new ApiError(400, "请输入 1–200 字的问题内容");
      }
      const created = await prisma.customQuestion.create({
        data: { coupleId: me.coupleId, authorId: me.id, questionZh: zh, questionEn: en },
      });
      publish(me.coupleId, { type: "sync", actorId: me.id });
      return created;
    }
    throw new ApiError(400, "不支持的操作");
  });
}
