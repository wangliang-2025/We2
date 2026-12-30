import type { Message } from "@prisma/client";
import { prisma } from "@/lib/db";
import { messageImage } from "@/lib/media";

export type ReplyPreview = {
  id: string;
  available: boolean;
  authorId?: string;
  preview?: string;
  isImage?: boolean;
};

export type MessageWithReply = Message & {
  replyTo?: ReplyPreview | null;
};

export function formatReplyPreview(target: Pick<Message, "id" | "authorId" | "text">): ReplyPreview {
  const isImage = Boolean(messageImage(target.text));
  return {
    id: target.id,
    available: true,
    authorId: target.authorId,
    isImage,
    preview: isImage ? "[图片]" : target.text.replace(/\s+/g, " ").trim().slice(0, 120),
  };
}

// 动态解析同小屋内被引用消息的当前状态；已删除仅返回 available: false，绝不保留原文副本。
export async function attachReplyMeta(coupleId: string, rows: Message[]): Promise<MessageWithReply[]> {
  const ids = Array.from(new Set(rows.map(r => r.replyToId).filter((id): id is string => Boolean(id))));
  if (!ids.length) return rows;
  const targets = await prisma.message.findMany({
    where: { coupleId, id: { in: ids } },
    select: { id: true, authorId: true, text: true },
  });
  const map = new Map(targets.map(t => [t.id, formatReplyPreview(t)]));
  return rows.map(r => {
    if (!r.replyToId) return r;
    const found = map.get(r.replyToId);
    return {
      ...r,
      replyTo: found ?? { id: r.replyToId, available: false },
    };
  });
}
