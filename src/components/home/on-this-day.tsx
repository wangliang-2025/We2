"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarHeart, ChevronRight } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api-client";
import type { OnThisDayGroup } from "@/lib/memories";
import { cn } from "@/lib/utils";

export function OnThisDayCard() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [groups, setGroups] = useState<OnThisDayGroup[]>([]);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const load = () => {
      api
        .memories({ mode: "onThisDay" })
        .then((res) => {
          if (!active) return;
          const list = res.onThisDayGroups ?? [];
          setGroups(list);
          setSelectedYear((prev) =>
            prev && list.some((g) => g.year === prev) ? prev : list[0]?.year ?? null
          );
        })
        .catch(() => {});
    };
    load();
    window.addEventListener("ld:storage", load);
    return () => {
      active = false;
      window.removeEventListener("ld:storage", load);
    };
  }, []);

  const group = groups.find((g) => g.year === selectedYear) ?? groups[0] ?? null;

  // 无往年今日回忆时自动收起，不挤占首页
  if (!group) return null;

  const thumbs = group.items.slice(0, 3);
  return (
    <GlassCard variant="strong" className="p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
        <CalendarHeart size={16} className="text-rose-400 shrink-0" />
        <span>
          {en
            ? `On this day · ${group.yearsAgo} year${group.yearsAgo > 1 ? "s" : ""} ago (${group.year})`
            : `那年今日 · ${group.yearsAgo} 年前（${group.year}）`}
        </span>
        {groups.length > 1 && (
          <div className="inline-flex items-center gap-1 ml-1">
            {groups.map((g) => (
              <button
                key={g.year}
                type="button"
                onClick={() => setSelectedYear(g.year)}
                className={cn(
                  "px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums transition-all",
                  g.year === group.year
                    ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-sm"
                    : "glass-light opacity-70 hover:opacity-100"
                )}
              >
                {g.year}
              </button>
            ))}
          </div>
        )}
        <Link
          href="/timeline"
          className="ml-auto text-xs opacity-65 hover:opacity-100 inline-flex items-center gap-0.5"
        >
          {en ? "Timeline" : "时光轴"}
          <ChevronRight size={13} />
        </Link>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {thumbs.map((item) => (
          <Link
            key={`${item.type}-${item.sourceId}`}
            href={item.href}
            className="aspect-square rounded-2xl overflow-hidden glass-light glass-highlight hover:scale-[1.03] hover:shadow-glow transition-all flex flex-col items-center justify-center p-2 text-center"
          >
            {item.thumbnail ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.thumbnail}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover rounded-xl"
              />
            ) : (
              <>
                <span className="text-2xl mb-1">{item.emoji || "💌"}</span>
                <span className="text-[11px] line-clamp-2 leading-tight font-medium opacity-85">
                  {item.title}
                </span>
              </>
            )}
          </Link>
        ))}
      </div>
    </GlassCard>
  );
}
