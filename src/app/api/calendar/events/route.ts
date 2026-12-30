import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import {
  parseOffsets,
  serializeCalendarEvent,
  storedOffsets,
  validateEventInput,
} from "@/lib/calendar-events";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const [events, reminders] = await Promise.all([
      prisma.calendarEvent.findMany({
        where: { coupleId: me.coupleId },
        orderBy: [{ eventDate: "asc" }, { startAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.eventReminderPref.findMany({
        where: { coupleId: me.coupleId, userId: me.id },
      }),
    ]);
    const rMap = new Map(reminders.map(r => [r.eventId, storedOffsets(r.offsets)]));
    return events.map(ev => serializeCalendarEvent(ev, rMap.get(ev.id) ?? [0, 1]));
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as Record<string, unknown>;
    const offsets = parseOffsets(body.reminderOffsets);
    const created = await prisma.$transaction(async tx => {
      const data = await validateEventInput(tx, me.coupleId, body);
      const ev = await tx.calendarEvent.create({
        data: {
          coupleId: me.coupleId,
          authorId: me.id,
          ...data,
          status: "active",
          version: 1,
        },
      });
      await tx.eventReminderPref.create({
        data: {
          userId: me.id,
          eventId: ev.id,
          coupleId: me.coupleId,
          offsets: JSON.stringify(offsets),
        },
      });
      return ev;
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return serializeCalendarEvent(created, offsets);
  });
}
