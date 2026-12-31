"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast, useUndoToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { store, type Wish } from "@/lib/storage";
import { ListChecks, Plus, Pencil, Check, Trash2, X, Plane, UtensilsCrossed, Sparkles, Home as HomeIcon, Target, Image as ImageIcon } from "lucide-react";
import { motion } from "framer-motion";
import { cn, formatDate } from "@/lib/utils";
import { fireCelebration } from "@/components/celebration";
import { api } from "@/lib/api-client";
import { useRef } from "react";

const categories = [
  { id: "travel", icon: Plane, color: "from-sky-300 to-cyan-400" },
  { id: "food", icon: UtensilsCrossed, color: "from-amber-300 to-orange-400" },
  { id: "experience", icon: Sparkles, color: "from-purple-300 to-pink-400" },
  { id: "life", icon: HomeIcon, color: "from-mint-300 to-emerald-400" },
  { id: "longterm", icon: Target, color: "from-rose-300 to-pink-500" },
] as const;

type CatId = (typeof categories)[number]["id"];

export default function WishlistPage() {
  const entry = useSearchParams().get("entry");
  const router = useRouter();
  const { t } = useI18n();
  const undoToast = useUndoToast();
  const askConfirm = useConfirm();
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [draft, setDraft] = useState<Wish | null | undefined>();
  const [filter, setFilter] = useState<"all" | CatId>("all");

  useEffect(() => {
    const refresh = () => setWishes(store.wishes.list());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  const filtered = entry ? wishes.filter(w => w.id === entry) : filter === "all" ? wishes : wishes.filter((w) => w.category === filter);
  const completed = wishes.filter((w) => w.done).length;
  const progress = wishes.length === 0 ? 0 : Math.round((completed / wishes.length) * 100);

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={t("wishlist.title")}
        subtitle={t("wishlist.subtitle")}
        icon={<ListChecks className="text-amber-500" size={24} />}
        actions={
          <button onClick={() => { if (entry) router.replace("/wishlist"); setDraft(null); }} className="btn-macaron text-sm flex items-center gap-1.5">
            <Plus size={16} /> {t("wishlist.add")}
          </button>
        }
      />

      <GlassCard variant="strong" className="p-5">
        <div className="flex items-center justify-between mb-2 text-sm">
          <span className="font-medium opacity-80">{t("wishlist.progress")}</span>
          <span className="font-bold text-gradient-warm tabular-nums">
            {completed} / {wishes.length} · {progress}%
          </span>
        </div>
        <div className="h-3 rounded-full bg-white/40 dark:bg-white/10 overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="h-full bg-gradient-to-r from-rose-400 via-pink-400 to-purple-400 rounded-full shadow-glow"
          />
        </div>
      </GlassCard>

      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
        <FilterChip active={!entry && filter === "all"} onClick={() => { if (entry) router.replace("/wishlist"); setFilter("all"); }}>
          {entry ? "← " : ""}{t("common.all")}
        </FilterChip>
        {categories.map((c) => {
          const Icon = c.icon;
          return (
            <FilterChip
              key={c.id}
              active={!entry && filter === c.id}
              onClick={() => { if (entry) router.replace("/wishlist"); setFilter(c.id); }}
              gradient={c.color}
            >
              <Icon size={12} />
              {t(`wishlist.cat.${c.id}`)}
            </FilterChip>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <GlassCard className="p-12 text-center">
          <ListChecks className="mx-auto opacity-40 mb-3" size={48} />
          <p className="text-sm opacity-70">{t("wishlist.empty")}</p>
        </GlassCard>
      ) : (
        <div className="space-y-2">
          {filtered.map((w, i) => {
            const cat = categories.find((c) => c.id === w.category) || categories[2];
            const Icon = cat.icon;
            return (
              <motion.div
                key={w.id}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: Math.min(i, 8) * 0.03 }}
              >
                <GlassCard
                  className={cn(
                    "p-4 flex items-center gap-3 group",
                    w.done && "opacity-60"
                  )}
                >
                  <motion.button
                    aria-label={t(w.done ? "common.undoComplete" : "common.complete")} aria-pressed={w.done}
                    onClick={async () => {
                      const nextDone = !w.done;
                      if (await store.wishes.update(w.id, { done: nextDone }) && nextDone) {
                        fireCelebration("confetti");
                      }
                    }}
                    whileTap={{ scale: 0.85 }}
                    className={cn(
                      "flex-shrink-0 w-10 h-10 rounded-2xl grid place-items-center transition-all bg-gradient-to-br shadow-md relative",
                      w.done
                        ? "from-emerald-400 to-mint-400 text-white"
                        : `${cat.color} text-white opacity-50 hover:opacity-100`
                    )}
                  >
                    {w.done ? <Check size={18} strokeWidth={3} /> : <Icon size={16} />}
                  </motion.button>
                  <div className="flex-1 min-w-0">
                    <p className={cn("font-medium text-sm break-words", w.done && "line-through")}>
                      {w.text}
                    </p>
                    {w.description && (
                      <p className="text-[11px] opacity-60 mt-0.5 line-clamp-2">{w.description}</p>
                    )}
                    {w.photo && (
                      // eslint-disable-next-line @next/next/no-img-element -- 私有图片需要浏览器会话
                      <img src={w.photo} alt="" className="w-12 h-12 rounded-xl object-cover mt-1.5" />
                    )}
                    {w.dueDate && (
                      <p className="text-[10px] text-rose-500/80 dark:text-rose-300/80 mt-0.5 tabular-nums">
                        {t("wishlist.done") === "Done" ? "Due" : "目标日期"} · {w.dueDate}
                      </p>
                    )}
                    {w.doneAt && (
                      <p className="text-[10px] opacity-60 mt-0.5">
                        {t("wishlist.done")} · {formatDate(w.doneAt)}
                      </p>
                    )}
                  </div>
                  <button aria-label={t("common.edit")} className="opacity-50 hover:opacity-100 p-1" onClick={() => setDraft(w)}>
                    <Pencil size={14} />
                  </button>
                  <button aria-label={t("common.delete")}
                    onClick={async () => {
                      if (await askConfirm(t("common.deleteConfirm"))) {
                        const ok = await store.wishes.remove(w.id);
                        if (ok) {
                          undoToast(w.id);
                          if (entry) router.replace("/wishlist");
                        }
                      }
                    }}
                    className="opacity-50 group-hover:opacity-100 hover:text-rose-500 transition-all p-1"
                  >
                    <Trash2 size={14} />
                  </button>
                </GlassCard>
              </motion.div>
            );
          })}
        </div>
      )}

      <ModalPresence>
        {draft !== undefined && <NewWishModal initial={draft} categoryFilter={filter} onSaved={category => {
          if (filter !== "all") setFilter(category);
        }} onClose={() => setDraft(undefined)} />}
      </ModalPresence>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
  gradient,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  gradient?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-medium transition-all",
        active
          ? gradient
            ? `bg-gradient-to-r ${gradient} text-white shadow-md`
            : "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-md"
          : "glass-light glass-highlight hover:bg-white/60"
      )}
    >
      {children}
    </button>
  );
}

function NewWishModal({ initial, categoryFilter, onSaved, onClose }: {
  initial: Wish | null;
  categoryFilter: CatId | "all";
  onSaved: (category: CatId) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const [text, setText] = useState(initial?.text ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [category, setCategory] = useState<CatId>(initial?.category ?? (categoryFilter === "all" ? "travel" : categoryFilter));
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");
  const [uploading, setUploading] = useState(false);
  const [photoUrl, setPhotoUrl] = useState(initial?.photo ?? "");
  const imgRef = useRef<HTMLInputElement>(null);

  const uploadWishPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const result = await api.uploadImage(file);
      setPhotoUrl(result.url);
    } catch { toast("error", locale === "en" ? "Image upload failed, please retry." : "图片上传失败，请重试"); }
    finally { setUploading(false); }
    if (imgRef.current) imgRef.current.value = "";
  };

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving || uploading) return;
    if (!text.trim()) return;
    setSaving(true);
    const data = { text: text.trim(), description: description.trim(), category, photo: photoUrl, dueDate: dueDate || null };
    const ok = await (initial ? store.wishes.update(initial.id, data) : store.wishes.add(data));
    setSaving(false);
    if (ok) { onSaved(category); onClose(); }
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
          <h2 className="font-bold text-lg">{initial ? t("common.edit") : t("wishlist.add")}</h2>
          <button disabled={saving} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <div className="space-y-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("wishlist.new")}
            className="input-glass"
            data-initial-focus=""
          />
          <div className="grid grid-cols-5 gap-2">
            {categories.map((c) => {
              const Icon = c.icon;
              return (
                <button
                  key={c.id}
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    "flex flex-col items-center gap-1 p-2 rounded-2xl transition-all",
                    category === c.id
                      ? `bg-gradient-to-br ${c.color} text-white shadow-md scale-105`
                      : "bg-white/40 dark:bg-white/10 hover:bg-white/60"
                  )}
                >
                  <Icon size={18} />
                  <span className="text-[10px] font-medium">{t(`wishlist.cat.${c.id}`)}</span>
                </button>
              );
            })}
          </div>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={locale === "en" ? "Description (optional)" : "详细描述（可选）"}
            className="input-glass min-h-[60px] resize-none text-sm"
          />
          <label className="block space-y-1">
            <span className="text-[11px] opacity-70">{locale === "en" ? "Target date (optional)" : "目标截止日（可选，显示在共同日历）"}</span>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="input-glass text-sm"
            />
          </label>
          <div className="flex items-center gap-2">
            <input ref={imgRef} type="file" accept="image/*" disabled={uploading} hidden onChange={uploadWishPhoto} />
            <button onClick={() => imgRef.current?.click()} className="btn-glass text-xs flex items-center gap-1">
              <ImageIcon size={12} /> {locale === "en" ? (photoUrl ? "Photo selected" : "Add photo") : (photoUrl ? "已选图片" : "添加照片")}
            </button>
            {photoUrl && (
              <button onClick={() => setPhotoUrl("")} className="text-xs text-rose-500">{locale === "en" ? "Clear" : "清除"}</button>
            )}
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <button disabled={saving} onClick={onClose} className="btn-glass text-sm">
              {t("common.cancel")}
            </button>
            <button onClick={save} disabled={saving || uploading || !text.trim()} className="btn-macaron text-sm">
              {t("common.save")}
            </button>
          </div>
        </div>
      </motion.div>
    </ModalLayer>
  );
}
