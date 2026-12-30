import { messageImage } from "@/lib/media";
import { attachReplyMeta } from "@/lib/messages-meta";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { publish } from "@/lib/event-bus";
import { sendNotificationToPartner } from "@/lib/notify";

const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const around = req.nextUrl.searchParams.get("around");
    if (around) {
      const target = await prisma.message.findUnique({
        where: { id: around, coupleId: me.coupleId },
      });
      if (!target) throw new ApiError(404, "原消息已不可用");
      const [older, newer] = await Promise.all([
        prisma.message.findMany({
          where: {
            coupleId: me.coupleId,
            OR: [{ createdAt: { lt: target.createdAt } }, { createdAt: target.createdAt, id: { lt: target.id } }],
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 30,
        }),
        prisma.message.findMany({
          where: {
            coupleId: me.coupleId,
            OR: [{ createdAt: { gt: target.createdAt } }, { createdAt: target.createdAt, id: { gt: target.id } }],
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 30,
        }),
      ]);
      return attachReplyMeta(me.coupleId, [...older.reverse(), target, ...newer]);
    }
    const clientMessageId = req.nextUrl.searchParams.get("clientMessageId");
    if (clientMessageId) {
      if (!CLIENT_ID_RE.test(clientMessageId)) throw new ApiError(400, "发送编号无效");
      const found = await prisma.message.findUnique({
        where: {
          coupleId_authorId_clientMessageId: {
            coupleId: me.coupleId,
            authorId: me.id,
            clientMessageId,
          },
        },
      });
      return found ? attachReplyMeta(me.coupleId, [found]) : [];
    }
    const since = req.nextUrl.searchParams.get("since");
    const sinceId = req.nextUrl.searchParams.get("sinceId");
    const before = req.nextUrl.searchParams.get("before");
    const beforeAt = req.nextUrl.searchParams.get("beforeAt");
    if (since && !Number.isFinite(Date.parse(since))) throw new ApiError(400, "时间无效");
    if (beforeAt && !Number.isFinite(Date.parse(beforeAt))) throw new ApiError(400, "时间无效");

    if (since) {
      const sinceDate = new Date(since);
      const where = sinceId
        ? {
            coupleId: me.coupleId,
            OR: [{ createdAt: { gt: sinceDate } }, { createdAt: sinceDate, id: { gt: sinceId } }],
          }
        : { coupleId: me.coupleId, createdAt: { gt: sinceDate } };
      const rows = await prisma.message.findMany({
        where,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 500,
      });
      return attachReplyMeta(me.coupleId, rows);
    }

    let where: Record<string, unknown> = { coupleId: me.coupleId };
    let usePrismaCursor = false;
    if (before) {
      const row = await prisma.message.findUnique({
        where: { id: before, coupleId: me.coupleId },
        select: { createdAt: true },
      });
      const pivot = row?.createdAt ?? (beforeAt ? new Date(beforeAt) : null);
      if (pivot) {
        where = {
          coupleId: me.coupleId,
          OR: [{ createdAt: { lt: pivot } }, { createdAt: pivot, id: { lt: before } }],
        };
      } else {
        usePrismaCursor = true;
      }
    }
    const list = await prisma.message.findMany({
      where,
      ...(usePrismaCursor && before ? { cursor: { id: before, coupleId: me.coupleId }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 500,
    });
    return attachReplyMeta(me.coupleId, list.reverse());
  });
}

function matchExisting(
  existing: { text: string; type: string; interactionType: string | null; replyToId: string | null },
  text: string,
  type: string,
  interactionType: string | null,
  replyToId: string | null
) {
  return (
    existing.text === text &&
    existing.type === type &&
    (existing.interactionType ?? null) === interactionType &&
    (existing.replyToId ?? null) === replyToId
  );
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    if (typeof body.text !== "string" || !body.text.trim()) throw new ApiError(400, "消息内容不能为空");
    if (body.text.length > 10000) throw new ApiError(400, "消息过长");

    const type = typeof body.type === "string" && body.type ? body.type : "text";
    const interactionType = typeof body.interactionType === "string" && body.interactionType ? body.interactionType : null;
    const rawClientId = body.clientMessageId;
    let clientMessageId: string | null = null;
    if (rawClientId !== undefined && rawClientId !== null && rawClientId !== "") {
      if (typeof rawClientId !== "string" || !CLIENT_ID_RE.test(rawClientId)) {
        throw new ApiError(400, "发送编号无效");
      }
      clientMessageId = rawClientId;
    }

    const rawReplyToId = body.replyToId;
    let replyToId: string | null = null;
    if (rawReplyToId !== undefined && rawReplyToId !== null && rawReplyToId !== "") {
      if (typeof rawReplyToId !== "string" || rawReplyToId.length > 64) {
        throw new ApiError(400, "引用消息编号无效");
      }
      replyToId = rawReplyToId;
    }

    if (clientMessageId) {
      const existing = await prisma.message.findUnique({
        where: {
          coupleId_authorId_clientMessageId: {
            coupleId: me.coupleId,
            authorId: me.id,
            clientMessageId,
          },
        },
      });
      if (existing) {
        if (!matchExisting(existing, body.text, type, interactionType, replyToId)) {
          throw new ApiError(409, "该发送编号已对应其他内容，请重新确认发送", "CLIENT_ID_CONFLICT");
        }
        return (await attachReplyMeta(me.coupleId, [existing]))[0];
      }
    }

    if (replyToId) {
      const target = await prisma.message.findUnique({
        where: { id: replyToId, coupleId: me.coupleId },
        select: { id: true },
      });
      if (!target) {
        throw new ApiError(404, "原消息已不可用，是否改为普通消息发送？", "REPLY_TARGET_UNAVAILABLE");
      }
    }

    let msg;
    try {
      msg = await prisma.message.create({
        data: {
          coupleId: me.coupleId,
          authorId: me.id,
          text: body.text,
          type,
          interactionType,
          clientMessageId,
          replyToId,
        },
      });
    } catch (err) {
      if (clientMessageId && (err as { code?: string })?.code === "P2002") {
        const existing = await prisma.message.findUnique({
          where: {
            coupleId_authorId_clientMessageId: {
              coupleId: me.coupleId,
              authorId: me.id,
              clientMessageId,
            },
          },
        });
        if (existing) {
          if (!matchExisting(existing, body.text, type, interactionType, replyToId)) {
            throw new ApiError(409, "该发送编号已对应其他内容，请重新确认发送", "CLIENT_ID_CONFLICT");
          }
          return (await attachReplyMeta(me.coupleId, [existing]))[0];
        }
      }
      throw err;
    }

    publish(me.coupleId, {
      type: "message",
      actorId: me.id,
      payload: {
        id: msg.id,
        clientMessageId: msg.clientMessageId ?? undefined,
        preview: messageImage(msg.text) ? "[图片]" : msg.text.slice(0, 50),
      },
    });
    // 异步通知对方（不阻塞响应）
    sendNotificationToPartner(
      me,
      "message",
      {
        title: `${me.name} 发消息了`,
        body: messageImage(msg.text) ? "[图片]" : msg.text.slice(0, 80),
        tag: "message",
        url: "/chat",
      },
      { eventId: "msg:" + msg.id }
    ).catch(() => {});
    return (await attachReplyMeta(me.coupleId, [msg]))[0];
  });
}

export async function DELETE() {
  return apiHandler(async () => {
    await requireUser();
    throw new ApiError(403, "不能清空双方的聊天记录");
  });
}
