import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { isDateOnly } from "@/lib/calendar";
import { publish } from "@/lib/event-bus";
import type { Mood } from "@prisma/client";

// 数据库按创建者/加入者保存，API 按当前查看者返回。
function forViewer(entry: Mood, role: string) {
  return role === "you" ? entry : { ...entry, yourMood: entry.theirMood, theirMood: entry.yourMood };
}

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const entries = await prisma.mood.findMany({ where: { coupleId: me.coupleId } });
    return entries.map(entry => forViewer(entry, me.role));
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const { date, note } = body;
    const mood = body.mood ?? body.yourMood;
    if (!isDateOnly(date)) throw new ApiError(400, "日期无效");
    if ("theirMood" in body) throw new ApiError(403, "只能记录自己的心情");
    if (mood !== undefined && (!Number.isInteger(mood) || mood < 1 || mood > 5)) {
      throw new ApiError(400, "心情分数无效");
    }
    if (typeof note !== "string" && (note !== undefined || mood === undefined)) {
      throw new ApiError(400, "请输入心情或备注");
    }
    if (note?.length > 2000) throw new ApiError(400, "备注最多 2000 字");
    const data = { [me.role === "you" ? "yourMood" : "theirMood"]: mood, note };
    const key = { coupleId: me.coupleId, date };
    const entry = await prisma.mood.upsert({
      where: { coupleId_date: key }, create: { ...key, ...data }, update: data,
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    if (typeof mood === "number" && mood <= 2) {
      const { sendNotificationToPartner } = await import("@/lib/notify");
      void sendNotificationToPartner(
        me,
        "lowMood",
        {
          title: "心情关怀",
          body: "对方今天心情有些低落，去小屋抱抱 TA 吧",
          url: `/mood?date=${date}`,
          tag: `low-mood-${date}`,
        },
        { eventId: `lowmood:${me.id}:${date}` }
      ).catch(() => {});
    }
    return forViewer(entry, me.role);
  });
}
