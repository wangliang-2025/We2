"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { WifiOff, RefreshCw, FileEdit, AlertTriangle } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";

const TEMP_DRAFT_KEY = "we2_offline_temp_draft_v1";

export default function OfflinePage() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [draft, setDraft] = useState("");
  const [savedAt, setSavedAt] = useState("");
  const [online, setOnline] = useState(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    try {
      setDraft(localStorage.getItem(TEMP_DRAFT_KEY) ?? "");
    } catch {}
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const saveDraft = (val: string) => {
    setDraft(val);
    try {
      if (val) localStorage.setItem(TEMP_DRAFT_KEY, val);
      else localStorage.removeItem(TEMP_DRAFT_KEY);
      setSavedAt(new Date().toLocaleTimeString());
    } catch {}
  };

  return (
    <div className="max-w-md w-full space-y-4">
      <GlassCard variant="strong" className="p-6 text-center space-y-3">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-400/15 grid place-items-center text-rose-500">
          <WifiOff size={28} />
        </div>
        <h1 className="text-xl font-bold">
          {en ? "You're currently offline" : "当前处于离线状态"}
        </h1>
        <p className="text-xs opacity-75 leading-relaxed">
          {en
            ? "For your privacy, cached account records are never displayed when offline or before sign-in."
            : "为保护隐私，离线冷启动或未确认登录身份时，本页面不展示任何历史私密记录。"}
        </p>

        <div className="flex flex-wrap gap-2 justify-center pt-1">
          <button
            type="button"
            onClick={() => window.location.assign("/")}
            className="btn-macaron text-xs inline-flex items-center gap-1.5"
          >
            <RefreshCw size={13} />
            {online ? (en ? "Back online · Open Home" : "已恢复网络 · 进入小屋") : en ? "Retry connection" : "重新连接"}
          </button>
          {online && (
            <Link href="/login" className="btn-glass text-xs">
              {en ? "Sign in" : "前往登录"}
            </Link>
          )}
        </div>
      </GlassCard>

      <GlassCard variant="strong" className="p-5 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <FileEdit size={15} className="text-purple-400" />
          {en ? "Temporary offline scratchpad" : "临时离线草稿便签"}
        </div>
        <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-2.5 text-[11px] flex gap-1.5 opacity-85">
          <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
          <span>
            {en
              ? "Stored only in this browser tab's local storage. Clearing browser data will remove it. Sign in and copy to Diary when back online."
              : "未授权持久保存或清理浏览器缓存后可能会丢失。联网登录并确认目标小屋后，请及时复制到正式日记中同步。"}
          </span>
        </div>
        <textarea
          value={draft}
          onChange={e => saveDraft(e.target.value)}
          placeholder={en ? "Jot down a quick note while offline…" : "断网时可以先记下想说的话…"}
          className="input-glass min-h-[120px] text-sm resize-none"
        />
        <div className="flex items-center justify-between text-[11px] opacity-60">
          <span>{savedAt ? (en ? `Saved locally at ${savedAt}` : `暂存时间 ${savedAt}`) : ""}</span>
          {online && draft.trim() && (
            <Link href="/diary" className="text-rose-500 hover:underline">
              {en ? "Open Diary" : "联网去写日记"}
            </Link>
          )}
        </div>
      </GlassCard>
    </div>
  );
}
