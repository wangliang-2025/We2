"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, Flame, History, MessageCircleHeart, Plus, Send, SkipForward, Trash2, X } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { api } from "@/lib/api-client";
import type { QuestionView } from "@/lib/questions";

export function DailyQuestionCard() {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [solo, setSolo] = useState(false);
  const [streak, setStreak] = useState(0);
  const [current, setCurrent] = useState<QuestionView | null>(null);
  const [history, setHistory] = useState<QuestionView[]>([]);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [customZh, setCustomZh] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api.questions();
      setSolo(data.solo);
      setStreak(data.streak);
      setCurrent(data.current);
      setHistory(data.history);
      if (data.current.myAnswer && !editing) {
        setDraft(data.current.myAnswer.content);
      }
    } catch {}
  }, [editing]);

  useEffect(() => {
    void load();
    const onSync = () => void load();
    window.addEventListener("ld:storage", onSync);
    return () => window.removeEventListener("ld:storage", onSync);
  }, [load]);

  if (!current) return null;

  const titleText = en ? current.questionEn : current.questionZh;

  const submit = async () => {
    if (!draft.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.submitAnswer(current.id, draft.trim());
      setCurrent(res.question);
      setEditing(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "提交失败");
    } finally {
      setBusy(false);
    }
  };

  const removeMyAnswer = async (id: string) => {
    if (busy || !(await askConfirm(en ? "Remove your answer?" : "确定撤回/删除你的回答吗？"))) return;
    setBusy(true);
    try {
      await api.deleteAnswer(id);
      setDraft("");
      setEditing(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.skipQuestion(current.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "跳过失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleBookmark = async (q: QuestionView) => {
    try {
      const next = !q.bookmarked;
      await api.bookmarkQuestion(q.id, next);
      await fetch("/api/favorites", {
        method: next ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ targetType: "question", targetId: q.id }),
      }).catch(() => {});
      await load();
    } catch {}
  };

  const addCustom = async () => {
    if (!customZh.trim() || busy) return;
    setBusy(true);
    try {
      await api.addCustomQuestion(customZh.trim());
      setCustomZh("");
      setShowCustom(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "添加失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassCard id="daily-question" variant="strong" className="p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <MessageCircleHeart size={16} className="text-purple-500" />
        <span className="font-semibold">{en ? "Daily Q&A" : "每日情侣问答"}</span>
        {streak > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-amber-100/80 dark:bg-amber-900/40 text-amber-700 dark:text-amber-200">
            <Flame size={11} /> {streak} {en ? "days" : "天"}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {current.revealed && (
            <button
              type="button"
              aria-label={en ? "Bookmark" : "收藏"}
              onClick={() => void toggleBookmark(current)}
              className={"p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 " + (current.bookmarked ? "text-amber-500" : "opacity-60")}
            >
              <Bookmark size={14} fill={current.bookmarked ? "currentColor" : "none"} />
            </button>
          )}
          <button
            type="button"
            aria-label={en ? "Add custom question" : "自定义问题"}
            onClick={() => setShowCustom(true)}
            className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 opacity-65 hover:opacity-100"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            aria-label={en ? "History" : "问答历史"}
            onClick={() => setShowHistory(true)}
            className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 opacity-65 hover:opacity-100"
          >
            <History size={14} />
          </button>
        </div>
      </div>

      <p className="text-sm font-medium leading-relaxed">{titleText}</p>
      {error && <p className="text-xs text-rose-500">{error}</p>}

      {solo ? (
        <div className="glass-light rounded-2xl p-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="opacity-75">
            {en ? "Invite your partner to unlock mutual reveals." : "邀请 TA 加入小屋后，双方独立回答即可共同揭晓。"}
          </span>
          <Link href="/settings" className="btn-glass text-xs py-1 px-3">
            {en ? "Invite" : "去邀请"}
          </Link>
        </div>
      ) : current.revealed ? (
        <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
          <div className="glass-light rounded-2xl p-3 space-y-1">
            <div className="flex items-center justify-between opacity-70">
              <span>{en ? "My answer" : "我的回答"}</span>
              {current.myAnswer && (
                <button
                  type="button"
                  onClick={() => void removeMyAnswer(current.id)}
                  aria-label={en ? "Delete answer" : "删除回答"}
                  className="hover:text-rose-500"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
            <p className="whitespace-pre-wrap break-words leading-relaxed">
              {current.myAnswer?.content || (en ? "(deleted)" : "（已删除）")}
            </p>
          </div>
          <div className="glass-light rounded-2xl p-3 space-y-1">
            <div className="opacity-70">{en ? "Partner's answer" : "TA 的回答"}</div>
            <p className="whitespace-pre-wrap break-words leading-relaxed">
              {current.partnerAnswer?.content || (en ? "(deleted)" : "（已删除）")}
            </p>
          </div>
        </div>
      ) : current.myAnswer && !editing ? (
        <div className="glass-light rounded-2xl p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 opacity-75">
            <span>{en ? "Waiting for reveal" : "已回答 · 等待揭晓"}</span>
            <span>
              {current.partnerAnswered
                ? en ? "Partner answered" : "TA 已回答"
                : en ? "Waiting for partner" : "等待 TA 回答"}
            </span>
          </div>
          <p className="whitespace-pre-wrap break-words leading-relaxed text-sm">{current.myAnswer.content}</p>
          <div className="flex gap-2">
            <button type="button" className="btn-glass text-xs py-1" onClick={() => setEditing(true)}>
              {en ? "Edit" : "修改"}
            </button>
            <button type="button" className="btn-glass text-xs py-1 text-rose-500" onClick={() => void removeMyAnswer(current.id)}>
              {en ? "Withdraw" : "撤回"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={e => setDraft(e.target.value)}
            maxLength={2000}
            placeholder={
              en
                ? "Write your honest answer (visible only after both reply)"
                : "写下你的想法（双方都回答后才会同时揭晓）"
            }
            className="input-glass text-sm min-h-[76px] resize-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="opacity-65">
              {current.partnerAnswered
                ? en ? "Your partner already answered!" : "对方已回答，提交后立即揭晓 ✨"
                : current.skipped
                  ? en ? "Skipped today (still answerable)" : "今日已跳过（仍可随时补答）"
                  : en ? "Private until both answer" : "双方回答前彼此不可见"}
            </span>
            <div className="flex gap-2">
              {!current.myAnswer && !current.skipped && (
                <button type="button" disabled={busy} onClick={skip} className="btn-glass text-xs inline-flex items-center gap-1 py-1.5">
                  <SkipForward size={12} /> {en ? "Skip" : "跳过"}
                </button>
              )}
              <button
                type="button"
                disabled={busy || !draft.trim()}
                onClick={submit}
                className="btn-macaron text-xs inline-flex items-center gap-1 py-1.5 disabled:opacity-50"
              >
                <Send size={12} /> {en ? "Submit" : "提交"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ModalPresence>
        {showHistory && (
          <ModalLayer
            className="fixed inset-0 z-50 bg-black/40 p-4 grid place-items-center"
            onClose={() => setShowHistory(false)}
          >
            <div className="glass glass-highlight rounded-3xl p-5 w-full max-w-lg space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{en ? "Q&A History" : "问答历史"}</h3>
                <button type="button" onClick={() => setShowHistory(false)} aria-label="close">
                  <X size={16} />
                </button>
              </div>
              {history.length === 0 ? (
                <p className="text-xs opacity-60 py-4 text-center">{en ? "No past questions yet." : "暂无历史问答"}</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {history.map(q => (
                    <div key={q.id} className="glass-light rounded-2xl p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between opacity-65">
                        <span>{q.date}</span>
                        <span>
                          {q.state === "revealed"
                            ? en ? "Revealed" : "已揭晓"
                            : q.state === "waiting"
                              ? en ? "Only you answered" : "仅你回答"
                              : q.state === "skipped"
                                ? en ? "Skipped" : "已跳过"
                                : en ? "Unanswered" : "未回答"}
                        </span>
                      </div>
                      <p className="font-medium">{en ? q.questionEn : q.questionZh}</p>
                      {q.myAnswer && <p className="opacity-85">· {en ? "Me" : "我"}：{q.myAnswer.content}</p>}
                      {q.revealed && q.partnerAnswer && <p className="opacity-85">· {en ? "Partner" : "TA"}：{q.partnerAnswer.content}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </ModalLayer>
        )}

        {showCustom && (
          <ModalLayer
            className="fixed inset-0 z-50 bg-black/40 p-4 grid place-items-center"
            onClose={() => setShowCustom(false)}
          >
            <div className="glass glass-highlight rounded-3xl p-5 w-full max-w-md space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{en ? "Add custom question" : "添加自定义问题"}</h3>
                <button type="button" onClick={() => setShowCustom(false)} aria-label="close">
                  <X size={16} />
                </button>
              </div>
              <textarea
                value={customZh}
                onChange={e => setCustomZh(e.target.value)}
                maxLength={200}
                placeholder={en ? "Write a question for upcoming days…" : "写下想在未来某天一起回答的问题…"}
                className="input-glass text-sm min-h-[80px] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-glass text-xs" onClick={() => setShowCustom(false)}>
                  {en ? "Cancel" : "取消"}
                </button>
                <button type="button" disabled={busy || !customZh.trim()} className="btn-macaron text-xs" onClick={addCustom}>
                  {en ? "Add" : "加入题库"}
                </button>
              </div>
            </div>
          </ModalLayer>
        )}
      </ModalPresence>
    </GlassCard>
  );
}
