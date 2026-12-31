"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessageSquare, Reply, Send, Trash2, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { createClientMessageId } from "@/lib/offline-store";
import { formatDate } from "@/lib/utils";

type CommentItem = {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  parentId: string | null;
  content: string;
  deleted: boolean;
  createdAt: string;
  isMine: boolean;
  replies?: CommentItem[];
};

type CommentListRes = {
  allowed: boolean;
  count: number;
  items: CommentItem[];
  hasMore: boolean;
  nextCursor: string | null;
};

export function CommentPanel({
  targetType,
  targetId,
  defaultOpen = false,
}: {
  targetType: "photo" | "diary";
  targetId: string;
  defaultOpen?: boolean;
}) {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [open, setOpen] = useState(defaultOpen);
  const [data, setData] = useState<CommentListRes | null>(null);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<CommentItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const opRef = useRef<{ text: string; parentId: string | null; id: string } | null>(null);

  const load = useCallback(
    async (cursor?: string | null) => {
      setLoading(true);
      setError("");
      try {
        const q = new URLSearchParams({ targetType, targetId, limit: "20" });
        if (cursor) q.set("cursor", cursor);
        const res = await request<CommentListRes>(`/api/comments?${q}`);
        setData(prev =>
          cursor && prev
            ? { ...res, items: [...prev.items, ...res.items] }
            : res
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : en ? "Failed to load comments" : "评论加载失败");
      } finally {
        setLoading(false);
      }
    },
    [targetType, targetId, en]
  );

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    const parentId = replyTo?.id ?? null;
    const clientOpId =
      opRef.current && opRef.current.text === trimmed && opRef.current.parentId === parentId
        ? opRef.current.id
        : createClientMessageId().slice(0, 48);
    opRef.current = { text: trimmed, parentId, id: clientOpId };

    try {
      await request("/api/comments", {
        method: "POST",
        body: JSON.stringify({
          targetType,
          targetId,
          content: trimmed,
          parentId,
          clientOpId,
        }),
      });
      opRef.current = null;
      setText("");
      setReplyTo(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Failed to send, retry to keep safe" : "发送失败，保留内容可直接重试");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!(await askConfirm(en ? "Delete this comment?" : "确定删除这条评论吗？"))) return;
    setBusy(true);
    setError("");
    try {
      await request(`/api/comments/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Delete failed" : "删除失败");
    } finally {
      setBusy(false);
    }
  };

  if (data && !data.allowed) return null;

  return (
    <div className="pt-2 border-t border-white/25 dark:border-white/10">
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="text-xs opacity-75 hover:opacity-100 inline-flex items-center gap-1.5"
      >
        <MessageSquare size={13} />
        {open
          ? en ? "Hide comments" : "收起评论"
          : en ? `Comments${data ? ` (${data.count})` : ""}` : `评论${data ? `（${data.count}）` : ""}`}
      </button>

      {open && (
        <div className="mt-2.5 space-y-2.5">
          {loading && !data && <p className="text-xs opacity-60">{en ? "Loading…" : "加载中…"}</p>}
          {data && data.items.length === 0 && (
            <p className="text-xs opacity-55">{en ? "No comments yet." : "还没有留言，来写第一句吧。"}</p>
          )}
          <div className="space-y-2">
            {data?.items.map(item => (
              <div key={item.id} className="rounded-xl bg-white/35 dark:bg-white/10 p-2.5 text-xs space-y-1.5">
                {item.deleted ? (
                  <p className="italic opacity-55">{en ? "Comment deleted" : "原评论已删除"}</p>
                ) : (
                  <div className="flex items-start gap-2">
                    <span className="text-sm shrink-0">{item.authorAvatar || "💌"}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium">{item.authorName}</span>
                        <span className="text-[10px] opacity-55">{formatDate(item.createdAt, true).slice(5)}</span>
                      </div>
                      <p className="mt-0.5 whitespace-pre-wrap break-words">{item.content}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={en ? "Reply" : "回复"}
                        onClick={() => setReplyTo(item)}
                        className="p-1 opacity-60 hover:opacity-100"
                      >
                        <Reply size={12} />
                      </button>
                      {item.isMine && (
                        <button
                          type="button"
                          aria-label={en ? "Delete" : "删除"}
                          disabled={busy}
                          onClick={() => void remove(item.id)}
                          className="p-1 opacity-60 hover:text-rose-500 hover:opacity-100"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {item.replies && item.replies.length > 0 && (
                  <div className="pl-5 space-y-1.5 border-l border-rose-300/40">
                    {item.replies.map(r => (
                      <div key={r.id} className="flex items-start gap-1.5">
                        <span className="text-xs shrink-0">{r.authorAvatar || "💌"}</span>
                        <div className="flex-1 min-w-0">
                          <span className="font-medium mr-1.5">{r.authorName}</span>
                          <span className="whitespace-pre-wrap break-words">{r.content}</span>
                        </div>
                        {r.isMine && (
                          <button
                            type="button"
                            aria-label={en ? "Delete" : "删除"}
                            disabled={busy}
                            onClick={() => void remove(r.id)}
                            className="p-0.5 opacity-60 hover:text-rose-500"
                          >
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {data?.hasMore && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void load(data.nextCursor)}
              className="btn-glass text-[11px]"
            >
              {en ? "Load more" : "加载更多评论"}
            </button>
          )}

          {replyTo && (
            <div className="flex items-center gap-1.5 text-[11px] bg-rose-400/15 px-2.5 py-1 rounded-full">
              <span className="truncate flex-1">
                {en ? `Replying to ${replyTo.authorName}` : `回复 ${replyTo.authorName}`}：{replyTo.content.slice(0, 30)}
              </span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label={en ? "Cancel reply" : "取消回复"}>
                <X size={12} />
              </button>
            </div>
          )}

          <div className="flex gap-1.5">
            <input
              value={text}
              maxLength={500}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && void send()}
              placeholder={en ? "Write a comment…" : "写下评论…"}
              className="input-glass text-xs py-1.5 flex-1 min-w-0"
            />
            <button
              type="button"
              disabled={busy || !text.trim()}
              onClick={() => void send()}
              className="btn-macaron text-xs px-3 disabled:opacity-50"
              aria-label={en ? "Send comment" : "发送评论"}
            >
              <Send size={13} />
            </button>
          </div>
          {error && <p role="alert" className="text-[11px] text-rose-500">{error}</p>}
        </div>
      )}
    </div>
  );
}
