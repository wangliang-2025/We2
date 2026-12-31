import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";

const ALLOWED_COLORS = new Set(["pink", "lemon", "mint", "sky", "lilac"]);

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const existing = await prisma.stickyNote.findUnique({ where: { id: params.id } });
    if (!existing || existing.coupleId !== me.coupleId) throw new ApiError(404, "便利贴不存在");

    const body = await req.json();
    const data: { content?: string; color?: string; authorId?: string } = {};
    if (typeof body.content === "string") {
      const trimmed = body.content.trim();
      if (!trimmed) throw new ApiError(400, "便利贴内容不能为空");
      if (trimmed.length > 160) throw new ApiError(400, "便利贴最多 160 字");
      data.content = trimmed;
      data.authorId = me.id;
    }
    if (typeof body.color === "string" && ALLOWED_COLORS.has(body.color)) {
      data.color = body.color;
    }

    const saved = await prisma.stickyNote.update({
      where: { id: params.id },
      data,
      include: { author: { select: { id: true, name: true, avatar: true } } },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return {
      id: saved.id,
      content: saved.content,
      color: saved.color,
      authorId: saved.authorId,
      authorName: saved.author.name,
      authorAvatar: saved.author.avatar,
      isMine: saved.authorId === me.id,
      createdAt: saved.createdAt.toISOString(),
      updatedAt: saved.updatedAt.toISOString(),
    };
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const existing = await prisma.stickyNote.findUnique({ where: { id: params.id } });
    if (!existing || existing.coupleId !== me.coupleId) throw new ApiError(404, "便利贴不存在");
    await prisma.stickyNote.delete({ where: { id: params.id } });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
