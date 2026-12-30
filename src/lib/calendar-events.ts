import type { CalendarEvent, Prisma } from "@prisma/client";
import { ApiError } from "@/lib/auth";
import {
  addDaysToDateOnly,
  anniversaryDateInYear,
  daysBetween,
  homeDateOf,
  homeToday,
  isDateOnly,
  isValidTimeZone,
  isYearMonth,
  localDate,
  monthBounds,
  resolveZonedDateTime,
} from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { visibleDiary } from "@/lib/diary";
import { optionalText, requiredText } from "@/lib/record-input";

export const CALENDAR_KINDS = ["meetup", "date", "birthday", "other"] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseOffsets(raw: unknown): number[] {
  if (raw === undefined || raw === null) return [0, 1];
  if (!Array.isArray(raw)) throw new ApiError(400, "提醒提前量格式无效");
  if (raw.length > 5) throw new ApiError(400, "最多设置 5 个提醒时间");
  const valid = raw.map(n => {
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 365) {
      throw new ApiError(400, "提醒提前量需为 0 到 365 的整数天");
    }
    return n as number;
  });
  return Array.from(new Set(valid)).sort((a, b) => a - b);
}

export function storedOffsets(raw?: string | null): number[] {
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

export function serializeCalendarEvent(
  ev: CalendarEvent,
  myReminderOffsets: number[] = [0, 1],
  extra?: {
    wish?: { id: string; text: string; done: boolean } | null;
    place?: { id: string; name: string; type: string; visitDate: string | null } | null;
  }
) {
  return {
    id: ev.id,
    coupleId: ev.coupleId,
    authorId: ev.authorId,
    kind: ev.kind as CalendarKind,
    title: ev.title,
    allDay: ev.allDay,
    eventDate: ev.eventDate,
    startAt: ev.startAt ? ev.startAt.toISOString() : null,
    timezone: ev.timezone,
    location: ev.location,
    notes: ev.notes,
    status: ev.status as "active" | "cancelled",
    wishId: ev.wishId,
    placeId: ev.placeId,
    version: ev.version,
    createdAt: ev.createdAt.toISOString(),
    updatedAt: ev.updatedAt.toISOString(),
    myReminderOffsets,
    wish: extra?.wish ?? null,
    place: extra?.place ?? null,
  };
}

export async function cancelEventDeliveries(
  tx: Pick<typeof prisma, "delivery">,
  coupleId: string,
  eventId: string
) {
  await tx.delivery.updateMany({
    where: {
      coupleId,
      type: "calendar",
      state: { in: ["pending", "retry", "deferred"] },
      eventId: { startsWith: `cal:${eventId}:` },
    },
    data: { state: "cancelled", retryAt: null, errorCode: "event_changed" },
  });
}

export function parseEventSchedule(body: Record<string, unknown>) {
  const allDay = body.allDay !== false;
  if (allDay) {
    if (!isDateOnly(body.eventDate)) throw new ApiError(400, "日期格式无效");
    return {
      allDay: true,
      eventDate: body.eventDate,
      startAt: null as Date | null,
      timezone: null as string | null,
    };
  }
  const timezone = typeof body.timezone === "string" && body.timezone.trim()
    ? body.timezone.trim()
    : (process.env.HOME_TIMEZONE || "Asia/Shanghai");
  if (!isValidTimeZone(timezone)) {
    throw new ApiError(400, "时区无效");
  }
  // 允许直接传已确认的 UTC ISO（如解决 DST 重复时刻后）
  if (typeof body.startAt === "string" && body.startAt.trim()) {
    const dt = new Date(body.startAt);
    if (!Number.isFinite(dt.getTime())) throw new ApiError(400, "具体时刻无效");
    return {
      allDay: false,
      eventDate: homeDateOf(dt),
      startAt: dt,
      timezone,
    };
  }
  const localDateStr = body.localDate ?? body.eventDate;
  const localTimeStr = body.localTime;
  if (!isDateOnly(localDateStr)) throw new ApiError(400, "日期格式无效");
  if (typeof localTimeStr !== "string" || !TIME_RE.test(localTimeStr)) {
    throw new ApiError(400, "时间格式无效（需为 HH:mm）");
  }
  const resolved = resolveZonedDateTime(localDateStr, localTimeStr, timezone);
  if (resolved.status === "nonexistent") {
    throw new ApiError(
      400,
      "该时间在夏令时切换时不存在，请重新选择",
      "DST_NONEXISTENT",
      resolved
    );
  }
  if (resolved.status === "ambiguous") {
    if (body.dstChoice === "earlier") {
      const dt = new Date(resolved.earlierIso);
      return { allDay: false, eventDate: homeDateOf(dt), startAt: dt, timezone };
    }
    if (body.dstChoice === "later") {
      const dt = new Date(resolved.laterIso);
      return { allDay: false, eventDate: homeDateOf(dt), startAt: dt, timezone };
    }
    throw new ApiError(
      409,
      "该时间在夏令时结束时出现两次，请选择具体时刻",
      "DST_AMBIGUOUS",
      resolved
    );
  }
  return {
    allDay: false,
    eventDate: resolved.homeDate,
    startAt: new Date(resolved.iso),
    timezone,
  };
}

export async function validateEventInput(
  tx: Prisma.TransactionClient,
  coupleId: string,
  body: Record<string, unknown>
) {
  const kind = body.kind ?? "date";
  if (typeof kind !== "string" || !(CALENDAR_KINDS as readonly string[]).includes(kind)) {
    throw new ApiError(400, "日程类型无效");
  }
  const title = requiredText(body.title, "标题", 120);
  const location = optionalText(body.location, 120);
  const notes = optionalText(body.notes, 2000);
  const schedule = parseEventSchedule(body);
  const wishId = optionalText(body.wishId, 64);
  if (wishId) {
    const wish = await tx.wish.findUnique({ where: { id: wishId, coupleId }, select: { id: true } });
    if (!wish) throw new ApiError(404, "关联的心愿不存在");
  }
  const placeId = optionalText(body.placeId, 64);
  if (placeId) {
    const place = await tx.place.findUnique({ where: { id: placeId, coupleId }, select: { id: true } });
    if (!place) throw new ApiError(404, "关联的地点不存在");
  }
  return { kind, title, location, notes, wishId, placeId, ...schedule };
}

export type CalendarItemDTO = {
  id: string;
  date: string;
  source: "anniversary" | "event" | "wish" | "capsule" | "diary" | "mood";
  title: string;
  subtitle?: string;
  emoji?: string;
  status?: string;
  locked?: boolean;
  href: string;
  event?: ReturnType<typeof serializeCalendarEvent>;
  yourMood?: number | null;
  theirMood?: number | null;
  reactionCount?: number;
  done?: boolean;
};

export async function getCalendarMonth(
  me: { id: string; coupleId: string; role: string },
  monthParam?: string | null
) {
  const today = homeToday();
  const month = monthParam && monthParam.trim() ? monthParam.trim() : today.slice(0, 7);
  if (!isYearMonth(month)) throw new ApiError(400, "月份格式无效（需为 YYYY-MM）");
  const bounds = monthBounds(month);
  const utcFrom = new Date(addDaysToDateOnly(bounds.start, -1) + "T00:00:00Z");
  const utcTo = new Date(addDaysToDateOnly(bounds.end, 2) + "T00:00:00Z");

  const [couple, anniversaries, events, reminders, wishes, places, diaries, capsules, moods, reactions] =
    await Promise.all([
      prisma.couple.findUnique({ where: { id: me.coupleId }, select: { startDate: true } }),
      prisma.anniversary.findMany({ where: { coupleId: me.coupleId } }),
      prisma.calendarEvent.findMany({
        where: { coupleId: me.coupleId, eventDate: { gte: bounds.start, lte: bounds.end } },
        orderBy: [{ eventDate: "asc" }, { startAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.eventReminderPref.findMany({ where: { coupleId: me.coupleId, userId: me.id } }),
      prisma.wish.findMany({
        where: { coupleId: me.coupleId, dueDate: { gte: bounds.start, lte: bounds.end } },
        select: { id: true, text: true, done: true, dueDate: true, category: true },
      }),
      prisma.place.findMany({
        where: { coupleId: me.coupleId },
        select: { id: true, name: true, type: true, visitDate: true },
      }),
      prisma.diary.findMany({
        where: {
          coupleId: me.coupleId,
          createdAt: { gte: utcFrom, lt: utcTo },
          OR: [{ privacy: "public" }, { privacy: "private", authorId: me.id }],
        },
        select: { id: true, title: true, privacy: true, authorId: true, mood: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      prisma.diary.findMany({
        where: {
          coupleId: me.coupleId,
          privacy: "capsule",
          unlockAt: { gte: bounds.start, lte: bounds.end },
        },
        select: { id: true, coupleId: true, title: true, content: true, mood: true, weather: true, privacy: true, unlockAt: true, authorId: true, version: true, createdAt: true },
        orderBy: [{ unlockAt: "asc" }, { id: "asc" }],
      }),
      prisma.mood.findMany({
        where: { coupleId: me.coupleId, date: { gte: bounds.start, lte: bounds.end } },
      }),
      prisma.moodReaction.findMany({
        where: { coupleId: me.coupleId, date: { gte: bounds.start, lte: bounds.end } },
        select: { date: true },
      }),
    ]);

  const reminderMap = new Map(reminders.map(r => [r.eventId, storedOffsets(r.offsets)]));
  const placeMap = new Map(places.map(p => [p.id, p]));
  // 额外查询被当月日程引用但自身没有当月 dueDate 的 wish
  const missingWishIds = events
    .map(e => e.wishId)
    .filter((id): id is string => Boolean(id) && !wishes.some(w => w.id === id));
  const extraWishes = missingWishIds.length
    ? await prisma.wish.findMany({
        where: { coupleId: me.coupleId, id: { in: Array.from(new Set(missingWishIds)) } },
        select: { id: true, text: true, done: true },
      })
    : [];
  const wishMap = new Map([
    ...wishes.map(w => [w.id, { id: w.id, text: w.text, done: w.done }] as const),
    ...extraWishes.map(w => [w.id, w] as const),
  ]);

  const items: CalendarItemDTO[] = [];

  // 1. 纪念日（含相恋周年，非闰年 2/29 映射 2/28）
  if (couple?.startDate && isDateOnly(couple.startDate)) {
    const startYear = Number(couple.startDate.slice(0, 4));
    const hasCustomTogether = anniversaries.some(a => a.repeat && a.date === couple.startDate);
    if (!hasCustomTogether && bounds.year >= startYear) {
      const dateStr = anniversaryDateInYear(couple.startDate, bounds.year);
      if (dateStr >= bounds.start && dateStr <= bounds.end) {
        const years = bounds.year - startYear;
        items.push({
          id: `ann-start-${bounds.year}`,
          date: dateStr,
          source: "anniversary",
          title: years > 0 ? `在一起 ${years} 周年` : "在一起的日子",
          emoji: "💝",
          href: "/anniversary",
        });
      }
    }
  }
  for (const a of anniversaries) {
    if (!isDateOnly(a.date)) continue;
    let dateStr: string | null = null;
    if (a.repeat) {
      const occ = anniversaryDateInYear(a.date, bounds.year);
      if (occ >= bounds.start && occ <= bounds.end) dateStr = occ;
    } else if (a.date >= bounds.start && a.date <= bounds.end) {
      dateStr = a.date;
    }
    if (dateStr) {
      items.push({
        id: `ann-${a.id}-${dateStr}`,
        date: dateStr,
        source: "anniversary",
        title: a.name,
        subtitle: a.repeat ? "每年" : undefined,
        emoji: a.emoji || "🎂",
        href: "/anniversary",
      });
    }
  }

  // 2. 共同日程
  for (const ev of events) {
    const dto = serializeCalendarEvent(ev, reminderMap.get(ev.id) ?? [0, 1], {
      wish: ev.wishId ? wishMap.get(ev.wishId) ?? null : null,
      place: ev.placeId ? placeMap.get(ev.placeId) ?? null : null,
    });
    const kindEmoji = ev.kind === "meetup" ? "🚄" : ev.kind === "birthday" ? "🎂" : ev.kind === "date" ? "🌸" : "📌";
    items.push({
      id: `evt-${ev.id}`,
      date: ev.eventDate,
      source: "event",
      title: ev.title,
      subtitle: ev.location || undefined,
      emoji: kindEmoji,
      status: ev.status,
      href: `/anniversary?tab=calendar&date=${ev.eventDate}`,
      event: dto,
    });
  }

  // 3. 心愿截止日
  for (const w of wishes) {
    if (!w.dueDate) continue;
    items.push({
      id: `wish-${w.id}`,
      date: w.dueDate,
      source: "wish",
      title: w.text,
      emoji: w.done ? "✅" : "🌠",
      done: w.done,
      href: `/wishlist?entry=${w.id}`,
    });
  }

  // 4. 可见日记（排除对方私密日记）
  for (const d of diaries) {
    const local = homeDateOf(d.createdAt);
    if (local < bounds.start || local > bounds.end) continue;
    items.push({
      id: `diary-${d.id}`,
      date: local,
      source: "diary",
      title: d.title || "日记",
      subtitle: d.privacy === "private" ? "仅自己可见" : undefined,
      emoji: d.privacy === "private" ? "🔒" : "📖",
      href: `/diary?entry=${d.id}`,
    });
  }

  // 5. 时间胶囊解锁日（未解锁严禁泄露标题或正文）
  for (const c of capsules) {
    if (!c.unlockAt) continue;
    const vis = visibleDiary(c, today);
    const locked = vis.locked;
    items.push({
      id: `capsule-${c.id}`,
      date: c.unlockAt,
      source: "capsule",
      title: locked ? "" : vis.title || "时间胶囊",
      locked,
      emoji: locked ? "🔐" : "💌",
      href: `/diary?entry=${c.id}`,
    });
  }

  // 6. 心情记录（按查看者转换 yourMood/theirMood）
  const reactionCounts = new Map<string, number>();
  for (const r of reactions) {
    reactionCounts.set(r.date, (reactionCounts.get(r.date) ?? 0) + 1);
  }
  for (const m of moods) {
    const yourMood = me.role === "you" ? m.yourMood : m.theirMood;
    const theirMood = me.role === "you" ? m.theirMood : m.yourMood;
    if (yourMood == null && theirMood == null) continue;
    items.push({
      id: `mood-${m.date}`,
      date: m.date,
      source: "mood",
      title: "心情打卡",
      emoji: "😊",
      yourMood,
      theirMood,
      reactionCount: reactionCounts.get(m.date) ?? 0,
      href: `/mood?date=${m.date}`,
    });
  }

  const days: Record<string, CalendarItemDTO[]> = {};
  for (const item of items) {
    if (!days[item.date]) days[item.date] = [];
    days[item.date].push(item);
  }

  return {
    month,
    homeTimezone: process.env.HOME_TIMEZONE || "Asia/Shanghai",
    today,
    days,
    items,
  };
}

export function selectNextMeetup(
  events: CalendarEvent[],
  now = new Date(),
  todayStr = homeToday(now)
) {
  const active = events.filter(e => e.kind === "meetup" && e.status === "active");
  const nowMs = now.getTime();
  const todayDate = localDate(todayStr);

  // 未来有效见面：定时按 startAt > now，全天按 eventDate >= todayStr
  const upcoming = active
    .map(ev => {
      if (!ev.allDay && ev.startAt) {
        const diff = ev.startAt.getTime() - nowMs;
        if (diff <= 0) return null;
        return {
          ev,
          sortMs: ev.startAt.getTime(),
          state: "upcoming" as const,
          remainingMs: diff,
          daysLeft: Math.ceil(diff / 86400_000),
        };
      }
      const d = daysBetween(localDate(ev.eventDate), todayDate);
      if (d < 0) return null;
      return {
        ev,
        sortMs: localDate(ev.eventDate).getTime() + 86399_000,
        state: d === 0 ? ("today" as const) : ("upcoming" as const),
        remainingMs: null as number | null,
        daysLeft: d,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.sortMs - b.sortMs);

  if (upcoming.length > 0) {
    return upcoming[0];
  }

  // 若无未来有效见面，查找最近 24 小时内刚跨过约定时刻的定时见面，显示“已到约定时间”
  const arrived = active
    .filter(ev => !ev.allDay && ev.startAt && ev.startAt.getTime() <= nowMs && nowMs - ev.startAt.getTime() <= 24 * 3600_000)
    .sort((a, b) => (b.startAt?.getTime() ?? 0) - (a.startAt?.getTime() ?? 0));
  if (arrived.length > 0) {
    return {
      ev: arrived[0],
      sortMs: arrived[0].startAt!.getTime(),
      state: "arrived" as const,
      remainingMs: 0,
      daysLeft: 0,
    };
  }
  return null;
}
