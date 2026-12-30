"use client";

import { useEffect, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import { localDate } from "@/lib/calendar";
import { api } from "@/lib/api-client";
import { formatDate, getDuration } from "@/lib/utils";
import { BarChart3, ChevronRight, Heart } from "lucide-react";
import Link from "next/link";

export function YearReview() {
  const { t, locale } = useI18n();
  const [stats, setStats] = useState<{ days: number; photos: number; diaries: number; messages: number; places: number; wishes: number } | null>(null);

  useEffect(() => {
    let active = true;
    let version = 0;
    const refresh = async () => {
      const current = ++version;
      const now = new Date();
      const start = new Date(now.getFullYear(), 0, 1);
      const together = localDate(store.profile.get().startDate);
      if (getDuration(together, now).totalDays < 7) { setStats(null); return; }
      const thisYear = (iso: string) => new Date(iso) >= start && new Date(iso) <= now;
      try {
        const counts = await api.yearReview(start);
        if (!active || current !== version) return;
        setStats({
          ...counts,
          days: getDuration(together > start ? together : start, now).totalDays,
          places: store.places.list().filter(p => p.type === "visited" && p.visitDate &&
            p.visitDate >= formatDate(start) && p.visitDate <= formatDate(now)).length,
          wishes: store.wishes.list().filter(w => w.done && w.doneAt && thisYear(w.doneAt)).length,
        });
      } catch {
        if (active && current === version) setStats(null);
      }
    };
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 300);
    };
    void refresh();
    window.addEventListener("ld:storage", schedule);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("ld:storage", schedule);
    };
  }, []);

  if (!stats) return null;

  return (
    <GlassCard variant="strong" className="relative p-5 overflow-hidden">
      <div className="absolute -top-8 -right-8 w-32 h-32 rounded-full opacity-30 pointer-events-none" style={{ background: "radial-gradient(circle, #FFB6C1 0%, transparent 70%)", filter: "blur(20px)" }} />
      <div className="flex items-center justify-between gap-2 text-sm font-medium opacity-80 mb-3 relative">
        <span className="inline-flex items-center gap-2">
          <BarChart3 size={16} className="text-purple-400" />
          {new Date().getFullYear()} · {locale === "zh" ? "这一年" : "Year in Review"}
        </span>
        <Link href="/review" className="text-[11px] opacity-75 hover:opacity-100 inline-flex items-center gap-0.5">
          {locale === "zh" ? "月度/年度详情" : "Details"}
          <ChevronRight size={13} />
        </Link>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        <StatTile emoji="💕" value={stats.days} label={t("home.daysShort")} />
        <StatTile emoji="📷" value={stats.photos} label={t("home.stats.photos")} />
        <StatTile emoji="📖" value={stats.diaries} label={t("home.stats.diaries")} />
        <StatTile emoji="💬" value={stats.messages} label={t("home.stats.messages")} />
        <StatTile emoji="📍" value={stats.places} label={locale === "zh" ? "去过" : "Visited"} />
        <StatTile emoji="✅" value={stats.wishes} label={t("nav.wishlist")} />
      </div>
      <div className="mt-3 pt-3 border-t border-white/20 dark:border-white/10 text-center text-xs opacity-60 flex items-center justify-center gap-1">
        <Heart size={10} className="text-rose-400" /> {locale === "zh" ? "每一天都值得纪念" : "Every day is worth remembering"}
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