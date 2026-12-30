import { recycle } from "@/lib/trash";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";


export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const photo = await prisma.photo.findUnique({ where: { id: params.id } });
    if (!photo || photo.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    const saved = await prisma.photo.update({
      where: { id: params.id },
      data: {
        caption: body.caption === "" ? null : body.caption,
        location: body.location === "" ? null : body.location,
        album: body.album === "" ? null : body.album,
      },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "photo", params.id));
}
