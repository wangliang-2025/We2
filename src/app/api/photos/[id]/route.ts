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
    const data: { caption?: string | null; location?: string | null; album?: string | null; createdAt?: Date } = {};
    if ("caption" in body) data.caption = body.caption === "" ? null : body.caption;
    if ("location" in body) data.location = body.location === "" ? null : body.location;
    if ("album" in body) data.album = body.album === "" ? null : body.album;
    if (typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      const dt = new Date(`${body.date}T12:00:00.000Z`);
      if (!Number.isNaN(dt.getTime())) data.createdAt = dt;
    }
    const saved = await prisma.photo.update({
      where: { id: params.id },
      data,
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "photo", params.id));
}
