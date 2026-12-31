"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, GripVertical, LayoutGrid, RotateCcw, X } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { request, RequestError } from "@/lib/api-client";
import { DEFAULT_HOME_ORDER, HOME_CARDS, type HomeCardId } from "@/lib/home-layout";
import { TimeCounter } from "@/components/home/time-counter";
import { StatsGrid } from "@/components/home/stats-grid";
import { LoveQuote } from "@/components/home/love-quote";
import { AnniversaryCountdown } from "@/components/home/anniversary-countdown";
import { MeetupCountdown } from "@/components/home/meetup-countdown";
import { WeatherWidget } from "@/components/home/weather-widget";
import { QuickActions } from "@/components/home/quick-actions";
import { RecentMemories } from "@/components/home/recent-memories";
import { OnThisDayCard } from "@/components/home/on-this-day";
import { DailyQuestionCard } from "@/components/home/daily-question";
import { AvatarPair } from "@/components/home/avatar-pair";
import { YearReview } from "@/components/home/year-review";

type LayoutDTO = {
  order: HomeCardId[];
  hidden: HomeCardId[];
  version: number;
  isDefault: boolean;
};

function renderCard(id: HomeCardId): ReactNode {
  switch (id) {
    case "avatarPair": return <AvatarPair />;
    case "timeCounter": return <TimeCounter />;
    case "statsGrid": return <StatsGrid />;
    case "anniversaryCountdown": return <AnniversaryCountdown />;
    case "weatherWidget": return <WeatherWidget />;
    case "meetupCountdown": return <MeetupCountdown />;
    case "loveQuote": return <LoveQuote />;
    case "dailyQuestion": return <DailyQuestionCard />;
    case "onThisDay": return <OnThisDayCard />;
    case "quickActions": return <QuickActions />;
    case "yearReview": return <YearReview />;
    case "recentMemories": return <RecentMemories />;
  }
}

export function HomeBoard() {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [layout, setLayout] = useState<LayoutDTO>({
    order: DEFAULT_HOME_ORDER,
    hidden: [],
    version: 0,
    isDefault: true,
  });
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftOrder, setDraftOrder] = useState<HomeCardId[]>(DEFAULT_HOME_ORDER);
  const [draftHidden, setDraftHidden] = useState<HomeCardId[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [conflictCurrent, setConflictCurrent] = useState<LayoutDTO | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await request<LayoutDTO>("/api/home-layout");
      setLayout(res);
      setDraftOrder(res.order);
      setDraftHidden(res.hidden);
    } catch {
      // 未获取到个性化配置时回退默认布局
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("customize") === "1") {
      setEditing(true);
      params.delete("customize");
      const qs = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
    void load();
  }, [load]);

  const cardLabel = (id: HomeCardId) => {
    const found = HOME_CARDS.find(c => c.id === id);
    return found ? (en ? found.en : found.zh) : id;
  };

  const move = (idx: number, delta: number) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= draftOrder.length) return;
    setDraftOrder(prev => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const toggleHidden = (id: HomeCardId) => {
    setDraftHidden(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const startEdit = () => {
    setDraftOrder(layout.order);
    setDraftHidden(layout.hidden);
    setError("");
    setConflictCurrent(null);
    setEditing(true);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = await request<LayoutDTO>("/api/home-layout", {
        method: "PUT",
        body: JSON.stringify({
          order: draftOrder,
          hidden: draftHidden,
          baseVersion: layout.version,
        }),
      });
      setLayout(saved);
      setConflictCurrent(null);
      setEditing(false);
    } catch (err) {
      if (err instanceof RequestError && err.code === "CONFLICT" && err.details && typeof err.details === "object") {
        const d = err.details as { current?: LayoutDTO };
        if (d.current) setConflictCurrent(d.current);
      }
      setError(err instanceof Error ? err.message : en ? "Save failed" : "保存失败，已保留本地调整");
    } finally {
      setSaving(false);
    }
  };

  const resetDefault = async () => {
    if (!(await askConfirm(en ? "Restore default home layout?" : "恢复默认首页卡片顺序并显示全部卡片吗？"))) return;
    setSaving(true);
    setError("");
    try {
      const saved = await request<LayoutDTO>("/api/home-layout", {
        method: "PUT",
        body: JSON.stringify({ reset: true }),
      });
      setLayout(saved);
      setDraftOrder(saved.order);
      setDraftHidden(saved.hidden);
      setConflictCurrent(null);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Reset failed" : "恢复默认失败");
    } finally {
      setSaving(false);
    }
  };

  const visibleOrder = layout.order.filter(id => !layout.hidden.includes(id));

  // 在未加载完个性化布局前展示轻量毛玻璃骨架屏，避免首屏闪白并防止触发隐藏卡片的天气/情话/AI 请求。
  if (!loaded) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label={en ? "Loading home" : "加载首页"}>
        <div className="h-28 rounded-3xl glass-skeleton" />
        <div className="h-36 rounded-3xl glass-skeleton" />
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="h-28 rounded-3xl glass-skeleton" />
          <div className="h-28 rounded-3xl glass-skeleton" />
        </div>
      </div>
    );
  }

  const blocks: ReactNode[] = [];
  for (let i = 0; i < visibleOrder.length; i++) {
    const id = visibleOrder[i];
    const next = visibleOrder[i + 1];
    if (
      (id === "anniversaryCountdown" && next === "weatherWidget") ||
      (id === "weatherWidget" && next === "anniversaryCountdown")
    ) {
      blocks.push(
        <div key="pair-ann-weather" className="grid sm:grid-cols-2 gap-4">
          {renderCard(id)}
          {renderCard(next)}
        </div>
      );
      i++;
    } else {
      blocks.push(<div key={id}>{renderCard(id)}</div>);
    }
  }

  return (
    <div className="space-y-5">
      {editing && (
        <GlassCard variant="strong" className="p-4 sm:p-5 space-y-3 border border-rose-300/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm">
              <LayoutGrid size={16} className="text-rose-400" />
              {en ? "Customize home layout (personal only)" : "自定义首页（仅影响你的账号）"}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={saving} onClick={() => void resetDefault()} className="btn-glass text-xs inline-flex items-center gap-1">
                <RotateCcw size={12} /> {en ? "Default" : "恢复默认"}
              </button>
              <button type="button" disabled={saving} onClick={() => { setEditing(false); setError(""); }} className="btn-glass text-xs inline-flex items-center gap-1">
                <X size={12} /> {en ? "Cancel" : "取消"}
              </button>
              <button type="button" disabled={saving} onClick={() => void save()} className="btn-macaron text-xs inline-flex items-center gap-1">
                <Check size={12} /> {saving ? (en ? "Saving…" : "保存中…") : en ? "Save" : "保存"}
              </button>
            </div>
          </div>

          {conflictCurrent && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>{en ? "Updated on another device." : "另一台设备已更新布局，请载入最新配置。"}</span>
              <button
                type="button"
                className="btn-glass text-[11px]"
                onClick={() => {
                  setLayout(conflictCurrent);
                  setDraftOrder(conflictCurrent.order);
                  setDraftHidden(conflictCurrent.hidden);
                  setConflictCurrent(null);
                  setError("");
                }}
              >
                {en ? "Load latest" : "载入最新"}
              </button>
            </div>
          )}

          {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}

          <div className="space-y-1.5">
            {draftOrder.map((id, idx) => {
              const isHidden = draftHidden.includes(id);
              return (
                <div
                  key={id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx === null || dragIdx === idx) return;
                    setDraftOrder(prev => {
                      const copy = [...prev];
                      const [item] = copy.splice(dragIdx, 1);
                      copy.splice(idx, 0, item);
                      return copy;
                    });
                    setDragIdx(null);
                  }}
                  className="glass-light rounded-xl px-3 py-2 flex items-center gap-2 text-xs"
                >
                  <GripVertical size={14} className="opacity-40 cursor-grab shrink-0" />
                  <span className={isHidden ? "flex-1 line-through opacity-50" : "flex-1 font-medium"}>
                    {cardLabel(id)}
                  </span>
                  <button
                    type="button"
                    aria-label={en ? "Move up" : "上移"}
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                    className="p-1 rounded-lg hover:bg-white/40 dark:hover:bg-white/10 disabled:opacity-30"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    aria-label={en ? "Move down" : "下移"}
                    disabled={idx === draftOrder.length - 1}
                    onClick={() => move(idx, 1)}
                    className="p-1 rounded-lg hover:bg-white/40 dark:hover:bg-white/10 disabled:opacity-30"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    aria-label={isHidden ? (en ? "Show" : "显示") : en ? "Hide" : "隐藏"}
                    onClick={() => toggleHidden(id)}
                    className="btn-glass text-[11px] py-1 px-2 inline-flex items-center gap-1"
                  >
                    {isHidden ? <Eye size={12} /> : <EyeOff size={12} />}
                    {isHidden ? (en ? "Show" : "显示") : en ? "Hide" : "隐藏"}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] opacity-60">
            {en ? "Hidden cards are unmounted and do not trigger weather, quote, or AI requests." : "隐藏的卡片不会挂载或发起天气、情话、问答等额外请求。"}
          </p>
        </GlassCard>
      )}

      {blocks.length === 0 ? (
        <GlassCard variant="strong" className="p-8 text-center space-y-3">
          <p className="text-sm opacity-75">
            {en ? "All home cards are currently hidden." : "你当前隐藏了全部首页卡片。"}
          </p>
          <div className="flex gap-2 justify-center">
            <button type="button" onClick={startEdit} className="btn-glass text-xs">
              {en ? "Customize home" : "自定义首页"}
            </button>
            <button type="button" onClick={() => void resetDefault()} className="btn-macaron text-xs">
              {en ? "Restore default" : "恢复默认"}
            </button>
          </div>
        </GlassCard>
      ) : (
        blocks
      )}

      {!editing && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={startEdit}
            className="text-[11px] opacity-55 hover:opacity-100 inline-flex items-center gap-1 transition-opacity"
          >
            <LayoutGrid size={12} />
            {en ? "Customize home" : "自定义首页"}
          </button>
        </div>
      )}
    </div>
  );
}
