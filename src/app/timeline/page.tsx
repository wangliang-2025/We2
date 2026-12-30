"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Clock, RotateCcw } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api-client";
import type { MemoryItem, MemoryType } from "@/lib/memories";
import { cn } from "@/lib/utils";

const TYPE_LABELS: Record<MemoryType, [string, string]> = {
  photo: ["照片", "Photos"],
  diary: ["日记", "Diaries"],
  wish: ["心愿", "Wishes"],
  place: ["足迹", "Places"],
  anniversary: ["纪念日", "Anniversaries"],
  question: ["问答", "Q&A"],
};

const ALL_TYPES = Object.keys(TYPE_LABELS) as MemoryType[];
const FILTER_KEY = "we2_timeline_filter";
const SCROLL_KEY = "we2_timeline_scroll";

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

  // 按年月分组
  const grouped = useMemo(() => {
    const map = new Map<string, MemoryItem[]>();
    for (const item of items) {
      const ym = item.eventDate.slice(0, 7);
      const list = map.get(ym) ?? [];
      list.push(item);
      map.set(ym, list);
    }
    return Array.from(map.entries());
  }, [items]);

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
                ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white"
                : "glass-light hover:bg-white/60"
            )}
          >
            {en ? "All" : "全部"}
          </button>
          {ALL_TYPES.map(t => (
            <button
              key={t}
              type="button"
              onClick={() => toggleType(t)}
              className={cn(
                "px-3 py-1 rounded-full text-xs font-medium transition-all",
                selectedTypes.includes(t)
                  ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white"
                  : "glass-light hover:bg-white/60"
              )}
            >
              {TYPE_LABELS[t][en ? 1 : 0]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="month"
            value={monthPick}
            onChange={e => setMonthPick(e.target.value)}
            className="input-glass text-xs py-1.5 w-auto"
          />
          {monthPick && (
            <button
              type="button"
              onClick={() => setMonthPick("")}
              className="btn-glass text-xs py-1 inline-flex items-center gap-1"
            >
              <RotateCcw size={12} /> {en ? "Clear month" : "回到全部"}
            </button>
          )}
        </div>
      </GlassCard>

      {grouped.length === 0 && !loading ? (
        <GlassCard className="p-10 text-center text-sm opacity-60">
          {en ? "No memories match this filter." : "当前筛选下暂无回忆"}
        </GlassCard>
      ) : (
        <div className="space-y-5">
          {grouped.map(([ym, list]) => (
            <div key={ym} className="space-y-2">
              <h2 className="text-sm font-bold opacity-75 px-1">{ym}</h2>
              <div className="space-y-2">
                {list.map(item => (
                  <Link
                    key={`${item.type}-${item.sourceId}`}
                    href={item.href}
                    onClick={() => {
                      try { sessionStorage.setItem(SCROLL_KEY, String(window.scrollY)); } catch {}
                    }}
                    className="block glass glass-highlight rounded-2xl p-3.5 hover:bg-white/60 dark:hover:bg-white/15 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      {item.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          className="w-14 h-14 rounded-xl object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl glass-light grid place-items-center text-2xl shrink-0">
                          {item.emoji || "💌"}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] opacity-60">
                          <span>{item.eventDate}</span>
                          <span>·</span>
                          <span>{TYPE_LABELS[item.type][en ? 1 : 0]}</span>
                        </div>
                        <div className="text-sm font-medium truncate">{item.title}</div>
                        {item.summary && (
                          <div className="text-xs opacity-70 truncate">{item.summary}</div>
                        )}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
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
          {loading ? (en ? "Loading…" : "加载中…") : en ? "Load more" : "加载更多"}
        </button>
      )}
    </div>
  );
}
