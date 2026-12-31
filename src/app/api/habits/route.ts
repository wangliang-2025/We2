import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { addDaysToDateOnly, homeToday } from "@/lib/calendar";

export const dynamic = "force-dynamic";

function prevDateStr(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const today = homeToday();
    const members = await prisma.user.findMany({
      where: { coupleId: me.coupleId },
      select: { id: true, name: true, avatar: true },
    });
    const partner = members.find((u) => u.id !== me.id) ?? null;

    const cutoffDate = addDaysToDateOnly(today, -400);
    const habits = await prisma.coupleHabit.findMany({
      where: { coupleId: me.coupleId, archived: false },
      include: {
        checkins: {
          where: { date: { gte: cutoffDate } },
          orderBy: { date: "desc" },
        },
        _count: { select: { checkins: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    // 生成近 7 天日期序列（旧 → 新）
    const last7: string[] = [];
    let cursor = today;
    for (let i = 0; i < 7; i++) {
      last7.unshift(cursor);
      cursor = prevDateStr(cursor);
    }

    const items = habits.map((h) => {
      const byDate = new Map<string, Set<string>>();
      for (const c of h.checkins) {
        let set = byDate.get(c.date);
        if (!set) {
          set = new Set();
          byDate.set(c.date, set);
        }
        set.add(c.userId);
      }

      const todaySet = byDate.get(today) ?? new Set<string>();
      const myDoneToday = todaySet.has(me.id);
      const partnerDoneToday = partner ? todaySet.has(partner.id) : false;

      // 计算连续默契天数（双人空间需双方完成；单人阶段仅看本人完成）
      const isComplete = (dateStr: string) => {
        const set = byDate.get(dateStr);
        if (!set) return false;
        return partner ? set.has(me.id) && set.has(partner.id) : set.has(me.id);
      };

      let streak = 0;
      let d = isComplete(today) ? today : prevDateStr(today);
      for (let i = 0; i < 365; i++) {
        if (!isComplete(d)) break;
        streak++;
        d = prevDateStr(d);
      }

      const week = last7.map((dateStr) => {
        const set = byDate.get(dateStr);
        return {
          date: dateStr,
          mine: Boolean(set?.has(me.id)),
          partner: Boolean(partner && set?.has(partner.id)),
        };
      });

      return {
        id: h.id,
        title: h.title,
        emoji: h.emoji,
        myDoneToday,
        partnerDoneToday,
        streak,
        week,
        totalCheckins: h._count.checkins,
        createdAt: h.createdAt.toISOString(),
      };
    });

    return {
      today,
      hasPartner: Boolean(partner),
      partnerName: partner?.name ?? null,
      items,
    };
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) throw new ApiError(400, "请输入约定名称");
    if (title.length > 40) throw new ApiError(400, "约定名称最多 40 字");
    const emoji = typeof body.emoji === "string" && body.emoji.trim() ? body.emoji.trim().slice(0, 8) : "✨";

    const count = await prisma.coupleHabit.count({ where: { coupleId: me.coupleId, archived: false } });
    if (count >= 20) throw new ApiError(400, "最多同时创建 20 个共同约定");

    const habit = await prisma.coupleHabit.create({
      data: { coupleId: me.coupleId, title, emoji },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return habit;
  });
}
