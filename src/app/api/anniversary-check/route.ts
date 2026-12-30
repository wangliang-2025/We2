import { homeToday, localDate, nextOccurrence, daysBetween } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser } from "@/lib/auth";
import { checkReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const today = localDate(homeToday());
    const items = await prisma.anniversary.findMany({ where: { coupleId: me.coupleId } });
    return { today: items.filter(a => daysBetween(nextOccurrence(a, today), today) === 0), ok: true };
  });
}

export async function POST() {
  return apiHandler(async () => checkReminders((await requireUser()).coupleId));
}
