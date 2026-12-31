"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";
import { CommentPanel } from "@/components/interactions/comment-panel";

import { useEffect, useState, useRef } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast, useUndoToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { store, type Photo } from "@/lib/storage";
import { api, request } from "@/lib/api-client";
import { formatDate, cn } from "@/lib/utils";
import { Image as ImageIcon, Upload, ChevronLeft, ChevronRight, Trash2, MapPin, X, Grid3x3, LayoutList, Camera, Clock, Loader2, FolderOpen, Plus, Heart, Download, Calendar, Play, Pause } from "lucide-react";
import { motion } from "framer-motion";

type View = "grid" | "waterfall" | "polaroid" | "timeline";

export default function AlbumPage() {
  const entry = useSearchParams().get("entry");
  const router = useRouter();
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const undoToast = useUndoToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [view, setView] = useState<View>("grid");
  const [preview, setPreview] = useState<Photo | null>(null);
  const [slideshow, setSlideshow] = useState(false);
  const [slideMs, setSlideMs] = useState<3000 | 5000 | 8000>(5000);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadBatch, setUploadBatch] = useState<{ total: number; done: number; failed: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [albumFilter, setAlbumFilter] = useState<string | null>(null);
  const [original, setOriginal] = useState(false);
  const [pending, setPending] = useState(false);
  const [group, setGroup] = useState<Photo[]>([]);
  const [limit, setLimit] = useState(60);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [newAlbumName, setNewAlbumName] = useState("");

  useEffect(() => {
    const refresh = () => setPhotos(store.photos.list());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  useEffect(() => {
    if (!entry) return;
    let active = true;
    request<Photo[]>("/api/photos?id=" + encodeURIComponent(entry)).then(([photo]) => {
      if (!active) return;
      if (!photo) throw new Error();
      setAlbumFilter(null);
      setPreview(photo);
    }).catch(() => {
      if (active) window.dispatchEvent(new CustomEvent("ld:error", { detail: { message: t("common.unavailable") } }));
    }).finally(() => { if (active) router.replace("/album", { scroll: false }); });
    return () => { active = false; };
  }, [entry, router, t]);

  useEffect(() => {
    if (!albumFilter) { setGroup([]); setFailed(false); setPending(false); return; }
    let active = true;
    const load = async () => {
      setPending(true);
      setFailed(false);
      const items: Photo[] = [];
      while (items.length < limit && active) {
        const last = items.at(-1);
        const batch = await api.listPhotos(last?.id, albumFilter, last?.createdAt);
        items.push(...batch);
        if (batch.length < 60) break;
      }
      if (active) setGroup(items);
    };
    load().catch(() => { if (active) setFailed(true); }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [albumFilter, photos, limit, retry]);

  const groups = store.photos.albums();
  const albums = Array.from(new Set([...groups, ...photos].map(p => p.album || "默认相册")));
  if (albumFilter && !albums.includes(albumFilter)) albums.push(albumFilter);
  const filteredPhotos = !albumFilter ? photos : group.filter(p => (p.album || "默认相册") === albumFilter);
  const total = !albumFilter ? store.photos.count() : groups.reduce((n, group) =>
    (group.album || "默认相册") === albumFilter ? n + group._count : n, 0);
  const loadMore = async () => {
    if (albumFilter) { setLimit(n => n + 60); return; }
    setPending(true);
    await store.photos.more();
    setPending(false);
  };

  const createAlbum = () => {
    if (!newAlbumName.trim()) return;
    setLimit(60);
    setAlbumFilter(newAlbumName.trim());
    setNewAlbumName("");
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;
    let succeeded = 0;
    let failedCount = 0;
    setUploadBatch({ total: list.length, done: 0, failed: 0 });
    for (const file of list) {
      try {
        const result = await api.uploadImage(file, original);
        await store.photos.add({
          album: albumFilter && albumFilter !== "默认相册" ? albumFilter : undefined,
          url: result.url,
          thumbnail: result.thumbnail,
          caption: "",
        });
        succeeded++;
      } catch {
        failedCount++;
      } finally {
        setUploadBatch((prev) =>
          prev ? { ...prev, done: prev.done + 1, failed: failedCount } : null
        );
      }
    }
    setUploadBatch(null);
    if (failedCount === 0) {
      toast(
        "success",
        list.length === 1
          ? en ? "Photo uploaded" : "照片已上传"
          : en ? `Uploaded ${succeeded} photos` : `已上传 ${succeeded} 张照片`
      );
    } else if (succeeded > 0) {
      toast(
        "info",
        en
          ? `Uploaded ${succeeded}, ${failedCount} failed`
          : `已上传 ${succeeded} 张，${failedCount} 张失败`
      );
    } else {
      toast("error", en ? "Upload failed" : "照片上传失败，请重试");
    }
  };

  const currentIndex = filteredPhotos.findIndex(photo => photo.id === preview?.id);
  const remove = async (id: string) => {
    if (await askConfirm(t("album.deleteConfirm")) && await store.photos.remove(id)) {
      setPreview(null);
      undoToast(id);
    }
  };

  return (
    <div
      className={cn("space-y-5 animate-fade-up relative rounded-3xl transition-shadow", dragOver && "ring-2 ring-rose-400/70")}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      {dragOver && (
        <div className="fixed inset-0 z-40 bg-rose-50/70 dark:bg-rose-950/70 backdrop-blur-sm grid place-items-center pointer-events-none">
          <div className="glass-strong glass-highlight rounded-3xl px-8 py-5 flex items-center gap-3 text-base font-semibold text-rose-500 shadow-glow">
            <Upload size={22} />
            {en ? "Drop photos anywhere to upload" : "松手即可批量上传照片"}
          </div>
        </div>
      )}
      <PageHeader
        title={t("album.title")}
        subtitle={t("album.subtitle")}
        icon={<ImageIcon className="text-pink-500" size={24} />}
        actions={
          <button
            onClick={() => fileRef.current?.click()}
            disabled={Boolean(uploadBatch)}
            className="btn-macaron text-sm flex items-center gap-1.5 disabled:opacity-60"
          >
            {uploadBatch ? (
              <>
                <Loader2 size={16} className="animate-spin" /> {uploadBatch.done}/{uploadBatch.total}
              </>
            ) : (
              <>
                <Upload size={16} /> {t("album.upload")}
              </>
            )}
          </button>
        }
      />

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          handleFiles(e.target.files);
          if (e.target) e.target.value = "";
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <ViewSwitcher value={view} onChange={setView} />
          {filteredPhotos.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                setPreview(filteredPhotos[0]);
                setSlideshow(true);
              }}
              className="btn-glass text-xs py-2 px-3 inline-flex items-center gap-1.5"
            >
              <Play size={13} className="text-rose-500 fill-rose-500/80" />
              {en ? "Slideshow" : "浪漫放映"}
            </button>
          )}
        </div>
        <label className="flex gap-2 items-center text-xs opacity-80">
          <input type="checkbox" className="accent-rose-400" checked={original} onChange={e => setOriginal(e.target.checked)} />
          {en ? "Keep originals for my ZIP" : "额外保存原图供本人导出"}
        </label>
      </div>
      {original && <p className="text-xs opacity-70">{en ? "Original files may contain location data and use extra storage." : "原图可能含拍摄位置等信息，会占用额外空间。仅对本次勾选后的新上传生效。"}</p>}

        <div className="flex gap-2 overflow-x-auto no-scrollbar items-center">
          <button
            onClick={() => setAlbumFilter(null)}
            className={cn("flex-shrink-0 px-3 py-1.5 rounded-2xl text-xs font-medium transition-all",
              albumFilter === null ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-md" : "glass-light glass-highlight hover:bg-white/60 dark:hover:bg-white/20")}
          >
            <FolderOpen size={12} className="inline mr-1" />{t("common.all")}
          </button>
          {albums.map((a) => (
            <button
              key={a}
              onClick={() => { setLimit(60); setAlbumFilter(a); }}
              className={cn("flex-shrink-0 px-3 py-1.5 rounded-2xl text-xs font-medium transition-all",
                albumFilter === a ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-md" : "glass-light glass-highlight hover:bg-white/60 dark:hover:bg-white/20")}
            >
              {en && a === "默认相册" ? "Default" : a}
            </button>
          ))}
          <div className="flex items-center gap-1 flex-shrink-0">
            <input
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && createAlbum()}
              placeholder={en ? "New album" : "新相册"}
              className="bg-white/30 dark:bg-white/10 rounded-xl px-2 py-1.5 text-xs w-20"
            />
            <button onClick={createAlbum} className="p-1.5 rounded-xl glass-light glass-highlight hover:bg-white/60 dark:hover:bg-white/20">
              <Plus size={12} />
            </button>
          </div>
        </div>

      {uploadBatch && (
        <GlassCard variant="strong" className="p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 size={13} className="animate-spin text-rose-400" />
              {en ? `Uploading photos (${uploadBatch.done}/${uploadBatch.total})…` : `正在批量上传照片（${uploadBatch.done} / ${uploadBatch.total}）…`}
            </span>
            <span className="tabular-nums opacity-70">
              {Math.round((uploadBatch.done / Math.max(1, uploadBatch.total)) * 100)}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/40 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-rose-400 via-pink-400 to-purple-400 transition-all duration-300"
              style={{ width: `${Math.round((uploadBatch.done / Math.max(1, uploadBatch.total)) * 100)}%` }}
            />
          </div>
        </GlassCard>
      )}

      {failed ? <button className="btn-glass text-sm" onClick={() => setRetry(n => n + 1)}>{en ? "Retry" : "加载失败，点击重试"}</button>
        : pending && !filteredPhotos.length ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="aspect-square rounded-2xl glass-skeleton" />
            ))}
          </div>
        ) : filteredPhotos.length === 0 ? (
        <EmptyDrop onFiles={handleFiles} />
      ) : view === "grid" ? (
        <GridView photos={filteredPhotos} onPreview={setPreview} />
      ) : view === "waterfall" ? (
        <WaterfallView photos={filteredPhotos} onPreview={setPreview} />
      ) : view === "polaroid" ? (
        <PolaroidView photos={filteredPhotos} onPreview={setPreview} />
      ) : (
        <TimelineView photos={filteredPhotos} onPreview={setPreview} />
      )}

      {!failed && filteredPhotos.length < total && <button className="btn-glass w-full text-sm" disabled={pending} onClick={loadMore}>
        {t(pending ? "common.loading" : "common.loadMore")} · {filteredPhotos.length} / {total}
      </button>}
      <ModalPresence>
        {preview && <Lightbox key={preview.id} photo={preview}
          index={currentIndex}
          total={filteredPhotos.length}
          slideshow={slideshow}
          slideMs={slideMs}
          onToggleSlideshow={() => setSlideshow((v) => !v)}
          onChangeSlideMs={setSlideMs}
          previousUrl={currentIndex > 0 ? filteredPhotos[currentIndex - 1]?.url : undefined}
          nextUrl={currentIndex >= 0 && currentIndex < filteredPhotos.length - 1 ? filteredPhotos[currentIndex + 1]?.url : undefined}
          previous={currentIndex > 0 ? () => setPreview(filteredPhotos[currentIndex - 1]) : undefined}
          next={
            currentIndex >= 0 && currentIndex < filteredPhotos.length - 1
              ? () => setPreview(filteredPhotos[currentIndex + 1])
              : filteredPhotos.length > 1
                ? () => setPreview(filteredPhotos[0])
                : undefined
          }
          onClose={() => { setSlideshow(false); setPreview(null); }}
          onDelete={() => { setSlideshow(false); return remove(preview.id); }} />}
      </ModalPresence>
    </div>
  );
}

function ViewSwitcher({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  const { t } = useI18n();
  const opts: { v: View; icon: React.ReactNode; label: string }[] = [
    { v: "grid", icon: <Grid3x3 size={14} />, label: t("album.view.grid") },
    { v: "waterfall", icon: <LayoutList size={14} />, label: t("album.view.waterfall") },
    { v: "polaroid", icon: <Camera size={14} />, label: t("album.view.polaroid") },
    { v: "timeline", icon: <Clock size={14} />, label: t("album.view.timeline") },
  ];
  return (
    <div className="glass glass-highlight rounded-2xl p-1.5 inline-flex gap-1">
      {opts.map((o) => (
        <button
          key={o.v} aria-label={o.label} aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all",
            value === o.v
              ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-md"
              : "hover:bg-white/40 dark:hover:bg-white/10"
          )}
        >
          {o.icon}
          <span className="hidden sm:inline">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

function EmptyDrop({ onFiles }: { onFiles: (f: FileList | null) => void }) {
  const { t } = useI18n();
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(e.dataTransfer.files);
      }}
      className={cn(
        "block glass-strong glass-highlight rounded-3xl p-12 text-center cursor-pointer transition-all border-2 border-dashed",
        over ? "border-rose-400 scale-[1.01] shadow-glow" : "border-white/40 dark:border-white/15"
      )}
    >
      <input type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <div className="w-16 h-16 mx-auto mb-3 rounded-3xl bg-macaron-soft glass-highlight grid place-items-center">
        <Upload className="text-rose-400" size={28} />
      </div>
      <p className="text-sm font-medium opacity-85">{t("album.uploadHint")}</p>
      <p className="text-xs opacity-55 mt-1">{t("album.empty")}</p>
    </label>
  );
}

function GridView({ photos, onPreview }: { photos: Photo[]; onPreview: (p: Photo) => void }) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
      {photos.map((p, i) => (
        <motion.button
          key={p.id}
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: Math.min(i, 8) * 0.03 }}
          onClick={() => onPreview(p)}
          className="aspect-square rounded-2xl overflow-hidden glass-light glass-highlight relative group hover:scale-[1.03] hover:shadow-glow transition-all"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            loading="lazy"
            decoding="async"
            src={p.thumbnail || p.url}
            alt={p.caption || p.album || formatDate(p.createdAt)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-x-0 bottom-0 px-2.5 py-2 bg-gradient-to-t from-black/65 via-black/25 to-transparent text-white text-[10px] font-medium opacity-0 group-hover:opacity-100 transition-opacity text-left">
            {p.caption ? (
              <div className="line-clamp-2 leading-snug">{p.caption}</div>
            ) : (
              <div className="opacity-85 tabular-nums">{formatDate(p.createdAt)}</div>
            )}
          </div>
        </motion.button>
      ))}
    </div>
  );
}

function WaterfallView({ photos, onPreview }: { photos: Photo[]; onPreview: (p: Photo) => void }) {
  return (
    <div className="columns-2 sm:columns-3 lg:columns-4 gap-3 space-y-3">
      {photos.map((p) => (
        <button
          key={p.id}
          onClick={() => onPreview(p)}
          className="block w-full break-inside-avoid rounded-2xl overflow-hidden glass-light glass-highlight group hover:scale-[1.02] hover:shadow-glass-lg transition-all"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img loading="lazy" decoding="async" src={p.thumbnail || p.url} alt={p.caption || p.album || formatDate(p.createdAt)} className="w-full h-auto block transition-transform duration-500 group-hover:scale-[1.03]" />
          {p.caption && (
            <div className="p-2.5 text-[11px] text-left opacity-80 line-clamp-2 leading-snug">{p.caption}</div>
          )}
        </button>
      ))}
    </div>
  );
}

function PolaroidView({ photos, onPreview }: { photos: Photo[]; onPreview: (p: Photo) => void }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 py-2">
      {photos.map((p, i) => {
        const rotation = ((i * 37) % 9) - 4;
        return (
          <button
            key={p.id}
            onClick={() => onPreview(p)}
            style={{ transform: `rotate(${rotation}deg)` }}
            className="bg-[#fffdfb] dark:bg-zinc-100 p-2.5 pb-14 rounded-sm shadow-[0_14px_30px_rgba(31,38,135,0.16)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.45)] ring-1 ring-black/5 hover:scale-105 hover:!rotate-0 hover:z-10 transition-all duration-300 relative"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img loading="lazy" decoding="async" src={p.thumbnail || p.url} alt={p.caption || p.album || formatDate(p.createdAt)} className="w-full aspect-square object-cover rounded-[2px]" />
            <div className="absolute bottom-2 left-3 right-3 text-center">
              <div className="font-hand text-zinc-700 text-sm truncate">
                {p.caption || formatDate(p.createdAt)}
              </div>
              {p.caption && (
                <div className="text-[10px] text-zinc-400 tabular-nums mt-0.5">{formatDate(p.createdAt)}</div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function TimelineView({ photos, onPreview }: { photos: Photo[]; onPreview: (p: Photo) => void }) {
  const groups = photos.reduce<Record<string, Photo[]>>((acc, p) => {
    const key = formatDate(p.createdAt).slice(0, 7);
    (acc[key] ||= []).push(p);
    return acc;
  }, {});
  const keys = Object.keys(groups).sort().reverse();
  return (
    <div className="space-y-4">
      {keys.map((k) => (
        <GlassCard key={k} className="p-4">
          <div className="text-xs font-bold opacity-60 mb-3 tracking-wider">{k}</div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {groups[k].map((p) => (
              <button
                key={p.id}
                onClick={() => onPreview(p)}
                className="aspect-square rounded-xl overflow-hidden hover:scale-105 transition-transform"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img loading="lazy" decoding="async" src={p.thumbnail || p.url} alt={p.caption || p.album || formatDate(p.createdAt)} className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </GlassCard>
      ))}
    </div>
  );
}

function Lightbox({
  photo,
  index,
  total,
  slideshow,
  slideMs,
  onToggleSlideshow,
  onChangeSlideMs,
  onClose,
  onDelete,
  previous,
  next,
  previousUrl,
  nextUrl,
}: {
  index: number;
  total: number;
  slideshow: boolean;
  slideMs: 3000 | 5000 | 8000;
  onToggleSlideshow: () => void;
  onChangeSlideMs: (ms: 3000 | 5000 | 8000) => void;
  previous?: () => void;
  next?: () => void;
  previousUrl?: string;
  nextUrl?: string;
  photo: Photo;
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const askConfirm = useConfirm();
  const [caption, setCaption] = useState(photo.caption || "");
  const [location, setLocation] = useState(photo.location || "");
  const [album, setAlbum] = useState(photo.album || "");
  const initialDate = formatDate(photo.createdAt);
  const [date, setDate] = useState(initialDate);
  const en = locale === "en";

  // 预加载上一张与下一张原图，灯箱左右切换零等待
  useEffect(() => {
    for (const url of [previousUrl, nextUrl]) {
      if (!url) continue;
      const img = new window.Image();
      img.src = url;
    }
  }, [previousUrl, nextUrl]);
  const [likeState, setLikeState] = useState<{ count: number; likedByMe: boolean; likedByPartner: boolean }>({
    count: 0,
    likedByMe: false,
    likedByPartner: false,
  });
  const [likeBusy, setLikeBusy] = useState(false);

  useEffect(() => {
    let active = true;
    request<{ count: number; likedByMe: boolean; likedByPartner: boolean }>(`/api/photos/${photo.id}/like`)
      .then(s => { if (active) setLikeState(s); })
      .catch(() => {});
    return () => { active = false; };
  }, [photo.id]);

  const toggleLike = async () => {
    if (likeBusy) return;
    const prev = likeState;
    const nextLiked = !prev.likedByMe;
    setLikeBusy(true);
    setLikeState({
      ...prev,
      likedByMe: nextLiked,
      count: Math.max(0, prev.count + (nextLiked ? 1 : -1)),
    });
    try {
      const confirmed = await request<{ count: number; likedByMe: boolean; likedByPartner: boolean }>(
        `/api/photos/${photo.id}/like`,
        { method: "PUT", body: JSON.stringify({ liked: nextLiked }) }
      );
      setLikeState(confirmed);
    } catch {
      setLikeState(prev);
    } finally {
      setLikeBusy(false);
    }
  };

  const [saving, setSaving] = useState(false);
  const touch = useRef<{ x: number; y: number }>();
  const dirty =
    caption !== (photo.caption ?? "") ||
    location !== (photo.location ?? "") ||
    album !== (photo.album ?? "") ||
    date !== initialDate;
  const move = async (action?: () => void) => {
    if (!action || saving) return;
    if (!dirty || (await askConfirm(t("common.discard")))) action();
  };

  // 幻灯片自动轮播
  useEffect(() => {
    if (!slideshow || !next || dirty || saving) return;
    const timer = setTimeout(() => {
      next();
    }, slideMs);
    return () => clearTimeout(timer);
  }, [slideshow, slideMs, next, dirty, saving, photo.id]);

  const cycleSpeed = () => {
    const speeds: Array<3000 | 5000 | 8000> = [3000, 5000, 8000];
    onChangeSlideMs(speeds[(speeds.indexOf(slideMs) + 1) % speeds.length]);
  };
  const save = async () => {
    if (saving) return;
    if (!dirty) return onClose();
    setSaving(true);
    const ok = await store.photos.update(photo.id, {
      caption: caption.trim(),
      location: location.trim(),
      album: album.trim(),
      ...(date !== initialDate ? { date } : {}),
    });
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <ModalLayer onClose={() => move(onClose)} busy={saving}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        onKeyDown={e => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
          if (e.key === "ArrowLeft") move(previous);
          if (e.key === "ArrowRight") move(next);
          if (e.key === " " && total > 1) {
            e.preventDefault();
            onToggleSlideshow();
          }
        }}
        tabIndex={-1} data-initial-focus=""
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        transition={{ duration: 0.28 }}
        className="glass-strong glass-highlight rounded-3xl p-4 max-w-3xl w-full outline-none max-h-[90vh] overflow-y-auto relative"
        onClick={(e) => e.stopPropagation()}
      >
        {slideshow && total > 1 && (
          <div className="h-1 rounded-full bg-white/30 dark:bg-white/10 overflow-hidden mb-3">
            <motion.div
              key={`${photo.id}-${slideMs}`}
              initial={{ width: "0%" }}
              animate={{ width: "100%" }}
              transition={{ duration: slideMs / 1000, ease: "linear" }}
              className="h-full bg-gradient-to-r from-rose-400 via-pink-400 to-purple-400"
            />
          </div>
        )}
        <div className="flex items-center gap-1 mb-2">
          {(previous || next) && <>
            <button disabled={!previous || saving} aria-label={t("common.previousPhoto")} onClick={() => move(previous)} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10 disabled:opacity-30"><ChevronLeft size={18} /></button>
            <button disabled={!next || saving} aria-label={t("common.nextPhoto")} onClick={() => move(next)} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10 disabled:opacity-30"><ChevronRight size={18} /></button>
          </>}
          {total > 1 && index >= 0 && (
            <span className="text-[11px] opacity-60 tabular-nums px-1.5">
              {index + 1} / {total}
            </span>
          )}
          <div className="flex-1" />
          {total > 1 && (
            <>
              <button
                type="button"
                onClick={onToggleSlideshow}
                className={cn(
                  "px-2.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1 transition-all",
                  slideshow
                    ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white shadow-sm"
                    : "hover:bg-white/40 dark:hover:bg-white/10"
                )}
                title={slideshow ? (en ? "Pause slideshow (Space)" : "暂停放映（空格）") : (en ? "Play slideshow (Space)" : "开始浪漫放映（空格）")}
              >
                {slideshow ? <Pause size={13} /> : <Play size={13} />}
                <span className="hidden sm:inline">{slideshow ? (en ? "Pause" : "暂停") : (en ? "Play" : "放映")}</span>
              </button>
              {slideshow && (
                <button
                  type="button"
                  onClick={cycleSpeed}
                  className="px-2 py-1 rounded-full text-[11px] font-semibold glass-light hover:bg-white/50 dark:hover:bg-white/15 tabular-nums"
                  title={en ? "Change interval" : "切换播放间隔"}
                >
                  {slideMs / 1000}s
                </button>
              )}
            </>
          )}
          <a
            href={photo.url}
            download
            aria-label={t("album.download")}
            title={t("album.download")}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <Download size={18} />
          </a>
          <button aria-label={t("common.close")} disabled={saving}
            onClick={() => move(onClose)}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <X size={20} />
          </button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt={photo.caption ?? ""}
          onTouchStart={e => {
            const p = e.touches[0];
            touch.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : undefined;
          }}
          onTouchEnd={e => {
            if (!touch.current || e.touches.length) return;
            const dx = e.changedTouches[0].clientX - touch.current.x;
            const dy = e.changedTouches[0].clientY - touch.current.y;
            touch.current = undefined;
            if (Math.abs(dx) > Math.max(60, Math.abs(dy) * 2)) move(dx > 0 ? previous : next);
          }} className={cn("w-full object-contain rounded-2xl mb-4", slideshow ? "max-h-[70vh]" : "max-h-[60vh]")} />
        {slideshow ? (
          <div className="glass-light rounded-2xl px-4 py-3 text-center space-y-1">
            {photo.caption && <p className="text-sm font-medium">{photo.caption}</p>}
            <p className="text-xs opacity-65 tabular-nums">
              {[formatDate(photo.createdAt), photo.location, photo.album].filter(Boolean).join(" · ")}
            </p>
          </div>
        ) : (
        <div className="space-y-3">
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={t("album.addCaption")}
            className="input-glass min-h-[80px] resize-none"
          />
<div className="relative">
                <MapPin
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50"
                />
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={t("album.location")}
                  className="input-glass pl-9"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="relative">
                  <FolderOpen
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50"
                  />
                  <input
                    value={album}
                    onChange={(e) => setAlbum(e.target.value)}
                    placeholder={locale === "en" ? "Album name" : "相册名称（如：第一次旅行）"}
                    className="input-glass pl-9"
                  />
                </div>
                <div className="relative">
                  <Calendar
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50"
                  />
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    aria-label={en ? "Photo date" : "拍摄日期"}
                    className="input-glass pl-9"
                  />
                </div>
              </div>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs opacity-60">{formatDate(photo.createdAt, true)}</div>
            <button
              type="button"
              disabled={likeBusy}
              onClick={() => void toggleLike()}
              aria-pressed={likeState.likedByMe}
              className={cn(
                "btn-glass text-xs px-3 py-1.5 inline-flex items-center gap-1.5",
                likeState.likedByMe && "text-rose-500 border-rose-300/60"
              )}
            >
              <Heart size={13} fill={likeState.likedByMe ? "currentColor" : "none"} />
              <span className="tabular-nums">{likeState.count}</span>
              {likeState.likedByPartner && <span className="text-[10px] opacity-75">{en ? "Partner liked" : "TA 也赞了"}</span>}
            </button>
          </div>
          <CommentPanel targetType="photo" targetId={photo.id} />
          <div className="flex gap-2 justify-between">
            <button
              disabled={saving} onClick={async () => { setSaving(true); await onDelete(); setSaving(false); }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium text-rose-500 hover:bg-rose-100/60 dark:hover:bg-rose-900/30 transition-colors"
            >
              <Trash2 size={14} /> {t("album.delete")}
            </button>
            <button onClick={save} disabled={saving} className="btn-macaron text-sm">
              {t("common.save")}
            </button>
          </div>
        </div>
        )}
      </motion.div>
    </ModalLayer>
  );
}

