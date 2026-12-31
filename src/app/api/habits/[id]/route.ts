import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { homeToday } from "@/lib/calendar";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const habit = await prisma.coupleHabit.findUnique({ where: { id: params.id } });
    if (!habit || habit.coupleId !== me.coupleId) throw new ApiError(404, "约定不存在");

    const body = await req.json().catch(() => ({}));
    const date = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : homeToday();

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
