"use client";

import { useEffect, useMemo, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store, type Anniversary } from "@/lib/storage";
import { CalendarHeart, Sparkles } from "lucide-react";
import Link from "next/link";

import { nextOccurrence, daysBetween } from "@/lib/calendar";

export function AnniversaryCountdown() {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [items, setItems] = useState<Anniversary[]>([]);
  const [profileStart, setProfileStart] = useState<string>("");

  useEffect(() => {
    const refresh = () => {
      setItems(store.anniversaries.list());
      setProfileStart(store.profile.get().startDate);
    };
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  const next = useMemo(() => {
    const all = [...items];
    if (profileStart && !items.some(item => item.repeat && item.date === profileStart)) {
      all.push({
        id: "__start__",
        name: t("anniversary.presetTogether"),
        date: profileStart,
        repeat: true,
        emoji: "💝",
      });
    }
    if (all.length === 0) return null;
    const sorted = all
      .map((a) => ({ ...a, nextDate: nextOccurrence(a) }))
      .filter(a => daysBetween(a.nextDate) >= 0)
      .sort((a, b) => a.nextDate.getTime() - b.nextDate.getTime());
    return sorted[0];
  }, [items, profileStart, t]);

  return (
    <GlassCard variant="strong" className="relative p-5 overflow-hidden">
      <div
        className="absolute -top-12 -right-12 w-40 h-40 rounded-full pointer-events-none opacity-50"
        style={{
          background: "radial-gradient(circle, #FFF1A8 0%, transparent 70%)",
          filter: "blur(20px)",
        }}
      />
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-3 relative">
        <CalendarHeart size={16} className="text-amber-400" />
        {t("home.nextAnniversary")}
      </div>
      {next ? (
        <Link href="/anniversary" className="block group">
          {daysBetween(next.nextDate) === 0 ? (
            <div className="mb-2">
              <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-rose-400 via-pink-400 to-amber-400 text-white text-sm sm:text-base font-bold shadow-glow">
                ✨ {en ? "It's today! 🎉" : "就是今天！🎉"}
              </span>
            </div>
          ) : (
            <div className="flex items-baseline gap-3 mb-1">
              <span className="text-4xl sm:text-5xl font-bold text-gradient-warm tabular-nums">
                {daysBetween(next.nextDate)}
              </span>
              <span className="text-sm opacity-70">{t("home.daysShort")}</span>
            </div>
          )}
          <div className="flex items-center gap-2 text-sm opacity-80 group-hover:opacity-100 transition-opacity">
            <span className="text-lg">{next.emoji || "🎂"}</span>
            <span className="font-medium">{next.name}</span>
          </div>
        </Link>
      ) : (
        <Link
          href="/anniversary"
          className="flex items-center gap-2 text-sm py-2 opacity-70 hover:opacity-100"
        >
          <Sparkles size={14} />
          {t("anniversary.empty")}
        </Link>
      )}
    </GlassCard>
  );
}
