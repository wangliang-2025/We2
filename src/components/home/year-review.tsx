"use client";

import { useEffect, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import { getDuration } from "@/lib/utils";
import { BarChart3, Heart } from "lucide-react";

export function YearReview() {
  const { t } = useI18n();
  const [stats, setStats] = useState<{ days: number; photos: number; diaries: number; messages: number; places: number; wishes: number } | null>(null);

  useEffect(() => {
    const p = store.profile.get();
    const days = getDuration(new Date(p.startDate)).totalDays;
    const photos = store.photos.list().length;
    const diaries = store.diaries.list().length;
    const messages = store.messages.list().length;
    const places = store.places.list().filter((x) => x.type === "visited").length;
    const wishes = store.wishes.list().filter((x) => x.done).length;
    setStats({ days, photos, diaries, messages, places, wishes });
    const onStorage = () => {
      const p2 = store.profile.get();
      setStats({
        days: getDuration(new Date(p2.startDate)).totalDays,
        photos: store.photos.list().length,
        diaries: store.diaries.list().length,
        messages: store.messages.list().length,
        places: store.places.list().filter((x) => x.type === "visited").length,
        wishes: store.wishes.list().filter((x) => x.done).length,
      });
    };
    window.addEventListener("ld:storage", onStorage);
    return () => window.removeEventListener("ld:storage", onStorage);
  }, []);

  if (!stats || stats.days < 7) return null;

  return (
    <GlassCard variant="strong" className="relative p-5 overflow-hidden">
      <div className="absolute -top-8 -right-8 w-32 h-32 rounded-full opacity-30 pointer-events-none" style={{ background: "radial-gradient(circle, #FFB6C1 0%, transparent 70%)", filter: "blur(20px)" }} />
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-3 relative">
        <BarChart3 size={16} className="text-purple-400" />
        这一年 · Year in Review
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        <StatTile emoji="💕" value={stats.days} label="天" />
        <StatTile emoji="📷" value={stats.photos} label="照片" />
        <StatTile emoji="📖" value={stats.diaries} label="日记" />
        <StatTile emoji="💬" value={stats.messages} label="悄悄话" />
        <StatTile emoji="📍" value={stats.places} label="去过" />
        <StatTile emoji="✅" value={stats.wishes} label="心愿" />
      </div>
      <div className="mt-3 pt-3 border-t border-white/20 dark:border-white/10 text-center text-xs opacity-60 flex items-center justify-center gap-1">
        <Heart size={10} className="text-rose-400" /> 每一天都值得纪念
      </div>
    </GlassCard>
  );
}

function StatTile({ emoji, value, label }: { emoji: string; value: number; label: string }) {
  return (
    <div className="glass-light rounded-2xl p-2.5 text-center">
      <div className="text-lg mb-0.5">{emoji}</div>
      <div className="text-lg font-bold tabular-nums text-gradient-warm">{value}</div>
      <div className="text-[9px] opacity-60">{label}</div>
    </div>
  );
}