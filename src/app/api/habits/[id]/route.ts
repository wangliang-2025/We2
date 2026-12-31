import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { addDaysToDateOnly, homeToday, isDateOnly } from "@/lib/calendar";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const habit = await prisma.coupleHabit.findUnique({ where: { id: params.id } });
    if (!habit || habit.coupleId !== me.coupleId) throw new ApiError(404, "约定不存在");

    const body = await req.json().catch(() => ({}));
    const today = homeToday();
    let date = today;
    if (body.date !== undefined && body.date !== null && body.date !== "") {
      if (!isDateOnly(body.date)) throw new ApiError(400, "打卡日期格式无效");
      if (body.date > today) throw new ApiError(400, "不能给未来日期提前打卡");
      if (body.date < addDaysToDateOnly(today, -7)) throw new ApiError(400, "仅支持补卡最近 7 天内的记录");
      date = body.date;
    }

    const key = { habitId: habit.id, userId: me.id, date };
    const existing = await prisma.habitCheckin.findUnique({ where: { habitId_userId_date: key } });
    let checked: boolean;
    if (existing) {
      await prisma.habitCheckin.delete({ where: { id: existing.id } });
      checked = false;
    } else {
      await prisma.habitCheckin.create({
        data: { habitId: habit.id, coupleId: me.coupleId, userId: me.id, date },
      });
      checked = true;
    }
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { checked, date };
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const habit = await prisma.coupleHabit.findUnique({ where: { id: params.id } });
    if (!habit || habit.coupleId !== me.coupleId) throw new ApiError(404, "约定不存在");
    await prisma.coupleHabit.delete({ where: { id: habit.id } });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
