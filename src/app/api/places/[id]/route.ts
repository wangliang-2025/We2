import { recycle } from "@/lib/trash";
import { placeFields } from "@/lib/record-input";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const where = { id: params.id, coupleId: me.coupleId };
    const saved = await prisma.$transaction(async tx => {
      const place = await tx.place.findUnique({ where });
      if (!place) throw new ApiError(404, "找不到地点");
      const hasCoords = "latitude" in body || "longitude" in body;
      const hasMeta = ["name", "notes", "type", "emoji", "visitDate"].some(key => key in body);
      if (!hasCoords && !hasMeta) {
        throw new ApiError(400, "请提供要修改的内容");
      }
      if (hasCoords && !hasMeta) {
        const { latitude, longitude } = body;
        if ((latitude === null || latitude === undefined) && (longitude === null || longitude === undefined)) {
          return tx.place.update({ where, data: { latitude: null, longitude: null } });
        }
        if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
            typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
          throw new ApiError(400, "地点坐标无效");
        }
        return tx.place.update({ where, data: { latitude, longitude } });
      }
      return tx.place.update({ where, data: placeFields({ ...place, ...body }) });
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "place", params.id));
}
