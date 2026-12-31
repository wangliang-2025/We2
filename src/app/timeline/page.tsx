"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Clock,
  RotateCcw,
  Search,
  X,
  Image as ImageIcon,
  BookHeart,
  Sparkles,
  MapPin,
  CalendarHeart,
  MessageCircleHeart,
} from "lucide-react";
import { motion } from "framer-motion";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api-client";
import type { MemoryItem, MemoryType } from "@/lib/memories";
import { cn } from "@/lib/utils";

const TYPE_META: Record<
  MemoryType,
  {
    zh: string;
    en: string;
    icon: typeof Clock;
    nodeBg: string;
    badge: string;
  }
> = {
  photo: {
    zh: "照片",
    en: "Photos",
    icon: ImageIcon,
    nodeBg: "from-sky-400 to-blue-400",
    badge: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  diary: {
    zh: "日记",
    en: "Diaries",
    icon: BookHeart,
    nodeBg: "from-amber-400 to-orange-400",
    badge: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  },
  wish: {
    zh: "心愿",
    en: "Wishes",
    icon: Sparkles,
    nodeBg: "from-purple-400 to-pink-400",
    badge: "bg-purple-500/15 text-purple-700 dark:text-purple-300",
  },
  place: {
    zh: "足迹",
    en: "Places",
    icon: MapPin,
    nodeBg: "from-emerald-400 to-teal-400",
    badge: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  anniversary: {
    zh: "纪念日",
    en: "Anniversaries",
    icon: CalendarHeart,
    nodeBg: "from-rose-400 to-pink-500",
    badge: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  question: {
    zh: "问答",
    en: "Q&A",
    icon: MessageCircleHeart,
    nodeBg: "from-fuchsia-400 to-rose-400",
    badge: "bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300",
  },
};

const ALL_TYPES = Object.keys(TYPE_META) as MemoryType[];
const FILTER_KEY = "we2_timeline_filter";
const SCROLL_KEY = "we2_timeline_scroll";

function formatYmLabel(ym: string, en: boolean): string {
  const [y, m] = ym.split("-");
  if (!y || !m) return ym;
  if (en) {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const idx = Math.max(0, Math.min(11, Number(m) - 1));
    return `${months[idx]} ${y}`;
  }
  return `${y} 年 ${Number(m)} 月`;
}

export default function TimelinePage() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [selectedTypes, setSelectedTypes] = useState<MemoryType[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = sessionStorage.getItem(FILTER_KEY);
      if (saved) return JSON.parse(saved) as MemoryType[];
    } catch {}
    return [];
  });
  const [monthPick, setMonthPick] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (cursor?: string | null, append = false) => {
      setLoading(true);
      try {
        const year = monthPick ? Number(monthPick.slice(0, 4)) : undefined;
        const month = monthPick ? Number(monthPick.slice(5, 7)) : undefined;
        const res = await api.memories({
          mode: "timeline",
          types: selectedTypes.length ? selectedTypes : undefined,
          year,
          month,
          cursor,
          limit: 30,
        });
        setItems(prev => {
          if (!append) return res.items;
          const seen = new Set(prev.map(i => `${i.type}:${i.sourceId}`));
          return [...prev, ...res.items.filter(i => !seen.has(`${i.type}:${i.sourceId}`))];
        });
        setNextCursor(res.nextCursor);
      } finally {
        setLoading(false);
      }
    },
    [selectedTypes, monthPick]
  );

  useEffect(() => {
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify(selectedTypes));
    } catch {}
    void load(null, false).then(() => {
      try {
        const raw = sessionStorage.getItem(SCROLL_KEY);
        if (raw) {
          sessionStorage.removeItem(SCROLL_KEY);
          const y = Number(raw);
          if (Number.isFinite(y) && y > 0) {
            requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior }));
          }
        }
      } catch {}
    });
  }, [load, selectedTypes]);

  useEffect(() => {
    const onSync = () => void load(null, false);
    window.addEventListener("ld:storage", onSync);
    return () => window.removeEventListener("ld:storage", onSync);
  }, [load]);

  const toggleType = (type: MemoryType) => {
    setSelectedTypes(prev =>
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    );
  };

  // Keyword filter + group by YYYY-MM
  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        (i.summary ?? "").toLowerCase().includes(q) ||
        i.eventDate.includes(q)
    );
  }, [items, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, MemoryItem[]>();
    for (const item of visibleItems) {
      const ym = item.eventDate.slice(0, 7);
      const list = map.get(ym) ?? [];
      list.push(item);
      map.set(ym, list);
    }
    return Array.from(map.entries());
  }, [visibleItems]);

  const hasFilters = selectedTypes.length > 0 || Boolean(monthPick) || Boolean(query.trim());

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={en ? "Love Timeline" : "恋爱时光轴"}
        subtitle={en ? "Every shared milestone in one place" : "按真实日期串联我们的每一次回忆"}
        icon={<Clock className="text-rose-400" size={24} />}
        actions={
          <div className="flex flex-wrap gap-1.5">
            <Link href="/anniversary?tab=calendar" className="btn-glass text-xs">
              {en ? "Calendar" : "共同日历"}
            </Link>
            <Link href="/review" className="btn-glass text-xs">
              {en ? "Review" : "回忆报告"}
            </Link>
          </div>
        }
      />

      <GlassCard variant="strong" className="p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTypes([])}
            className={cn(
              "px-3 py-1 rounded-full text-xs font-medium transition-all",
              selectedTypes.length === 0
                ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-sm"
                : "glass-light hover:bg-white/60 dark:hover:bg-white/15"
            )}
          >
            {en ? "All" : "全部"}
          </button>
          {ALL_TYPES.map(t => {
            const meta = TYPE_META[t];
            const Icon = meta.icon;
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleType(t)}
                className={cn(
                  "px-3 py-1 rounded-full text-xs font-medium transition-all inline-flex items-center gap-1",
                  selectedTypes.includes(t)
                    ? `bg-gradient-to-r ${meta.nodeBg} text-white shadow-sm`
                    : "glass-light hover:bg-white/60 dark:hover:bg-white/15"
                )}
              >
                <Icon size={12} />
                {en ? meta.en : meta.zh}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 z-10 opacity-55 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={en ? "Filter memories by keyword…" : "按关键词检索回忆…"}
              className="input-glass text-xs py-1.5 pl-8 pr-7 rounded-xl"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={en ? "Clear keyword" : "清空关键词"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-55 hover:opacity-100"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <input
            type="month"
            value={monthPick}
            onChange={e => setMonthPick(e.target.value)}
            className="input-glass text-xs py-1.5 w-auto rounded-xl"
          />
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSelectedTypes([]);
                setMonthPick("");
                setQuery("");
              }}
              className="btn-glass text-xs py-1.5 inline-flex items-center gap-1"
            >
              <RotateCcw size={12} /> {en ? "Reset" : "重置"}
            </button>
          )}
        </div>
      </GlassCard>

      {grouped.length === 0 && !loading ? (
        <GlassCard className="p-12 text-center space-y-2">
          <Clock className="mx-auto opacity-35" size={40} />
          <p className="text-sm opacity-65">
            {en ? "No memories match this filter." : "当前筛选下暂无回忆"}
          </p>
        </GlassCard>
      ) : (
        <div className="relative pl-7 sm:pl-9 space-y-7">
          {/* Glowing vertical timeline spine */}
          <div
            aria-hidden="true"
            className="absolute left-[13px] sm:left-[17px] top-3 bottom-4 w-0.5 rounded-full bg-gradient-to-b from-rose-300 via-purple-300 to-sky-300 dark:from-rose-400/50 dark:via-purple-400/50 dark:to-sky-400/40"
          />

          {grouped.map(([ym, list]) => (
            <section key={ym} className="space-y-3">
              {/* Year-Month Milestone Pill */}
              <div className="relative flex items-center gap-2 -ml-7 sm:-ml-9">
                <span className="w-7 h-7 sm:w-9 sm:h-9 rounded-full bg-gradient-to-br from-rose-400 via-pink-400 to-purple-400 text-white grid place-items-center shadow-glow ring-4 ring-white/80 dark:ring-[#181628] shrink-0">
                  <Clock size={13} />
                </span>
                <div className="glass-strong glass-highlight rounded-full px-3.5 py-1 inline-flex items-center gap-2 shadow-sm">
                  <h2 className="text-xs sm:text-sm font-bold text-gradient-warm">
                    {formatYmLabel(ym, en)}
                  </h2>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-300 tabular-nums">
                    {list.length}
                  </span>
                </div>
              </div>

              {/* Milestone Cards along the Spine */}
              <div className="space-y-3">
                {list.map((item, idx) => {
                  const meta = TYPE_META[item.type];
                  const Icon = meta.icon;
                  return (
                    <motion.div
                      key={`${item.type}-${item.sourceId}`}
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: Math.min(idx, 6) * 0.03 }}
                      className="relative"
                    >
                      {/* Colored Type Node on Spine */}
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute -left-[22px] sm:-left-[27px] top-5 w-4 h-4 rounded-full bg-gradient-to-br grid place-items-center text-white shadow-sm ring-2 ring-white/90 dark:ring-[#181628]",
                          meta.nodeBg
                        )}
                      >
                        <Icon size={9} strokeWidth={2.6} />
                      </span>

                      <Link
                        href={item.href}
                        onClick={() => {
                          try { sessionStorage.setItem(SCROLL_KEY, String(window.scrollY)); } catch {}
                        }}
                        className="group block glass-strong glass-highlight rounded-2xl p-3.5 sm:p-4 hover:-translate-y-0.5 hover:shadow-lg transition-all"
                      >
                        <div className="flex items-start gap-3.5">
                          {item.thumbnail ? (
                            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden shrink-0 shadow-sm bg-black/5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={item.thumbnail}
                                alt={item.title}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                              />
                            </div>
                          ) : (
                            <div
                              className={cn(
                                "w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br text-white grid place-items-center text-xl sm:text-2xl shrink-0 shadow-sm",
                                meta.nodeBg
                              )}
                            >
                              {item.emoji || <Icon size={20} />}
                            </div>
                          )}

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-semibold inline-flex items-center gap-1", meta.badge)}>
                                <Icon size={10} />
                                {en ? meta.en : meta.zh}
                              </span>
                              <span className="text-[11px] opacity-60 tabular-nums">{item.eventDate}</span>
                            </div>
                            <div className="text-sm sm:text-base font-semibold leading-snug break-words">
                              {item.title}
                            </div>
                            {item.summary && (
                              <p className="text-xs opacity-75 line-clamp-2 leading-relaxed">
                                {item.summary}
                              </p>
                            )}
                          </div>
                        </div>
                      </Link>
                    </motion.div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {nextCursor && (
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(nextCursor, true)}
          className="btn-glass text-sm w-full"
        >
          {loading ? (en ? "Loading…" : "加载中…") : en ? "Load more" : "加载更多回忆"}
        </button>
      )}
    </div>
  );
}
