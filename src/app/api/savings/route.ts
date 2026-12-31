import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const goals = await prisma.savingsGoal.findMany({
      where: { coupleId: me.coupleId },
      include: {
        deposits: {
          include: { user: { select: { id: true, name: true, avatar: true } } },
          orderBy: { createdAt: "desc" },
          take: 40,
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return goals.map((g) => {
      let totalCents = 0;
      let myCents = 0;
      let partnerCents = 0;
      for (const d of g.deposits) {
        totalCents += d.amountCents;
        if (d.userId === me.id) myCents += d.amountCents;
        else partnerCents += d.amountCents;
      }
      const progress = g.targetCents > 0 ? Math.min(100, Math.round((totalCents / g.targetCents) * 100)) : 0;
      return {
        id: g.id,
        title: g.title,
        emoji: g.emoji,
        targetCents: g.targetCents,
        totalCents,
        myCents,
        partnerCents,
        progress,
        deadline: g.deadline,
        createdAt: g.createdAt.toISOString(),
        deposits: g.deposits.slice(0, 12).map((d) => ({
          id: d.id,
          amountCents: d.amountCents,
          note: d.note,
          userId: d.userId,
          userName: d.user.name,
          userAvatar: d.user.avatar,
          isMine: d.userId === me.id,
          createdAt: d.createdAt.toISOString(),
        })),
      };
    });
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) throw new ApiError(400, "请输入存钱目标名称");
    if (title.length > 60) throw new ApiError(400, "目标名称最多 60 字");

    const targetCents = Math.round(Number(body.targetCents));
    if (!Number.isFinite(targetCents) || targetCents < 100 || targetCents > 100_000_000_00) {
      throw new ApiError(400, "目标金额需在 ¥1 ～ ¥1,000,000 之间");
    }
    const emoji = typeof body.emoji === "string" && body.emoji.trim() ? body.emoji.trim().slice(0, 8) : "🐷";
    const deadline = typeof body.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.deadline) ? body.deadline : null;

    const count = await prisma.savingsGoal.count({ where: { coupleId: me.coupleId } });
    if (count >= 12) throw new ApiError(400, "最多创建 12 个存钱罐目标");

    const goal = await prisma.savingsGoal.create({
      data: { coupleId: me.coupleId, title, emoji, targetCents, deadline },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return goal;
  });
}
