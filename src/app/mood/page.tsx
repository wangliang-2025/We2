"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AutosaveField } from "@/components/ui/autosave-field";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { useToast } from "@/components/toast-provider";
import { request } from "@/lib/api-client";
import { createClientMessageId } from "@/lib/offline-store";
import { store, type MoodEntry } from "@/lib/storage";
import { Smile, ChevronLeft, ChevronRight, MessageCircle, Sparkles, Loader2, X } from "lucide-react";
import { cn, formatDate } from "@/lib/utils";
import { motion } from "framer-motion";
import { MoodTrends } from "@/components/mood-trends";

type MoodReactionItem = {
  id: string;
  date: string;
  targetUserId: string;
  senderId: string;
  kind: "hug" | "pat";
  clientOpId: string;
  messageId: string | null;
  createdAt: string;
};

const moodEmojis = ["😢", "🙁", "😐", "🙂", "😍"];
const moodGradients = [
  "from-blue-300 to-indigo-400",
  "from-sky-300 to-blue-400",
  "from-amber-200 to-yellow-300",
  "from-pink-300 to-rose-400",
  "from-rose-400 to-pink-500",
];

function getMonthMatrix(year: number, month: number) {
  const first = new Date(year, month, 1);
  const startDay = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < startDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export default function MoodPage() {
  const { t, locale } = useI18n();
  const askConfirm = useConfirm();
  const { toast } = useToast();
  const en = locale === "en";
  const [comfortBusy, setComfortBusy] = useState(false);
  const [comfortDraft, setComfortDraft] = useState<string | null>(null);
  const [moods, setMoods] = useState<MoodEntry[]>([]);
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [selected, setSelected] = useState<string>(formatDate(today));
  const [hasPartner, setHasPartner] = useState(false);
  const [myId, setMyId] = useState("");
  const [reactions, setReactions] = useState<MoodReactionItem[]>([]);
  const [reactBusy, setReactBusy] = useState(false);
  const [reactFeedback, setReactFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const pendingOpRef = useRef<{ date: string; kind: "hug" | "pat"; opId: string } | null>(null);

  const loadReactions = useCallback(async (dateStr: string) => {
    try {
      const list = await request<MoodReactionItem[]>(`/api/moods/react?date=${encodeURIComponent(dateStr)}`);
      setReactions(list);
    } catch {
      setReactions([]);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const d = params.get("date");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      const dt = new Date(d + "T00:00:00");
      if (Number.isFinite(dt.getTime())) {
        setSelected(d);
        setYear(dt.getFullYear());
        setMonth(dt.getMonth());
      }
    }
    const refresh = () => {
      setMoods(store.moods.list());
      setHasPartner(store.hasPartner());
      setMyId(store.myId() || "");
    };
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  useEffect(() => {
    void loadReactions(selected);
    setReactFeedback(null);
  }, [selected, loadReactions]);

  const sendReaction = async (kind: "hug" | "pat") => {
    if (reactBusy) return;
    setReactBusy(true);
    setReactFeedback(null);
    // 同一次未确认操作复用同一个 clientOpId，防止断网重试产生重复气泡或通知。
    const reusable =
      pendingOpRef.current && pendingOpRef.current.date === selected && pendingOpRef.current.kind === kind
        ? pendingOpRef.current.opId
        : createClientMessageId().slice(0, 40);
    pendingOpRef.current = { date: selected, kind, opId: reusable };
    try {
      const saved = await request<MoodReactionItem & { deduplicated?: boolean }>("/api/moods/react", {
        method: "POST",
        body: JSON.stringify({ date: selected, kind, clientOpId: reusable }),
      });
      pendingOpRef.current = null;
      await loadReactions(selected);
      window.dispatchEvent(new Event("ld:storage"));
      setReactFeedback({
        ok: true,
        text: saved.deduplicated
          ? en ? "Already sent." : "已经送出过啦。"
          : kind === "hug"
            ? en ? "Sent a warm hug 🤗" : "已送出一个抱抱，同步到悄悄话啦 🤗"
            : en ? "Sent a gentle pat 🫳" : "已送出摸摸头，同步到悄悄话啦 🫳",
      });
    } catch (err) {
      setReactFeedback({
        ok: false,
        text: err instanceof Error ? err.message : en ? "Failed to send, tap again to retry." : "发送失败，再点一次可安全重试",
      });
    } finally {
      setReactBusy(false);
    }
  };

  const generateComfort = async () => {
    if (comfortBusy || !selectedEntry?.theirMood) return;
    const ok = await askConfirm({
      message: en
        ? "Ask your configured AI service to draft a gentle comfort note (only the mood level is sent)?"
        : "仅发送对方今日的心情档位给已配置的 AI 服务，生成一句温柔安慰语（不会发送备注或聊天原文）。确认继续吗？",
      tone: "default",
    });
    if (!ok) return;
    setComfortBusy(true);
    try {
      const prompt = en
        ? `My partner's mood today is ${selectedEntry.theirMood}/5. Write a warm, gentle comforting message.`
        : `伴侣今天心情偏低（${selectedEntry.theirMood}/5 分），请写一句温暖真诚、不敷衍的安慰语。`;
      const res = await request<{ source: "ai" | "original"; content: string; reason?: string }>("/api/ai/assist", {
        method: "POST",
        body: JSON.stringify({ feature: "comfort", input: prompt, confirmed: true }),
      });
      if (res.source === "ai") {
        setComfortDraft(res.content);
      } else {
        setComfortDraft(
          en
            ? "Hey love, I saw today felt heavy for you. No need to rush—I'm right here whenever you want a hug or a chat."
            : "看到你今天有点累啦，不用勉强自己，随时来我怀里充充电，我一直都在。"
        );
        if (res.reason) toast("info", res.reason);
      }
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "生成失败");
    } finally {
      setComfortBusy(false);
    }
  };

  const monthCells = useMemo(() => getMonthMatrix(year, month), [year, month]);
  const moodMap = useMemo(() => {
    const m: Record<string, MoodEntry> = {};
    moods.forEach((x) => (m[x.date] = x));
    return m;
  }, [moods]);

  const selectedEntry = moodMap[selected];

  const setMood = (val: 1 | 2 | 3 | 4 | 5) => {
    const date = selected;
    store.moods.set(date, { yourMood: val });
  };

  const chooseDate = (date: Date) => {
    setSelected(formatDate(date));
    setMonth(date.getMonth());
    setYear(date.getFullYear());
  };
  const changeMonth = (direction: number) => {
    const day = Number(selected.slice(-2));
    const last = new Date(year, month + direction + 1, 0).getDate();
    chooseDate(new Date(year, month + direction, Math.min(day, last)));
  };

  const weekDays = ["日", "一", "二", "三", "四", "五", "六"];
  const weekDaysEn = ["S", "M", "T", "W", "T", "F", "S"];

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={t("mood.title")}
        subtitle={t("mood.subtitle")}
        icon={<Smile className="text-pink-500" size={24} />}
      />

      <GlassCard variant="strong" className="p-5">
        <div className="flex items-center justify-between mb-4">
          <button aria-label={t("mood.previous")} onClick={() => changeMonth(-1)} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <ChevronLeft size={18} />
          </button>
          <button className="font-bold text-lg" onClick={() => chooseDate(new Date())} title={t("mood.today")}>
            {year} · {String(month + 1).padStart(2, "0")}
            {selected !== formatDate(today) && <span className="btn-glass text-xs ml-2">{t("mood.today")}</span>}
          </button>
          <button aria-label={t("mood.next")} onClick={() => changeMonth(1)} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 mb-1">
          {weekDays.map((d, i) => (
            <div key={d} className="text-center text-[10px] opacity-60 py-1 font-medium">
              {locale === "zh" ? d : weekDaysEn[i]}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {monthCells.map((d, i) => {
            if (!d) return <div key={i} />;
            const dateStr = formatDate(d);
            const entry = moodMap[dateStr];
            const isToday = dateStr === formatDate(today);
            const isSelected = dateStr === selected;
            const yourGrad = entry?.yourMood ? moodGradients[entry.yourMood - 1] : null;
            const theirGrad = entry?.theirMood ? moodGradients[entry.theirMood - 1] : null;
            return (
              <button
                key={dateStr} aria-label={dateStr} aria-pressed={isSelected}
                onClick={() => setSelected(dateStr)}
                className={cn(
                  "aspect-square rounded-xl text-xs font-medium relative overflow-hidden transition-all",
                  isSelected && "ring-2 ring-rose-400 scale-105 shadow-glow z-10",
                  !entry && "bg-white/30 dark:bg-white/5 hover:bg-white/50"
                )}
              >
                {entry && (
                  <div className="absolute inset-0 flex">
                    {yourGrad && <div className={cn("flex-1 bg-gradient-to-br", yourGrad)} />}
                    {theirGrad && <div className={cn("flex-1 bg-gradient-to-br", theirGrad)} />}
                    {!yourGrad && !theirGrad && (
                      <div className="flex-1 bg-white/30 dark:bg-white/5" />
                    )}
                  </div>
                )}
                <span
                  className={cn(
                    "relative z-10",
                    entry && (yourGrad || theirGrad) && "text-white drop-shadow-sm font-bold",
                    isToday && "underline"
                  )}
                >
                  {d.getDate()}
                </span>
              </button>
            );
          })}
        </div>
      </GlassCard>

      <GlassCard variant="strong" className="p-5">
        <div className="text-sm font-medium opacity-80 mb-4">
          {selected} {selected === formatDate(today) && `· ${t("mood.today")}`}
        </div>

        <MoodPicker
          label={t("mood.yourMood")}
          value={selectedEntry?.yourMood}
          onChange={setMood}
        />
        <div className="h-3" />
        <div>
          <div className="text-xs opacity-70 mb-2">{t("mood.theirMood")}</div>
          <div className="grid grid-cols-5 gap-2">
            {moodEmojis.map((e, i) => {
              const v = (i + 1) as 1 | 2 | 3 | 4 | 5;
              const selected = selectedEntry?.theirMood === v;
              return (
                <div
                  key={i}
                  className={cn(
                    "aspect-square rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all relative overflow-hidden",
                    selected
                      ? `bg-gradient-to-br ${moodGradients[i]} text-white shadow-glow scale-105`
                      : "bg-white/30 dark:bg-white/10 opacity-60"
                  )}
                >
                  <span className="text-2xl">{e}</span>
                  <span className="text-[9px] font-medium">{t(`mood.moods.${v}`)}</span>
                </div>
              );
            })}
          </div>
          {hasPartner && selectedEntry?.theirMood != null && (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={reactBusy}
                  onClick={() => void sendReaction("hug")}
                  className="btn-glass text-xs px-3 py-1.5 inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <span>🤗</span> {en ? "Hug" : "抱抱你"}
                </button>
                <button
                  type="button"
                  disabled={reactBusy}
                  onClick={() => void sendReaction("pat")}
                  className="btn-glass text-xs px-3 py-1.5 inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <span>🫳</span> {en ? "Pat head" : "摸摸头"}
                </button>
                <Link
                  href={`/chat?prefill=${encodeURIComponent(en ? "Saw your mood today, want to talk?" : "看到你今天的心情啦，想不想和我聊聊？")}`}
                  className="btn-glass text-xs px-3 py-1.5 inline-flex items-center gap-1"
                >
                  <MessageCircle size={12} /> {en ? "Talk with you" : "陪你聊聊"}
                </Link>
                {selectedEntry.theirMood <= 2 && (
                  <button
                    type="button"
                    disabled={comfortBusy}
                    onClick={() => void generateComfort()}
                    className="btn-glass text-xs px-3 py-1.5 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    {comfortBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} className="text-purple-400" />}
                    {en ? "Comfort note" : "温柔安慰语"}
                  </button>
                )}
              </div>
              {comfortDraft && (
                <div className="glass-light rounded-2xl p-3 space-y-2 text-xs border border-rose-300/40">
                  <div className="flex items-center justify-between font-medium text-rose-500">
                    <span className="inline-flex items-center gap-1"><Sparkles size={12} /> {en ? "Comfort draft" : "温柔安慰草稿"}</span>
                    <button type="button" onClick={() => setComfortDraft(null)} className="opacity-60 hover:opacity-100"><X size={13} /></button>
                  </div>
                  <p className="leading-relaxed opacity-90">{comfortDraft}</p>
                  <div className="flex justify-end">
                    <Link
                      href={`/chat?prefill=${encodeURIComponent(comfortDraft)}`}
                      className="btn-macaron text-[11px] py-1 px-3"
                    >
                      {en ? "Send in Chat" : "去悄悄话发送"}
                    </Link>
                  </div>
                </div>
              )}
              {reactFeedback && (
                <p role="status" className={cn("text-xs", reactFeedback.ok ? "text-emerald-600 dark:text-emerald-300" : "text-rose-500")}>
                  {reactFeedback.text}
                </p>
              )}
            </div>
          )}
          {reactions.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {reactions.map(r => (
                <span key={r.id} className="text-[11px] px-2.5 py-1 rounded-full glass-light opacity-85">
                  {r.senderId === myId ? (en ? "You sent" : "我送出") : en ? "Partner sent" : "TA 送来"}{" "}
                  {r.kind === "hug" ? (en ? "a hug 🤗" : "抱抱 🤗") : en ? "a pat 🫳" : "摸摸头 🫳"}
                </span>
              ))}
            </div>
          )}
        </div>

        <AutosaveField key={selected} type="textarea" maxLength={2000}
          value={selectedEntry?.note || ""}
          onSave={note => store.moods.set(selected, { note })}
          placeholder={t("mood.note")}
          className="input-glass min-h-[80px] resize-none mt-4"
        />
      </GlassCard>

      <MoodTrends />
    </div>
  );
}

function MoodPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: 1 | 2 | 3 | 4 | 5 | undefined;
  onChange: (v: 1 | 2 | 3 | 4 | 5) => void;
}) {
  const { t } = useI18n();
  return (
    <div>
      <div className="text-xs opacity-70 mb-2">{label}</div>
      <div className="grid grid-cols-5 gap-2">
        {moodEmojis.map((e, i) => {
          const v = (i + 1) as 1 | 2 | 3 | 4 | 5;
          const selected = value === v;
          return (
            <motion.button
              key={i}
              onClick={() => onChange(v)}
              whileTap={{ scale: 0.9 }}
              className={cn(
                "aspect-square rounded-2xl flex flex-col items-center justify-center gap-0.5 transition-all relative overflow-hidden",
                selected
                  ? `bg-gradient-to-br ${moodGradients[i]} text-white shadow-glow scale-105`
                  : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
              )}
            >
              <span className="text-2xl">{e}</span>
              <span className="text-[9px] font-medium">
                {t(`mood.moods.${v}`)}
              </span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
