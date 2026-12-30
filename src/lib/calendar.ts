// 日历日期不携带 UTC 偏移，避免在本地时区显示为前一天。
export function isDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

export function localDate(value: string) {
  return new Date(value + "T00:00:00");
}

export function daysBetween(target: Date, today = new Date()) {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return (day(target) - day(today)) / 86400000;
}

export function nextOccurrence(a: { date: string; repeat: boolean }, today = new Date()) {
  const original = localDate(a.date);
  if (!a.repeat || daysBetween(original, today) >= 0) return original;
  // 2 月 29 日在非闰年按当月最后一天计算。
  const inYear = (year: number) => {
    const month = original.getMonth();
    return new Date(year, month, Math.min(original.getDate(), new Date(year, month + 1, 0).getDate()));
  };
  const next = inYear(today.getFullYear());
  return daysBetween(next, today) < 0 ? inYear(today.getFullYear() + 1) : next;
}

// 两个人可能在不同的时区，胶囊使用统一的服务端日历。
export function homeToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: process.env.HOME_TIMEZONE || "Asia/Shanghai",
  }).format(now);
}

export function homeDateOf(input: Date | string): string {
  if (typeof input === "string" && isDateOnly(input)) return input;
  const dt = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(dt.getTime())) return homeToday();
  return homeToday(dt);
}

export function addDaysToDateOnly(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function isYearMonth(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d\d$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function monthBounds(ym: string) {
  const [year, month] = ym.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return {
    year,
    month,
    daysInMonth,
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(daysInMonth).padStart(2, "0")}`,
  };
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz.trim() || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function formatPartsInZone(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
  const year = get("year");
  const month = get("month");
  const day = get("day");
  let hour = get("hour");
  if (hour === 24) hour = 0;
  const minute = get("minute");
  const second = get("second");
  return { year, month, day, hour, minute, second };
}

function zoneOffsetMs(utcMs: number, timeZone: string) {
  const p = formatPartsInZone(utcMs, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - utcMs;
}

export function formatLocalInZone(input: Date | string, timeZone: string) {
  const dt = input instanceof Date ? input : new Date(input);
  const p = formatPartsInZone(dt.getTime(), timeZone);
  return {
    date: `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`,
    time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
  };
}

export type ZonedResolution =
  | { status: "ok"; iso: string; homeDate: string }
  | { status: "nonexistent"; suggestedIso: string; suggestedLocalDate: string; suggestedLocalTime: string }
  | { status: "ambiguous"; earlierIso: string; laterIso: string };

export function resolveZonedDateTime(localDate: string, localTime: string, timeZone: string): ZonedResolution {
  const [y, m, d] = localDate.split("-").map(Number);
  const [hh, mm] = localTime.split(":").map(Number);
  const targetNaiveMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  const span = 36 * 3600_000;
  const offsetBefore = zoneOffsetMs(targetNaiveMs - span, timeZone);
  const offsetAfter = zoneOffsetMs(targetNaiveMs + span, timeZone);
  const candidates = Array.from(new Set([targetNaiveMs - offsetBefore, targetNaiveMs - offsetAfter])).sort(
    (a, b) => a - b
  );
  const matches = candidates.filter(utcMs => {
    const f = formatLocalInZone(new Date(utcMs), timeZone);
    return f.date === localDate && f.time === localTime;
  });
  if (matches.length === 1) {
    const iso = new Date(matches[0]).toISOString();
    return { status: "ok", iso, homeDate: homeDateOf(new Date(matches[0])) };
  }
  if (matches.length >= 2) {
    return {
      status: "ambiguous",
      earlierIso: new Date(matches[0]).toISOString(),
      laterIso: new Date(matches[matches.length - 1]).toISOString(),
    };
  }
  // 夏令时春跳缺口：使用跳变前偏移量换算出的 UTC 时刻即为跳过后的首个合法本地时间。
  const suggestedMs = targetNaiveMs - offsetBefore;
  const suggested = formatLocalInZone(new Date(suggestedMs), timeZone);
  return {
    status: "nonexistent",
    suggestedIso: new Date(suggestedMs).toISOString(),
    suggestedLocalDate: suggested.date,
    suggestedLocalTime: suggested.time,
  };
}

// 年度纪念日在指定年份的日期，非闰年 2 月 29 日按现有规则映射为 2 月 28 日。
export function anniversaryDateInYear(dateStr: string, year: number): string {
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, maxDay)).padStart(2, "0")}`;
}
