"use client";

import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { store, type Message, type Bottle } from "@/lib/storage";
import { api, request, RequestError } from "@/lib/api-client";
import { messageAudio, messageImage } from "@/lib/media";
import {
  createClientMessageId,
  isOfflineEnabled,
  listOutboxMessages,
  removeOutboxMessage,
  saveOutboxMessage,
  subscribeOfflineChange,
  type OutboxMessage,
} from "@/lib/offline-store";
import { processSingleOutboxItem } from "@/lib/outbox";
import { formatDate, cn } from "@/lib/utils";
import { MessagesSquare, Send, Anchor, Heart, Sparkles, X, ChevronDown, Image as ImageIcon, RotateCcw, Copy, AlertCircle, Reply, Bookmark, Trash2, ArrowLeft, Download, Mic, Square, Play, Pause } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { EmojiPicker } from "@/components/emoji-picker";

const interactions = [
  { type: "poke", emoji: "👉", labelKey: "chat.poke", sentKey: "chat.pokeSent", color: "from-amber-300 to-orange-400" },
  { type: "hug", emoji: "🤗", labelKey: "chat.hug", sentKey: "chat.hugSent", color: "from-pink-300 to-rose-400" },
  { type: "kiss", emoji: "💋", labelKey: "chat.kiss", sentKey: "chat.kissSent", color: "from-rose-300 to-red-400" },
  { type: "pat", emoji: "🫳", labelKey: "chat.pat", sentKey: "chat.patSent", color: "from-purple-300 to-pink-400" },
] as const;

function isReadByPartner(m: Message, readAt: string | null, readId: string | null): boolean {
  if (!readAt) return false;
  const mt = Date.parse(m.createdAt);
  const rt = Date.parse(readAt);
  if (mt < rt) return true;
  if (mt === rt && readId) return m.id <= readId;
  return false;
}

export default function ChatPage() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [messages, setMessages] = useState<Message[]>([]);
  const [outbox, setOutbox] = useState<OutboxMessage[]>([]);
  const [partnerRead, setPartnerRead] = useState<{ readAt: string | null; readId: string | null }>({ readAt: null, readId: null });
  const [text, setText] = useState("");
  const [showBottle, setShowBottle] = useState(false);
  const [pickedBottle, setPickedBottle] = useState<Bottle | null>(null);
  const [floatHeart, setFloatHeart] = useState<{ emoji: string; id: number } | null>(null);
  const floatTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const floatIdRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const stickToBottom = useRef(true);
  const previousHeight = useRef<number | null>(null);
  const [sending, setSending] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [renderLimit, setRenderLimit] = useState(150);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval>>();
  const recordCancelRef = useRef(false);
  const imgRef = useRef<HTMLInputElement>(null);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [showFavorites, setShowFavorites] = useState(false);
  const [locateWindow, setLocateWindow] = useState<Message[] | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const returnScrollRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [partnerTyping, setPartnerTyping] = useState<string | null>(null);
  const typingClearRef = useRef<ReturnType<typeof setTimeout>>();
  const lastTypingSentRef = useRef(0);

  useEffect(() => {
    const onTyping = (ev: Event) => {
      const detail = (ev as CustomEvent<{ actorId?: string; name?: string }>).detail;
      if (!detail || (detail.actorId && detail.actorId === store.myId())) return;
      setPartnerTyping(detail.name || (en ? "Partner" : "TA"));
      if (typingClearRef.current) clearTimeout(typingClearRef.current);
      typingClearRef.current = setTimeout(() => setPartnerTyping(null), 4500);
    };
    window.addEventListener("ld:typing", onTyping);
    return () => {
      window.removeEventListener("ld:typing", onTyping);
      if (typingClearRef.current) clearTimeout(typingClearRef.current);
    };
  }, [en]);

  const notifyTyping = () => {
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    void fetch("/api/messages/typing", { method: "POST" }).catch(() => {});
  };

  const loadOutbox = useCallback(async () => {
    const uid = store.myId(), cid = store.coupleId();
    if (!uid || !cid) return;
    const list = await listOutboxMessages(uid, cid);
    setOutbox(list);
  }, []);

  const enqueueAndSend = async (draft: Omit<OutboxMessage, "id" | "origin" | "userId" | "coupleId" | "status" | "attempts" | "createdAt">) => {
    const uid = store.myId(), cid = store.coupleId();
    if (!uid || !cid) return false;
    const item: OutboxMessage = {
      id: `${uid}:${cid}:${draft.clientMessageId}`,
      origin: typeof window === "undefined" ? "" : window.location.origin,
      userId: uid,
      coupleId: cid,
      status: "queued",
      attempts: 0,
      createdAt: new Date().toISOString(),
      ...draft,
    };
    if (isOfflineEnabled(uid, cid)) {
      const saved = await saveOutboxMessage(item);
      if (!saved.ok) {
        toast("error", saved.error);
      }
    }
    setOutbox(prev => [...prev.filter(x => x.clientMessageId !== item.clientMessageId), item]);
    const ok = await processSingleOutboxItem(item);
    await loadOutbox();
    if (ok) {
      setOutbox(prev => prev.filter(x => x.clientMessageId !== item.clientMessageId));
    }
    return ok;
  };

  const locateMessage = useCallback(async (targetId: string) => {
    try {
      if (returnScrollRef.current === null && scrollRef.current) {
        returnScrollRef.current = scrollRef.current.scrollTop;
      }
      const win = await api.aroundMessages(targetId);
      setLocateWindow(win);
      setHighlightedId(targetId);
      requestAnimationFrame(() => {
        const node = document.getElementById(`msg-${targetId}`);
        node?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => setHighlightedId(null), 2600);
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Original message unavailable" : "原消息已不可用");
    }
  }, [en, toast]);

  const exitLocate = () => {
    setLocateWindow(null);
    setHighlightedId(null);
    const saved = returnScrollRef.current;
    returnScrollRef.current = null;
    requestAnimationFrame(() => {
      if (scrollRef.current && saved !== null) scrollRef.current.scrollTop = saved;
    });
  };

  const favoriteMessage = async (m: Message) => {
    try {
      await request("/api/favorites", {
        method: "POST",
        body: JSON.stringify({ targetType: "message", targetId: m.id }),
      });
      toast("success", en ? "Saved to your private favorites." : "已加入你的私密收藏（仅自己可见）。");
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed to favorite" : "收藏失败");
    }
  };

  const copyMessage = async (m: Message) => {
    try {
      await navigator.clipboard?.writeText(m.text);
      toast("success", en ? "Copied" : "已复制");
    } catch {
      toast("error", en ? "Copy failed" : "复制失败");
    }
  };

  const deleteMessage = async (m: Message) => {
    if (!(await askConfirm(en ? "Delete this message?" : "确定删除这条消息吗？引用处将不再显示原文。"))) return;
    try {
      await api.removeMessage(m.id);
      if (locateWindow) setLocateWindow(prev => prev ? prev.filter(x => x.id !== m.id) : null);
      window.dispatchEvent(new Event("ld:storage"));
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Delete failed" : "删除失败");
    }
  };

  const sendImageFile = async (file: File) => {
    if (!file || uploading) return;
    if (!file.type.startsWith("image/")) {
      toast("error", en ? "Only image files are supported" : "仅支持发送图片文件");
      return;
    }
    setUploading(true);
    stickToBottom.current = true;
    const clientMessageId = createClientMessageId();
    await enqueueAndSend({
      clientMessageId,
      text: "[图片]",
      type: "text",
      imageBlob: file,
      imageName: file.name || `image-${Date.now()}.png`,
      imageSize: file.size,
    });
    setUploading(false);
  };

  const sendImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await sendImageFile(file);
    if (imgRef.current) imgRef.current.value = "";
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imgItem = items.find((item) => item.type.startsWith("image/"));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (file) {
      e.preventDefault();
      void sendImageFile(file);
    }
  };

  const stopRecording = useCallback((cancel = false) => {
    recordCancelRef.current = cancel;
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch {}
    }
    setRecording(false);
    setRecordSecs(0);
  }, []);

  const startRecording = async () => {
    if (recording || uploading) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast("error", en ? "Voice recording is not supported in this browser" : "当前浏览器不支持语音录制");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recordChunksRef.current = [];
      recordCancelRef.current = false;
      recordStartRef.current = Date.now();
      setRecording(true);
      setRecordSecs(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const chunks = recordChunksRef.current.splice(0);
        if (recordCancelRef.current || chunks.length === 0) return;
        const duration = Math.max(1, Math.min(60, Math.round((Date.now() - recordStartRef.current) / 1000)));
        const actualMime = recorder.mimeType || mimeType || "audio/webm";
        const ext = actualMime.includes("mp4") ? "m4a" : actualMime.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type: actualMime });
        setUploading(true);
        stickToBottom.current = true;
        try {
          const uploaded = await api.uploadAudio(blob, duration, `voice.${ext}`);
          const clientMessageId = createClientMessageId();
          await enqueueAndSend({
            clientMessageId,
            text: `[语音:${uploaded.duration}] ${uploaded.url}`,
            type: "text",
            ...(replyTarget ? { replyToId: replyTarget.id } : {}),
          });
          setReplyTarget(null);
        } catch (err) {
          toast("error", err instanceof Error ? err.message : en ? "Voice upload failed" : "语音发送失败");
        } finally {
          setUploading(false);
        }
      };

      recorder.start();
      recordTimerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - recordStartRef.current) / 1000);
        setRecordSecs(secs);
        if (secs >= 60) stopRecording(false);
      }, 250);
    } catch {
      toast("error", en ? "Microphone permission denied" : "无法访问麦克风，请检查浏览器权限");
    }
  };

  useEffect(() => () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      recordCancelRef.current = true;
      try { rec.stop(); } catch {}
    }
  }, []);

  // 自动调整多行输入框高度（最高 120px）
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }, [text]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const prefill = params.get("prefill");
    if (prefill) {
      setText(prev => prev || prefill.slice(0, 500));
      params.delete("prefill");
      const qs = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
    const locate = params.get("locate");
    if (locate) {
      params.delete("locate");
      const qs = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
      void locateMessage(locate);
    }
    const refresh = () => {
      setMessages(store.messages.list());
      setPartnerRead(store.partnerRead());
      void loadOutbox();
      if (stickToBottom.current && document.visibilityState === "visible") store.markRead();
    };
    refresh();
    window.addEventListener("ld:storage", refresh);
    document.addEventListener("visibilitychange", refresh);
    const unsubOffline = subscribeOfflineChange(() => void loadOutbox());
    return () => {
      window.removeEventListener("ld:storage", refresh);
      document.removeEventListener("visibilitychange", refresh);
      unsubOffline();
      if (floatTimerRef.current) clearTimeout(floatTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, [loadOutbox, locateMessage]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (previousHeight.current !== null) {
      el.scrollTop += el.scrollHeight - previousHeight.current;
      previousHeight.current = null;
    } else if (stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, outbox]);

  const loadOlder = async () => {
    if (!scrollRef.current || loadingMore) return;
    setLoadingMore(true);
    previousHeight.current = scrollRef.current.scrollHeight;
    if (!(await store.messages.more())) previousHeight.current = null;
    setLoadingMore(false);
  };

  const send = async (overrideNoReply?: boolean) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    stickToBottom.current = true;
    const clientMessageId = createClientMessageId();
    const useReplyId = overrideNoReply ? undefined : replyTarget?.id;
    if (useReplyId) {
      try {
        const saved = (await api.addMessage({
          text: trimmed,
          type: "text",
          clientMessageId,
          replyToId: useReplyId,
        })) as Message;
        store.messages.upsertLocal(saved);
        setText("");
        setReplyTarget(null);
      } catch (err) {
        if (err instanceof RequestError && err.code === "REPLY_TARGET_UNAVAILABLE") {
          const fallback = await askConfirm({
            message: en
              ? "The quoted message was deleted. Send as a regular message instead?"
              : "被引用的原消息已被删除，是否保留当前输入并改为普通消息发送？",
            tone: "default",
          });
          if (fallback) {
            setReplyTarget(null);
            setSending(false);
            await send(true);
            return;
          }
        } else {
          await enqueueAndSend({ clientMessageId, text: trimmed, type: "text", replyToId: useReplyId });
          setText("");
          setReplyTarget(null);
        }
      }
      setSending(false);
      return;
    }
    setText("");
    setReplyTarget(null);
    await enqueueAndSend({
      clientMessageId,
      text: trimmed,
      type: "text",
    });
    setSending(false);
  };

  const sendInteraction = async (i: (typeof interactions)[number]) => {
    stickToBottom.current = true;
    const clientMessageId = createClientMessageId();
    const ok = await enqueueAndSend({
      clientMessageId,
      text: `${i.emoji} ${t(i.sentKey)}`,
      type: "interaction",
      interactionType: i.type,
    });
    if (!ok) return;
    floatIdRef.current += 1;
    setFloatHeart({ emoji: i.emoji, id: floatIdRef.current });
    if (floatTimerRef.current) clearTimeout(floatTimerRef.current);
    floatTimerRef.current = setTimeout(() => setFloatHeart(null), 1500);
    if (typeof window !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(50);
  };

  const retryOutbox = async (item: OutboxMessage) => {
    await processSingleOutboxItem(item);
    await loadOutbox();
  };

  const cancelOutbox = async (item: OutboxMessage) => {
    await removeOutboxMessage(item.userId, item.coupleId, item.clientMessageId);
    setOutbox(prev => prev.filter(x => x.clientMessageId !== item.clientMessageId));
  };

  const confirmedClientIds = new Set(messages.map(m => m.clientMessageId).filter(Boolean));
  const pendingBubbles = outbox.filter(item => !confirmedClientIds.has(item.clientMessageId));
  const hiddenCount = locateWindow ? 0 : Math.max(0, messages.length - renderLimit);
  const visibleMessages = locateWindow ?? (hiddenCount > 0 ? messages.slice(hiddenCount) : messages);

  const revealMoreLoaded = () => {
    if (!scrollRef.current) return;
    previousHeight.current = scrollRef.current.scrollHeight;
    setRenderLimit(n => n + 100);
  };

  return (
    <div className="space-y-4 animate-fade-up flex flex-col" style={{ height: "calc(100dvh - 11rem)", minHeight: 420 }}>
      <PageHeader
        title={t("chat.title")}
        icon={<MessagesSquare className="text-sky-500" size={24} />}
        actions={
          <div className="flex gap-2">
            <button
              onClick={() => setShowFavorites(true)}
              className="btn-glass text-sm flex items-center gap-1.5"
              title={en ? "Favorites" : "我的收藏"}
            >
              <Bookmark size={14} />
              <span className="hidden sm:inline">{en ? "Saved" : "收藏"}</span>
            </button>
            <button
              onClick={() => setShowBottle(true)}
              className="btn-glass text-sm flex items-center gap-1.5"
              title={t("chat.bottle")}
            >
              <Anchor size={14} />
              <span className="hidden sm:inline">{t("chat.bottle")}</span>
            </button>
            <Link
              href="/games"
              className="btn-glass text-sm flex items-center gap-1.5"
              title={t("chat.drawTogether")}
            >
              <Sparkles size={14} />
              <span className="hidden sm:inline">{t("chat.drawTogether")}</span>
            </Link>
          </div>
        }
      />

      <GlassCard
        variant="strong"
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
          const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
          if (file) void sendImageFile(file);
        }}
        className={cn(
          "flex-1 min-h-0 flex flex-col overflow-hidden relative transition-shadow",
          dragOver && "ring-2 ring-rose-400 shadow-glow"
        )}
      >
        {dragOver && (
          <div className="absolute inset-0 z-30 bg-rose-50/75 dark:bg-rose-950/70 backdrop-blur-sm grid place-items-center pointer-events-none">
            <div className="glass-strong glass-highlight rounded-3xl px-6 py-4 flex items-center gap-2 text-sm font-semibold text-rose-500">
              <ImageIcon size={18} />
              {en ? "Drop image to send" : "松手即可发送图片"}
            </div>
          </div>
        )}
        {locateWindow && (
          <div className="px-3 py-2 bg-rose-400/15 border-b border-rose-300/30 flex items-center justify-between text-xs">
            <span>{en ? "Viewing quoted message context" : "正在定位引用消息上下文"}</span>
            <button type="button" onClick={exitLocate} className="btn-glass text-[11px] py-1 px-2.5 inline-flex items-center gap-1">
              <ArrowLeft size={12} /> {en ? "Back to previous" : "回到刚才位置"}
            </button>
          </div>
        )}
        <div ref={scrollRef} onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
            stickToBottom.current = distance < 100;
            if (stickToBottom.current && !document.hidden) store.markRead();
            setShowScrollBtn(distance > 100);
          }} className="flex-1 overflow-y-auto p-4 min-h-0 relative" style={{ overflowAnchor: "none" }}>
          {hiddenCount > 0 && (
            <button type="button" onClick={revealMoreLoaded} className="btn-glass text-xs block mx-auto mb-3">
              {en ? `Show ${Math.min(100, hiddenCount)} earlier (${hiddenCount} hidden)` : `展开更早消息（还有 ${hiddenCount} 条已加载）`}
            </button>
          )}
          {hiddenCount === 0 && messages.length < store.messages.count() && <button disabled={loadingMore} onClick={loadOlder} className="btn-glass text-sm block mx-auto mb-3">{t("common.loadMore")}</button>}
          {showScrollBtn && (
            <button
              onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
              className="sticky float-right top-4 right-4 z-10 w-9 h-9 rounded-full glass-strong glass-highlight grid place-items-center shadow-glow hover:scale-110 transition-transform"
            >
              <ChevronDown size={18} />
            </button>
          )}
          {messages.length === 0 && pendingBubbles.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-70 py-12">
              <div className="w-16 h-16 rounded-3xl bg-macaron-warm dark:bg-white/10 glass-highlight grid place-items-center mb-3">
                <Heart className="animate-heart-beat text-rose-400" size={30} />
              </div>
              <p className="text-sm">{t("chat.placeholder")}</p>
            </div>
          )}
          {visibleMessages.map((m, idx) => {
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const next = idx < visibleMessages.length - 1 ? visibleMessages[idx + 1] : null;
            const sameAuthorPrev = Boolean(
              prev &&
              prev.authorId === m.authorId &&
              prev.type !== "interaction" &&
              m.type !== "interaction" &&
              Math.abs(Date.parse(m.createdAt) - Date.parse(prev.createdAt)) < 3 * 60_000
            );
            const sameAuthorNext = Boolean(
              next &&
              next.authorId === m.authorId &&
              next.type !== "interaction" &&
              m.type !== "interaction" &&
              Math.abs(Date.parse(next.createdAt) - Date.parse(m.createdAt)) < 3 * 60_000
            );
            return (
              <MessageBubble
                key={m.id}
                m={m}
                groupedPrev={sameAuthorPrev}
                groupedNext={sameAuthorNext}
                read={m.authorId === store.myId() && isReadByPartner(m, partnerRead.readAt, partnerRead.readId)}
                highlighted={highlightedId === m.id}
                actionsOpen={activeActionId === m.id}
                onToggleActions={() => setActiveActionId(prev => (prev === m.id ? null : m.id))}
                en={en}
                onQuote={() => { setActiveActionId(null); setReplyTarget(m); inputRef.current?.focus(); }}
                onFavorite={() => { setActiveActionId(null); void favoriteMessage(m); }}
                onCopy={() => { setActiveActionId(null); void copyMessage(m); }}
                onDelete={() => { setActiveActionId(null); void deleteMessage(m); }}
                onLocateQuote={id => { setActiveActionId(null); void locateMessage(id); }}
                onPreviewImage={src => setPreviewImage(src)}
              />
            );
          })}
          {pendingBubbles.map(item => (
            <div key={item.clientMessageId} className="mt-2">
              <PendingMessageBubble
                item={item}
                en={en}
                onRetry={() => void retryOutbox(item)}
                onCancel={() => void cancelOutbox(item)}
                onCopy={() => void navigator.clipboard?.writeText(item.text)}
              />
            </div>
          ))}
        </div>

        <div className="border-t border-white/30 dark:border-white/10 p-3 space-y-3">
          {replyTarget && (
            <div className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-2xl bg-white/45 dark:bg-white/10">
              <Reply size={13} className="text-rose-400 shrink-0" />
              <span className="truncate flex-1 opacity-85">
                {messageImage(replyTarget.text)
                  ? (en ? "[Image]" : "[图片]")
                  : messageAudio(replyTarget.text)
                    ? (en ? `[Voice ${messageAudio(replyTarget.text)!.duration}s]` : `[语音 ${messageAudio(replyTarget.text)!.duration}″]`)
                    : replyTarget.text.slice(0, 80)}
              </span>
              <button
                type="button"
                aria-label={en ? "Cancel quote" : "取消引用"}
                onClick={() => setReplyTarget(null)}
                className="p-0.5 opacity-60 hover:opacity-100"
              >
                <X size={13} />
              </button>
            </div>
          )}
          <div className="grid grid-cols-4 gap-2">
            {interactions.map((i) => (
              <button
                key={i.type}
                onClick={() => sendInteraction(i)}
                className={cn(
                  "flex flex-col items-center gap-1 py-2 rounded-2xl bg-gradient-to-br text-white shadow-md hover:scale-105 transition-transform text-xs font-medium",
                  i.color
                )}
              >
                <span className="text-lg">{i.emoji}</span>
                <span>{t(i.labelKey)}</span>
              </button>
            ))}
          </div>
          {partnerTyping && (
            <div className="px-2 pb-1.5 flex items-center gap-2 text-xs text-rose-500 dark:text-rose-300 font-medium">
              <span className="inline-flex items-center gap-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce" style={{ animationDelay: "0ms" }} />
                <span className="w-1.5 h-1.5 rounded-full bg-pink-400 animate-bounce" style={{ animationDelay: "120ms" }} />
                <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: "240ms" }} />
              </span>
              <span>
                {en ? `${partnerTyping} is typing…` : `${partnerTyping} 正在输入…`}
              </span>
            </div>
          )}
          {recording ? (
            <div className="flex items-center gap-2 glass-light rounded-2xl px-3.5 py-2.5 border border-rose-400/40">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
              <span className="text-xs font-medium flex-1 tabular-nums">
                {en ? `Recording… 0:${String(recordSecs).padStart(2, "0")} / 1:00` : `正在录音… 0:${String(recordSecs).padStart(2, "0")} / 1:00`}
              </span>
              <button
                type="button"
                onClick={() => stopRecording(true)}
                className="btn-glass text-xs py-1 px-3"
              >
                {en ? "Cancel" : "取消"}
              </button>
              <button
                type="button"
                onClick={() => stopRecording(false)}
                className="btn-macaron text-xs py-1 px-3.5 inline-flex items-center gap-1"
              >
                <Square size={11} className="fill-current" /> {en ? "Send" : "发送"}
              </button>
            </div>
          ) : (
            <div className="relative flex items-end gap-2">
              <input
                ref={imgRef}
                type="file"
                accept="image/*"
                hidden
                onChange={sendImage}
              />
              <button
                disabled={uploading} onClick={() => imgRef.current?.click()}
                className="btn-glass px-3 h-11 flex items-center shrink-0"
                title={en ? "Send image (or paste / drop)" : "发送图片（支持直接粘贴或拖拽）"}
              >
                <ImageIcon size={16} />
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => void startRecording()}
                className="btn-glass px-3 h-11 flex items-center shrink-0"
                title={en ? "Record voice note (max 60s)" : "录制语音便签（最长 60 秒）"}
              >
                <Mic size={16} />
              </button>
              <EmojiPicker onPick={emoji => {
                const field = inputRef.current;
                const start = field?.selectionStart ?? text.length;
                const end = field?.selectionEnd ?? start;
                setText(text.slice(0, start) + emoji + text.slice(end));
                requestAnimationFrame(() => {
                  field?.focus();
                  field?.setSelectionRange(start + emoji.length, start + emoji.length);
                });
              }} />
              <textarea
                ref={inputRef}
                rows={1}
                maxLength={10000}
                value={text}
                onChange={(e) => {
                  const val = e.target.value;
                  setText(val);
                  if (val.trim()) notifyTyping();
                }}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder={t("chat.placeholder")}
                className="input-glass min-w-0 flex-1 resize-none py-2.5 leading-snug max-h-[120px] overflow-y-auto"
              />
              <button
                onClick={() => void send()}
                disabled={sending || !text.trim()}
                className="btn-macaron px-4 h-11 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send size={16} />
              </button>
            </div>
          )}
        </div>

        <AnimatePresence>
          {floatHeart && (
            <motion.div
              key={floatHeart.id}
              initial={{ opacity: 0, y: 0, scale: 0.5 }}
              animate={{ opacity: 1, y: -100, scale: 2 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.2 }}
              className="absolute bottom-32 left-1/2 -translate-x-1/2 text-5xl pointer-events-none"
            >
              {floatHeart.emoji}
            </motion.div>
          )}
        </AnimatePresence>
      </GlassCard>

      <ModalPresence>
        {showFavorites && (
          <FavoritesModal
            key="favorites"
            en={en}
            onClose={() => setShowFavorites(false)}
            onLocateMessage={id => {
              setShowFavorites(false);
              void locateMessage(id);
            }}
          />
        )}
        {showBottle && <BottleModal key="compose" onClose={() => setShowBottle(false)} onPicked={setPickedBottle} />}
        {pickedBottle && <PickedBottleModal key="picked" bottle={pickedBottle} onClose={() => setPickedBottle(null)} />}
        {previewImage && <ChatImageLightbox key={previewImage} src={previewImage} en={en} onClose={() => setPreviewImage(null)} />}
      </ModalPresence>
    </div>
  );
}

function MessageBubble({
  m,
  groupedPrev,
  groupedNext,
  read,
  highlighted,
  actionsOpen,
  onToggleActions,
  en,
  onQuote,
  onFavorite,
  onCopy,
  onDelete,
  onLocateQuote,
  onPreviewImage,
}: {
  m: Message;
  groupedPrev?: boolean;
  groupedNext?: boolean;
  read?: boolean;
  highlighted?: boolean;
  actionsOpen?: boolean;
  onToggleActions: () => void;
  en: boolean;
  onQuote: () => void;
  onFavorite: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onLocateQuote: (id: string) => void;
  onPreviewImage: (src: string) => void;
}) {
  const mine = m.authorId === store.myId();
  const image = messageImage(m.text);
  const audio = messageAudio(m.text);
  const isInteraction = m.type === "interaction";
  const showMeta = !groupedNext || Boolean(highlighted) || Boolean(actionsOpen);
  const pressRef = useRef<ReturnType<typeof setTimeout>>();

  const startPress = () => {
    clearTimeout(pressRef.current);
    pressRef.current = setTimeout(() => onToggleActions(), 450);
  };
  const endPress = () => clearTimeout(pressRef.current);

  return (
    <motion.div
      id={`msg-${m.id}`}
      initial={{ opacity: 0, y: 8, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.22 }}
      onTouchStart={startPress}
      onTouchEnd={endPress}
      onTouchMove={endPress}
      className={cn(
        "flex flex-col gap-1 group rounded-2xl transition-colors",
        groupedPrev ? "mt-1" : "mt-3 first:mt-0",
        mine ? "items-end" : "items-start",
        highlighted && "bg-amber-300/25 ring-2 ring-amber-300/60 p-1 -m-1"
      )}
    >
      <div className={cn("flex items-end gap-1.5 w-full", mine ? "justify-end" : "justify-start")}>
        {mine && (
          <div className="hidden sm:flex items-center gap-0.5 glass-light rounded-full px-1 py-0.5 shadow-sm opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity mb-1">
            <button type="button" onClick={onQuote} title={en ? "Quote" : "引用"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:opacity-100"><Reply size={12} /></button>
            <button type="button" onClick={onFavorite} title={en ? "Save" : "收藏"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:opacity-100"><Bookmark size={12} /></button>
            {!image && !audio && <button type="button" onClick={onCopy} title={en ? "Copy" : "复制"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:opacity-100"><Copy size={12} /></button>}
            <button type="button" onClick={onDelete} title={en ? "Delete" : "删除"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:text-rose-500"><Trash2 size={12} /></button>
          </div>
        )}
        <div
          onClick={onToggleActions}
          className={cn(
            "max-w-[75%] px-4 py-2.5 rounded-3xl text-sm shadow-sm cursor-pointer sm:cursor-default",
            isInteraction
              ? "bg-gradient-to-br from-rose-200 to-pink-300 dark:from-rose-800/60 dark:to-pink-800/60 text-center font-medium"
              : mine
                ? cn(
                    "bg-gradient-to-br from-rose-400 to-pink-500 text-white",
                    groupedPrev && "rounded-tr-lg",
                    groupedNext ? "rounded-br-lg" : "rounded-br-md"
                  )
                : cn(
                    "glass-light glass-highlight",
                    groupedPrev && "rounded-tl-lg",
                    groupedNext ? "rounded-bl-lg" : "rounded-bl-md"
                  )
          )}
        >
          {m.replyTo && (
            m.replyTo.available ? (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); onLocateQuote(m.replyTo!.id); }}
                className={cn(
                  "block w-full text-left text-[11px] px-2 py-1 mb-1.5 rounded-lg border-l-2 truncate",
                  mine && !isInteraction ? "bg-white/20 border-white/70 text-white/95" : "bg-black/5 dark:bg-white/10 border-rose-400 opacity-85"
                )}
              >
                {m.replyTo.isImage ? (en ? "[Image]" : "[图片]") : m.replyTo.preview}
              </button>
            ) : (
              <div className={cn(
                "text-[11px] px-2 py-1 mb-1.5 rounded-lg border-l-2 italic opacity-75",
                mine && !isInteraction ? "bg-white/15 border-white/50" : "bg-black/5 dark:bg-white/10 border-gray-400"
              )}>
                {en ? "Original message unavailable" : "原消息已不可用"}
              </div>
            )
          )}
          {image ? (
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onPreviewImage(image); }}
              className="block rounded-xl overflow-hidden focus:outline-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt={en ? "Chat image" : "聊天图片"} className="w-52 max-w-full h-44 object-contain rounded-xl hover:scale-[1.02] transition-transform" />
            </button>
          ) : audio ? (
            <VoiceBubble url={audio.url} duration={audio.duration} mine={mine} en={en} />
          ) : <div className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</div>}
          {showMeta && (
            <div className={cn("text-[9px] mt-1 opacity-65 flex items-center gap-1.5 tabular-nums", mine && !isInteraction && "text-white/80 justify-end")}>
              <span>{formatDate(m.createdAt, true).slice(5)}</span>
              {mine && <span>{read ? (en ? "Read" : "已读") : (en ? "Sent" : "已发送")}</span>}
            </div>
          )}
        </div>
        {!mine && (
          <div className="hidden sm:flex items-center gap-0.5 glass-light rounded-full px-1 py-0.5 shadow-sm opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity mb-1">
            <button type="button" onClick={onQuote} title={en ? "Quote" : "引用"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:opacity-100"><Reply size={12} /></button>
            <button type="button" onClick={onFavorite} title={en ? "Save" : "收藏"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:opacity-100"><Bookmark size={12} /></button>
            {!image && !audio && <button type="button" onClick={onCopy} title={en ? "Copy" : "复制"} className="p-1 rounded-full hover:bg-white/60 dark:hover:bg-white/15 opacity-80 hover:opacity-100"><Copy size={12} /></button>}
          </div>
        )}
      </div>

      {actionsOpen && (
        <div className="sm:hidden inline-flex items-center gap-1 glass-strong rounded-full px-2 py-1 text-[11px] shadow-sm">
          <button type="button" onClick={onQuote} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <Reply size={11} /> {en ? "Quote" : "引用"}
          </button>
          <button type="button" onClick={onFavorite} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <Bookmark size={11} /> {en ? "Save" : "收藏"}
          </button>
          {!image && (
            <button type="button" onClick={onCopy} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
              <Copy size={11} /> {en ? "Copy" : "复制"}
            </button>
          )}
          {mine && (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-rose-500 hover:bg-white/40 dark:hover:bg-white/10">
              <Trash2 size={11} /> {en ? "Delete" : "删除"}
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
}

function VoiceBubble({ url, duration, mine, en }: { url: string; duration: number; mine: boolean; en: boolean }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const bars = [35, 65, 90, 50, 80, 45, 95, 60, 75, 40, 85, 55, 70, 45];

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  };

  return (
    <div className="flex items-center gap-2.5 min-w-[168px] py-0.5" onClick={(e) => e.stopPropagation()}>
      <audio
        ref={audioRef}
        src={url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setProgress(0); }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration && Number.isFinite(el.duration)) {
            setProgress(Math.min(1, el.currentTime / el.duration));
          }
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? (en ? "Pause voice note" : "暂停语音") : (en ? "Play voice note" : "播放语音")}
        className={cn(
          "w-8 h-8 rounded-full grid place-items-center shrink-0 transition-transform active:scale-90",
          mine ? "bg-white/25 hover:bg-white/35 text-white" : "bg-rose-400/20 hover:bg-rose-400/30 text-rose-500 dark:text-rose-300"
        )}
      >
        {playing ? <Pause size={13} className="fill-current" /> : <Play size={13} className="fill-current ml-0.5" />}
      </button>
      <div className="flex items-center gap-[3px] h-6 flex-1">
        {bars.map((h, i) => {
          const filled = i / bars.length <= progress;
          return (
            <span
              key={i}
              style={{ height: `${h}%` }}
              className={cn(
                "w-[3px] rounded-full transition-colors",
                mine
                  ? filled ? "bg-white" : "bg-white/45"
                  : filled ? "bg-rose-400" : "bg-rose-300/45 dark:bg-white/25"
              )}
            />
          );
        })}
      </div>
      <span className={cn("text-[11px] font-medium tabular-nums shrink-0", mine ? "text-white/90" : "opacity-75")}>
        {duration}″
      </span>
    </div>
  );
}

function ChatImageLightbox({ src, en, onClose }: { src: string; en: boolean; onClose: () => void }) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <ModalLayer
      onClose={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ scale: 0.92, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.92, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="glass-strong glass-highlight rounded-3xl p-3 sm:p-4 max-w-4xl w-full flex flex-col gap-3"
      >
        <div className="flex items-center justify-end gap-1.5">
          <a
            href={src}
            download
            className="btn-glass text-xs py-1.5 px-3 inline-flex items-center gap-1"
          >
            <Download size={13} /> {en ? "Download" : "下载"}
          </a>
          <button
            type="button"
            data-initial-focus=""
            aria-label={en ? "Close" : "关闭"}
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-auto max-h-[78vh] grid place-items-center rounded-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={en ? "Chat image preview" : "聊天图片预览"}
            onClick={() => setZoomed((z) => !z)}
            className={cn(
              "rounded-2xl transition-transform duration-300 cursor-zoom-in",
              zoomed ? "max-h-none w-auto scale-125 cursor-zoom-out" : "max-h-[74vh] max-w-full object-contain"
            )}
          />
        </div>
      </motion.div>
    </ModalLayer>
  );
}

type FavRow = {
  id: string;
  targetType: "message" | "question";
  targetId: string;
  preview: string;
  previewEn?: string;
  subtext?: string;
  date?: string;
  href: string;
};

function FavoritesModal({
  en,
  onClose,
  onLocateMessage,
}: {
  en: boolean;
  onClose: () => void;
  onLocateMessage: (id: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "message" | "question">("all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<FavRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: filter });
      if (q.trim()) qs.set("q", q.trim());
      setRows(await request<FavRow[]>(`/api/favorites?${qs}`));
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [filter, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (item: FavRow) => {
    await request("/api/favorites", {
      method: "DELETE",
      body: JSON.stringify({ targetType: item.targetType, targetId: item.targetId }),
    });
    void load();
  };

  return (
    <ModalLayer onClose={onClose} className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        className="glass-strong glass-highlight rounded-t-3xl sm:rounded-3xl p-5 max-w-md w-full max-h-[85dvh] flex flex-col gap-3"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-base inline-flex items-center gap-1.5">
            <Bookmark size={16} className="text-amber-500" />
            {en ? "My private favorites" : "我的私密收藏"}
          </h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10"><X size={18} /></button>
        </div>
        <div className="flex gap-1.5 text-xs">
          {(["all", "message", "question"] as const).map(t => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={cn("px-3 py-1 rounded-full", filter === t ? "bg-rose-400 text-white" : "glass-light")}
            >
              {t === "all" ? (en ? "All" : "全部") : t === "message" ? (en ? "Chat" : "悄悄话") : (en ? "Q&A" : "问答")}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder={en ? "Search favorites…" : "搜索收藏内容…"}
          className="input-glass text-xs"
        />
        <div className="flex-1 overflow-y-auto space-y-2 min-h-[120px]">
          {loading && <p className="text-xs opacity-60">{en ? "Loading…" : "加载中…"}</p>}
          {!loading && rows.length === 0 && (
            <p className="text-xs opacity-60 text-center py-6">{en ? "No saved items." : "还没有收藏内容。"}</p>
          )}
          {rows.map(item => (
            <div key={item.id} className="glass-light rounded-2xl p-3 text-xs space-y-1">
              <div className="font-medium break-words">{en && item.previewEn ? item.previewEn : item.preview}</div>
              {item.subtext && <p className="opacity-70 break-words">{item.subtext}</p>}
              <div className="flex items-center justify-between pt-1">
                <span className="text-[10px] opacity-55">
                  {item.targetType === "message" ? (en ? "Chat" : "悄悄话") : `${en ? "Q&A" : "问答"} ${item.date ?? ""}`}
                </span>
                <div className="flex gap-2">
                  {item.targetType === "message" ? (
                    <button type="button" onClick={() => onLocateMessage(item.targetId)} className="text-rose-500 hover:underline">
                      {en ? "Locate" : "定位"}
                    </button>
                  ) : (
                    <Link href={item.href} onClick={onClose} className="text-rose-500 hover:underline">
                      {en ? "Open" : "查看"}
                    </Link>
                  )}
                  <button type="button" onClick={() => void remove(item)} className="opacity-60 hover:opacity-100">
                    {en ? "Remove" : "取消收藏"}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    </ModalLayer>
  );
}

function PendingMessageBubble({
  item,
  en,
  onRetry,
  onCancel,
  onCopy,
}: {
  item: OutboxMessage;
  en: boolean;
  onRetry: () => void;
  onCancel: () => void;
  onCopy: () => void;
}) {
  const statusLabel = {
    queued: en ? "Queued" : "等待同步",
    uploading: en ? "Uploading image…" : "图片上传中…",
    sending: en ? "Sending…" : "发送中…",
    uncertain: en ? "Checking delivery…" : "正在确认发送结果",
    failed: en ? "Failed" : "发送失败",
    paused_auth: en ? "Sign in to resume" : "登录后可继续发送",
    needs_edit: en ? "Needs edit" : "需修改内容",
  }[item.status];
  const isError = ["failed", "uncertain", "paused_auth", "needs_edit"].includes(item.status);
  return (
    <div className="flex justify-end items-end gap-1.5">
      {isError && (
        <div className="flex items-center gap-1 mb-1">
          {item.status !== "needs_edit" && item.status !== "paused_auth" && (
            <button type="button" title={en ? "Retry" : "重试"} onClick={onRetry} className="p-1.5 rounded-full bg-rose-100 dark:bg-rose-900/40 text-rose-500">
              <RotateCcw size={12} />
            </button>
          )}
          <button type="button" title={en ? "Copy" : "复制"} onClick={onCopy} className="p-1.5 rounded-full bg-white/60 dark:bg-white/10">
            <Copy size={12} />
          </button>
          <button type="button" title={en ? "Cancel" : "取消"} onClick={onCancel} className="p-1.5 rounded-full bg-white/60 dark:bg-white/10">
            <X size={12} />
          </button>
        </div>
      )}
      <div className="max-w-[75%] px-4 py-2.5 rounded-3xl rounded-br-md text-sm bg-rose-300/80 dark:bg-rose-700/60 text-white shadow-sm opacity-90">
        <div className="whitespace-pre-wrap break-words">{item.uploadedUrl ? "[图片]" : item.text}</div>
        <div className="text-[9px] mt-1 flex items-center justify-end gap-1 opacity-90">
          {isError && <AlertCircle size={10} />}
          <span>{statusLabel}</span>
        </div>
        {item.lastError && <div className="text-[9px] opacity-80 mt-0.5 text-right">{item.lastError}</div>}
      </div>
    </div>
  );
}

function BottleModal({ onClose, onPicked }: { onClose: () => void; onPicked: (b: Bottle) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const [text, setText] = useState("");
  const [picking, setPicking] = useState(false);
  const throwBottle = async () => {
    if (!text.trim() || picking) return;
    setPicking(true);
    const ok = await store.bottles.add(text.trim());
    setPicking(false);
    if (!ok) return;
    setText("");
    onClose();
  };
  const pick = async () => {
    if (picking || (text.trim() && !(await askConfirm(t("common.discard"))))) return;
    setPicking(true);
    try {
      const b = await store.bottles.pickRandom();
      if (b) { onPicked(b); onClose(); }
      else toast("info", t("chat.noBottle"));
    } catch { toast("error", "打捞失败，请稍后重试"); } finally {
      setPicking(false);
    }
  };

  return (
    <ModalLayer onClose={onClose} busy={picking}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ scale: 0.9 }}
        animate={{ scale: 1 }}
        exit={{ scale: 0.9 }}
        className="glass-strong glass-highlight rounded-3xl p-6 max-w-md w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Anchor className="text-sky-500" size={20} />
            <h2 className="font-bold text-lg">{t("chat.bottle")}</h2>
          </div>
          <button disabled={picking} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <p className="text-xs opacity-70 mb-3">{t("chat.bottleHint")}</p>
        <textarea maxLength={3000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("chat.placeholder")}
          className="input-glass min-h-[100px] resize-none"
        />
        <div className="flex gap-2 mt-3">
          <button disabled={picking} onClick={pick} className="btn-glass text-sm flex-1">
            {t("chat.pickBottle")}
          </button>
          <button onClick={throwBottle} className="btn-macaron text-sm flex-1" disabled={picking || !text.trim()}>
            {t("chat.bottle")}
          </button>
        </div>
      </motion.div>
    </ModalLayer>
  );
}

function PickedBottleModal({ bottle, onClose }: { bottle: Bottle; onClose: () => void }) {
  return (
    <ModalLayer onClose={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ scale: 0.5, rotate: -10 }}
        animate={{ scale: 1, rotate: 0 }}
        exit={{ scale: 0.5, rotate: 10 }}
        transition={{ type: "spring" }}
        className="glass-strong glass-highlight rounded-3xl p-6 max-w-md w-full text-center bg-gradient-to-br from-sky-100/80 to-cyan-100/80"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-5xl mb-3">🫙</div>
        <p className="font-medium text-base mb-2 leading-relaxed whitespace-pre-wrap break-words">{bottle.text}</p>
        <p className="text-xs opacity-60">{formatDate(bottle.createdAt)}</p>
        <button onClick={onClose} className="btn-macaron text-sm mt-4">
          ✨
        </button>
      </motion.div>
    </ModalLayer>
  );
}
