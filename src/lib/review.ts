import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { ApiError } from "@/lib/auth";
import {
  addDaysToDateOnly,
  daysBetween,
  homeDateOf,
  homeToday,
  isDateOnly,
  isYearMonth,
  localDate,
  monthBounds,
  resolveZonedDateTime,
} from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { visibleDiary } from "@/lib/diary";
import { imageName, messageImage } from "@/lib/media";

export type ReviewPeriod = {
  type: "month" | "year";
  periodKey: string;
  startDate: string;
  endDate: string; // inclusive nominal end
  clippedEndDate: string; // inclusive effective end (capped at today)
  isPartial: boolean;
  isFuture: boolean;
  startUtc: Date;
  endUtcExclusive: Date;
  homeTimezone: string;
};

function startOfHomeDayUtc(dateStr: string, tz: string): Date {
  const res = resolveZonedDateTime(dateStr, "00:00", tz);
  if (res.status === "ok") return new Date(res.iso);
  if (res.status === "ambiguous") return new Date(res.earlierIso);
  return new Date(res.suggestedIso);
}

export function parseReviewPeriod(
  typeParam?: string | null,
  periodParam?: string | null,
  now = new Date()
): ReviewPeriod {
  const tz = process.env.HOME_TIMEZONE || "Asia/Shanghai";
  const today = homeToday(now);
  const type: "month" | "year" = typeParam === "month" ? "month" : "year";

  let periodKey: string;
  let startDate: string;
  let endDate: string;
  let nextStartDate: string;

  if (type === "month") {
    periodKey = periodParam?.trim() || today.slice(0, 7);
    if (!isYearMonth(periodKey)) throw new ApiError(400, "月份格式无效（需为 YYYY-MM）");
    const b = monthBounds(periodKey);
    startDate = b.start;
    endDate = b.end;
    nextStartDate = addDaysToDateOnly(b.end, 1);
  } else {
    periodKey = periodParam?.trim() || today.slice(0, 4);
    if (!/^[1-9]\d{3}$/.test(periodKey)) throw new ApiError(400, "年份格式无效（需为 YYYY）");
    startDate = `${periodKey}-01-01`;
    endDate = `${periodKey}-12-31`;
    nextStartDate = `${Number(periodKey) + 1}-01-01`;
  }

  const isFuture = startDate > today;
  const isPartial = !isFuture && today < endDate;
  const clippedEndDate = isFuture ? endDate : isPartial ? today : endDate;

  const startUtc = startOfHomeDayUtc(startDate, tz);
  const endUtcExclusive = startOfHomeDayUtc(nextStartDate, tz);

  return {
    type,
    periodKey,
    startDate,
    endDate,
    clippedEndDate,
    isPartial,
    isFuture,
    startUtc,
    endUtcExclusive,
    homeTimezone: tz,
  };
}

export function computeTogetherDays(
  coupleStartDate: string,
  period: ReviewPeriod,
  today = homeToday()
): number {
  if (!isDateOnly(coupleStartDate) || period.isFuture) return 0;
  const effStart = coupleStartDate > period.startDate ? coupleStartDate : period.startDate;
  const effEnd = period.endDate < today ? period.endDate : today;
  if (effStart > effEnd) return 0;
  // 自然日闭区间天数，首日计 1 天
  return daysBetween(localDate(effEnd), localDate(effStart)) + 1;
}

async function fileExistsForPhoto(coupleId: string, url: string): Promise<boolean> {
  const name = imageName(url, coupleId);
  if (!name) return false;
  const dir = path.resolve(process.env.UPLOAD_DIR || "./uploads", coupleId);
  try {
    await access(path.join(dir, name + ".webp"), constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export function buildLocalReviewSummary(stats: {
  periodKey: string;
  isPartial: boolean;
  startDate: string;
  clippedEndDate: string;
  togetherDays: number;
  photos: number;
  diaries: number;
  messages: number;
  places: number;
  wishes: number;
  questions: number;
}) {
  const totalActivity = stats.photos + stats.diaries + stats.messages + stats.places + stats.wishes + stats.questions;
  const rangeNote = stats.isPartial ? `（${stats.startDate} 至 ${stats.clippedEndDate}）` : "";
  if (totalActivity === 0 && stats.togetherDays === 0) {
    return `${stats.periodKey}${rangeNote}还没有记录，等待你们一起写下第一段回忆。`;
  }
  if (totalActivity === 0) {
    return `${stats.periodKey}${rangeNote}相伴 ${stats.togetherDays} 天，暂无新的照片、日记或互动记录。`;
  }
  const parts: string[] = [];
  if (stats.togetherDays > 0) parts.push(`相伴 ${stats.togetherDays} 天`);
  if (stats.photos > 0) parts.push(`拍下 ${stats.photos} 张照片`);
  if (stats.diaries > 0) parts.push(`写下 ${stats.diaries} 篇日记`);
  if (stats.messages > 0) parts.push(`互发 ${stats.messages} 条消息`);
  if (stats.places > 0) parts.push(`到访 ${stats.places} 个地方`);
  if (stats.wishes > 0) parts.push(`完成 ${stats.wishes} 个心愿`);
  if (stats.questions > 0) parts.push(`共同揭晓 ${stats.questions} 道问答`);
  return `${stats.periodKey}${rangeNote}：${parts.join("，")}。`;
}

export async function computeReviewReport(
  me: { id: string; coupleId: string },
  typeParam?: string | null,
  periodParam?: string | null,
  scope: "personal" | "share" = "personal",
  now = new Date()
) {
  const period = parseReviewPeriod(typeParam, periodParam, now);
  const today = homeToday(now);
  const { coupleId } = me;
  const createdRange = { gte: period.startUtc, lt: period.endUtcExclusive };

  const [couple, photosRaw, diariesRaw, messagesRaw, placesRaw, wishesRaw, questionsRaw, savedAlbum] =
    await Promise.all([
      prisma.couple.findUnique({ where: { id: coupleId }, select: { startDate: true } }),
      prisma.photo.findMany({
        where: { coupleId, createdAt: createdRange },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, url: true, thumbnail: true, caption: true, location: true, album: true, createdAt: true },
      }),
      prisma.diary.findMany({
        where: {
          coupleId,
          createdAt: createdRange,
          OR: scope === "share"
            ? [{ privacy: "public" }, { privacy: "capsule" }]
            : [{ privacy: { not: "private" } }, { authorId: me.id }],
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      prisma.message.findMany({
        where: { coupleId, createdAt: createdRange },
        select: { id: true, text: true, type: true, createdAt: true },
      }),
      prisma.place.findMany({
        where: {
          coupleId,
          type: "visited",
          visitDate: { gte: period.startDate, lte: period.clippedEndDate },
        },
        select: { id: true, name: true, visitDate: true, emoji: true, notes: true, latitude: true, longitude: true },
      }),
      prisma.wish.findMany({
        where: {
          coupleId,
          done: true,
          doneAt: createdRange,
        },
        select: { id: true, text: true, category: true, doneAt: true },
      }),
      prisma.dailyQuestion.findMany({
        where: {
          coupleId,
          revealedAt: { not: null },
          revealedOn: { gte: period.startDate, lte: period.clippedEndDate },
        },
        include: { answers: { select: { id: true, userId: true, content: true } } },
        orderBy: [{ revealedOn: "asc" }, { id: "asc" }],
      }),
      prisma.reviewAlbum.findUnique({
        where: { userId_coupleId_periodKey: { userId: me.id, coupleId, periodKey: period.periodKey } },
      }),
    ]);

  const togetherDays = couple?.startDate ? computeTogetherDays(couple.startDate, period, today) : 0;

  // 日记可见性与 share 脱敏：share 模式彻底排除私密与未解锁胶囊
  const diaries = diariesRaw
    .map(d => visibleDiary(d, today))
    .filter(d => {
      if (scope === "share") {
        return d.privacy === "public" || (d.privacy === "capsule" && !d.locked);
      }
      return true;
    })
    .map(d => ({
      id: d.id,
      title: d.locked ? "" : d.title,
      preview: d.locked ? "" : d.content.slice(0, 100),
      privacy: d.privacy,
      locked: d.locked,
      date: homeDateOf(d.createdAt),
    }));

  // 消息仅统计服务端有效记录，不对外返回聊天原文
  let textMessages = 0;
  let imageMessages = 0;
  let interactionMessages = 0;
  for (const m of messagesRaw) {
    if (m.type === "interaction") interactionMessages++;
    else if (messageImage(m.text)) imageMessages++;
    else textMessages++;
  }

  // 足迹：share 模式剥离精确经纬度坐标
  const places = placesRaw.map(p => ({
    id: p.id,
    name: p.name,
    visitDate: p.visitDate,
    emoji: p.emoji,
    ...(scope === "share" ? {} : { notes: p.notes, latitude: p.latitude, longitude: p.longitude }),
  }));

  const wishes = wishesRaw.map(w => ({
    id: w.id,
    text: w.text,
    category: w.category,
    doneDate: w.doneAt ? homeDateOf(w.doneAt) : null,
  }));

  // 仅双方均存在有效回答且已揭晓的问答计入共同报告
  const questions = questionsRaw
    .filter(q => q.answers.length >= 2)
    .map(q => ({
      id: q.id,
      date: q.date,
      revealedOn: q.revealedOn,
      questionZh: q.questionZh,
      questionEn: q.questionEn,
      ...(scope === "share" ? {} : { answerCount: q.answers.length }),
    }));

  // 核对照片文件完整性，缺失项跳过并说明
  const existingPhotos: typeof photosRaw = [];
  let skippedMissing = 0;
  for (const p of photosRaw) {
    if (await fileExistsForPhoto(coupleId, p.url)) existingPhotos.push(p);
    else skippedMissing++;
  }

  const photoMap = new Map(existingPhotos.map(p => [p.id, p]));
  let albumIds: string[];
  let coverPhotoId: string | null = null;
  if (savedAlbum) {
    let parsed: unknown = [];
    try { parsed = JSON.parse(savedAlbum.photoIds); } catch {}
    albumIds = Array.isArray(parsed)
      ? Array.from(new Set(parsed.filter((id): id is string => typeof id === "string" && photoMap.has(id))))
      : [];
    coverPhotoId = savedAlbum.coverPhotoId && photoMap.has(savedAlbum.coverPhotoId)
      ? savedAlbum.coverPhotoId
      : albumIds[0] ?? null;
  } else {
    // 默认按时间均匀抽取最多 12 张候选
    if (existingPhotos.length <= 12) {
      albumIds = existingPhotos.map(p => p.id);
    } else {
      const step = (existingPhotos.length - 1) / 11;
      albumIds = Array.from({ length: 12 }, (_, i) => existingPhotos[Math.round(i * step)].id);
    }
    coverPhotoId = albumIds[0] ?? null;
  }

  const formatPhoto = (p: (typeof existingPhotos)[number]) => ({
    id: p.id,
    url: p.url,
    thumbnail: p.thumbnail || p.url,
    caption: p.caption,
    date: homeDateOf(p.createdAt),
    ...(scope === "share" ? {} : { location: p.location, album: p.album }),
  });

  const stats = {
    togetherDays,
    photos: photosRaw.length,
    diaries: diaries.length,
    messages: messagesRaw.length,
    messageBreakdown: {
      text: textMessages,
      image: imageMessages,
      interaction: interactionMessages,
    },
    places: places.length,
    wishes: wishes.length,
    questions: questions.length,
  };

  const summary = buildLocalReviewSummary({
    periodKey: period.periodKey,
    isPartial: period.isPartial,
    startDate: period.startDate,
    clippedEndDate: period.clippedEndDate,
    togetherDays: stats.togetherDays,
    photos: stats.photos,
    diaries: stats.diaries,
    messages: stats.messages,
    places: stats.places,
    wishes: stats.wishes,
    questions: stats.questions,
  });

  return {
    scope,
    period: {
      type: period.type,
      periodKey: period.periodKey,
      startDate: period.startDate,
      endDate: period.endDate,
      clippedEndDate: period.clippedEndDate,
      isPartial: period.isPartial,
      isFuture: period.isFuture,
      homeTimezone: period.homeTimezone,
    },
    stats,
    summary: { source: "local" as const, text: summary },
    album: {
      coverPhotoId,
      photoIds: albumIds,
      photos: albumIds.map(id => formatPhoto(photoMap.get(id)!)),
      candidates: scope === "share" ? [] : existingPhotos.slice(0, 60).map(formatPhoto),
      skippedMissing,
    },
    sources: {
      photos: scope === "share" ? [] : existingPhotos.slice(0, 60).map(formatPhoto),
      diaries,
      places,
      wishes,
      questions,
    },
  };
}
