import { apiHandler, requireUser } from "@/lib/auth";
import { homeToday } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import {
  selectNextMeetup,
  serializeCalendarEvent,
  storedOffsets,
} from "@/lib/calendar-events";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const now = new Date();
    const today = homeToday(now);
    const events = await prisma.calendarEvent.findMany({
      where: { coupleId: me.coupleId, kind: "meetup", status: "active" },
      orderBy: [{ eventDate: "asc" }, { startAt: "asc" }],
    });
    const picked = selectNextMeetup(events, now, today);
    if (!picked) {
      return {
        meetup: null,
        state: "none" as const,
        remainingMs: null,
        daysLeft: null,
        serverNow: now.toISOString(),
        homeTimezone: process.env.HOME_TIMEZONE || "Asia/Shanghai",
      };
    }
    const [pref, wish, place] = await Promise.all([
      prisma.eventReminderPref.findUnique({
        where: { userId_eventId: { userId: me.id, eventId: picked.ev.id } },
      }),
      picked.ev.wishId
        ? prisma.wish.findUnique({
            where: { id: picked.ev.wishId, coupleId: me.coupleId },
            select: { id: true, text: true, done: true },
          })
        : null,
      picked.ev.placeId
        ? prisma.place.findUnique({
            where: { id: picked.ev.placeId, coupleId: me.coupleId },
            select: { id: true, name: true, type: true, visitDate: true },
          })
        : null,
    ]);
    return {
      meetup: serializeCalendarEvent(picked.ev, storedOffsets(pref?.offsets), { wish, place }),
      state: picked.state,
      remainingMs: picked.remainingMs,
      daysLeft: picked.daysLeft,
      serverNow: now.toISOString(),
      homeTimezone: process.env.HOME_TIMEZONE || "Asia/Shanghai",
    };
  });
}
