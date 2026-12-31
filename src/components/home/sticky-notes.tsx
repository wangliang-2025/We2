"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Pin, Plus, Trash2, Check, X, Pencil } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { cn, formatDate } from "@/lib/utils";

type NoteColor = "pink" | "lemon" | "mint" | "sky" | "lilac";

type StickyNoteDTO = {
  id: string;
  content: string;
  color: NoteColor;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  isMine: boolean;
  createdAt: string;
  updatedAt: string;
};

const COLOR_STYLES: Record<NoteColor, { card: string; dot: string; swatch: string }> = {
  pink: {
    card: "from-rose-100/85 to-pink-100/75 dark:from-rose-950/60 dark:to-pink-950/50 border-rose-200/70 dark:border-rose-400/20",
    dot: "bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.65)]",
    swatch: "bg-rose-300",
  },
  lemon: {
    card: "from-amber-100/85 to-yellow-100/75 dark:from-amber-950/55 dark:to-yellow-950/45 border-amber-200/70 dark:border-amber-400/20",
    dot: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)]",
    swatch: "bg-amber-200",
  },
  mint: {
    card: "from-mint-100/85 to-emerald-100/75 dark:from-emerald-950/55 dark:to-mint-950/50 border-mint-200/70 dark:border-mint-400/20",
    dot: "bg-mint-500 shadow-[0_0_8px_rgba(52,195,134,0.65)]",
    swatch: "bg-mint-300",
  },
  sky: {
    card: "from-sky-100/85 to-blue-100/75 dark:from-sky-950/55 dark:to-blue-950/50 border-sky-200/70 dark:border-sky-400/20",
    dot: "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)]",
    swatch: "bg-sky-300",
  },
  lilac: {
    card: "from-purple-100/85 to-fuchsia-100/75 dark:from-purple-950/55 dark:to-fuchsia-950/45 border-purple-200/70 dark:border-purple-400/20",
    dot: "bg-purple-400 shadow-[0_0_8px_rgba(192,132,252,0.65)]",
    swatch: "bg-purple-300",
  },
};

const COLORS: NoteColor[] = ["pink", "lemon", "mint", "sky", "lilac"];

export function StickyNotesBoard() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [notes, setNotes] = useState<StickyNoteDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [composing, setComposing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [color, setColor] = useState<NoteColor>("pink");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await request<StickyNoteDTO[]>("/api/sticky-notes");
      setNotes(list);
    } catch {
      // 首页不阻断渲染
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const onSync = () => void load();
    window.addEventListener("ld:storage", onSync);
    return () => window.removeEventListener("ld:storage", onSync);
  }, [load]);

  const startNew = () => {
    setEditingId(null);
    setContent("");
    setColor(COLORS[notes.length % COLORS.length]);
    setComposing(true);
  };

  const startEdit = (n: StickyNoteDTO) => {
    setEditingId(n.id);
    setContent(n.content);
    setColor((COLORS.includes(n.color) ? n.color : "pink") as NoteColor);
    setComposing(true);
  };

  const save = async () => {
    const trimmed = content.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      if (editingId) {
        await request(`/api/sticky-notes/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify({ content: trimmed, color }),
        });
      } else {
        await request("/api/sticky-notes", {
          method: "POST",
          body: JSON.stringify({ content: trimmed, color }),
        });
      }
      setComposing(false);
      setEditingId(null);
      setContent("");
      await load();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed to save note" : "保存便利贴失败");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!(await askConfirm(en ? "Remove this fridge note?" : "撕掉这张冰箱贴便利贴吗？"))) return;
    try {
      await request(`/api/sticky-notes/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Remove failed" : "移除失败");
    }
  };

  if (!loaded) return null;

  if (notes.length === 0 && !composing) {
    return (
      <div className="flex justify-center">
        <button
          type="button"
          onClick={startNew}
          className="glass glass-highlight rounded-full px-4 py-2 text-xs font-medium inline-flex items-center gap-2 opacity-80 hover:opacity-100 hover:shadow-glow transition-all"
        >
          <Pin size={13} className="text-rose-400" />
          {en ? "Pin a fridge note for your love" : "贴一张今日冰箱贴给 TA"}
          <Plus size={13} className="opacity-65" />
        </button>
      </div>
    );
  }

  return (
    <GlassCard variant="strong" className="p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium opacity-85">
          <Pin size={15} className="text-rose-400" />
          <span>{en ? "Fridge Notes" : "情侣冰箱贴"}</span>
          <span className="text-[11px] opacity-55 tabular-nums">{notes.length}/6</span>
        </div>
        {!composing && notes.length < 6 && (
          <button
            type="button"
            onClick={startNew}
            className="btn-glass text-xs py-1 px-3 inline-flex items-center gap-1"
          >
            <Plus size={12} /> {en ? "Pin note" : "贴一张"}
          </button>
        )}
      </div>

      <AnimatePresence>
        {composing && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className={cn("rounded-2xl p-3.5 border bg-gradient-to-br space-y-2.5", COLOR_STYLES[color].card)}>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                maxLength={160}
                rows={2}
                placeholder={en ? "e.g. Movie night at 8pm 🍿 / Take an umbrella tomorrow!" : "比如：今晚 8 点一起看电影 🍿 / 明天降温记得穿外套！"}
                className="w-full bg-transparent outline-none text-sm leading-relaxed resize-none placeholder:opacity-50"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={c}
                      onClick={() => setColor(c)}
                      className={cn(
                        "w-5 h-5 rounded-full border-2 transition-transform",
                        COLOR_STYLES[c].swatch,
                        color === c ? "border-white scale-110 ring-2 ring-rose-400" : "border-white/50 opacity-75 hover:opacity-100"
                      )}
                    />
                  ))}
                  <span className="text-[10px] opacity-55 ml-1 tabular-nums">{content.length}/160</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => { setComposing(false); setEditingId(null); }}
                    className="btn-glass text-xs py-1 px-3 inline-flex items-center gap-1"
                  >
                    <X size={12} /> {en ? "Cancel" : "取消"}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !content.trim()}
                    onClick={() => void save()}
                    className="btn-macaron text-xs py-1 px-3.5 inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <Check size={12} /> {en ? "Pin" : "贴上"}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {notes.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {notes.map((n, idx) => {
            const style = COLOR_STYLES[(COLORS.includes(n.color) ? n.color : "pink") as NoteColor];
            const tilt = idx % 2 === 0 ? "sm:-rotate-[0.8deg]" : "sm:rotate-[0.8deg]";
            return (
              <motion.div
                key={n.id}
                layout
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                className={cn(
                  "relative rounded-2xl p-3.5 pt-5 border bg-gradient-to-br shadow-sm hover:rotate-0 hover:shadow-md transition-all group",
                  style.card,
                  tilt
                )}
              >
                <span className={cn("w-2.5 h-2.5 rounded-full absolute top-2.5 left-1/2 -translate-x-1/2", style.dot)} />
                <div className="absolute top-2 right-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => startEdit(n)}
                    aria-label={en ? "Edit note" : "编辑便利贴"}
                    className="p-1 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(n.id)}
                    aria-label={en ? "Remove note" : "撕掉便利贴"}
                    className="p-1 rounded-full hover:bg-white/40 dark:hover:bg-white/10 hover:text-rose-500"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words font-medium opacity-90 min-h-[2.25rem]">
                  {n.content}
                </p>
                <div className="mt-2.5 flex items-center justify-between text-[10px] opacity-60">
                  <span className="inline-flex items-center gap-1 truncate">
                    <span>{n.authorAvatar}</span>
                    <span className="truncate">{n.authorName}</span>
                  </span>
                  <span className="tabular-nums shrink-0">{formatDate(n.updatedAt, true).slice(5)}</span>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </GlassCard>
  );
}
