"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Lock, MapPin, Pencil, Plus, CheckCircle2 } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { ModalPresence } from "@/components/ui/modal-layer";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { formatLocalInZone, monthBounds } from "@/lib/calendar";
import { cn, formatDate } from "@/lib/utils";
import { EventModal, type CalendarEventDTO } from "./event-modal";

type CalendarItem = {
  id: string;
  date: string;
  source: "anniversary" | "event" | "wish" | "capsule" | "diary" | "mood";
  title: string;
  subtitle?: string;
  emoji?: string;
  status?: string;
  locked?: boolean;
  href: string;
  event?: CalendarEventDTO;
  yourMood?: number | null;
  theirMood?: number | null;
  reactionCount?: number;
  done?: boolean;
};

type CalendarResponse = {
  month: string;
  homeTimezone: string;
  today: string;
  days: Record<string, CalendarItem[]>;
  items: CalendarItem[];
};

const SOURCE_DOT: Record<CalendarItem["source"], string> = {
  anniversary: "bg-amber-400",
  event: "bg-rose-400",
  wish: "bg-purple-400",
  capsule: "bg-sky-400",
  diary: "bg-emerald-400",
  mood: "bg-pink-400",
};

const MOOD_EMOJI = ["", "😢", "🙁", "😐", "🙂", "😍"];

function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function browserTz() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function SharedCalendar({ initialDate }: { initialDate?: string }) {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const todayStr = formatDate(new Date());
  const startDate = initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : todayStr;
  const [month, setMonth] = useState(startDate.slice(0, 7));
  const [selected, setSelected] = useState(startDate);
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<CalendarEventDTO | null | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);

  const loadMonth = useCallback(async (ym: string) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/calendar?month=${encodeURIComponent(ym)}`, {
        signal: ctrl.signal,
        credentials: "same-origin",
      });
      const json = await res.json();
      if (ctrl.signal.aborted) return;
      if (!res.ok || !json.ok) {
        setError(json.error || (en ? "Failed to load calendar" : "加载日历失败"));
        return;
      }
      setData(json.data as CalendarResponse);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setError(en ? "Network error loading calendar" : "网络异常，请重试");
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [en]);

  useEffect(() => {
    void loadMonth(month);
    const onSync = () => void loadMonth(month);
    window.addEventListener("ld:storage", onSync);
    return () => {
      abortRef.current?.abort();
      window.removeEventListener("ld:storage", onSync);
    };
  }, [month, loadMonth]);

  const cells = useMemo(() => {
    const b = monthBounds(month);
    const firstDow = new Date(Date.UTC(b.year, b.month - 1, 1)).getUTCDay();
    const arr: (string | null)[] = [];
    for (let i = 0; i < firstDow; i++) arr.push(null);
    for (let d = 1; d <= b.daysInMonth; d++) {
      arr.push(`${month}-${String(d).padStart(2, "0")}`);
    }
    while (arr.length % 7 !== 0) arr.push(null);
    return arr;
  }, [month]);

  const selectedItems = data?.days[selected] ?? [];
  const weekDays = en ? ["S", "M", "T", "W", "T", "F", "S"] : ["日", "一", "二", "三", "四", "五", "六"];
  const localTz = browserTz();

  const confirmVisited = async (evId: string) => {
    if (!(await askConfirm({ message: en ? "Mark this linked place as visited?" : "确认已经到访过这个地点并加入足迹吗？", tone: "default" }))) return;
    try {
      await request(`/api/calendar/events/${evId}/confirm-visit`, { method: "POST" });
      toast("success", en ? "Marked as visited!" : "已确认到访并记入恋爱地图足迹");
      window.dispatchEvent(new Event("ld:storage"));
      void loadMonth(month);
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "操作失败");
    }
  };

  return (
    <div className="space-y-4">
      <GlassCard variant="strong" className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <button
            aria-label={en ? "Previous month" : "上一月"}
            onClick={() => setMonth(m => shiftMonth(m, -1))}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <ChevronLeft size={18} />
          </button>
          <div className="flex items-center gap-2">
            <span className="font-bold text-lg tabular-nums">{month.replace("-", " · ")}</span>
            {month !== todayStr.slice(0, 7) && (
              <button
                className="btn-glass text-[11px] py-1 px-2"
                onClick={() => {
                  setMonth(todayStr.slice(0, 7));
                  setSelected(todayStr);
                }}
              >
                {en ? "Today" : "本月"}
              </button>
            )}
          </div>
          <button
            aria-label={en ? "Next month" : "下一月"}
            onClick={() => setMonth(m => shiftMonth(m, 1))}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1">
          {weekDays.map((w, i) => (
            <div key={i} className="text-center text-[10px] opacity-60 py-1 font-medium">
              {w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {cells.map((d, i) => {
            if (!d) return <div key={`empty-${i}`} />;
            const list = data?.days[d] ?? [];
            const isSelected = d === selected;
            const isToday = d === (data?.today ?? todayStr);
            const dots = list.slice(0, 3);
            const extra = Math.max(0, list.length - 3);
            return (
              <button
                key={d}
                type="button"
                onClick={() => setSelected(d)}
                aria-label={d}
                aria-pressed={isSelected}
                className={cn(
                  "aspect-square rounded-xl flex flex-col items-center justify-center gap-1 transition-all relative text-xs",
                  isSelected
                    ? "bg-gradient-to-br from-rose-400/90 to-pink-400/90 text-white shadow-glow scale-[1.03]"
                    : "bg-white/30 dark:bg-white/5 hover:bg-white/55",
                  isToday && !isSelected && "ring-1 ring-rose-400/70 font-bold"
                )}
              >
                <span className="tabular-nums">{Number(d.slice(-2))}</span>
                {list.length > 0 && (
                  <div className="flex items-center gap-0.5">
                    {dots.map(item => (
                      <span
                        key={item.id}
                        className={cn(
                          "w-1.5 h-1.5 rounded-full",
                          isSelected ? "bg-white/90" : SOURCE_DOT[item.source],
                          item.status === "cancelled" && "opacity-40"
                        )}
                      />
                    ))}
                    {extra > 0 && (
                      <span className={cn("text-[8px] leading-none", isSelected ? "text-white/90" : "opacity-60")}>
                        +{extra}
                      </span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-3 text-[10px] opacity-70 pt-1">
          {(
            [
              ["event", en ? "Event" : "共同日程"],
              ["anniversary", en ? "Anniversary" : "纪念日"],
              ["wish", en ? "Wish" : "心愿截止"],
              ["capsule", en ? "Capsule" : "胶囊解锁"],
              ["diary", en ? "Diary" : "日记"],
              ["mood", en ? "Mood" : "心情"],
            ] as const
          ).map(([src, label]) => (
            <span key={src} className="inline-flex items-center gap-1">
              <span className={cn("w-2 h-2 rounded-full", SOURCE_DOT[src])} />
              {label}
            </span>
          ))}
        </div>
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
      </GlassCard>

      <GlassCard variant="strong" className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm tabular-nums">{selected}</h3>
            <p className="text-[11px] opacity-60">
              {loading
                ? en ? "Loading…" : "加载中…"
                : `${selectedItems.length} ${en ? "items" : "项记录"} · ${data?.homeTimezone || "Asia/Shanghai"}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="btn-macaron text-xs inline-flex items-center gap-1"
          >
            <Plus size={14} /> {en ? "Add event" : "新建日程"}
          </button>
        </div>

        {!loading && selectedItems.length === 0 ? (
          <p className="text-sm opacity-60 py-4 text-center">
            {en ? "Nothing scheduled for this day yet." : "这一天还没有记录，约个见面吧。"}
          </p>
        ) : (
          <div className="space-y-2">
            {selectedItems.map(item => {
              const ev = item.event;
              const isCancelled = item.status === "cancelled";
              const homeTime = ev?.startAt ? formatLocalInZone(ev.startAt, data?.homeTimezone || "Asia/Shanghai") : null;
              const viewerTime = ev?.startAt && localTz !== (data?.homeTimezone || "Asia/Shanghai")
                ? formatLocalInZone(ev.startAt, localTz)
                : null;
              return (
                <div
                  key={item.id}
                  className={cn(
                    "glass-light rounded-2xl p-3 flex items-start gap-2.5 text-sm",
                    isCancelled && "opacity-65"
                  )}
                >
                  <span className="text-lg shrink-0 leading-tight">{item.emoji || "•"}</span>
                  <div className="flex-1 min-w-0 space-y-0.5">
                    {item.source === "capsule" && item.locked ? (
                      <div className="flex items-center gap-1.5 text-xs opacity-75">
                        <Lock size={12} />
                        <span>{en ? "Locked time capsule unlocks today" : "有一封未解锁的时间胶囊将在今天开启"}</span>
                      </div>
                    ) : (
                      <div className={cn("font-medium break-words", isCancelled && "line-through")}>
                        {item.title}
                        {isCancelled && (
                          <span className="ml-1.5 no-underline inline-block text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
                            {en ? "Cancelled" : "已取消"}
                          </span>
                        )}
                      </div>
                    )}

                    {ev && (
                      <div className="text-[11px] opacity-70 flex flex-wrap gap-x-2 gap-y-0.5">
                        <span>
                          {ev.allDay
                            ? en ? "All day" : "全天"
                            : `${homeTime?.time ?? ""}${ev.timezone ? ` (${ev.timezone})` : ""}`}
                        </span>
                        {viewerTime && (
                          <span>
                            {en ? "Your time" : "本地"} {viewerTime.date} {viewerTime.time}
                          </span>
                        )}
                        {ev.location && (
                          <span className="inline-flex items-center gap-0.5">
                            <MapPin size={10} /> {ev.location}
                          </span>
                        )}
                      </div>
                    )}

                    {item.source === "mood" && (
                      <div className="text-xs opacity-80 flex flex-wrap gap-3">
                        <span>{en ? "Me" : "我"}: {item.yourMood ? MOOD_EMOJI[item.yourMood] : "—"}</span>
                        <span>{en ? "Partner" : "TA"}: {item.theirMood ? MOOD_EMOJI[item.theirMood] : "—"}</span>
                        {(item.reactionCount ?? 0) > 0 && (
                          <span className="text-[11px] opacity-70">
                            {en ? `${item.reactionCount} reactions` : `${item.reactionCount} 次回应`}
                          </span>
                        )}
                      </div>
                    )}

                    {item.subtitle && !ev && <p className="text-[11px] opacity-65">{item.subtitle}</p>}

                    {ev?.place && ev.place.type === "wishlist" && ev.status === "active" && (
                      <button
                        type="button"
                        onClick={() => void confirmVisited(ev.id)}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-300 hover:underline"
                      >
                        <CheckCircle2 size={12} />
                        {en ? `Confirm visited: ${ev.place.name}` : `确认已到访「${ev.place.name}」并记入足迹`}
                      </button>
                    )}
                  </div>

                  {ev ? (
                    <button
                      type="button"
                      onClick={() => setEditing(ev)}
                      className="btn-glass text-xs p-2 shrink-0"
                      aria-label={en ? "Edit event" : "编辑日程"}
                    >
                      <Pencil size={13} />
                    </button>
                  ) : (
                    <Link href={item.href} className="btn-glass text-[11px] px-2.5 py-1.5 shrink-0">
                      {en ? "Open" : "查看"}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      <ModalPresence>
        {editing !== undefined && (
          <EventModal
            initial={editing}
            defaultDate={selected}
            onSaved={() => void loadMonth(month)}
            onClose={() => setEditing(undefined)}
          />
        )}
      </ModalPresence>
    </div>
  );
}
