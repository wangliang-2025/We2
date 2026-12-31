"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Check,
  Flame,
  PiggyBank,
  Plus,
  Sparkles,
  Trash2,
  Coins,
  X,
  Calendar,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { fireCelebration } from "@/components/celebration";
import { request } from "@/lib/api-client";
import { cn, formatDate } from "@/lib/utils";

type HabitItem = {
  id: string;
  title: string;
  emoji: string;
  myDoneToday: boolean;
  partnerDoneToday: boolean;
  streak: number;
  week: Array<{ date: string; mine: boolean; partner: boolean }>;
  totalCheckins: number;
};

type HabitsResponse = {
  today: string;
  hasPartner: boolean;
  partnerName: string | null;
  items: HabitItem[];
};

type DepositDTO = {
  id: string;
  amountCents: number;
  note: string | null;
  userName: string;
  userAvatar: string;
  isMine: boolean;
  createdAt: string;
};

type SavingsGoalDTO = {
  id: string;
  title: string;
  emoji: string;
  targetCents: number;
  totalCents: number;
  myCents: number;
  partnerCents: number;
  progress: number;
  deadline: string | null;
  deposits: DepositDTO[];
};

const HABIT_PRESETS = [
  { emoji: "🌙", zh: "每天说晚安", en: "Say goodnight" },
  { emoji: "💧", zh: "一起多喝水", en: "Drink water" },
  { emoji: "🚶", zh: "晚饭后散步", en: "Evening walk" },
  { emoji: "📵", zh: "睡前早点放手机", en: "Phone-free bedtime" },
];

const HABIT_EMOJIS = ["✨", "🌙", "💧", "🏃", "📚", "🥗", "💤", "💌", "🧘", "🎵"];
const GOAL_EMOJIS = ["🐷", "✈️", "🏔️", "🏖️", "💍", "🏠", "📸", "🍰", "🎁", "🚗"];

function formatYuan(cents: number): string {
  const val = cents / 100;
  return Number.isInteger(val) ? `¥${val.toLocaleString()}` : `¥${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function TogetherPage() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [tab, setTab] = useState<"habits" | "savings">("habits");

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={en ? "Habits & Savings" : "约定与存钱罐"}
        subtitle={
          en
            ? "Build daily streaks together and save toward shared dreams"
            : "记录每天的默契打卡，把共同梦想一点点存进罐子里"
        }
        icon={<PiggyBank className="text-rose-400" size={24} />}
      />

      <div className="inline-flex gap-1.5 p-1 rounded-2xl glass-light">
        <button
          type="button"
          onClick={() => setTab("habits")}
          className={cn(
            "px-4 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-all",
            tab === "habits"
              ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-sm"
              : "opacity-75 hover:opacity-100"
          )}
        >
          <Sparkles size={13} />
          {en ? "Couple Habits" : "默契打卡"}
        </button>
        <button
          type="button"
          onClick={() => setTab("savings")}
          className={cn(
            "px-4 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-all",
            tab === "savings"
              ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-sm"
              : "opacity-75 hover:opacity-100"
          )}
        >
          <PiggyBank size={13} />
          {en ? "Savings Pots" : "共同存钱罐"}
        </button>
      </div>

      {tab === "habits" ? <HabitsSection /> : <SavingsSection />}
    </div>
  );
}

function HabitsSection() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [data, setData] = useState<HabitsResponse | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [emoji, setEmoji] = useState("✨");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await request<HabitsResponse>("/api/habits");
      setData(res);
    } catch {}
  }, []);

  useEffect(() => {
    void load();
    const onSync = () => void load();
    window.addEventListener("ld:storage", onSync);
    return () => window.removeEventListener("ld:storage", onSync);
  }, [load]);

  const createHabit = async (customTitle?: string, customEmoji?: string) => {
    const tVal = (customTitle ?? title).trim();
    const eVal = customEmoji ?? emoji;
    if (!tVal) return;
    setBusyId("new");
    try {
      await request("/api/habits", {
        method: "POST",
        body: JSON.stringify({ title: tVal, emoji: eVal }),
      });
      setTitle("");
      setAdding(false);
      await load();
      toast("success", en ? "Habit added" : "已添加共同约定");
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "创建失败");
    } finally {
      setBusyId(null);
    }
  };

  const toggleToday = async (id: string) => {
    if (busyId) return;
    const prev = data?.items.find((x) => x.id === id);
    setBusyId(id);
    try {
      const res = await request<{ checked: boolean }>(`/api/habits/${id}`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await load();
      if (res.checked) {
        if (prev?.partnerDoneToday) {
          fireCelebration("hearts");
          toast("success", en ? "Both checked in today! 💕" : "今天双人默契打卡达成啦 💕");
        } else {
          toast("success", en ? "Checked in for today! ✨" : "今日打卡完成 ✨");
        }
      }
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "打卡失败");
    } finally {
      setBusyId(null);
    }
  };

  const removeHabit = async (h: HabitItem) => {
    if (!(await askConfirm(en ? `Delete habit "${h.title}"?` : `确定删除共同约定「${h.title}」及其打卡记录吗？`))) return;
    setBusyId(h.id);
    try {
      await request(`/api/habits/${h.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "删除失败");
    } finally {
      setBusyId(null);
    }
  };

  if (!data) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-28 rounded-3xl glass-skeleton" />
        <div className="h-28 rounded-3xl glass-skeleton" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs opacity-65 tabular-nums">
          {en ? `Today · ${data.today}` : `今天 · ${data.today}`}
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="btn-macaron text-xs py-1.5 px-3.5 inline-flex items-center gap-1.5"
        >
          {adding ? <X size={13} /> : <Plus size={13} />}
          {adding ? (en ? "Close" : "收起") : en ? "New habit" : "新建约定"}
        </button>
      </div>

      <AnimatePresence>
        {adding && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <GlassCard variant="strong" className="p-4 space-y-3">
              <div className="flex gap-1.5 flex-wrap">
                {HABIT_EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setEmoji(e)}
                    className={cn(
                      "w-9 h-9 rounded-xl text-lg grid place-items-center transition-all",
                      emoji === e ? "bg-rose-400/25 ring-2 ring-rose-400 scale-105" : "glass-light opacity-75 hover:opacity-100"
                    )}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void createHabit()}
                  maxLength={40}
                  placeholder={en ? "e.g. Say goodnight before 11pm" : "比如：每天睡前说晚安"}
                  className="input-glass text-sm"
                />
                <button
                  type="button"
                  disabled={!title.trim() || busyId === "new"}
                  onClick={() => void createHabit()}
                  className="btn-macaron text-xs px-4 shrink-0 disabled:opacity-50"
                >
                  {en ? "Add" : "添加"}
                </button>
              </div>
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>

      {data.items.length === 0 ? (
        <GlassCard variant="strong" className="p-8 text-center space-y-4">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-macaron-warm dark:bg-white/10 glass-highlight grid place-items-center text-3xl">
            ✨
          </div>
          <div>
            <p className="font-semibold text-sm">{en ? "No shared habits yet" : "还没有共同小约定"}</p>
            <p className="text-xs opacity-65 mt-1">
              {en ? "Pick a quick preset below or create your own daily ritual." : "选一个常见小约定快速开始，积累属于你们的连续默契天数吧"}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {HABIT_PRESETS.map((p) => (
              <button
                key={p.zh}
                type="button"
                disabled={busyId === "new"}
                onClick={() => void createHabit(en ? p.en : p.zh, p.emoji)}
                className="btn-glass text-xs py-1.5 px-3 inline-flex items-center gap-1.5"
              >
                <span>{p.emoji}</span>
                <span>{en ? p.en : p.zh}</span>
              </button>
            ))}
          </div>
        </GlassCard>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3.5">
          {data.items.map((h) => {
            const bothDone = data.hasPartner ? h.myDoneToday && h.partnerDoneToday : h.myDoneToday;
            return (
              <GlassCard
                key={h.id}
                variant="strong"
                className={cn(
                  "p-5 space-y-3.5 transition-all relative group",
                  bothDone && "ring-1 ring-rose-300/60 shadow-glow"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-macaron-soft glass-highlight grid place-items-center text-2xl shrink-0">
                      {h.emoji}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm sm:text-base truncate">{h.title}</h3>
                      <div className="flex items-center gap-2 text-[11px] opacity-70 mt-0.5">
                        <span className="inline-flex items-center gap-1 text-rose-500 dark:text-rose-300 font-semibold">
                          <Flame size={12} />
                          {en ? `${h.streak}d streak` : `连续默契 ${h.streak} 天`}
                        </span>
                        {data.hasPartner && (
                          <span>
                            · {data.partnerName || "TA"} {h.partnerDoneToday ? "✅" : "⏳"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === h.id}
                      onClick={() => void toggleToday(h.id)}
                      className={cn(
                        "px-3 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 transition-all active:scale-95",
                        h.myDoneToday
                          ? "bg-gradient-to-r from-emerald-400 to-mint-500 text-white shadow-sm"
                          : "btn-macaron py-1.5 px-3"
                      )}
                    >
                      <Check size={13} />
                      {h.myDoneToday ? (en ? "Done" : "已打卡") : en ? "Check in" : "打卡"}
                    </button>
                    <button
                      type="button"
                      aria-label={en ? "Delete habit" : "删除约定"}
                      onClick={() => void removeHabit(h)}
                      className="p-1.5 rounded-full opacity-40 group-hover:opacity-100 hover:text-rose-500 transition-opacity"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* 近 7 天双人默契条 */}
                <div className="grid grid-cols-7 gap-1.5 pt-1">
                  {h.week.map((day) => {
                    const full = data.hasPartner ? day.mine && day.partner : day.mine;
                    const partial = data.hasPartner && (day.mine !== day.partner);
                    return (
                      <div key={day.date} className="flex flex-col items-center gap-1">
                        <div
                          title={`${day.date} · ${en ? "Me" : "我"}: ${day.mine ? "✓" : "—"}${data.hasPartner ? ` / TA: ${day.partner ? "✓" : "—"}` : ""}`}
                          className={cn(
                            "w-full h-2.5 rounded-full transition-all",
                            full
                              ? "bg-gradient-to-r from-rose-400 via-pink-400 to-purple-400 shadow-sm"
                              : partial
                                ? "bg-rose-300/60 dark:bg-rose-500/40"
                                : "bg-white/40 dark:bg-white/10"
                          )}
                        />
                        <span className="text-[9px] opacity-50 tabular-nums">{day.date.slice(8)}</span>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SavingsSection() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [goals, setGoals] = useState<SavingsGoalDTO[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [emoji, setEmoji] = useState("🐷");
  const [targetYuan, setTargetYuan] = useState("5000");
  const [deadline, setDeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [depositGoalId, setDepositGoalId] = useState<string | null>(null);
  const [depYuan, setDepYuan] = useState("100");
  const [depNote, setDepNote] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await request<SavingsGoalDTO[]>("/api/savings");
      setGoals(list);
    } catch {}
  }, []);

  useEffect(() => {
    void load();
    const onSync = () => void load();
    window.addEventListener("ld:storage", onSync);
    return () => window.removeEventListener("ld:storage", onSync);
  }, [load]);

  const createGoal = async () => {
    const tVal = title.trim();
    const yuan = Number(targetYuan);
    if (!tVal || !Number.isFinite(yuan) || yuan < 1 || busy) return;
    setBusy(true);
    try {
      await request("/api/savings", {
        method: "POST",
        body: JSON.stringify({
          title: tVal,
          emoji,
          targetCents: Math.round(yuan * 100),
          deadline: deadline || undefined,
        }),
      });
      setTitle("");
      setDeadline("");
      setAdding(false);
      await load();
      toast("success", en ? "Savings pot created!" : "存钱罐已建好啦 🐷");
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "创建失败");
    } finally {
      setBusy(false);
    }
  };

  const addDeposit = async (goalId: string, yuanOverride?: number) => {
    const yuan = yuanOverride ?? Number(depYuan);
    if (!Number.isFinite(yuan) || yuan <= 0 || busy) return;
    const prevGoal = goals?.find((g) => g.id === goalId);
    setBusy(true);
    try {
      const amountCents = Math.round(yuan * 100);
      await request(`/api/savings/${goalId}`, {
        method: "POST",
        body: JSON.stringify({
          amountCents,
          note: yuanOverride ? undefined : depNote.trim() || undefined,
        }),
      });
      setDepNote("");
      setDepositGoalId(null);
      await load();
      if (prevGoal && prevGoal.totalCents < prevGoal.targetCents && prevGoal.totalCents + amountCents >= prevGoal.targetCents) {
        fireCelebration("gold");
        toast("success", en ? `Goal reached! Saved ${formatYuan(amountCents)} 🎉` : `🎉 存钱罐 100% 达成！存入 ${formatYuan(amountCents)}`);
      } else {
        toast("success", en ? `Saved ${formatYuan(amountCents)}!` : `成功存入 ${formatYuan(amountCents)} 🪙`);
      }
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "存入失败");
    } finally {
      setBusy(false);
    }
  };

  const deleteDeposit = async (goalId: string, depositId: string) => {
    if (!(await askConfirm(en ? "Remove this deposit entry?" : "撤回这笔存入记录吗？"))) return;
    try {
      await request(`/api/savings/${goalId}?depositId=${encodeURIComponent(depositId)}`, { method: "DELETE" });
      await load();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "撤回失败");
    }
  };

  const deleteGoal = async (g: SavingsGoalDTO) => {
    if (!(await askConfirm(en ? `Delete savings pot "${g.title}"?` : `确定删除存钱罐「${g.title}」及全部存入记录吗？`))) return;
    try {
      await request(`/api/savings/${g.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "删除失败");
    }
  };

  if (!goals) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-36 rounded-3xl glass-skeleton" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="btn-macaron text-xs py-1.5 px-3.5 inline-flex items-center gap-1.5"
        >
          {adding ? <X size={13} /> : <Plus size={13} />}
          {adding ? (en ? "Close" : "收起") : en ? "New savings pot" : "新建存钱罐"}
        </button>
      </div>

      <AnimatePresence>
        {adding && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <GlassCard variant="strong" className="p-4 space-y-3">
              <div className="flex gap-1.5 flex-wrap">
                {GOAL_EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setEmoji(e)}
                    className={cn(
                      "w-9 h-9 rounded-xl text-lg grid place-items-center transition-all",
                      emoji === e ? "bg-rose-400/25 ring-2 ring-rose-400 scale-105" : "glass-light opacity-75 hover:opacity-100"
                    )}
                  >
                    {e}
                  </button>
                ))}
              </div>
              <div className="grid sm:grid-cols-3 gap-2">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={60}
                  placeholder={en ? "Dream goal (e.g. Japan trip)" : "梦想目标（如：北海道看雪基金）"}
                  className="input-glass text-sm sm:col-span-1"
                />
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  value={targetYuan}
                  onChange={(e) => setTargetYuan(e.target.value)}
                  placeholder={en ? "Target (¥)" : "目标金额（元）"}
                  className="input-glass text-sm"
                />
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  aria-label={en ? "Target date (optional)" : "目标日期（可选）"}
                  className="input-glass text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!title.trim() || busy}
                  onClick={() => void createGoal()}
                  className="btn-macaron text-xs px-5 disabled:opacity-50"
                >
                  {en ? "Create pot" : "创建存钱罐"}
                </button>
              </div>
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>

      {goals.length === 0 ? (
        <GlassCard variant="strong" className="p-10 text-center space-y-3">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-macaron-warm dark:bg-white/10 glass-highlight grid place-items-center text-3xl">
            🐷
          </div>
          <p className="text-sm font-semibold">{en ? "No savings pots yet" : "还没有共同存钱罐"}</p>
          <p className="text-xs opacity-65">
            {en ? "Start a travel fund, anniversary pot, or dream home savings together." : "给下一次旅行、纪念日礼物或小家计划设一个存钱罐吧！"}
          </p>
          <button type="button" onClick={() => setAdding(true)} className="btn-macaron text-xs inline-flex items-center gap-1.5">
            <Plus size={13} /> {en ? "Create first pot" : "新建第一个存钱罐"}
          </button>
        </GlassCard>
      ) : (
        <div className="space-y-4">
          {goals.map((g) => (
            <GlassCard key={g.id} variant="strong" className="p-5 space-y-4 relative group">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-macaron-warm dark:bg-white/10 glass-highlight grid place-items-center text-2xl shrink-0">
                    {g.emoji}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-base truncate">{g.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs opacity-65 mt-0.5 tabular-nums">
                      <span>
                        <strong className="text-gradient-warm text-sm">{formatYuan(g.totalCents)}</strong> / {formatYuan(g.targetCents)}
                      </span>
                      {g.deadline && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar size={11} /> {g.deadline}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {g.totalCents >= g.targetCents && (
                    <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-amber-400 to-rose-400 text-white text-[11px] font-bold shadow-glow">
                      🎉 {en ? "Goal reached!" : "已达成！"}
                    </span>
                  )}
                  <span className="px-2.5 py-1 rounded-full bg-rose-400/15 text-rose-500 dark:text-rose-300 text-xs font-bold tabular-nums">
                    {g.progress}%
                  </span>
                  <button
                    type="button"
                    aria-label={en ? "Delete goal" : "删除存钱罐"}
                    onClick={() => void deleteGoal(g)}
                    className="p-1.5 rounded-full opacity-40 group-hover:opacity-100 hover:text-rose-500 transition-opacity"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>

              {/* 马卡龙进度条 */}
              <div className="space-y-1.5">
                <div className="h-3 rounded-full bg-white/50 dark:bg-white/10 overflow-hidden p-0.5">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(g.progress > 0 ? 4 : 0, g.progress)}%` }}
                    transition={{ duration: 0.7, ease: "easeOut" }}
                    className="h-full rounded-full bg-gradient-to-r from-rose-400 via-pink-400 to-purple-400 shadow-glow"
                  />
                </div>
                <div className="flex justify-between text-[11px] opacity-65 tabular-nums">
                  <span>{en ? `Me: ${formatYuan(g.myCents)}` : `我已存：${formatYuan(g.myCents)}`}</span>
                  <span>{en ? `Partner: ${formatYuan(g.partnerCents)}` : `TA 已存：${formatYuan(g.partnerCents)}`}</span>
                </div>
              </div>

              {/* 快捷投币与自定义存入 */}
              <div className="flex flex-wrap items-center gap-2">
                {[50, 100, 520].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={busy}
                    onClick={() => void addDeposit(g.id, amt)}
                    className="btn-glass text-xs py-1 px-3 inline-flex items-center gap-1"
                  >
                    <Coins size={12} className="text-amber-500" /> +¥{amt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDepositGoalId((prev) => (prev === g.id ? null : g.id))}
                  className="btn-macaron text-xs py-1 px-3.5 inline-flex items-center gap-1 ml-auto"
                >
                  <Plus size={12} /> {en ? "Deposit" : "记一笔"}
                </button>
              </div>

              {depositGoalId === g.id && (
                <div className="glass-light rounded-2xl p-3 flex flex-wrap gap-2 items-center">
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    max={1000000}
                    value={depYuan}
                    onChange={(e) => setDepYuan(e.target.value)}
                    placeholder={en ? "Amount (¥)" : "金额（如 5.20）"}
                    className="input-glass text-xs py-2 w-28"
                  />
                  <input
                    value={depNote}
                    onChange={(e) => setDepNote(e.target.value)}
                    maxLength={80}
                    placeholder={en ? "Note (optional)" : "留言备注（如：发工资啦）"}
                    className="input-glass text-xs py-2 flex-1 min-w-[140px]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void addDeposit(g.id)}
                    className="btn-macaron text-xs py-2 px-4"
                  >
                    {en ? "Save" : "存入"}
                  </button>
                </div>
              )}

              {g.deposits.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-white/25 dark:border-white/10">
                  {g.deposits.slice(0, 5).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-xl hover:bg-white/30 dark:hover:bg-white/5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span>{d.userAvatar}</span>
                        <span className="font-medium shrink-0">{d.userName}</span>
                        <span className="text-rose-500 dark:text-rose-300 font-bold tabular-nums shrink-0">
                          +{formatYuan(d.amountCents)}
                        </span>
                        {d.note && <span className="opacity-65 truncate">· {d.note}</span>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] opacity-50 tabular-nums">{formatDate(d.createdAt)}</span>
                        {d.isMine && (
                          <button
                            type="button"
                            onClick={() => void deleteDeposit(g.id, d.id)}
                            aria-label={en ? "Undo deposit" : "撤回"}
                            className="opacity-45 hover:opacity-100 hover:text-rose-500"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
