"use client";

import { GlassCard } from "@/components/ui/glass-card";
import { formatDate } from "@/lib/utils";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import { TrendingUp, Smile } from "lucide-react";

function computeMoodStats() {
  const today = formatDate(new Date());
  const moods = store.moods.list().filter(m => m.date <= today && (m.yourMood || m.theirMood));
  if (!moods.length) return null;
  const start = new Date();
  start.setDate(start.getDate() - 29);
  const since = formatDate(start);
  const average = (field: "yourMood" | "theirMood", from = "") => {
    const rows = moods.filter(m => m.date >= from && m[field]);
    if (!rows.length) return null;
    return Math.round(rows.reduce((sum, row) => sum + row[field]!, 0) * 10 / rows.length) / 10;
  };
  return {
    totalCount: moods.length,
    yourAvg: average("yourMood"),
    theirAvg: average("theirMood"),
    monthYourAvg: average("yourMood", since),
  };
}

export function MoodTrends() {
  const { locale } = useI18n();
  const stats = computeMoodStats();
  if (!stats) return null;
  const en = locale === "en";
  const avgEmoji = (v: number | null) => v === null ? "🌱" : v >= 4 ? "😊" : v >= 3 ? "😐" : v >= 2 ? "🙁" : "😢";
  const score = en ? "points" : "分";

  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-4">
        <TrendingUp size={16} className="text-rose-400" />
        {en ? "Mood trends" : "心情趋势"}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatBlock emoji="😊" label={en ? "Check-ins" : "总记录"} value={stats.totalCount} unit={en ? "days" : "天"} />
        <StatBlock emoji={avgEmoji(stats.yourAvg)} label={en ? "My average" : "我的平均"} value={stats.yourAvg ?? "—"} unit={score} />
        <StatBlock emoji={avgEmoji(stats.theirAvg)} label={en ? "Partner average" : "TA 的平均"} value={stats.theirAvg ?? "—"} unit={score} />
        <StatBlock emoji="📊" label={en ? "My last 30 days" : "我近30天"} value={stats.monthYourAvg ?? "—"} unit={score} />
      </div>
      <div className="mt-3 pt-3 border-t border-white/20 dark:border-white/10 text-center text-xs opacity-60">
        <Smile size={10} className="inline mr-1" />
        {stats.monthYourAvg === null ? (en ? "How are you feeling today?" : "今天的心情怎么样？")
          : stats.monthYourAvg >= 4 ? (en ? "You’ve had a good month!" : "最近心情很好呢！")
          : stats.monthYourAvg >= 3 ? (en ? "Your mood has been steady." : "心情平稳，继续保持")
          : (en ? "Here’s to a brighter tomorrow." : "希望明天会更好")}
      </div>
    </GlassCard>
  );
}

function StatBlock({ emoji, label, value, unit }: { emoji: string; label: string; value: string | number; unit: string }) {
  return (
    <div className="glass-light rounded-2xl p-3 text-center">
      <div className="text-xl mb-1">{emoji}</div>
      <div className="text-lg font-bold text-gradient-warm tabular-nums">{value}</div>
      <div className="text-[9px] opacity-60">{label} / {unit}</div>
    </div>
  );
}