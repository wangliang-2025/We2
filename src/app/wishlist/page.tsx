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
import { ListChecks, Plus, Pencil, Check, Trash2, X, Plane, UtensilsCrossed, Sparkles, Home as HomeIcon, Target, Image as ImageIcon, MapPin, ZoomIn } from "lucide-react";
import { motion } from "framer-motion";
import { cn, formatDate } from "@/lib/utils";
import { fireCelebration } from "@/components/celebration";
import { searchPresetPlaces, type GeoSuggestion } from "@/lib/geo/places-presets";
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
  const { t, locale } = useI18n();
  const en = locale === "en";
  const { toast } = useToast();
  const undoToast = useUndoToast();
  const askConfirm = useConfirm();
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [draft, setDraft] = useState<Wish | null | undefined>();
  const [filter, setFilter] = useState<"all" | CatId>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "done">("all");
  const [lightboxImg, setLightboxImg] = useState<{ src: string; caption: string } | null>(null);
  const [syncingMapId, setSyncingMapId] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setWishes(store.wishes.list());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  const filtered = (entry ? wishes.filter(w => w.id === entry) : filter === "all" ? wishes : wishes.filter((w) => w.category === filter))
    .filter((w) => statusFilter === "all" ? true : statusFilter === "done" ? w.done : !w.done);
  const completed = wishes.filter((w) => w.done).length;
  const progress = wishes.length === 0 ? 0 : Math.round((completed / wishes.length) * 100);

  const syncWishToMap = async (w: Wish) => {
    if (syncingMapId) return;
    const existing = store.places.list().some((p) => p.name.trim() === w.text.trim());
    if (existing) {
      toast("info", en ? `"${w.text}" is already on your Love Map` : `「${w.text}」已经在恋爱地图里啦`);
      return;
    }
    setSyncingMapId(w.id);
    try {
      let hit: GeoSuggestion | undefined = searchPresetPlaces(w.text, 1)[0];
      if (!hit) {
        try {
          const res = await fetch(`/api/places/search?q=${encodeURIComponent(w.text)}`);
          if (res.ok) {
            const data = (await res.json()) as { results?: GeoSuggestion[] };
            hit = data.results?.[0];
          }
        } catch {}
      }
      const ok = await store.places.add({
        name: w.text,
        type: w.done ? "visited" : "wishlist",
        notes: w.description || "",
        emoji: hit?.emoji || "✈️",
        ...(hit ? { latitude: hit.latitude, longitude: hit.longitude } : {}),
      });
      if (ok) {
        toast(
          "success",
          hit
            ? en
              ? `Pinned "${w.text}" on your Love Map 🗺️`
              : `已同步「${w.text}」到恋爱地图并自动定位 🗺️`
            : en
              ? `Added "${w.text}" to Love Map`
              : `已加入恋爱地图想去清单 🗺️`
        );
      }
    } finally {
      setSyncingMapId(null);
    }
  };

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

      <div className="flex flex-wrap items-center justify-between gap-2">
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

        <div className="glass-light rounded-2xl p-1 inline-flex gap-1 text-xs shrink-0">
          {([
            { id: "all", zh: "全部", en: "All" },
            { id: "pending", zh: "待实现", en: "To do" },
            { id: "done", zh: "已实现", en: "Done" },
          ] as const).map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStatusFilter(st.id)}
              className={cn(
                "px-2.5 py-1 rounded-xl font-medium transition-all",
                statusFilter === st.id
                  ? "bg-white/80 dark:bg-white/20 shadow-sm font-semibold"
                  : "opacity-70 hover:opacity-100"
              )}
            >
              {en ? st.en : st.zh}
            </button>
          ))}
        </div>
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
                      <button
                        type="button"
                        onClick={() => setLightboxImg({ src: w.photo!, caption: w.text })}
                        className="group/img relative mt-1.5 inline-block rounded-xl overflow-hidden focus:outline-none"
                        aria-label={en ? "Preview photo" : "查看大图"}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- 私有图片需要浏览器会话 */}
                        <img src={w.photo} alt={w.text} className="w-14 h-14 rounded-xl object-cover group-hover/img:scale-105 transition-transform" />
                        <span className="absolute inset-0 bg-black/25 opacity-0 group-hover/img:opacity-100 transition-opacity grid place-items-center text-white">
                          <ZoomIn size={14} />
                        </span>
                      </button>
                    )}
                    {w.category === "travel" && (
                      <div className="mt-1.5">
                        <button
                          type="button"
                          disabled={syncingMapId === w.id}
                          onClick={() => void syncWishToMap(w)}
                          className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-sky-500/12 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                        >
                          <MapPin size={11} />
                          {syncingMapId === w.id
                            ? en ? "Syncing…" : "同步中…"
                            : en ? "Pin to Love Map" : "同步到恋爱地图"}
                        </button>
                      </div>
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

      <ModalPresence>
        {lightboxImg && (
          <ModalLayer
            onClose={() => setLightboxImg(null)}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-strong glass-highlight rounded-3xl p-3 max-w-2xl w-full relative space-y-2"
            >
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                aria-label={t("common.close")}
                className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/40 text-white hover:bg-black/60 transition-colors"
              >
                <X size={18} />
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxImg.src}
                alt={lightboxImg.caption}
                className="w-full max-h-[75vh] object-contain rounded-2xl"
              />
              <p className="text-xs text-center opacity-80 px-2 pb-1">{lightboxImg.caption}</p>
            </motion.div>
          </ModalLayer>
        )}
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
          : "glass-light glass-highlight hover:bg-white/60 dark:hover:bg-white/20"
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
                      : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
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
