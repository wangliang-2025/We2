"use client";

import { ModalLayer } from "@/components/ui/modal-layer";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { api, request } from "@/lib/api-client";
import { useI18n } from "@/i18n";
import { store, type Photo } from "@/lib/storage";
import {
  Search,
  X,
  Image as ImageIcon,
  BookHeart,
  ListChecks,
  RotateCcw,
  CalendarHeart,
  CalendarDays,
  MapPin,
  Clock,
  BarChart3,
  Heart,
  MessagesSquare,
  MessageCircleHeart,
} from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { cn, formatDate } from "@/lib/utils";

const LAST_QUERY_KEY = "we2_last_search";

type ResultItem = {
  kind: "photo" | "diary" | "wish" | "anniversary" | "place" | "message" | "question" | "event";
  id: string;
  title: string;
  subtitle?: string;
  href: string;
};

type ExtraSearchRes = {
  messages: Array<{ id: string; preview: string; createdAt: string }>;
  questions: Array<{ id: string; date: string; questionZh: string; questionEn: string; preview?: string }>;
  events: Array<{ id: string; title: string; eventDate: string; kind: string; location: string | null; status: string }>;
};

const QUICK_LINKS = [
  { href: "/timeline", zh: "恋爱时光轴", en: "Timeline", icon: Clock },
  { href: "/anniversary?tab=calendar", zh: "共同日历", en: "Shared calendar", icon: CalendarHeart },
  { href: "/review", zh: "月度/年度回忆", en: "Review", icon: BarChart3 },
  { href: "/settings", zh: "偏好与设置", en: "Settings", icon: Heart },
];

export function SearchModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [query, setQuery] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return sessionStorage.getItem(LAST_QUERY_KEY) || "";
    } catch {
      return "";
    }
  });
  const [results, setResults] = useState<ResultItem[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [activeIdx, setActiveIdx] = useState(-1);
  const composingRef = useRef(false);
  const [compositionTick, setCompositionTick] = useState(0);

  useEffect(() => {
    try {
      if (query) sessionStorage.setItem(LAST_QUERY_KEY, query);
      else sessionStorage.removeItem(LAST_QUERY_KEY);
    } catch {}
    if (composingRef.current) return;
    const q = query.trim().toLowerCase();
    setResults([]);
    setActiveIdx(-1);
    if (!q) {
      setState("idle");
      return;
    }
    const controller = new AbortController();
    setState("loading");
    const timer = setTimeout(async () => {
      let photos: Photo[] = [];
      let extra: ExtraSearchRes = { messages: [], questions: [], events: [] };
      const wishes = store.wishes
        .list()
        .filter(w => [w.text, w.description].some(value => value?.toLowerCase().includes(q)))
        .slice(0, 20);
      const anniversaries = store.anniversaries
        .list()
        .filter(a => a.name.toLowerCase().includes(q) || a.date.includes(q))
        .slice(0, 10);
      const places = store.places
        .list()
        .filter(p => [p.name, p.notes].some(v => v?.toLowerCase().includes(q)))
        .slice(0, 10);
      const items: ResultItem[] = [];
      try {
        const [diaries, matches, extraRes] = await Promise.all([
          api.searchDiaries(q, controller.signal),
          api.searchPhotos(q, controller.signal),
          request<ExtraSearchRes>(`/api/search?q=${encodeURIComponent(q)}`, { signal: controller.signal }),
        ]);
        photos = matches;
        extra = extraRes;
        if (controller.signal.aborted) return;
        for (const d of diaries) {
          items.push({
            kind: "diary",
            id: d.id,
            title: d.title || t("nav.diary"),
            subtitle: d.preview,
            href: "/diary?entry=" + encodeURIComponent(d.id),
          });
        }
        setState("idle");
      } catch {
        if (controller.signal.aborted) return;
        setState("failed");
      }
      for (const m of extra.messages) {
        items.push({
          kind: "message",
          id: m.id,
          title: m.preview,
          subtitle: `${en ? "Chat" : "悄悄话"} · ${formatDate(m.createdAt, true)}`,
          href: "/chat?locate=" + encodeURIComponent(m.id),
        });
      }
      for (const ev of extra.events) {
        items.push({
          kind: "event",
          id: ev.id,
          title: ev.title,
          subtitle: [ev.eventDate, ev.location].filter(Boolean).join(" · "),
          href: `/anniversary?tab=calendar&date=${encodeURIComponent(ev.eventDate)}`,
        });
      }
      for (const qItem of extra.questions) {
        items.push({
          kind: "question",
          id: qItem.id,
          title: en ? qItem.questionEn : qItem.questionZh,
          subtitle: qItem.preview ? `${qItem.date} · ${qItem.preview}` : qItem.date,
          href: "/timeline",
        });
      }
      for (const p of photos) {
        items.push({
          kind: "photo",
          id: p.id,
          title: p.caption || t("nav.album"),
          subtitle: [p.album, p.location].filter(Boolean).join(" · "),
          href: "/album?entry=" + encodeURIComponent(p.id),
        });
      }
      for (const w of wishes) {
        items.push({
          kind: "wish",
          id: w.id,
          title: w.text,
          subtitle: w.description,
          href: "/wishlist?entry=" + encodeURIComponent(w.id),
        });
      }
      for (const a of anniversaries) {
        items.push({
          kind: "anniversary",
          id: a.id,
          title: `${a.emoji || "🎂"} ${a.name}`,
          subtitle: a.date,
          href: `/anniversary?tab=calendar&date=${encodeURIComponent(a.date)}`,
        });
      }
      for (const p of places) {
        items.push({
          kind: "place",
          id: p.id,
          title: `${p.emoji || "📍"} ${p.name}`,
          subtitle: p.visitDate || p.notes || (p.type === "visited" ? (en ? "Visited" : "去过") : en ? "Wishlist" : "想去"),
          href: "/map",
        });
      }
      setResults(items);
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, compositionTick, t, en]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || composingRef.current || !results.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx(i => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx(i => (i <= 0 ? results.length - 1 : i - 1));
    } else if (e.key === "Enter" && activeIdx >= 0 && results[activeIdx]) {
      e.preventDefault();
      const target = results[activeIdx];
      onClose();
      router.push(target.href);
    }
  };

  const iconFor = (kind: ResultItem["kind"]) => {
    if (kind === "photo") return ImageIcon;
    if (kind === "diary") return BookHeart;
    if (kind === "message") return MessagesSquare;
    if (kind === "question") return MessageCircleHeart;
    if (kind === "event") return CalendarDays;
    if (kind === "anniversary") return CalendarHeart;
    if (kind === "place") return MapPin;
    return ListChecks;
  };

  return (
    <ModalLayer
      onClose={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-start justify-center pt-20 px-4"
    >
      <motion.div
        initial={{ scale: 0.95, y: -20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.95, y: -20 }}
        className="glass-strong glass-highlight rounded-3xl p-5 max-w-lg w-full max-h-[70vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 mb-4">
          <Search size={18} className="opacity-50" />
          <input
            data-initial-focus=""
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={e => {
              composingRef.current = false;
              setQuery(e.currentTarget.value);
              setCompositionTick(n => n + 1);
            }}
            maxLength={200}
            placeholder={
              en
                ? "Search chats, diaries, photos, events, Q&A, wishes…"
                : "搜索悄悄话、日记、照片、日程、问答、心愿或足迹…"
            }
            className="flex-1 min-w-0 bg-transparent outline-none text-base sm:text-lg font-medium placeholder:opacity-40"
          />
          {query && (
            <button
              type="button"
              aria-label={en ? "Clear search" : "清空搜索"}
              onClick={() => setQuery("")}
              className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 opacity-60 hover:opacity-100"
            >
              <RotateCcw size={14} />
            </button>
          )}
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>

        {!query.trim() && (
          <div className="space-y-2 pb-1">
            <div className="text-[11px] opacity-55 px-1">{en ? "Quick jump" : "快捷直达"}</div>
            <div className="flex flex-wrap gap-2">
              {QUICK_LINKS.map(item => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onClose}
                    className="btn-glass text-xs inline-flex items-center gap-1.5 py-1.5 px-3"
                  >
                    <Icon size={13} className="opacity-75" />
                    {en ? item.en : item.zh}
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {state === "loading" && (
          <div className="space-y-2 py-1" aria-busy="true">
            <div className="h-14 rounded-2xl glass-skeleton" />
            <div className="h-14 rounded-2xl glass-skeleton" />
            <div className="h-14 rounded-2xl glass-skeleton" />
          </div>
        )}

        <AnimatePresence>
          {state === "failed" && (
            <p role="alert" className="text-xs text-rose-500">
              {t("common.searchFailed")}
            </p>
          )}
          {state === "idle" && results.length === 0 && query.trim() && !composingRef.current && (
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-sm opacity-50 text-center py-6">
              {t("common.noResults")}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="space-y-2">
          {results.map((r, idx) => {
            const Icon = iconFor(r.kind);
            return (
              <Link
                key={r.kind + "-" + r.id}
                href={r.href}
                onClick={onClose}
                onMouseEnter={() => setActiveIdx(idx)}
                className={cn(
                  "flex items-center gap-3 p-3 rounded-2xl glass-light glass-highlight hover:bg-white/50 dark:hover:bg-white/15 transition-colors group",
                  activeIdx === idx && "ring-2 ring-rose-400/70 bg-white/60 dark:bg-white/15"
                )}
              >
                <div className="w-9 h-9 rounded-xl glass grid place-items-center flex-shrink-0">
                  <Icon size={16} className="opacity-70" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{r.title}</div>
                  {r.subtitle && <div className="text-[10px] opacity-55 truncate">{r.subtitle}</div>}
                </div>
              </Link>
            );
          })}
        </div>
        {results.length > 0 && (
          <div className="mt-3 pt-2 border-t border-white/20 dark:border-white/10 text-[10px] opacity-50 hidden sm:flex justify-between">
            <span>{en ? "↑↓ navigate · Enter open · Esc close" : "↑↓ 切换 · Enter 打开 · Esc 关闭"}</span>
            <span>{results.length} {en ? "results" : "条结果"}</span>
          </div>
        )}
      </motion.div>
    </ModalLayer>
  );
}
