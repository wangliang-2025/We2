"use client";

import { GlassCard } from "@/components/ui/glass-card";
import { store } from "@/lib/storage";
import { TrendingUp, Smile } from "lucide-react";

function computeMoodStats() {
  const moods = store.moods.list();
  if (moods.length === 0) return null;
  let yourSum = 0, theirSum = 0, yourCount = 0, theirCount = 0;
  moods.forEach((m) => {
    if (m.yourMood) { yourSum += m.yourMood; yourCount++; }
    if (m.theirMood) { theirSum += m.theirMood; theirCount++; }
  });
  const yourAvg = yourCount ? Math.round(yourSum / yourCount * 10) / 10 : 0;
  const theirAvg = theirCount ? Math.round(theirSum / theirCount * 10) / 10 : 0;
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const recentMoods = moods.filter((m) => m.date >= monthAgo && m.date <= today);
  const monthYourAvg = recentMoods.filter((m) => m.yourMood).length
    ? Math.round(recentMoods.filter((m) => m.yourMood).reduce((s, m) => s + m.yourMood!, 0) / recentMoods.filter((m) => m.yourMood).length * 10) / 10 : 0;
  const monthTheirAvg = recentMoods.filter((m) => m.theirMood).length
    ? Math.round(recentMoods.filter((m) => m.theirMood).reduce((s, m) => s + m.theirMood!, 0) / recentMoods.filter((m) => m.theirMood).length * 10) / 10 : 0;
  return { totalCount: moods.length, yourAvg, theirAvg, monthYourAvg, monthTheirAvg };
}

export function MoodTrends() {
  const stats = computeMoodStats();
  if (!stats) return null;

  const moodLabels = { 1: "糟透了", 2: "不太好", 3: "还行", 4: "不错", 5: "超开心" };
  const avgEmoji = (v: number) => v >= 4 ? "😊" : v >= 3 ? "😐" : v >= 2 ? "🙁" : "😢";

  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-4">
        <TrendingUp size={16} className="text-rose-400" />
        心情趋势
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatBlock emoji="😊" label="总记录" value={stats.totalCount} unit="天" />
        <StatBlock emoji={avgEmoji(stats.yourAvg)} label="我的平均" value={stats.yourAvg} unit="分" />
        <StatBlock emoji={avgEmoji(stats.theirAvg)} label="TA 的平均" value={stats.theirAvg} unit="分" />
        <StatBlock emoji="📊" label="近30天" value={stats.monthYourAvg > 0 ? stats.monthYourAvg : "--"} unit="分" />
      </div>
      <div className="mt-3 pt-3 border-t border-white/20 dark:border-white/10 text-center text-xs opacity-60">
        <Smile size={10} className="inline mr-1" />
        {stats.yourAvg >= 4 ? "最近心情很好呢！" : stats.yourAvg >= 3 ? "心情平稳，继续保持" : "希望明天会更好"}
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