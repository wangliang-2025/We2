import { NextRequest } from "next/server";
import { rm } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./uploads");

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const photo = await prisma.photo.findUnique({ where: { id: params.id } });
    if (!photo || photo.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    return prisma.photo.update({
      where: { id: params.id },
      data: {
        caption: body.caption ?? photo.caption,
        location: body.location ?? photo.location,
        album: body.album !== undefined ? body.album : undefined,
      },
    });
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const photo = await prisma.photo.findUnique({ where: { id: params.id } });
    if (!photo || photo.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    await prisma.photo.delete({ where: { id: params.id } });
    try {
      const urlParts = photo.url.split("/").filter(Boolean);
      if (urlParts.length >= 2) {
        const filename = urlParts[urlParts.length - 1];
        const coupleId = urlParts[urlParts.length - 2];
        const dir = path.join(UPLOAD_DIR, coupleId);
        await rm(path.join(dir, filename), { force: true }).catch(() => {});
        const thumbName = filename.replace(".webp", ".thumb.webp");
        await rm(path.join(dir, thumbName), { force: true }).catch(() => {});
      }
    } catch {}
    return { ok: true };
  });
}
