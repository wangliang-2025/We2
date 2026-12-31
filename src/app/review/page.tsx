"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Plus,
  Save,
  Share2,
  Sparkles,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type PhotoRef = {
  id: string;
  url: string;
  thumbnail: string;
  caption: string | null;
  date: string;
  location?: string | null;
  album?: string | null;
};

type ReviewDTO = {
  scope: "personal" | "share";
  period: {
    type: "month" | "year";
    periodKey: string;
    startDate: string;
    endDate: string;
    clippedEndDate: string;
    isPartial: boolean;
    isFuture: boolean;
    homeTimezone: string;
  };
  stats: {
    togetherDays: number;
    photos: number;
    diaries: number;
    messages: number;
    messageBreakdown: { text: number; image: number; interaction: number };
    places: number;
    wishes: number;
    questions: number;
  };
  summary: { source: "local" | "ai"; text: string };
  album: {
    coverPhotoId: string | null;
    photoIds: string[];
    photos: PhotoRef[];
    candidates: PhotoRef[];
    skippedMissing: number;
  };
  sources: {
    photos: PhotoRef[];
    diaries: Array<{ id: string; title: string; preview: string; privacy: string; locked: boolean; date: string }>;
    places: Array<{ id: string; name: string; visitDate: string | null; emoji: string | null }>;
    wishes: Array<{ id: string; text: string; category: string; doneDate: string | null }>;
    questions: Array<{ id: string; date: string; revealedOn: string | null; questionZh: string; questionEn: string }>;
  };
};

type SourceTab = "photos" | "diaries" | "places" | "wishes" | "questions" | null;

function shiftPeriod(type: "month" | "year", key: string, delta: number) {
  if (type === "year") return String(Math.max(1970, Number(key) + delta));
  const [y, m] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function escapeHtml(raw: string) {
  return raw.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}

function buildShareHtml(report: ReviewDTO, summaryText: string) {
  const s = report.stats;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(report.period.periodKey)} 回忆卡片</title>
<style>
body{margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:linear-gradient(135deg,#ffd6e8,#ffe8d6,#e2d6ff);min-height:100vh;color:#2e2038;display:flex;justify-content:center}
.card{max-width:560px;width:100%;background:rgba(255,255,255,.82);backdrop-filter:blur(18px);border-radius:28px;padding:28px;box-shadow:0 20px 50px rgba(180,120,160,.2)}
h1{margin:0 0 6px;font-size:24px}.sub{font-size:12px;opacity:.65;margin-bottom:20px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}
.tile{background:rgba(255,255,255,.7);border-radius:16px;padding:12px;text-align:center}
.num{font-size:22px;font-weight:700;color:#e11d48}.lbl{font-size:11px;opacity:.7;margin-top:2px}
.sum{background:rgba(255,255,255,.65);border-radius:16px;padding:14px;line-height:1.7;font-size:14px}
.list{margin-top:16px;font-size:13px;line-height:1.7}.tag{display:inline-block;background:#fce7f3;color:#9d174d;padding:2px 10px;border-radius:999px;margin:2px 4px 2px 0;font-size:12px}
footer{margin-top:20px;font-size:11px;opacity:.5;text-align:center}
</style></head><body><div class="card">
<h1>${escapeHtml(report.period.periodKey)} · 回忆卡片</h1>
<div class="sub">${escapeHtml(report.period.startDate)} — ${escapeHtml(report.period.isPartial ? report.period.clippedEndDate : report.period.endDate)}</div>
<div class="sum">${escapeHtml(summaryText)}</div>
<div class="grid">
<div class="tile"><div class="num">${s.togetherDays}</div><div class="lbl">相伴天数</div></div>
<div class="tile"><div class="num">${s.photos}</div><div class="lbl">照片</div></div>
<div class="tile"><div class="num">${s.diaries}</div><div class="lbl">公开日记</div></div>
<div class="tile"><div class="num">${s.messages}</div><div class="lbl">消息</div></div>
<div class="tile"><div class="num">${s.places}</div><div class="lbl">到访地点</div></div>
<div class="tile"><div class="num">${s.wishes}</div><div class="lbl">完成心愿</div></div>
</div>
${report.sources.places.length ? `<div class="list"><strong>到访足迹：</strong>${report.sources.places.map(p => `<span class="tag">${escapeHtml(p.name)}</span>`).join("")}</div>` : ""}
${report.sources.wishes.length ? `<div class="list"><strong>完成心愿：</strong>${report.sources.wishes.map(w => `<span class="tag">${escapeHtml(w.text)}</span>`).join("")}</div>` : ""}
<footer>已移除私密日记、未揭晓问答、聊天原文、精确位置与内部链接</footer>
</div></body></html>`;
}

export default function ReviewPage() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const now = new Date();
  const [type, setType] = useState<"month" | "year">("year");
  const [periodKey, setPeriodKey] = useState(String(now.getFullYear()));
  const [report, setReport] = useState<ReviewDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<SourceTab>(null);

  const [albumIds, setAlbumIds] = useState<string[]>([]);
  const [coverId, setCoverId] = useState<string | null>(null);
  const [savingAlbum, setSavingAlbum] = useState(false);
  const [albumNote, setAlbumNote] = useState("");

  const [summaryText, setSummaryText] = useState("");
  const [summarySource, setSummarySource] = useState<"local" | "ai">("local");
  const [aiBusy, setAiBusy] = useState(false);
  const [sharePreview, setSharePreview] = useState<ReviewDTO | null>(null);
  const [showPicker, setShowPicker] = useState(false);

  const load = useCallback(async (t: "month" | "year", key: string) => {
    setLoading(true);
    setError("");
    setAlbumNote("");
    try {
      const res = await request<ReviewDTO>(`/api/review?type=${t}&period=${encodeURIComponent(key)}&scope=personal`);
      setReport(res);
      setAlbumIds(res.album.photoIds);
      setCoverId(res.album.coverPhotoId);
      setSummaryText(res.summary.text);
      setSummarySource(res.summary.source);
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Failed to load review" : "回忆加载失败");
    } finally {
      setLoading(false);
    }
  }, [en]);

  useEffect(() => {
    void load(type, periodKey);
  }, [type, periodKey, load]);

  const switchType = (next: "month" | "year") => {
    setType(next);
    setActiveTab(null);
    setPeriodKey(
      next === "year"
        ? String(new Date().getFullYear())
        : `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`
    );
  };

  const photoMap = new Map((report?.album.candidates ?? []).map(p => [p.id, p]));
  const albumPhotos = albumIds.map(id => photoMap.get(id)).filter((p): p is PhotoRef => Boolean(p));

  const moveAlbumPhoto = (idx: number, delta: number) => {
    const next = idx + delta;
    if (next < 0 || next >= albumIds.length) return;
    setAlbumIds(prev => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  };

  const saveAlbum = async () => {
    if (!report || savingAlbum) return;
    setSavingAlbum(true);
    setAlbumNote("");
    try {
      await request("/api/review/album", {
        method: "PUT",
        body: JSON.stringify({
          periodKey: report.period.periodKey,
          coverPhotoId: coverId,
          photoIds: albumIds,
        }),
      });
      setAlbumNote(en ? "Album selection saved (source IDs only)." : "回忆相册已保存（仅保存来源 ID，查看前自动复核权限）。");
    } catch (err) {
      setAlbumNote(err instanceof Error ? err.message : en ? "Save failed" : "保存失败");
    } finally {
      setSavingAlbum(false);
    }
  };

  const regenerateAlbum = () => {
    const cands = report?.album.candidates ?? [];
    const nextIds =
      cands.length <= 12
        ? cands.map(p => p.id)
        : Array.from({ length: 12 }, (_, i) => cands[Math.round(i * ((cands.length - 1) / 11))].id);
    setAlbumIds(nextIds);
    setCoverId(nextIds[0] ?? null);
  };

  const generateAiSummary = async () => {
    if (!report || aiBusy) return;
    const ok = await askConfirm({
      message: en
        ? "Send ONLY anonymized counts and public place/wish names to your configured AI service? No chat texts, private diaries, or coordinates will be sent."
        : "仅发送本周期的脱敏统计数字与公开地名/心愿名给已配置的 AI 服务（不包含聊天原文、私密日记、未揭晓问答或精确坐标）。确认继续吗？",
      tone: "default",
    });
    if (!ok) return;
    setAiBusy(true);
    try {
      const res = await request<{ source: "local" | "ai"; content: string; reason?: string }>("/api/review/summary", {
        method: "POST",
        body: JSON.stringify({ type, period: periodKey, confirmed: true }),
      });
      setSummaryText(res.content);
      setSummarySource(res.source);
      if (res.source === "local" && res.reason) toast("info", res.reason);
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "生成失败，保留本地摘要");
    } finally {
      setAiBusy(false);
    }
  };

  const openSharePreview = async () => {
    try {
      const res = await request<ReviewDTO>(
        `/api/review?type=${type}&period=${encodeURIComponent(periodKey)}&scope=share`
      );
      setSharePreview(res);
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed to build preview" : "生成分享预览失败");
    }
  };

  const downloadShareCard = () => {
    if (!sharePreview) return;
    const html = buildShareHtml(sharePreview, summaryText);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `we2-review-${sharePreview.period.periodKey}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={en ? "Monthly & Yearly Review" : "月度与年度回忆"}
        subtitle={en ? "Verified from your real records" : "基于真实可见记录按周期统计"}
        icon={<BarChart3 className="text-purple-500" size={24} />}
        actions={
          <Link href="/" className="btn-glass text-xs inline-flex items-center gap-1">
            <ArrowLeft size={13} /> {en ? "Home" : "返回首页"}
          </Link>
        }
      />

      <GlassCard variant="strong" className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 p-1 rounded-2xl glass-light text-xs">
          <button
            type="button"
            onClick={() => switchType("month")}
            className={cn("px-3 py-1.5 rounded-xl", type === "month" ? "bg-rose-400 text-white" : "opacity-75")}
          >
            {en ? "Monthly" : "月度"}
          </button>
          <button
            type="button"
            onClick={() => switchType("year")}
            className={cn("px-3 py-1.5 rounded-xl", type === "year" ? "bg-rose-400 text-white" : "opacity-75")}
          >
            {en ? "Yearly" : "年度"}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={en ? "Previous period" : "上一期"}
            onClick={() => setPeriodKey(k => shiftPeriod(type, k, -1))}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="font-bold tabular-nums text-base min-w-[76px] text-center">{periodKey}</span>
          <button
            type="button"
            aria-label={en ? "Next period" : "下一期"}
            onClick={() => setPeriodKey(k => shiftPeriod(type, k, 1))}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <button type="button" onClick={() => void openSharePreview()} className="btn-glass text-xs inline-flex items-center gap-1.5">
          <Share2 size={13} /> {en ? "Share preview" : "分享前预览"}
        </button>
      </GlassCard>

      {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
      {loading && !report && <p className="text-sm opacity-60">{en ? "Loading…" : "正在汇总回忆…"}</p>}

      {report && (
        <div className={cn("space-y-5 transition-opacity duration-200", loading && "opacity-60")}>
          <GlassCard variant="strong" className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-70">
              <span>
                {report.period.startDate} ~ {report.period.isPartial ? report.period.clippedEndDate : report.period.endDate}
                {report.period.isPartial && (en ? " (in progress)" : "（周期进行中）")}
              </span>
              <span className="px-2 py-0.5 rounded-full glass-light">
                {summarySource === "ai" ? (en ? "AI summary" : "AI 总结") : en ? "Local template" : "本地摘要"}
              </span>
            </div>
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{summaryText}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void generateAiSummary()}
                className="btn-glass text-xs inline-flex items-center gap-1"
              >
                <Sparkles size={13} />
                {aiBusy ? (en ? "Generating…" : "生成中…") : en ? "Optional AI summary" : "可选 AI 总结"}
              </button>
              {summarySource === "ai" && (
                <button
                  type="button"
                  onClick={() => { setSummaryText(report.summary.text); setSummarySource("local"); }}
                  className="btn-glass text-xs"
                >
                  {en ? "Revert local" : "恢复本地摘要"}
                </button>
              )}
            </div>
          </GlassCard>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {(
              [
                ["togetherDays", "💕", report.stats.togetherDays, en ? "Days" : "相伴天数", null],
                ["photos", "📷", report.stats.photos, en ? "Photos" : "照片", "photos"],
                ["diaries", "📖", report.stats.diaries, en ? "Diaries" : "日记", "diaries"],
                ["messages", "💬", report.stats.messages, en ? "Messages" : "消息", null],
                ["places", "📍", report.stats.places, en ? "Visited" : "到访地点", "places"],
                ["wishes", "✅", report.stats.wishes, en ? "Wishes" : "完成心愿", "wishes"],
                ["questions", "💌", report.stats.questions, en ? "Q&A" : "共同问答", "questions"],
              ] as Array<[string, string, number, string, SourceTab]>
            ).map(([k, emoji, val, label, tab]) => (
              <button
                key={k}
                type="button"
                disabled={!tab}
                onClick={() => tab && setActiveTab(prev => (prev === tab ? null : tab))}
                className={cn(
                  "glass-strong rounded-2xl p-3 text-center transition-all",
                  tab && "hover:scale-[1.03] cursor-pointer",
                  activeTab === tab && "ring-2 ring-rose-400"
                )}
              >
                <div className="text-lg">{emoji}</div>
                <div className="text-xl font-bold tabular-nums text-gradient-warm">{val}</div>
                <div className="text-[10px] opacity-65">{label}</div>
                {k === "messages" && (
                  <div className="text-[9px] opacity-50 mt-0.5 tabular-nums">
                    {report.stats.messageBreakdown.text}/{report.stats.messageBreakdown.image}/{report.stats.messageBreakdown.interaction}
                  </div>
                )}
              </button>
            ))}
          </div>

          {activeTab && (
            <GlassCard variant="strong" className="p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  {activeTab === "photos" ? (en ? "Photos" : "照片来源")
                    : activeTab === "diaries" ? (en ? "Diaries" : "日记来源")
                    : activeTab === "places" ? (en ? "Visited places" : "到访地点")
                    : activeTab === "wishes" ? (en ? "Completed wishes" : "完成心愿")
                    : en ? "Revealed Q&A" : "共同揭晓问答"}
                </span>
                <button type="button" onClick={() => setActiveTab(null)} className="p-1 opacity-60 hover:opacity-100"><X size={14} /></button>
              </div>
              {activeTab === "photos" && (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {report.sources.photos.map(p => (
                    <Link key={p.id} href={`/album?entry=${p.id}`} className="aspect-square rounded-xl overflow-hidden block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.thumbnail} alt={p.caption ?? ""} loading="lazy" className="w-full h-full object-cover" />
                    </Link>
                  ))}
                  {report.sources.photos.length === 0 && <p className="opacity-60 col-span-full">{en ? "No photos." : "本周期暂无照片。"}</p>}
                </div>
              )}
              {activeTab === "diaries" && report.sources.diaries.map(d => (
                <Link key={d.id} href={`/diary?entry=${d.id}`} className="glass-light rounded-xl p-2.5 flex justify-between gap-2 hover:bg-white/50">
                  <span className="truncate font-medium">{d.locked ? (en ? "Locked capsule" : "未解锁胶囊") : d.title || d.preview || (en ? "Diary" : "日记")}</span>
                  <span className="opacity-55 shrink-0 tabular-nums">{d.date}</span>
                </Link>
              ))}
              {activeTab === "places" && report.sources.places.map(p => (
                <div key={p.id} className="glass-light rounded-xl p-2.5 flex justify-between gap-2">
                  <span>{p.emoji || "📍"} {p.name}</span>
                  <span className="opacity-55 tabular-nums">{p.visitDate}</span>
                </div>
              ))}
              {activeTab === "wishes" && report.sources.wishes.map(w => (
                <div key={w.id} className="glass-light rounded-xl p-2.5 flex justify-between gap-2">
                  <span>✅ {w.text}</span>
                  <span className="opacity-55 tabular-nums">{w.doneDate}</span>
                </div>
              ))}
              {activeTab === "questions" && report.sources.questions.map(q => (
                <div key={q.id} className="glass-light rounded-xl p-2.5 flex justify-between gap-2">
                  <span>{en ? q.questionEn : q.questionZh}</span>
                  <span className="opacity-55 shrink-0 tabular-nums">{q.revealedOn}</span>
                </div>
              ))}
            </GlassCard>
          )}

          <GlassCard variant="strong" className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm">{en ? "Memory album" : "回忆相册"}</h2>
                {report.album.skippedMissing > 0 && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-300">
                    {en
                      ? `Skipped ${report.album.skippedMissing} missing image file(s).`
                      : `已自动跳过 ${report.album.skippedMissing} 张缺失的媒体文件。`}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {report.album.candidates.length > 0 && (
                  <button type="button" onClick={() => setShowPicker(v => !v)} className="btn-glass text-xs inline-flex items-center gap-1">
                    <Plus size={12} /> {showPicker ? (en ? "Hide picker" : "收起挑选") : en ? "Pick photos" : "挑选照片"}
                  </button>
                )}
                <button type="button" onClick={regenerateAlbum} className="btn-glass text-xs">
                  {en ? "Regenerate" : "重新生成"}
                </button>
                <button type="button" disabled={savingAlbum} onClick={() => void saveAlbum()} className="btn-macaron text-xs inline-flex items-center gap-1">
                  <Save size={12} /> {savingAlbum ? (en ? "Saving…" : "保存中…") : en ? "Save album" : "保存选择"}
                </button>
              </div>
            </div>

            {showPicker && report.album.candidates.length > 0 && (
              <div className="glass-light rounded-2xl p-3 space-y-2">
                <p className="text-[11px] opacity-70">
                  {en ? "Tap to add/remove photos (up to 30)." : "点击切换加入或移出回忆相册（最多 30 张）："}
                </p>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-56 overflow-y-auto">
                  {report.album.candidates.map(c => {
                    const selected = albumIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setAlbumIds(prev => {
                            if (prev.includes(c.id)) {
                              if (coverId === c.id) setCoverId(null);
                              return prev.filter(id => id !== c.id);
                            }
                            if (prev.length >= 30) {
                              toast("info", en ? "Maximum 30 photos." : "最多选择 30 张照片");
                              return prev;
                            }
                            return [...prev, c.id];
                          });
                        }}
                        className={cn(
                          "relative aspect-square rounded-xl overflow-hidden transition-all",
                          selected ? "ring-2 ring-rose-400 scale-[0.97]" : "opacity-75 hover:opacity-100"
                        )}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={c.thumbnail} alt={c.caption ?? ""} loading="lazy" className="w-full h-full object-cover" />
                        {selected && (
                          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white grid place-items-center">
                            <Check size={10} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {albumPhotos.length === 0 ? (
              <p className="text-xs opacity-60 py-4 text-center">
                {en ? "No available photos in this period." : "当前周期暂无可用的回忆照片。"}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {albumPhotos.map((p, idx) => (
                  <div key={p.id} className="glass-light rounded-2xl p-2 space-y-1.5">
                    <div className="relative aspect-square rounded-xl overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.thumbnail} alt={p.caption ?? ""} loading="lazy" className="w-full h-full object-cover" />
                      {coverId === p.id && (
                        <span className="absolute top-1.5 left-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500 text-white">
                          {en ? "Cover" : "封面"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        aria-label={en ? "Set cover" : "设为封面"}
                        onClick={() => setCoverId(p.id)}
                        className={cn("p-1 rounded hover:bg-white/40 dark:hover:bg-white/10", coverId === p.id && "text-amber-500")}
                      >
                        <Star size={12} fill={coverId === p.id ? "currentColor" : "none"} />
                      </button>
                      <div className="flex gap-0.5">
                        <button type="button" disabled={idx === 0} onClick={() => moveAlbumPhoto(idx, -1)} className="p-1 rounded hover:bg-white/40 dark:hover:bg-white/10 disabled:opacity-30">
                          <ArrowLeft size={11} />
                        </button>
                        <button type="button" disabled={idx === albumPhotos.length - 1} onClick={() => moveAlbumPhoto(idx, 1)} className="p-1 rounded hover:bg-white/40 dark:hover:bg-white/10 disabled:opacity-30">
                          <ArrowRight size={11} />
                        </button>
                      </div>
                      <button
                        type="button"
                        aria-label={en ? "Remove" : "移除"}
                        onClick={() => {
                          setAlbumIds(prev => prev.filter(id => id !== p.id));
                          if (coverId === p.id) setCoverId(null);
                        }}
                        className="p-1 rounded hover:text-rose-500"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {albumNote && <p className="text-[11px] opacity-75">{albumNote}</p>}
          </GlassCard>
        </div>
      )}

      <ModalPresence>
        {sharePreview && (
          <ModalLayer
            onClose={() => setSharePreview(null)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
          >
            <div className="glass-strong glass-highlight rounded-3xl p-5 max-w-md w-full space-y-3" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base inline-flex items-center gap-1.5">
                  <Eye size={16} className="text-rose-400" />
                  {en ? "Sanitized share preview" : "脱敏分享前预览"}
                </h3>
                <button type="button" onClick={() => setSharePreview(null)} className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10"><X size={18} /></button>
              </div>
              <p className="text-[11px] opacity-70 leading-relaxed">
                {en
                  ? "Private diaries, unrevealed answers, chat messages, exact coordinates, tokens, and internal links have been stripped. Download only when you are happy with this preview."
                  : "已自动移除私密日记、未揭晓问答、聊天原文、精确位置坐标、身份令牌与内部链接。仅生成本地文件，不会自动对外发布。"}
              </p>
              <div className="glass-light rounded-2xl p-3.5 space-y-2 text-xs">
                <div className="font-bold text-sm">{sharePreview.period.periodKey}</div>
                <p className="leading-relaxed">{summaryText}</p>
                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div><div className="font-bold text-base">{sharePreview.stats.togetherDays}</div><div className="opacity-60">{en ? "Days" : "相伴"}</div></div>
                  <div><div className="font-bold text-base">{sharePreview.stats.photos}</div><div className="opacity-60">{en ? "Photos" : "照片"}</div></div>
                  <div><div className="font-bold text-base">{sharePreview.stats.diaries}</div><div className="opacity-60">{en ? "Public diaries" : "公开日记"}</div></div>
                </div>
              </div>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setSharePreview(null)} className="btn-glass text-xs">
                  {en ? "Close" : "关闭"}
                </button>
                <button type="button" onClick={downloadShareCard} className="btn-macaron text-xs inline-flex items-center gap-1.5">
                  <Download size={13} /> {en ? "Download HTML card" : "保存分享卡片"}
                </button>
              </div>
            </div>
          </ModalLayer>
        )}
      </ModalPresence>
    </div>
  );
}
