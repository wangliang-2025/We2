"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";
import { CommentPanel } from "@/components/interactions/comment-panel";

import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useUndoToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { api, request, RequestError } from "@/lib/api-client";
import { store, type Diary } from "@/lib/storage";
import {
  deleteLocalDraft,
  getLocalDraft,
  isOfflineEnabled,
  saveLocalDraft,
} from "@/lib/offline-store";
import { formatDate, cn } from "@/lib/utils";
import { BookHeart, Plus, Lock, Globe, Hourglass, Trash2, Pencil, X, Copy, AlertTriangle, Sparkles, Loader2 } from "lucide-react";
import { motion } from "framer-motion";

const moodEmojis = ["😢", "🙁", "😐", "🙂", "😍"];
const moodColors = [
  "from-blue-200/75 to-indigo-200/70 dark:from-blue-950/60 dark:to-indigo-950/50",
  "from-sky-200/75 to-blue-200/70 dark:from-sky-950/60 dark:to-blue-950/50",
  "from-amber-100/80 to-yellow-200/70 dark:from-amber-950/50 dark:to-yellow-950/45",
  "from-pink-200/75 to-rose-200/70 dark:from-pink-950/55 dark:to-rose-950/50",
  "from-rose-200/80 to-pink-300/70 dark:from-rose-950/60 dark:to-pink-950/55",
];

type DraftPayload = {
  title: string;
  content: string;
  mood: 1 | 2 | 3 | 4 | 5;
  weather: string;
  privacy: "public" | "private" | "capsule";
  unlockAt: string;
};

type ConflictState = {
  kind: "draft" | "diary";
  cloudVersion: number;
  cloudUpdatedAt: string | null;
  cloud: DraftPayload;
};

const TEMP_OFFLINE_DRAFT_KEY = "we2_offline_temp_draft_v1";

export default function DiaryPage() {
  const entry = useSearchParams().get("entry");
  const router = useRouter();
  const { t, locale } = useI18n();
  const undoToast = useUndoToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [diaries, setDiaries] = useState<Diary[]>([]);
  const [older, setOlder] = useState<Diary>();
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState<Diary>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [offlineNote, setOfflineNote] = useState("");
  const [prefillContent, setPrefillContent] = useState<string | undefined>(undefined);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(TEMP_OFFLINE_DRAFT_KEY);
      if (saved && saved.trim()) setOfflineNote(saved);
    } catch {}
    const refresh = () => setDiaries(store.diaries.list());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  const importOfflineNote = () => {
    setPrefillContent(offlineNote);
    setOfflineNote("");
    try { localStorage.removeItem(TEMP_OFFLINE_DRAFT_KEY); } catch {}
    setShowNew(true);
  };

  const discardOfflineNote = async () => {
    if (!(await askConfirm(en ? "Discard the temporary offline note?" : "确定丢弃离线时写下的临时便签吗？"))) return;
    setOfflineNote("");
    try { localStorage.removeItem(TEMP_OFFLINE_DRAFT_KEY); } catch {}
  };

  const inList = diaries.find(d => d.id === entry);
  const focus = inList ?? (older?.id === entry ? older : undefined);
  useEffect(() => {
    if (!entry || inList) return;
    let active = true;
    setMissing(false);
    api.getDiary(entry).then(d => {
      if (active) setOlder(d as Diary);
    }).catch(() => {
      if (active) { setOlder(undefined); setMissing(true); }
    });
    return () => { active = false; };
  }, [entry, inList, diaries]);

  const remove = async (id: string) => {
    if (await askConfirm(t("diary.deleteConfirm")) && await store.diaries.remove(id)) {
      const uid = store.myId(), cid = store.coupleId();
      if (uid && cid) void deleteLocalDraft(uid, cid, id);
      undoToast(id);
      if (entry) router.replace("/diary");
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={t("diary.title")}
        subtitle={t("diary.subtitle")}
        icon={<BookHeart className="text-amber-500" size={24} />}
        actions={
          <button
            onClick={() => { if (entry) router.replace("/diary"); setShowNew(true); }}
            className="btn-macaron text-sm flex items-center gap-1.5"
          >
            <Plus size={16} /> {t("diary.new")}
          </button>
        }
      />

      {offlineNote && !entry && (
        <GlassCard variant="strong" className="p-4 border border-amber-300/50 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="font-semibold text-amber-700 dark:text-amber-300">
              {en ? "Found a temporary note saved offline" : "发现离线时写下的临时便签"}
            </div>
            <p className="opacity-75 truncate">{offlineNote}</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={discardOfflineNote} className="btn-glass text-xs">
              {en ? "Discard" : "丢弃"}
            </button>
            <button type="button" onClick={importOfflineNote} className="btn-macaron text-xs">
              {en ? "Import to Diary" : "导入到新日记"}
            </button>
          </div>
        </GlassCard>
      )}

      {entry ? <>
        <button className="btn-glass text-sm" onClick={() => router.replace("/diary")}>← {t("common.all")}</button>
        {focus ? <DiaryCard d={focus} index={0} onEdit={() => setEditing(focus)} onDelete={() => remove(focus.id)} /> :
          missing ? (
            <GlassCard className="p-8 text-center text-sm opacity-75">{t("common.unavailable")}</GlassCard>
          ) : (
            <div className="h-44 rounded-3xl glass-skeleton" aria-busy="true" />
          )}
      </> : diaries.length === 0 ? (
        <GlassCard variant="strong" className="p-12 text-center space-y-3">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-macaron-warm dark:bg-white/10 glass-highlight grid place-items-center">
            <BookHeart className="text-amber-500" size={28} />
          </div>
          <p className="text-sm opacity-75">{t("diary.empty")}</p>
          <button type="button" onClick={() => setShowNew(true)} className="btn-macaron text-xs inline-flex items-center gap-1.5">
            <Plus size={14} /> {t("diary.new")}
          </button>
        </GlassCard>
      ) : (
        <div className="space-y-3">
          {diaries.map((d, i) => (
            <DiaryCard onEdit={() => setEditing(d)} key={d.id} d={d} index={i} onDelete={() => remove(d.id)} />
          ))}
          {diaries.length < store.diaries.count() && (
            <button className="btn-glass text-sm w-full" disabled={loadingMore} onClick={async () => {
              setLoadingMore(true);
              await store.diaries.more();
              setLoadingMore(false);
            }}>{t("common.loadMore")}</button>
          )}
        </div>
      )}

      <ModalPresence>
        {(showNew || editing) && (
          <NewDiaryModal
            initial={editing}
            prefillContent={editing ? undefined : prefillContent}
            onClose={() => { setShowNew(false); setEditing(undefined); setPrefillContent(undefined); }}
          />
        )}
      </ModalPresence>
    </div>
  );
}

function DiaryCard({ d, index, onDelete, onEdit }: { onEdit: () => void; d: Diary; index: number; onDelete: () => void }) {
  const { t } = useI18n();
  const isCapsuleLocked = d.locked;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * 0.04 }}
    >
      <GlassCard
        variant="strong"
        className={cn(
          "p-5 sm:p-6 relative overflow-hidden bg-gradient-to-br",
          d.mood >= 1 && d.mood <= 5 ? moodColors[d.mood - 1] : "from-gray-100 to-gray-200 dark:from-zinc-800/60 dark:to-zinc-900/50"
        )}
      >
        <div className="absolute top-0 right-0 w-36 h-36 rounded-full opacity-20 dark:opacity-10 -mt-10 -mr-10 pointer-events-none"
          style={{ background: "radial-gradient(circle, white 0%, transparent 70%)" }}
        />
        <div className="relative">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-2xl">{d.mood >= 1 && d.mood <= 5 ? moodEmojis[d.mood - 1] : "😐"}</span>
              {d.title && <h3 className="font-bold text-lg sm:text-xl font-serif tracking-tight break-all">{d.title}</h3>}
              <span className="inline-flex items-center gap-1 text-[10px] px-2.5 py-0.5 rounded-full bg-white/60 dark:bg-white/15 font-medium">
                {d.privacy === "private" ? (
                  <>
                    <Lock size={10} /> {t("diary.private").split("（")[0]}
                  </>
                ) : d.privacy === "capsule" ? (
                  <>
                    <Hourglass size={10} /> {t("diary.capsule").split("（")[0]}
                  </>
                ) : (
                  <>
                    <Globe size={10} /> {t("diary.public").split("（")[0]}
                  </>
                )}
              </span>
            </div>
            {d.authorId === store.myId() && <div className="flex shrink-0">
            {!isCapsuleLocked && <button onClick={onEdit} aria-label={t("common.edit")} className="opacity-45 hover:opacity-100 p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 transition-all">
              <Pencil size={14} />
            </button>}
            <button
              aria-label={t("common.delete")}
              onClick={onDelete}
              className="opacity-45 hover:opacity-100 hover:text-rose-500 p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 transition-all"
            >
              <Trash2 size={14} />
            </button>
            </div>}
          </div>
          <div className="text-xs opacity-60 mb-3.5 tabular-nums">
            {formatDate(d.createdAt, true)} {d.weather && `· ${d.weather}`}
          </div>
          {isCapsuleLocked ? (
            <div className="py-6 text-center">
              <Hourglass className="mx-auto mb-2 opacity-60 animate-spin-slow" size={32} />
              <div className="font-medium">{t("diary.locked")}</div>
              <div className="text-xs opacity-70 mt-1">
                {t("diary.unlockAt", { date: formatDate(d.unlockAt!) })}
              </div>
            </div>
          ) : (
            <p className="text-[15px] leading-7 max-w-prose whitespace-pre-wrap break-words opacity-90">
              {d.content}
            </p>
          )}
          {d.privacy !== "private" && !isCapsuleLocked && (
            <div className="mt-4 pt-3 border-t border-black/5 dark:border-white/10">
              <CommentPanel targetType="diary" targetId={d.id} />
            </div>
          )}
        </div>
      </GlassCard>
    </motion.div>
  );
}

function NewDiaryModal({ initial, prefillContent, onClose }: { initial?: Diary; prefillContent?: string; onClose: () => void }) {
  const { t, locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(initial?.title || "");
  const [content, setContent] = useState(initial?.content || prefillContent || "");
  const [mood, setMood] = useState<1 | 2 | 3 | 4 | 5>(initial?.mood ?? 4);
  const [weather, setWeather] = useState(initial?.weather || "");
  const [privacy, setPrivacy] = useState<"public" | "private" | "capsule">(initial?.privacy ?? "public");
  const [unlockAt, setUnlockAt] = useState(initial?.unlockAt || "");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [aiNote, setAiNote] = useState("");

  const viewer = useRef(store.myId());
  const coupleId = useRef(store.coupleId());
  const draftKey = initial?.id ?? "new";
  const baseVersionRef = useRef(0);
  const diaryVersionRef = useRef(initial?.version ?? 1);
  const localSeqRef = useRef(0);
  const syncedSeqRef = useRef(0);
  const offlineOn = useRef(isOfflineEnabled(viewer.current, coupleId.current));

  const [ready, setReady] = useState(false);
  const [note, setNote] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [retry, setRetry] = useState(0);
  const [restored, setRestored] = useState(false);
  const queue = useRef(Promise.resolve(true));
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const localTimer = useRef<ReturnType<typeof setTimeout>>();
  const sequence = useRef(0);
  const closedRef = useRef(false);

  const dirty = title !== (initial?.title ?? "") || content !== (initial?.content ?? "") ||
    mood !== (initial?.mood ?? 4) || weather !== (initial?.weather ?? "") ||
    privacy !== (initial?.privacy ?? "public") || unlockAt !== (initial?.unlockAt ?? "");

  const currentPayload = (): DraftPayload => ({ title, content, mood, weather, privacy, unlockAt });

  useEffect(() => {
    let active = true;
    const load = async () => {
      const uid = viewer.current;
      const cid = coupleId.current;
      const local = offlineOn.current && uid && cid ? await getLocalDraft(uid, cid, draftKey) : null;
      try {
        const meta = await api.getDraftMeta(draftKey);
        if (!active) return;
        baseVersionRef.current = meta.version;
        if (local && local.localSeq > local.cloudSyncedSeq && meta.draft && meta.version !== local.baseVersion) {
          // 同时存在未同步本机修改与更新的云端版本 → 提示冲突
          setTitle(local.title); setContent(local.content); setMood(local.mood);
          setWeather(local.weather); setPrivacy(local.privacy); setUnlockAt(local.unlockAt);
          localSeqRef.current = local.localSeq;
          syncedSeqRef.current = local.cloudSyncedSeq;
          setRestored(true);
          setConflict({
            kind: "draft",
            cloudVersion: meta.version,
            cloudUpdatedAt: meta.updatedAt,
            cloud: meta.draft,
          });
          setNote(en ? "Conflict detected" : "另一台设备也修改了这篇草稿");
        } else if (local && local.localSeq > local.cloudSyncedSeq) {
          setTitle(local.title); setContent(local.content); setMood(local.mood);
          setWeather(local.weather); setPrivacy(local.privacy); setUnlockAt(local.unlockAt);
          localSeqRef.current = local.localSeq;
          syncedSeqRef.current = local.cloudSyncedSeq;
          setRestored(true);
          setNote(en ? "Saved locally, waiting to sync" : "已保存至本机，等待同步");
        } else if (meta.draft) {
          setTitle(meta.draft.title); setContent(meta.draft.content); setMood(meta.draft.mood);
          setWeather(meta.draft.weather ?? ""); setPrivacy(meta.draft.privacy); setUnlockAt(meta.draft.unlockAt ?? "");
          setRestored(true);
        }
        setReady(true);
      } catch {
        if (!active) return;
        if (local && local.localSeq > local.cloudSyncedSeq) {
          setTitle(local.title); setContent(local.content); setMood(local.mood);
          setWeather(local.weather); setPrivacy(local.privacy); setUnlockAt(local.unlockAt);
          localSeqRef.current = local.localSeq;
          syncedSeqRef.current = local.cloudSyncedSeq;
          baseVersionRef.current = local.baseVersion;
          setRestored(true);
          setNote(en ? "Saved locally, offline" : "已保存至本机，等待同步");
          setReady(true);
        } else {
          setNote(en ? "Cannot load draft. Retry" : "草稿读取失败，点击重试");
        }
      }
    };
    void load();
    return () => { active = false; };
  }, [draftKey, retry, en]);

  const persistLocal = (seq: number, payload: DraftPayload, status: "local_only" | "syncing" | "synced" | "conflict" | "error") => {
    const uid = viewer.current, cid = coupleId.current;
    if (!offlineOn.current || !uid || !cid) return;
    void saveLocalDraft({
      userId: uid,
      coupleId: cid,
      key: draftKey,
      ...payload,
      localSeq: seq,
      baseVersion: baseVersionRef.current,
      cloudSyncedSeq: syncedSeqRef.current,
      updatedAt: new Date().toISOString(),
      status,
    }).then(res => {
      if (!res.ok) setStorageWarning(res.error);
      else setStorageWarning("");
    });
  };

  const flush = () => {
    clearTimeout(timer.current);
    clearTimeout(localTimer.current);
    pending.current?.();
    pending.current = null;
    return queue.current;
  };

  useEffect(() => {
    if (!ready || conflict || closedRef.current) return;
    const current = ++sequence.current;
    clearTimeout(timer.current);
    clearTimeout(localTimer.current);
    if (!dirty && !restored && current === 1) return;

    const payload: DraftPayload = { title, content, mood, weather, privacy, unlockAt };
    const nextSeq = ++localSeqRef.current;

    if (offlineOn.current && dirty) {
      localTimer.current = setTimeout(() => {
        persistLocal(nextSeq, payload, "local_only");
        if (sequence.current === current) {
          setNote(en ? "Saved locally, waiting to sync" : "已保存至本机，等待同步");
        }
      }, 150);
    }

    setNote(offlineOn.current
      ? (en ? "Saving locally…" : "正在保存至本机…")
      : (en ? "Saving draft…" : "正在保存草稿…"));

    pending.current = () => {
      if (closedRef.current) return;
      queue.current = queue.current.then(async () => {
        if (closedRef.current || !viewer.current || viewer.current !== store.myId()) return false;
        if (dirty) persistLocal(nextSeq, payload, "syncing");
        try {
          if (dirty) {
            const res = await api.putDraft(draftKey, {
              ...payload,
              baseVersion: baseVersionRef.current,
            });
            baseVersionRef.current = res.version;
            syncedSeqRef.current = Math.max(syncedSeqRef.current, nextSeq);
            persistLocal(nextSeq, payload, "synced");
            if (sequence.current === current) {
              setNote(en ? "Synced to home" : "已同步至小屋");
            }
          } else {
            const res = await api.deleteDraft(draftKey, baseVersionRef.current);
            baseVersionRef.current = res.version;
            const uid = viewer.current, cid = coupleId.current;
            if (uid && cid) void deleteLocalDraft(uid, cid, draftKey);
            if (sequence.current === current) setNote("");
          }
          return true;
        } catch (err) {
          if (err instanceof RequestError && err.status === 409) {
            const details = err.details as {
              version?: number;
              deleted?: boolean;
              current?: DraftPayload | null;
              updatedAt?: string | null;
            } | undefined;
            if (err.code === "STALE_DISCARDED") {
              if (details?.version !== undefined) baseVersionRef.current = details.version;
              if (sequence.current === current) {
                setNote(en ? "Draft was already published or discarded elsewhere" : "草稿已在其他设备发布或丢弃");
              }
              return false;
            }
            if (details?.current && details.version !== undefined) {
              setConflict({
                kind: "draft",
                cloudVersion: details.version,
                cloudUpdatedAt: details.updatedAt ?? null,
                cloud: details.current,
              });
              persistLocal(nextSeq, payload, "conflict");
              if (sequence.current === current) {
                setNote(en ? "Conflict: another device edited this draft" : "另一台设备也修改了这篇草稿");
              }
              return false;
            }
          }
          persistLocal(nextSeq, payload, "error");
          if (sequence.current === current) {
            setNote(offlineOn.current
              ? (en ? "Saved locally, waiting to sync" : "已保存至本机，等待同步")
              : (en ? "Draft not saved" : "草稿未保存"));
          }
          return false;
        }
      });
    };
    timer.current = setTimeout(flush, 650);
  }, [ready, conflict, title, content, mood, weather, privacy, unlockAt, dirty, draftKey, en, restored]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const hide = () => { if (document.hidden) void flush(); };
    const online = () => { if (!conflict && dirty) void flush(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("online", online);
      void flush();
    };
  }, [conflict, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolveUseCloud = async () => {
    if (!conflict) return;
    if (conflict.kind === "draft") {
      baseVersionRef.current = conflict.cloudVersion;
      setTitle(conflict.cloud.title);
      setContent(conflict.cloud.content);
      setMood(conflict.cloud.mood);
      setWeather(conflict.cloud.weather ?? "");
      setPrivacy(conflict.cloud.privacy);
      setUnlockAt(conflict.cloud.unlockAt ?? "");
    } else {
      diaryVersionRef.current = conflict.cloudVersion;
      setTitle(conflict.cloud.title);
      setContent(conflict.cloud.content);
      setMood(conflict.cloud.mood);
      setWeather(conflict.cloud.weather ?? "");
      setPrivacy(conflict.cloud.privacy);
      setUnlockAt(conflict.cloud.unlockAt ?? "");
    }
    const uid = viewer.current, cid = coupleId.current;
    if (uid && cid) void deleteLocalDraft(uid, cid, draftKey);
    setConflict(null);
    setNote(en ? "Loaded cloud version" : "已采用云端版本");
  };

  const resolveKeepLocal = async () => {
    if (!conflict) return;
    if (conflict.kind === "draft") {
      baseVersionRef.current = conflict.cloudVersion;
      setConflict(null);
      const nextSeq = ++localSeqRef.current;
      const payload = currentPayload();
      persistLocal(nextSeq, payload, "syncing");
      try {
        const res = await api.putDraft(draftKey, { ...payload, baseVersion: baseVersionRef.current });
        baseVersionRef.current = res.version;
        syncedSeqRef.current = nextSeq;
        persistLocal(nextSeq, payload, "synced");
        setNote(en ? "Synced to home" : "已同步至小屋");
      } catch {
        setNote(en ? "Failed to overwrite, try again" : "保存失败，请重试");
      }
    } else {
      diaryVersionRef.current = conflict.cloudVersion;
      setConflict(null);
      setNote(en ? "Ready to save your version" : "已切换为当前版本，可重新点击保存");
    }
  };

  const copyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setNote(en ? "Copied" : "已复制内容");
    } catch {}
  };

  const dismiss = async () => {
    if (saving) return;
    setSaving(true);
    if (await flush() || (await askConfirm(t("common.discard")))) {
      closedRef.current = true;
      onClose();
    } else setSaving(false);
  };

  const discard = async () => {
    if (saving || !(await askConfirm(t("common.discard")))) return;
    setSaving(true);
    clearTimeout(timer.current);
    clearTimeout(localTimer.current);
    pending.current = null;
    await queue.current;
    try {
      await api.deleteDraft(draftKey);
      const uid = viewer.current, cid = coupleId.current;
      if (uid && cid) await deleteLocalDraft(uid, cid, draftKey);
      closedRef.current = true;
      onClose();
    } catch {
      setSaving(false);
      setNote(en ? "Could not discard draft" : "丢弃草稿失败");
    }
  };

  const save = async () => {
    if (!content.trim() || saving) return;
    setSaving(true);
    clearTimeout(timer.current);
    clearTimeout(localTimer.current);
    pending.current = null;
    await queue.current;
    const data = {
      title,
      content,
      mood,
      weather,
      privacy,
      unlockAt: privacy === "capsule" ? unlockAt : undefined,
    };
    try {
      if (initial) {
        await api.patchDiary(initial.id, { ...data, baseVersion: diaryVersionRef.current });
        closedRef.current = true;
        const uid = viewer.current, cid = coupleId.current;
        if (uid && cid) await deleteLocalDraft(uid, cid, draftKey);
        await store.diaries.update(initial.id, { ...data });
        onClose();
      } else {
        const ok = await store.diaries.add(data);
        if (ok) {
          closedRef.current = true;
          const uid = viewer.current, cid = coupleId.current;
          if (uid && cid) await deleteLocalDraft(uid, cid, draftKey);
          onClose();
        } else {
          setSaving(false);
        }
      }
    } catch (err) {
      setSaving(false);
      if (err instanceof RequestError && err.status === 409) {
        const cur = err.details?.current as Diary | undefined;
        if (cur) {
          setConflict({
            kind: "diary",
            cloudVersion: cur.version ?? diaryVersionRef.current + 1,
            cloudUpdatedAt: cur.createdAt ?? null,
            cloud: {
              title: cur.title,
              content: cur.content,
              mood: cur.mood,
              weather: cur.weather ?? "",
              privacy: cur.privacy,
              unlockAt: cur.unlockAt ?? "",
            },
          });
          setNote(en ? "Another device updated this diary" : "另一台设备也修改了这篇日记");
          return;
        }
      }
      setNote(err instanceof Error ? err.message : (en ? "Save failed, kept locally" : "发布失败，内容已保留"));
    }
  };

  const polishWithAi = async () => {
    const trimmed = content.trim();
    if (!trimmed || aiBusy) return;
    const ok = await askConfirm({
      message: en
        ? "Send this diary text to your configured external AI service for gentle polishing?"
        : "将当前日记正文发送给已配置的外部 AI 服务进行温柔润色（不会自动覆盖原稿）。确认继续吗？",
      tone: "default",
    });
    if (!ok) return;
    setAiBusy(true);
    setAiNote("");
    try {
      const res = await request<{ source: "ai" | "original"; content: string; reason?: string }>("/api/ai/assist", {
        method: "POST",
        body: JSON.stringify({ feature: "diaryPolish", input: trimmed.slice(0, 4000), confirmed: true }),
      });
      if (res.source === "ai") {
        setAiSuggestion(res.content);
      } else {
        setAiNote(res.reason || (en ? "AI polishing is not enabled in Settings." : "未开启 AI 日记润色授权，可在设置中配置。"));
      }
    } catch (err) {
      setAiNote(err instanceof Error ? err.message : en ? "Polish failed" : "润色失败");
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <ModalLayer onClose={dismiss} busy={saving}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ y: "100%", opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: "100%", opacity: 0 }}
        transition={{ type: "spring", duration: 0.4 }}
        className="glass-strong glass-highlight rounded-t-3xl sm:rounded-3xl p-5 max-w-xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg">{initial ? t("common.edit") : t("diary.new")}</h2>
          <button aria-label={t("common.close")} disabled={saving} onClick={dismiss} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        {!ready ? <button className="btn-glass text-xs" onClick={() => setRetry(n => n + 1)}>{note || t("common.loading")}</button> :
        <fieldset className="space-y-3 min-w-0" disabled={saving}>
          <div className="flex flex-wrap justify-between items-center text-xs gap-2">
            <span className="opacity-70" role="status">{restored && (en ? "Draft restored · " : "已恢复草稿 · ")}{note}</span>
            <div className="flex items-center gap-2">
              {storageWarning && (
                <button type="button" className="text-amber-600 inline-flex items-center gap-1" onClick={() => void copyText(content)}>
                  <Copy size={11} /> {en ? "Copy" : "复制内容"}
                </button>
              )}
              {(dirty || restored) && <button type="button" className="text-rose-500 p-1" onClick={discard}>{en ? "Discard draft" : "丢弃草稿"}</button>}
            </div>
          </div>

          {storageWarning && (
            <p className="text-xs text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle size={13} /> {storageWarning}
            </p>
          )}

          {conflict && (
            <div className="glass-light rounded-2xl p-3 space-y-2 text-xs border border-amber-400/50">
              <div className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle size={14} />
                {en ? "Another device also modified this entry" : "另一台设备也修改了这篇内容，请选择保留方式"}
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                <div className="bg-white/50 dark:bg-white/10 rounded-xl p-2 space-y-1">
                  <div className="font-medium opacity-75">{en ? "This device" : "本机版本"}</div>
                  <div className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words opacity-90">{content || "（空）"}</div>
                </div>
                <div className="bg-white/50 dark:bg-white/10 rounded-xl p-2 space-y-1">
                  <div className="font-medium opacity-75">
                    {en ? "Cloud" : "云端版本"}{conflict.cloudUpdatedAt ? ` · ${formatDate(conflict.cloudUpdatedAt, true)}` : ""}
                  </div>
                  <div className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words opacity-90">{conflict.cloud.content || "（空）"}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-glass text-xs" onClick={resolveKeepLocal}>
                  {en ? "Keep local" : "保留本机"}
                </button>
                <button type="button" className="btn-glass text-xs" onClick={resolveUseCloud}>
                  {en ? "Use cloud" : "使用云端"}
                </button>
                <button type="button" className="btn-glass text-xs inline-flex items-center gap-1" onClick={() => void copyText(conflict.cloud.content)}>
                  <Copy size={11} /> {en ? "Copy cloud" : "复制云端内容"}
                </button>
              </div>
            </div>
          )}

          <input
            value={title} maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("diary.title2")}
            className="input-glass font-medium"
          />
          <textarea
            value={content} maxLength={10000}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t("diary.content")}
            className="input-glass min-h-[160px] resize-none leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={!content.trim() || aiBusy}
              onClick={() => void polishWithAi()}
              className="btn-glass text-xs py-1.5 px-3 inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              {aiBusy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} className="text-purple-400" />}
              {en ? "AI Polish" : "✨ AI 润色"}
            </button>
            {aiNote && <span className="text-[11px] opacity-70">{aiNote}</span>}
          </div>
          {aiSuggestion && (
            <div className="glass-light rounded-2xl p-3 space-y-2 border border-purple-300/40 text-xs">
              <div className="flex items-center justify-between font-medium text-purple-600 dark:text-purple-300">
                <span className="inline-flex items-center gap-1"><Sparkles size={12} /> {en ? "Polished preview" : "AI 润色建议"}</span>
                <button type="button" onClick={() => setAiSuggestion(null)} className="opacity-60 hover:opacity-100"><X size={13} /></button>
              </div>
              <p className="whitespace-pre-wrap break-words leading-relaxed opacity-90">{aiSuggestion}</p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAiSuggestion(null)} className="btn-glass text-[11px] py-1 px-3">
                  {en ? "Keep original" : "保留原稿"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContent(aiSuggestion);
                    setAiSuggestion(null);
                  }}
                  className="btn-macaron text-[11px] py-1 px-3"
                >
                  {en ? "Apply" : "应用润色"}
                </button>
              </div>
            </div>
          )}
          <div>
            <div className="text-xs opacity-70 mb-2">{t("diary.mood")}</div>
            <div className="flex gap-2">
              {moodEmojis.map((e, i) => (
                <button
                  key={i}
                  onClick={() => setMood((i + 1) as 1 | 2 | 3 | 4 | 5)}
                  className={cn(
                    "flex-1 py-2 text-2xl rounded-2xl transition-all",
                    mood === i + 1
                      ? "bg-gradient-to-br from-rose-200 to-pink-300 dark:from-rose-700 dark:to-pink-700 scale-110 shadow-glow"
                      : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20 opacity-70"
                  )}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
          <input
            maxLength={500} value={weather}
            onChange={(e) => setWeather(e.target.value)}
            placeholder={t("diary.weather") + (en ? " (optional)" : "（可选）")}
            className="input-glass"
          />
          <div className="grid grid-cols-3 gap-2">
            {(["public", "private", "capsule"] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPrivacy(p)}
                className={cn(
                  "px-3 py-2 rounded-xl text-xs font-medium flex flex-col items-center gap-1 transition-all",
                  privacy === p
                    ? "bg-gradient-to-br from-rose-300 to-purple-300 text-white shadow-md"
                    : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
                )}
              >
                {p === "public" ? <Globe size={14} /> : p === "private" ? <Lock size={14} /> : <Hourglass size={14} />}
                <span className="text-[10px]">{t(`diary.${p}`).split("（")[0]}</span>
              </button>
            ))}
          </div>
          {privacy === "capsule" && (
            <input
              type="date"
              value={unlockAt}
              onChange={(e) => setUnlockAt(e.target.value)}
              className="input-glass"
            />
          )}
          <div className="flex gap-2 justify-end pt-2">
            <button disabled={saving} onClick={dismiss} className="btn-glass text-sm">
              {dirty ? (en ? "Keep draft" : "保留草稿") : t("common.cancel")}
            </button>
            <button onClick={save} disabled={saving || !content.trim() || (privacy === "capsule" && !unlockAt)} className="btn-macaron text-sm">
              {t("common.save")}
            </button>
          </div>
        </fieldset>}
      </motion.div>
    </ModalLayer>
  );
}
