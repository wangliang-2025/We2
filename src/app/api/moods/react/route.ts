import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { isDateOnly } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { sendNotificationToPartner } from "@/lib/notify";

export const dynamic = "force-dynamic";

const CLIENT_OP_RE = /^[a-zA-Z0-9_-]{1,60}$/;
const REACTION_TEXT: Record<"hug" | "pat", string> = {
  hug: "给你一个抱抱 🤗",
  pat: "摸摸头，辛苦啦 🫳",
};

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const date = req.nextUrl.searchParams.get("date");
    if (!isDateOnly(date)) throw new ApiError(400, "日期格式无效");
    const list = await prisma.moodReaction.findMany({
      where: { coupleId: me.coupleId, date },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        date: true,
        targetUserId: true,
        senderId: true,
        kind: true,
        clientOpId: true,
        messageId: true,
        createdAt: true,
      },
    });
    return list;
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as Record<string, unknown>;
    const { date, kind, clientOpId } = body;
    if (!isDateOnly(date)) throw new ApiError(400, "日期格式无效");
    if (kind !== "hug" && kind !== "pat") throw new ApiError(400, "回应类型无效");
    if (typeof clientOpId !== "string" || !CLIENT_OP_RE.test(clientOpId)) {
      throw new ApiError(400, "操作编号无效");
    }

    const partner = await prisma.user.findFirst({
      where: { coupleId: me.coupleId, NOT: { id: me.id } },
      select: { id: true, role: true, name: true },
    });
    if (!partner) throw new ApiError(404, "当前小屋暂无另一位成员");

    // 确认对方当天有可见心情记录；回应本身不修改对方分数和备注。
    const moodEntry = await prisma.mood.findUnique({
      where: { coupleId_date: { coupleId: me.coupleId, date } },
      select: { yourMood: true, theirMood: true },
    });
    const partnerMood = partner.role === "you" ? moodEntry?.yourMood : moodEntry?.theirMood;
    if (partnerMood == null) {
      throw new ApiError(400, "对方当天还没有记录心情");
    }

    const text = REACTION_TEXT[kind];
    const clientMessageId = `mr_${clientOpId}`;

    let result: {
      reaction: {
        id: string;
        date: string;
        targetUserId: string;
        senderId: string;
        kind: string;
        clientOpId: string;
        messageId: string | null;
        createdAt: Date;
      };
      deduplicated: boolean;
    };

    try {
      result = await prisma.$transaction(async tx => {
        const existing = await tx.moodReaction.findUnique({
          where: {
            coupleId_senderId_clientOpId: {
              coupleId: me.coupleId,
              senderId: me.id,
              clientOpId,
            },
          },
        });
        if (existing) {
          if (
            existing.date !== date ||
            existing.kind !== kind ||
            existing.targetUserId !== partner.id
          ) {
            throw new ApiError(409, "操作编号已对应其他回应，请重试", "CLIENT_ID_CONFLICT");
          }
          return { reaction: existing, deduplicated: true };
        }

        let msg = await tx.message.findUnique({
          where: {
            coupleId_authorId_clientMessageId: {
              coupleId: me.coupleId,
              authorId: me.id,
              clientMessageId,
            },
          },
          select: { id: true },
        });
        if (!msg) {
          msg = await tx.message.create({
            data: {
              coupleId: me.coupleId,
              authorId: me.id,
              text,
              type: "interaction",
              interactionType: kind,
              clientMessageId,
            },
            select: { id: true },
          });
        }

        const reaction = await tx.moodReaction.create({
          data: {
            coupleId: me.coupleId,
            date,
            targetUserId: partner.id,
            senderId: me.id,
            kind,
            clientOpId,
            messageId: msg.id,
          },
        });
        return { reaction, deduplicated: false };
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== "P2002") throw err;
      const existing = await prisma.moodReaction.findUnique({
        where: {
          coupleId_senderId_clientOpId: {
            coupleId: me.coupleId,
            senderId: me.id,
            clientOpId,
          },
        },
      });
      if (!existing) throw err;
      if (
        existing.date !== date ||
        existing.kind !== kind ||
        existing.targetUserId !== partner.id
      ) {
        throw new ApiError(409, "操作编号已对应其他回应，请重试", "CLIENT_ID_CONFLICT");
      }
      result = { reaction: existing, deduplicated: true };
    }

    if (!result.deduplicated) {
      publish(me.coupleId, { type: "sync", actorId: me.id });
      await sendNotificationToPartner(
        me,
        "message",
        {
          title: me.name,
          body: text,
          url: "/chat",
          tag: `mood-react-${date}`,
        },
        { eventId: `mr:${me.id}:${clientOpId}` }
      ).catch(() => {});
    }

    return {
      ...result.reaction,
      deduplicated: result.deduplicated,
    };
  });
}
