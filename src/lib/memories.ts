import { prisma } from "./db";
import { homeDateOf, homeToday, isDateOnly } from "./calendar";
import { visibleDiary } from "./diary";

export const MEMORY_TYPES = ["photo", "diary", "wish", "place", "anniversary", "question"] as const;
export type MemoryType = (typeof MEMORY_TYPES)[number];

export type MemoryItem = {
  type: MemoryType;
  sourceId: string;
  eventDate: string; // YYYY-MM-DD in HOME_TIMEZONE
  title: string;
  summary: string;
  thumbnail?: string | null;
  emoji?: string | null;
  href: string;
};

export type OnThisDayGroup = {
  year: number;
  yearsAgo: number;
  items: MemoryItem[];
};

export type MemoryQueryResult = {
  items: MemoryItem[];
  nextCursor: string | null;
  onThisDayGroups?: OnThisDayGroup[];
  today: string;
};

export type MemoryQueryOptions = {
  mode: "timeline" | "onThisDay";
  types?: MemoryType[];
  year?: number;
  month?: number;
  cursor?: string | null;
  limit?: number;
};

function compareMemoriesDesc(a: MemoryItem, b: MemoryItem): number {
  if (a.eventDate !== b.eventDate) return b.eventDate.localeCompare(a.eventDate);
  if (a.type !== b.type) return b.type.localeCompare(a.type);
  return b.sourceId.localeCompare(a.sourceId);
}

export async function queryMemories(
  me: { id: string; coupleId: string },
  opts: MemoryQueryOptions
): Promise<MemoryQueryResult> {
  const today = homeToday();
  const todayYear = Number(today.slice(0, 4));
  const todayMmDd = today.slice(5, 10);
  const typeSet = new Set<MemoryType>(
    opts.types?.length ? opts.types.filter(t => MEMORY_TYPES.includes(t)) : MEMORY_TYPES
  );
  const where = { coupleId: me.coupleId };

  const [photos, diaries, wishes, places, anniversaries, questions] = await Promise.all([
    typeSet.has("photo")
      ? prisma.photo.findMany({
          where,
          select: { id: true, url: true, thumbnail: true, caption: true, album: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : Promise.resolve([]),
    typeSet.has("diary")
      ? prisma.diary.findMany({
          where: { ...where, OR: [{ authorId: me.id }, { privacy: { not: "private" } }] },
          select: { id: true, authorId: true, title: true, content: true, privacy: true, unlockAt: true, mood: true, weather: true, coupleId: true, version: true, createdAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })
      : Promise.resolve([]),
    typeSet.has("wish")
      ? prisma.wish.findMany({
          where: { ...where, done: true, doneAt: { not: null } },
          select: { id: true, text: true, description: true, category: true, photo: true, doneAt: true },
        })
      : Promise.resolve([]),
    typeSet.has("place")
      ? prisma.place.findMany({
          where: { ...where, type: "visited", visitDate: { not: null } },
          select: { id: true, name: true, notes: true, emoji: true, visitDate: true },
        })
      : Promise.resolve([]),
    typeSet.has("anniversary")
      ? prisma.anniversary.findMany({
          where,
          select: { id: true, name: true, date: true, emoji: true },
        })
      : Promise.resolve([]),
    typeSet.has("question")
      ? prisma.dailyQuestion.findMany({
          where: { ...where, revealedAt: { not: null }, revealedOn: { not: null } },
          select: { id: true, questionZh: true, questionEn: true, revealedOn: true },
        })
      : Promise.resolve([]),
  ]);

  const all: MemoryItem[] = [];

  for (const p of photos) {
    all.push({
      type: "photo",
      sourceId: p.id,
      eventDate: homeDateOf(p.createdAt),
      title: p.caption || p.album || "照片",
      summary: p.album || "",
      thumbnail: p.thumbnail || p.url,
      href: "/album?entry=" + encodeURIComponent(p.id),
    });
  }

  for (const d of diaries) {
    // 未解锁时间胶囊不进入回忆摘要
    const checked = visibleDiary(d, today);
    if (checked.locked) continue;
    all.push({
      type: "diary",
      sourceId: d.id,
      eventDate: homeDateOf(d.createdAt),
      title: checked.title || "日记",
      summary: checked.content.slice(0, 80),
      href: "/diary?entry=" + encodeURIComponent(d.id),
    });
  }

  for (const w of wishes) {
    if (!w.doneAt) continue;
    all.push({
      type: "wish",
      sourceId: w.id,
      eventDate: homeDateOf(w.doneAt),
      title: w.text,
      summary: w.description?.slice(0, 80) || "",
      thumbnail: w.photo || null,
      href: "/wishlist",
    });
  }

  for (const pl of places) {
    if (!isDateOnly(pl.visitDate)) continue;
    all.push({
      type: "place",
      sourceId: pl.id,
      eventDate: pl.visitDate,
      title: pl.name,
      summary: pl.notes?.slice(0, 80) || "",
      emoji: pl.emoji || "📍",
      href: "/map",
    });
  }

  for (const ann of anniversaries) {
    if (!isDateOnly(ann.date)) continue;
    all.push({
      type: "anniversary",
      sourceId: ann.id,
      eventDate: ann.date,
      title: ann.name,
      summary: "",
      emoji: ann.emoji || "🎂",
      href: "/anniversary",
    });
  }

  for (const q of questions) {
    if (!q.revealedOn || !isDateOnly(q.revealedOn)) continue;
    all.push({
      type: "question",
      sourceId: q.id,
      eventDate: q.revealedOn,
      title: q.questionZh,
      summary: q.questionEn,
      emoji: "💌",
      href: "/#daily-question",
    });
  }

  if (opts.mode === "onThisDay") {
    // 严格仅匹配往年同月同日（02-29 只匹配真实闰日）
    const matches = all
      .filter(item => {
        const y = Number(item.eventDate.slice(0, 4));
        return y < todayYear && item.eventDate.slice(5, 10) === todayMmDd;
      })
      .sort(compareMemoriesDesc);

    const groupMap = new Map<number, MemoryItem[]>();
    for (const item of matches) {
      const y = Number(item.eventDate.slice(0, 4));
      const arr = groupMap.get(y) ?? [];
      arr.push(item);
      groupMap.set(y, arr);
    }
    const onThisDayGroups: OnThisDayGroup[] = Array.from(groupMap.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([year, items]) => ({
        year,
        yearsAgo: todayYear - year,
        items,
      }));
    return {
      items: matches,
      nextCursor: null,
      onThisDayGroups,
      today,
    };
  }

  let filtered = all.sort(compareMemoriesDesc);
  if (opts.year) {
    const prefix = `${opts.year}-`;
    filtered = filtered.filter(i => i.eventDate.startsWith(prefix));
  }
  if (opts.month && opts.month >= 1 && opts.month <= 12) {
    const mm = String(opts.month).padStart(2, "0");
    filtered = filtered.filter(i => i.eventDate.slice(5, 7) === mm);
  }

  if (opts.cursor) {
    const [cDate, cType, cId] = opts.cursor.split("|");
    if (cDate && cType && cId) {
      const cursorItem: MemoryItem = {
        eventDate: cDate,
        type: cType as MemoryType,
        sourceId: cId,
        title: "",
        summary: "",
        href: "",
      };
      filtered = filtered.filter(item => compareMemoriesDesc(item, cursorItem) > 0);
    }
  }

  const limit = Math.min(100, Math.max(1, opts.limit ?? 30));
  const slice = filtered.slice(0, limit);
  const last = slice.at(-1);
  const nextCursor = filtered.length > limit && last ? `${last.eventDate}|${last.type}|${last.sourceId}` : null;

  return {
    items: slice,
    nextCursor,
    today,
  };
}
