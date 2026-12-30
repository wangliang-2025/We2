import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { isInteractTargetType, resolveInteractableTarget } from "@/lib/interactions";
import { sendNotificationToPartner } from "@/lib/notify";

export const dynamic = "force-dynamic";

const CLIENT_OP_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const targetType = req.nextUrl.searchParams.get("targetType");
    const targetId = req.nextUrl.searchParams.get("targetId") ?? "";
    const cursor = req.nextUrl.searchParams.get("cursor");
    const limitRaw = Number(req.nextUrl.searchParams.get("limit") ?? 20);
    const limit = Number.isInteger(limitRaw) && limitRaw >= 1 && limitRaw <= 50 ? limitRaw : 20;

    if (!isInteractTargetType(targetType) || !targetId.trim()) {
      throw new ApiError(400, "评论目标无效");
    }

    const access = await resolveInteractableTarget(me, targetType, targetId, "read");
    if (!access.allowed) {
      return { allowed: false, count: 0, items: [], hasMore: false, nextCursor: null };
    }

    let cursorDate: Date | null = null;
    if (cursor) {
      const cRow = await prisma.entryComment.findUnique({
        where: { id: cursor, coupleId: me.coupleId },
        select: { createdAt: true },
      });
      if (cRow) cursorDate = cRow.createdAt;
    }

    const [activeCount, parents, users] = await Promise.all([
      prisma.entryComment.count({
        where: { coupleId: me.coupleId, targetType, targetId, deleted: false },
      }),
      prisma.entryComment.findMany({
        where: {
          coupleId: me.coupleId,
          targetType,
          targetId,
          parentId: null,
          ...(cursor && cursorDate
            ? { OR: [{ createdAt: { gt: cursorDate } }, { createdAt: cursorDate, id: { gt: cursor } }] }
            : {}),
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: limit + 1,
      }),
      prisma.user.findMany({
        where: { coupleId: me.coupleId },
        select: { id: true, name: true, avatar: true },
      }),
    ]);

    const hasMore = parents.length > limit;
    const pageParents = hasMore ? parents.slice(0, limit) : parents;
    const parentIds = pageParents.map(p => p.id);
    const replies = parentIds.length
      ? await prisma.entryComment.findMany({
          where: {
            coupleId: me.coupleId,
            targetType,
            targetId,
            parentId: { in: parentIds },
            deleted: false,
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        })
      : [];

    const userMap = new Map(users.map(u => [u.id, u]));
    const replyMap = new Map<string, typeof replies>();
    for (const r of replies) {
      if (!r.parentId) continue;
      const arr = replyMap.get(r.parentId) ?? [];
      arr.push(r);
      replyMap.set(r.parentId, arr);
    }

    const format = (row: (typeof pageParents)[number]) => {
      const author = userMap.get(row.authorId);
      return {
        id: row.id,
        authorId: row.authorId,
        authorName: row.deleted ? "" : author?.name ?? "",
        authorAvatar: row.deleted ? "" : author?.avatar ?? "",
        parentId: row.parentId,
        content: row.deleted ? "" : row.content,
        deleted: row.deleted,
        createdAt: row.createdAt.toISOString(),
        isMine: !row.deleted && row.authorId === me.id,
      };
    };

    const items = pageParents.map(p => ({
      ...format(p),
      replies: (replyMap.get(p.id) ?? []).map(format),
    }));

    return {
      allowed: true,
      count: activeCount,
      items,
      hasMore,
      nextCursor: hasMore ? pageParents.at(-1)?.id ?? null : null,
    };
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as Record<string, unknown>;
    const targetType = body.targetType;
    const targetId = typeof body.targetId === "string" ? body.targetId.trim() : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const parentId = typeof body.parentId === "string" && body.parentId.trim() ? body.parentId.trim() : null;
    const rawOp = body.clientOpId;
    let clientOpId: string | null = null;
    if (rawOp !== undefined && rawOp !== null && rawOp !== "") {
      if (typeof rawOp !== "string" || !CLIENT_OP_RE.test(rawOp)) {
        throw new ApiError(400, "操作编号无效");
      }
      clientOpId = rawOp;
    }

    if (!isInteractTargetType(targetType) || !targetId) {
      throw new ApiError(400, "评论目标无效");
    }
    if (!content) throw new ApiError(400, "评论内容不能为空");
    if (content.length > 500) throw new ApiError(400, "评论最多 500 字");

    const access = await resolveInteractableTarget(me, targetType, targetId, "write");

    if (parentId) {
      const parent = await prisma.entryComment.findUnique({
        where: { id: parentId, coupleId: me.coupleId },
      });
      if (
        !parent ||
        parent.targetType !== targetType ||
        parent.targetId !== targetId ||
        parent.parentId !== null ||
        parent.deleted
      ) {
        throw new ApiError(404, "回复的原评论已不可用");
      }
    }

    if (clientOpId) {
      const existing = await prisma.entryComment.findUnique({
        where: { coupleId_authorId_clientOpId: { coupleId: me.coupleId, authorId: me.id, clientOpId } },
      });
      if (existing) {
        if (existing.content !== content || existing.targetId !== targetId || (existing.parentId ?? null) !== parentId) {
          throw new ApiError(409, "操作编号已对应其他评论，请重试", "CLIENT_ID_CONFLICT");
        }
        return { ...existing, deduplicated: true, isMine: true };
      }
    }

    let created;
    try {
      created = await prisma.entryComment.create({
        data: {
          coupleId: me.coupleId,
          targetType,
          targetId,
          authorId: me.id,
          parentId,
          content,
          clientOpId,
        },
      });
    } catch (err) {
      if (clientOpId && (err as { code?: string })?.code === "P2002") {
        const existing = await prisma.entryComment.findUnique({
          where: { coupleId_authorId_clientOpId: { coupleId: me.coupleId, authorId: me.id, clientOpId } },
        });
        if (existing) return { ...existing, deduplicated: true, isMine: true };
      }
      throw err;
    }

    publish(me.coupleId, { type: "sync", actorId: me.id });

    const eventType = parentId ? "reply" : "comment";
    void sendNotificationToPartner(
      me,
      eventType,
      {
        title: parentId ? `${me.name} 回复了评论` : `${me.name} 留下了评论`,
        body: content.slice(0, 80),
        url: access.targetUrl,
        tag: `${eventType}-${created.id}`,
      },
      { eventId: `${eventType}:${created.id}` }
    ).catch(() => {});

    return {
      ...created,
      authorName: me.name,
      authorAvatar: me.avatar,
      isMine: true,
      deduplicated: false,
    };
  });
}
