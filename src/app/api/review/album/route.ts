import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function PUT(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as {
      periodKey?: unknown;
      coverPhotoId?: unknown;
      photoIds?: unknown;
    };
    const periodKey = typeof body.periodKey === "string" ? body.periodKey.trim() : "";
    if (!/^[1-9]\d{3}(?:-(?:0[1-9]|1[0-2]))?$/.test(periodKey)) {
      throw new ApiError(400, "周期标识无效");
    }
    if (!Array.isArray(body.photoIds) || body.photoIds.length > 30) {
      throw new ApiError(400, "回忆相册最多选择 30 张照片");
    }
    const ids = Array.from(
      new Set(body.photoIds.filter((x): x is string => typeof x === "string" && x.trim().length > 0))
    );
    const validPhotos = ids.length
      ? await prisma.photo.findMany({
          where: { coupleId: me.coupleId, id: { in: ids } },
          select: { id: true },
        })
      : [];
    const validSet = new Set(validPhotos.map(p => p.id));
    const filteredIds = ids.filter(id => validSet.has(id));
    const coverPhotoId =
      typeof body.coverPhotoId === "string" && validSet.has(body.coverPhotoId)
        ? body.coverPhotoId
        : filteredIds[0] ?? null;

    const saved = await prisma.reviewAlbum.upsert({
      where: {
        userId_coupleId_periodKey: {
          userId: me.id,
          coupleId: me.coupleId,
          periodKey,
        },
      },
      create: {
        userId: me.id,
        coupleId: me.coupleId,
        periodKey,
        coverPhotoId,
        photoIds: JSON.stringify(filteredIds),
      },
      update: {
        coverPhotoId,
        photoIds: JSON.stringify(filteredIds),
      },
    });
    return {
      periodKey: saved.periodKey,
      coverPhotoId: saved.coverPhotoId,
      photoIds: filteredIds,
    };
  });
}
