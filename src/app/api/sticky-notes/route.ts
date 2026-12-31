import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";

const ALLOWED_COLORS = new Set(["pink", "lemon", "mint", "sky", "lilac"]);

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const notes = await prisma.stickyNote.findMany({
      where: { coupleId: me.coupleId },
      include: { author: { select: { id: true, name: true, avatar: true } } },
      orderBy: { updatedAt: "desc" },
      take: 12,
    });
    return notes.map((n) => ({
      id: n.id,
      content: n.content,
      color: n.color,
      authorId: n.authorId,
      authorName: n.author.name,
      authorAvatar: n.author.avatar,
      isMine: n.authorId === me.id,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }));
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) throw new ApiError(400, "便利贴内容不能为空");
    if (content.length > 160) throw new ApiError(400, "便利贴最多 160 字");

    const color = typeof body.color === "string" && ALLOWED_COLORS.has(body.color) ? body.color : "pink";
    const count = await prisma.stickyNote.count({ where: { coupleId: me.coupleId } });
    if (count >= 6) throw new ApiError(400, "冰箱贴最多保留 6 张，先撕掉旧的吧");

    const note = await prisma.stickyNote.create({
      data: { coupleId: me.coupleId, authorId: me.id, content, color },
      include: { author: { select: { id: true, name: true, avatar: true } } },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return {
      id: note.id,
      content: note.content,
      color: note.color,
      authorId: note.authorId,
      authorName: note.author.name,
      authorAvatar: note.author.avatar,
      isMine: true,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
    };
  });
}
