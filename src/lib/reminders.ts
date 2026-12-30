import type { Prisma } from "@prisma/client";
import { daysBetween, homeToday, localDate, nextOccurrence } from "./calendar";
import { prisma } from "./db";
import { expireTrash } from "./trash";
import { cleanupExpiredBackupJobs } from "./backup-jobs";
import { enqueue, notifyUser, pushSelect, retryDue } from "./notify";

async function schedule(coupleId: string, days: number, body: string, tag: string,
  claim: (tx: Prisma.TransactionClient) => Promise<{ count: number }>) {
  const deliveries = await prisma.$transaction(async tx => {
    if (!(await claim(tx)).count) return null;
    const users = await tx.user.findMany({ where: { coupleId }, select: pushSelect });
    return Promise.all(users.map(async user => ({
      user, jobs: await enqueue(tx, user, "anniversary"),
    })));
  });
  if (!deliveries) return 0;
  const name = tag === "together" ? "在一起的周年纪念日" : "纪念日";
  const title = days ? "距离" + name + "还有 " + days + " 天" : "今天是" + name;
  await Promise.all(deliveries.map(({ user, jobs }) =>
    notifyUser(user, "anniversary", { title, body, tag, url: "/anniversary" }, jobs)
  ));
  return 1;
}

function parseEventOffsets(raw?: string | null): number[] {
  if (!raw) return [0, 1];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [0, 1];
    return Array.from(
      new Set(parsed.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 365))
    ).sort((a, b) => a - b);
  } catch {
    return [0, 1];
  }
}

export async function checkReminders(coupleId?: string) {
  const date = homeToday();
  const today = localDate(date);
  await Promise.all([expireTrash(coupleId), retryDue(coupleId), cleanupExpiredBackupJobs().catch(() => {})]);
  const homes = await prisma.couple.findMany({
    where: { id: coupleId, archivedAt: null },
    select: {
      id: true,
      startDate: true,
      anniversarySent: true,
      anniversaries: true,
      calendarEvents: {
        where: { status: "active", eventDate: { gte: date } },
        include: { reminders: true },
      },
      users: { select: pushSelect },
    },
  });
  let claimed = 0;
  for (const home of homes) {
    const first = localDate(home.startDate);
    const next = nextOccurrence({ date: home.startDate, repeat: true }, today);
    const offset = daysBetween(next, today);
    if (next.getFullYear() > first.getFullYear() && [0, 1, 7].includes(offset) && home.anniversarySent !== date &&
        !home.anniversaries.some(a => a.repeat && a.date === home.startDate)) {
      claimed += await schedule(home.id, offset, "在一起 " + (next.getFullYear() - first.getFullYear()) + " 周年 💕",
        "together", tx => tx.couple.updateMany({
          where: { id: home.id, archivedAt: null, startDate: home.startDate, anniversarySent: home.anniversarySent },
          data: { anniversarySent: date },
        }));
    }
    for (const item of home.anniversaries) {
      const days = daysBetween(nextOccurrence(item, today), today);
      if (![0, 1, 7].includes(days) || item.remindedOn === date) continue;
      claimed += await schedule(home.id, days, (item.emoji || "🎂") + " " + item.name,
        "anniversary-" + item.id, tx => tx.anniversary.updateMany({
          where: { id: item.id, date: item.date, repeat: item.repeat, remindedOn: item.remindedOn },
          data: { remindedOn: date },
        }));
    }
    for (const ev of home.calendarEvents) {
      const days = daysBetween(localDate(ev.eventDate), today);
      if (days < 0) continue;
      const targetUrl = `/anniversary?tab=calendar&date=${ev.eventDate}`;
      for (const user of home.users) {
        const pref = ev.reminders.find(r => r.userId === user.id);
        const offsets = parseEventOffsets(pref?.offsets);
        if (!offsets.includes(days)) continue;
        const eventId = `cal:${ev.id}:${ev.eventDate}:v${ev.version}:d${days}`;
        const jobs = await enqueue(prisma, user, "calendar", { eventId, targetUrl });
        if (!jobs.length) continue;
        claimed += 1;
        const title = days === 0
          ? (ev.kind === "meetup" ? "今天见面啦" : "今日共同日程")
          : `距离共同日程还有 ${days} 天`;
        const body = `${ev.title}${ev.location ? " · " + ev.location : ""}`;
        await notifyUser(user, "calendar", { title, body, tag: `cal-${ev.id}`, url: targetUrl }, jobs);
      }
    }
  }
  return { claimed };
}
