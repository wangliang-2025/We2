import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const d = await prisma.diary.findUnique({ where: { id: params.id } });
    if (!d || d.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    if (d.authorId !== me.id) throw new ApiError(403, "只能编辑自己的日记");
    const body = await req.json();
    const content = body.content !== undefined ? String(body.content).trim() : undefined;
    if (content !== undefined && content.length > 10000) throw new ApiError(400, "内容过长");
    return prisma.diary.update({
      where: { id: params.id },
      data: {
        title: body.title !== undefined ? String(body.title).slice(0, 200) : undefined,
        content: content,
        mood: body.mood ?? undefined,
        weather: body.weather !== undefined ? body.weather : undefined,
        privacy: body.privacy ?? undefined,
        unlockAt: body.privacy === "capsule" ? body.unlockAt || undefined : undefined,
      },
    });
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const d = await prisma.diary.findUnique({ where: { id: params.id } });
    if (!d || d.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    if (d.authorId !== me.id) throw new ApiError(403, "只能删自己的日记");
    await prisma.diary.delete({ where: { id: params.id } });
    return { ok: true };
  });
}
