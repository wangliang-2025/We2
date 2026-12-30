import { imageName } from "@/lib/media";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { publish } from "@/lib/event-bus";
import { sendNotificationToPartner } from "@/lib/notify";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const before = req.nextUrl.searchParams.get("before");
    const beforeAt = req.nextUrl.searchParams.get("beforeAt");
    const album = req.nextUrl.searchParams.get("album");
    const id = req.nextUrl.searchParams.get("id");
    if (beforeAt && !Number.isFinite(Date.parse(beforeAt))) throw new ApiError(400, "时间无效");

    const filters: Record<string, unknown>[] = [{ coupleId: me.coupleId }];
    if (id) filters.push({ id });
    if (album === "默认相册") {
      filters.push({ OR: [{ album: null }, { album: "" }, { album }] });
    } else if (album !== null && album !== undefined) {
      filters.push({ album });
    }

    let usePrismaCursor = false;
    if (before) {
      const row = await prisma.photo.findUnique({
        where: { id: before, coupleId: me.coupleId },
        select: { createdAt: true },
      });
      const pivot = row?.createdAt ?? (beforeAt ? new Date(beforeAt) : null);
      if (pivot) {
        filters.push({ OR: [{ createdAt: { lt: pivot } }, { createdAt: pivot, id: { lt: before } }] });
      } else {
        usePrismaCursor = true;
      }
    }

    const photos = await prisma.photo.findMany({
      where: { AND: filters },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(usePrismaCursor && before ? { cursor: { id: before, coupleId: me.coupleId }, skip: 1 } : {}),
      take: 60,
    });
    return photos;
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { url, thumbnail, caption, location, album } = await req.json();
    const name = imageName(url, me.coupleId);
    if (!name || (thumbnail && imageName(thumbnail, me.coupleId, true) !== name)) {
      throw new ApiError(400, "图片路径无效");
    }
    const photo = await prisma.photo.create({
      data: {
        coupleId: me.coupleId,
        authorId: me.id,
        url,
        thumbnail: thumbnail || null,
        caption: caption || null,
        location: location || null,
        album: album || null,
      },
    });
    publish(me.coupleId, {
      type: "photo",
      actorId: me.id,
      payload: { id: photo.id },
    });
    sendNotificationToPartner(me, "photo", {
      title: `${me.name} 上传了新照片 📷`,
      body: photo.caption || "快去相册看看吧～",
      tag: "photo",
    }).catch(() => {});
    return photo;
  });
}
