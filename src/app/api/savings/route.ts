import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { isDateOnly } from "@/lib/calendar";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const [goals, sums] = await Promise.all([
      prisma.savingsGoal.findMany({
        where: { coupleId: me.coupleId },
        include: {
          deposits: {
            include: { user: { select: { id: true, name: true, avatar: true } } },
            orderBy: { createdAt: "desc" },
            take: 12,
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      // 全量按目标与成员聚合，不受最近 12 条明细分页截断，避免超过 40 笔后金额丢失
      prisma.savingsDeposit.groupBy({
        by: ["goalId", "userId"],
        where: { coupleId: me.coupleId },
        _sum: { amountCents: true },
      }),
    ]);

    const totalsMap = new Map<string, { total: number; mine: number; partner: number }>();
    for (const row of sums) {
      const amount = row._sum.amountCents ?? 0;
      const entry = totalsMap.get(row.goalId) ?? { total: 0, mine: 0, partner: 0 };
      entry.total += amount;
      if (row.userId === me.id) entry.mine += amount;
      else entry.partner += amount;
      totalsMap.set(row.goalId, entry);
    }

    return goals.map((g) => {
      const agg = totalsMap.get(g.id) ?? { total: 0, mine: 0, partner: 0 };
      const progress = g.targetCents > 0 ? Math.min(100, Math.round((agg.total / g.targetCents) * 100)) : 0;
      return {
        id: g.id,
        title: g.title,
        emoji: g.emoji,
        targetCents: g.targetCents,
        totalCents: agg.total,
        myCents: agg.mine,
        partnerCents: agg.partner,
        progress,
        deadline: g.deadline,
        createdAt: g.createdAt.toISOString(),
        deposits: g.deposits.map((d) => ({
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
    let deadline: string | null = null;
    if (body.deadline !== undefined && body.deadline !== null && body.deadline !== "") {
      if (!isDateOnly(body.deadline)) throw new ApiError(400, "目标日期格式无效");
      deadline = body.deadline;
    }

    const count = await prisma.savingsGoal.count({ where: { coupleId: me.coupleId } });
    if (count >= 12) throw new ApiError(400, "最多创建 12 个存钱罐目标");

    const goal = await prisma.savingsGoal.create({
      data: { coupleId: me.coupleId, title, emoji, targetCents, deadline },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return goal;
  });
}
