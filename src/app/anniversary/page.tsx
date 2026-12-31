"use client";

import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { SharedCalendar } from "@/components/calendar/shared-calendar";
import { useI18n } from "@/i18n";
import { useToast, useUndoToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { fireCelebration } from "@/components/celebration";
import { store, type Anniversary } from "@/lib/storage";
import { request } from "@/lib/api-client";
import { CalendarDays, CalendarHeart, Plus, Pencil, Trash2, X, Sparkles, Loader2, Copy } from "lucide-react";
import Link from "next/link";
import { motion } from "framer-motion";
import { nextOccurrence, daysBetween } from "@/lib/calendar";
import { cn, formatDate } from "@/lib/utils";

const presetEmojis = ["💝", "🎂", "💍", "🌹", "🎉", "💖", "🍰", "🎁", "✨", "🌟"];

export default function AnniversaryPage() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const undoToast = useUndoToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [items, setItems] = useState<Anniversary[]>([]);
  const [draft, setDraft] = useState<Partial<Anniversary> | null>(null);
  const [tab, setTab] = useState<"list" | "calendar">("list");
  const [calendarDate, setCalendarDate] = useState<string | undefined>(undefined);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiText, setAiText] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "calendar") setTab("calendar");
    const d = params.get("date");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setCalendarDate(d);
    const refresh = () => setItems(store.anniversaries.list());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  const sorted = [...items]
    .map(a => ({ ...a, _days: daysBetween(nextOccurrence(a)) }))
    .sort((a, b) => Number(a._days < 0) - Number(b._days < 0) || Math.abs(a._days) - Math.abs(b._days));

  const hasTodayAnniversary = sorted.some((a) => a._days === 0);
  useEffect(() => {
    if (!hasTodayAnniversary) return;
    try {
      if (sessionStorage.getItem("we2_anniv_celebrated")) return;
      sessionStorage.setItem("we2_anniv_celebrated", "1");
    } catch {}
    const timer = setTimeout(() => fireCelebration("hearts"), 380);
    return () => clearTimeout(timer);
  }, [hasTodayAnniversary]);

  const remove = async (id: string) => {
    if (await askConfirm(t("anniversary.deleteConfirm"))) {
      if (await store.anniversaries.remove(id)) undoToast(id);
    }
  };

  const runAiIdea = async (feature: "anniversaryCopy" | "datePlan") => {
    if (aiBusy) return;
    const nextItem = sorted[0];
    const profile = store.profile.get();
    const input =
      feature === "anniversaryCopy"
        ? en
          ? `Anniversary: ${nextItem?.name || "Our Anniversary"} (${nextItem?.date || profile.startDate}).`
          : `纪念日：${nextItem?.name || "相恋纪念日"}（${nextItem?.date || profile.startDate}）。`
        : en
          ? `Cities: ${profile.cityA} / ${profile.cityB}. Upcoming occasion: ${nextItem?.name || "Weekend date"}.`
          : `城市：${profile.cityA} / ${profile.cityB}，主题：${nextItem?.name || "周末约会"}。`;
    const ok = await askConfirm({
      message: en
        ? `Send "${input}" to your configured AI service to generate ideas?`
        : `将「${input}」发送给已配置的 AI 服务生成浪漫灵感。确认继续吗？`,
      tone: "default",
    });
    if (!ok) return;
    setAiBusy(true);
    try {
      const res = await request<{ source: "ai" | "original"; content: string; reason?: string }>("/api/ai/assist", {
        method: "POST",
        body: JSON.stringify({ feature, input, confirmed: true }),
      });
      if (res.source === "ai") {
        setAiText(res.content);
      } else {
        toast("info", res.reason || (en ? "AI feature is not enabled in Settings." : "未开启该项 AI 授权，可在设置中开启。"));
      }
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "生成失败");
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={t("anniversary.title")}
        subtitle={t("anniversary.subtitle")}
        icon={<CalendarHeart className="text-amber-500" size={24} />}
        actions={
          tab === "list" ? (
            <button onClick={() => setDraft({})} className="btn-macaron text-sm flex items-center gap-1.5">
              <Plus size={16} /> {t("anniversary.add")}
            </button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-1.5 p-1 rounded-2xl glass-light">
          <button
            type="button"
            onClick={() => setTab("list")}
            className={cn(
              "px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-all",
              tab === "list" ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white shadow-sm" : "opacity-75 hover:opacity-100"
            )}
          >
            <CalendarHeart size={13} />
            {en ? "Anniversaries" : "纪念日"}
          </button>
          <button
            type="button"
            onClick={() => setTab("calendar")}
            className={cn(
              "px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-all",
              tab === "calendar" ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white shadow-sm" : "opacity-75 hover:opacity-100"
            )}
          >
            <CalendarDays size={13} />
            {en ? "Shared Calendar" : "共同日历"}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setAiOpen((v) => !v)}
          className="btn-glass text-xs py-1.5 px-3 inline-flex items-center gap-1.5"
        >
          <Sparkles size={13} className="text-purple-400" />
          {en ? "AI Ideas" : "AI 浪漫灵感"}
        </button>
      </div>

      {aiOpen && (
        <GlassCard variant="strong" className="p-4 space-y-3 border border-purple-300/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold inline-flex items-center gap-1.5">
              <Sparkles size={13} className="text-purple-400" />
              {en ? "Generate anniversary copy or a 3-step date plan" : "一键生成纪念日寄语或 3 步约会方案"}
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void runAiIdea("anniversaryCopy")}
                className="btn-glass text-xs py-1 px-3 inline-flex items-center gap-1"
              >
                {aiBusy ? <Loader2 size={11} className="animate-spin" /> : "💌"} {en ? "Anniversary copy" : "纪念日寄语"}
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void runAiIdea("datePlan")}
                className="btn-macaron text-xs py-1 px-3 inline-flex items-center gap-1"
              >
                {aiBusy ? <Loader2 size={11} className="animate-spin" /> : "🌸"} {en ? "Date plan" : "约会方案"}
              </button>
            </div>
          </div>
          {aiText && (
            <div className="glass-light rounded-2xl p-3 space-y-2 text-xs">
              <p className="whitespace-pre-wrap leading-relaxed opacity-90">{aiText}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(aiText);
                    toast("success", en ? "Copied" : "已复制");
                  }}
                  className="btn-glass text-[11px] py-1 px-2.5 inline-flex items-center gap-1"
                >
                  <Copy size={11} /> {en ? "Copy" : "复制"}
                </button>
                <Link
                  href={`/chat?prefill=${encodeURIComponent(aiText)}`}
                  className="btn-macaron text-[11px] py-1 px-2.5"
                >
                  {en ? "Send to Chat" : "发给 TA"}
                </Link>
              </div>
            </div>
          )}
        </GlassCard>
      )}

      {tab === "calendar" ? (
        <SharedCalendar initialDate={calendarDate} />
      ) : items.length === 0 ? (
        <GlassCard className="p-12 text-center">
          <CalendarHeart className="mx-auto opacity-40 mb-3" size={48} />
          <p className="text-sm opacity-70 mb-4">{t("anniversary.empty")}</p>
          <PresetButtons onChoose={setDraft} />
        </GlassCard>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {sorted.map((a, i) => {
            const d = a._days;
            const isToday = d === 0;
            return (
              <motion.div
                key={a.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 8) * 0.04 }}
              >
                <GlassCard
                  variant="strong"
                  className={cn(
                    "relative p-5 overflow-hidden",
                    isToday && "shadow-glow"
                  )}
                >
                  <div
                    className="absolute -top-10 -right-10 w-32 h-32 rounded-full opacity-30"
                    style={{
                      background: `radial-gradient(circle, ${
                        isToday ? "#FF8FA3" : "#FFD4B8"
                      } 0%, transparent 70%)`,
                      filter: "blur(20px)",
                    }}
                  />
                  <div className="flex items-start justify-between mb-2 relative">
                    <div className="flex items-center gap-2">
                      <span className="text-2xl">{a.emoji || "🎂"}</span>
                      <h3 className="font-bold text-lg break-all">{a.name}</h3>
                    </div>
                    <div className="flex shrink-0">
                    <button aria-label={t("common.edit")} onClick={() => setDraft(a)} className="opacity-50 hover:opacity-100 p-1">
                      <Pencil size={14} />
                    </button>
                    <button aria-label={t("common.delete")}
                      onClick={() => remove(a.id)}
                      className="opacity-40 hover:opacity-100 hover:text-rose-500 transition-all p-1"
                    >
                      <Trash2 size={14} />
                    </button>
                    </div>
                  </div>
                  <div className="text-xs opacity-60 mb-3 relative">
                    {formatDate(a.date)} {a.repeat && "· " + t("common.yearly")}
                  </div>
                  <div className="relative">
                    {isToday ? (
                      <div className="flex items-center gap-2 text-2xl font-bold text-gradient-warm">
                        <Sparkles className="text-amber-500" />
                        {t("anniversary.today")}
                      </div>
                    ) : d > 0 ? (
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold text-gradient-warm tabular-nums">
                          {d}
                        </span>
                        <span className="text-sm opacity-70">{t("home.daysShort")}</span>
                      </div>
                    ) : (
                      <div className="text-sm opacity-70">{t("anniversary.passed", { n: -d })}</div>
                    )}
                  </div>
                </GlassCard>
              </motion.div>
            );
          })}
        </div>
      )}

      <ModalPresence>
        {draft && <NewAnniversaryModal initial={draft} onClose={() => setDraft(null)} />}
      </ModalPresence>
    </div>
  );
}

function PresetButtons({ onChoose }: { onChoose: (draft: Partial<Anniversary>) => void }) {
  const { t } = useI18n();
  const presets = [
    { name: t("anniversary.presetMet"), emoji: "🌟" },
    { name: t("anniversary.presetTogether"), emoji: "💝", date: store.profile.get().startDate },
    { name: t("anniversary.presetFirstDate"), emoji: "🌹" },
    { name: t("anniversary.presetBirthdayA"), emoji: "🎂" },
    { name: t("anniversary.presetBirthdayB"), emoji: "🎁" },
  ];
  return (
    <div className="flex flex-wrap gap-2 justify-center">
      <span className="text-xs opacity-60 w-full mb-1">{t("anniversary.presets")}：</span>
      {presets.map((p) => (
        <button
          key={p.name}
          onClick={() => onChoose(p)}
          className="btn-glass text-xs"
        >
          {p.emoji} {p.name}
        </button>
      ))}
    </div>
  );
}

function NewAnniversaryModal({ initial, onClose }: { initial: Partial<Anniversary>; onClose: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(initial.name ?? "");
  const [date, setDate] = useState(initial.date ?? formatDate(new Date()));
  const [repeat, setRepeat] = useState(initial.repeat ?? true);
  const [emoji, setEmoji] = useState(initial.emoji || "💝");

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    if (!name.trim() || !date) return;
    setSaving(true);
    const data = { name: name.trim(), date, repeat, emoji };
    const ok = await (initial.id ? store.anniversaries.update(initial.id, data) : store.anniversaries.add(data));
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <ModalLayer onClose={onClose} busy={saving}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", duration: 0.4 }}
        className="glass-strong glass-highlight rounded-t-3xl sm:rounded-3xl p-5 max-w-md w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg">{initial.id ? t("common.edit") : t("anniversary.add")}</h2>
          <button disabled={saving} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <div className="space-y-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("anniversary.name")}
            className="input-glass"
          />
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="input-glass"
          />
          <div className="flex gap-1.5 flex-wrap">
            {presetEmojis.map((e) => (
              <button
                key={e}
                onClick={() => setEmoji(e)}
                className={cn(
                  "w-10 h-10 rounded-2xl text-xl transition-all",
                  emoji === e
                    ? "bg-gradient-to-br from-rose-200 to-pink-300 scale-110 shadow-md"
                    : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
                )}
              >
                {e}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={repeat}
              onChange={(e) => setRepeat(e.target.checked)}
              className="w-4 h-4 accent-rose-400"
            />
            {t("anniversary.repeat")}
          </label>
          <div className="flex gap-2 justify-end pt-2">
            <button disabled={saving} onClick={onClose} className="btn-glass text-sm">
              {t("common.cancel")}
            </button>
            <button onClick={save} disabled={saving || !name.trim() || !date} className="btn-macaron text-sm">
              {t("common.save")}
            </button>
          </div>
        </div>
      </motion.div>
    </ModalLayer>
  );
}
