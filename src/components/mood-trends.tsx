"use client";

import { useEffect, useMemo, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { formatDate } from "@/lib/utils";
import { useI18n } from "@/i18n";
import { store, type MoodEntry } from "@/lib/storage";
import { TrendingUp, Smile } from "lucide-react";

const EMOJIS = ["", "😢", "🙁", "😐", "🙂", "😍"];

function buildLast30Days(moods: MoodEntry[]) {
  const byDate = new Map(moods.map((m) => [m.date, m]));
  const today = new Date();
  const days: Array<{
    date: string;
    label: string;
    mine: number | null;
    theirs: number | null;
    note?: string;
  }> = [];
  for (let i = 29; i >= 0; i--) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    const key = formatDate(dt);
    const entry = byDate.get(key);
    days.push({
      date: key,
      label: `${dt.getMonth() + 1}/${dt.getDate()}`,
      mine: entry?.yourMood ?? null,
      theirs: entry?.theirMood ?? null,
      note: entry?.note,
    });
  }
  return days;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const midX = (prev.x + curr.x) / 2;
    d += ` C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  return d;
}

function computeMoodStats() {
  const today = formatDate(new Date());
  const moods = store.moods.list().filter((m) => m.date <= today && (m.yourMood || m.theirMood));
  if (!moods.length) return null;
  const start = new Date();
  start.setDate(start.getDate() - 29);
  const since = formatDate(start);
  const average = (field: "yourMood" | "theirMood", from = "") => {
    const rows = moods.filter((m) => m.date >= from && m[field]);
    if (!rows.length) return null;
    return Math.round((rows.reduce((sum, row) => sum + row[field]!, 0) * 10) / rows.length) / 10;
  };
  return {
    moods,
    totalCount: moods.length,
    yourAvg: average("yourMood"),
    theirAvg: average("theirMood"),
    monthYourAvg: average("yourMood", since),
  };
}

export function MoodTrends() {
  const { locale } = useI18n();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onSync = () => setTick((n) => n + 1);
    window.addEventListener("ld:storage", onSync);
    return () => window.removeEventListener("ld:storage", onSync);
  }, []);

  const stats = useMemo(() => {
    void tick;
    return computeMoodStats();
  }, [tick]);
  const en = locale === "en";

  const series = useMemo(() => (stats ? buildLast30Days(stats.moods) : []), [stats]);

  if (!stats) return null;

  const avgEmoji = (v: number | null) =>
    v === null ? "🌱" : v >= 4 ? "😊" : v >= 3 ? "😐" : v >= 2 ? "🙁" : "😢";
  const score = en ? "pts" : "分";

  // SVG 坐标系统（响应宽度自适应）
  const W = 540;
  const H = 148;
  const padL = 28;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xFor = (idx: number) => padL + (idx / Math.max(1, series.length - 1)) * plotW;
  const yFor = (val: number) => padT + ((5 - val) / 4) * plotH;

  const minePts = series
    .map((d, i) => (d.mine ? { x: xFor(i), y: yFor(d.mine), idx: i, val: d.mine } : null))
    .filter((p): p is { x: number; y: number; idx: number; val: number } => Boolean(p));
  const theirPts = series
    .map((d, i) => (d.theirs ? { x: xFor(i), y: yFor(d.theirs), idx: i, val: d.theirs } : null))
    .filter((p): p is { x: number; y: number; idx: number; val: number } => Boolean(p));

  const minePath = buildSmoothPath(minePts);
  const theirPath = buildSmoothPath(theirPts);
  const mineArea =
    minePts.length >= 2
      ? `${minePath} L ${minePts[minePts.length - 1].x} ${padT + plotH} L ${minePts[0].x} ${padT + plotH} Z`
      : "";

  const activeDay = hoverIdx !== null ? series[hoverIdx] : null;
  const hasAnyRecent = minePts.length > 0 || theirPts.length > 0;

  return (
    <GlassCard variant="strong" className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium opacity-85">
          <TrendingUp size={16} className="text-rose-400" />
          {en ? "Mood trends (30 days)" : "近 30 天心情趋势"}
        </div>
        <div className="flex items-center gap-3 text-[11px] opacity-75">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-400 shadow-sm" />
            {en ? "Me" : "我"}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-purple-400 shadow-sm" />
            {en ? "Partner" : "TA"}
          </span>
        </div>
      </div>

      {hasAnyRecent && (
        <div className="glass-light rounded-2xl p-3 space-y-2">
          <div className="min-h-[20px] flex items-center justify-between text-[11px] px-1">
            {activeDay && (activeDay.mine || activeDay.theirs) ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold tabular-nums">{activeDay.date}</span>
                {activeDay.mine && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-400/20 text-rose-600 dark:text-rose-300 font-medium">
                    {en ? "Me" : "我"} {EMOJIS[activeDay.mine]} {activeDay.mine}
                  </span>
                )}
                {activeDay.theirs && (
                  <span className="px-2 py-0.5 rounded-full bg-purple-400/20 text-purple-600 dark:text-purple-300 font-medium">
                    {en ? "TA" : "TA"} {EMOJIS[activeDay.theirs]} {activeDay.theirs}
                  </span>
                )}
                {activeDay.note && <span className="opacity-70 truncate max-w-[200px]">· {activeDay.note}</span>}
              </div>
            ) : (
              <span className="opacity-55">
                {en ? "Hover or tap a point to inspect daily moods" : "悬停或点击圆点查看当天双方心情"}
              </span>
            )}
          </div>

          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-36 sm:h-40 overflow-visible select-none">
            <defs>
              <linearGradient id="moodRoseFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fb7185" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#fb7185" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* 水平参考线（1 / 3 / 5 分） */}
            {[5, 3, 1].map((lv) => {
              const y = yFor(lv);
              return (
                <g key={lv}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={W - padR}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.1"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="currentColor"
                    opacity="0.65"
                  >
                    {EMOJIS[lv]}
                  </text>
                </g>
              );
            })}

            {/* X 轴稀疏日期标注 */}
            {[0, 9, 19, 29].map((idx) => (
              <text
                key={idx}
                x={xFor(idx)}
                y={H - 5}
                textAnchor="middle"
                fontSize="10"
                fill="currentColor"
                opacity="0.5"
              >
                {series[idx]?.label}
              </text>
            ))}

            {mineArea && <path d={mineArea} fill="url(#moodRoseFill)" />}
            {theirPath && (
              <path
                d={theirPath}
                fill="none"
                stroke="#a78bfa"
                strokeWidth="2.2"
                strokeDasharray="5 4"
                strokeLinecap="round"
              />
            )}
            {minePath && (
              <path
                d={minePath}
                fill="none"
                stroke="#f46b88"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            )}

            {theirPts.map((pt) => (
              <circle
                key={`t-${pt.idx}`}
                cx={pt.x}
                cy={pt.y}
                r={hoverIdx === pt.idx ? 5.5 : 3.5}
                fill="#a78bfa"
                stroke="white"
                strokeWidth="1.5"
                className="cursor-pointer transition-all"
                onMouseEnter={() => setHoverIdx(pt.idx)}
                onClick={() => setHoverIdx(pt.idx)}
              />
            ))}
            {minePts.map((pt) => (
              <circle
                key={`m-${pt.idx}`}
                cx={pt.x}
                cy={pt.y}
                r={hoverIdx === pt.idx ? 6 : 4}
                fill="#f46b88"
                stroke="white"
                strokeWidth="1.6"
                className="cursor-pointer transition-all"
                onMouseEnter={() => setHoverIdx(pt.idx)}
                onClick={() => setHoverIdx(pt.idx)}
              />
            ))}
          </svg>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatBlock emoji="😊" label={en ? "Check-ins" : "总记录"} value={stats.totalCount} unit={en ? "days" : "天"} />
        <StatBlock emoji={avgEmoji(stats.yourAvg)} label={en ? "My average" : "我的平均"} value={stats.yourAvg ?? "—"} unit={score} />
        <StatBlock emoji={avgEmoji(stats.theirAvg)} label={en ? "Partner average" : "TA 的平均"} value={stats.theirAvg ?? "—"} unit={score} />
        <StatBlock emoji="📊" label={en ? "My last 30 days" : "我近30天"} value={stats.monthYourAvg ?? "—"} unit={score} />
      </div>
      <div className="pt-3 border-t border-white/20 dark:border-white/10 text-center text-xs opacity-65">
        <Smile size={11} className="inline mr-1" />
        {stats.monthYourAvg === null
          ? en ? "How are you feeling today?" : "今天的心情怎么样？"
          : stats.monthYourAvg >= 4
            ? en ? "You’ve had a glowing month!" : "最近心情很不错呢，继续保持这份甜度！"
            : stats.monthYourAvg >= 3
              ? en ? "Your mood has been steady." : "心情平稳，平淡日常也很珍贵"
              : en ? "Here’s to a brighter tomorrow." : "抱抱你，愿接下来的日子多些晴朗"}
      </div>
    </GlassCard>
  );
}

function StatBlock({ emoji, label, value, unit }: { emoji: string; label: string; value: string | number; unit: string }) {
  return (
    <div className="glass-light rounded-2xl p-3 text-center">
      <div className="text-xl mb-1">{emoji}</div>
      <div className="text-lg font-bold text-gradient-warm tabular-nums">{value}</div>
      <div className="text-[10px] opacity-60">{label} · {unit}</div>
    </div>
  );
}
