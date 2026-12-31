"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import { localDate } from "@/lib/calendar";
import { getDuration } from "@/lib/utils";
import { Image as ImageIcon, BookHeart, MessagesSquare, MapPin, ListChecks, CalendarDays, type LucideIcon } from "lucide-react";
import { motion } from "framer-motion";

type Stat = {
  key: string;
  href: string;
  icon: LucideIcon;
  value: number | string;
  label: string;
  gradient: string;
};

export function StatsGrid() {
  const { t } = useI18n();
  const [stats, setStats] = useState<Stat[] | null>(null);

  useEffect(() => {
    const recalc = () => {
      const profile = store.profile.get();
      const days = getDuration(localDate(profile.startDate)).totalDays;
      setStats([
        {
          key: "photos",
          href: "/album",
          icon: ImageIcon,
          value: store.photos.count(),
          label: t("home.stats.photos"),
          gradient: "from-pink-300 to-rose-400",
        },
        {
          key: "diaries",
          href: "/diary",
          icon: BookHeart,
          value: store.diaries.count(),
          label: t("home.stats.diaries"),
          gradient: "from-purple-300 to-pink-400",
        },
        {
          key: "messages",
          href: "/chat",
          icon: MessagesSquare,
          value: store.messages.count(),
          label: t("home.stats.messages"),
          gradient: "from-sky-300 to-purple-400",
        },
        {
          key: "places",
          href: "/map",
          icon: MapPin,
          value: store.places.list().filter((p) => p.type === "visited").length,
          label: t("home.stats.places"),
          gradient: "from-mint-300 to-sky-400",
        },
        {
          key: "wishes",
          href: "/wishlist",
          icon: ListChecks,
          value: store.wishes.list().filter((w) => w.done).length,
          label: t("home.stats.wishes"),
          gradient: "from-amber-300 to-orange-400",
        },
        {
          key: "days",
          href: "/anniversary",
          icon: CalendarDays,
          value: days,
          label: t("home.stats.days"),
          gradient: "from-rose-300 to-amber-300",
        },
      ]);
    };
    recalc();
    window.addEventListener("ld:storage", recalc);
    return () => window.removeEventListener("ld:storage", recalc);
  }, [t]);

  if (!stats) {
    return (
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-24 rounded-3xl glass-skeleton" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
      {stats.map((s, i) => {
        const Icon = s.icon;
        return (
          <motion.div
            key={s.key}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: i * 0.05, duration: 0.4 }}
          >
            <Link href={s.href} className="block group">
              <GlassCard className="p-3 sm:p-4 group-hover:scale-[1.03] group-hover:shadow-glow transition-all">
                <div
                  className={`w-8 h-8 rounded-xl bg-gradient-to-br ${s.gradient} grid place-items-center text-white shadow-md mb-2 group-hover:scale-105 transition-transform`}
                >
                  <Icon size={16} />
                </div>
                <div className="text-xl sm:text-2xl font-bold tabular-nums">{s.value}</div>
                <div className="text-[10px] sm:text-xs opacity-70 mt-0.5 truncate">{s.label}</div>
              </GlassCard>
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
}
