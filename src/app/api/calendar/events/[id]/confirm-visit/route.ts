import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

// 仅在用户显式确认到访后，才将关联地点从想去更新为已到访。
export async function POST(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const updatedPlace = await prisma.$transaction(async tx => {
      const ev = await tx.calendarEvent.findUnique({
        where: { id: params.id, coupleId: me.coupleId },
        select: { id: true, placeId: true, eventDate: true, status: true },
      });
      if (!ev) throw new ApiError(404, "日程不存在");
      if (ev.status !== "active") throw new ApiError(400, "已取消的日程无法确认到访");
      if (!ev.placeId) throw new ApiError(400, "该日程未关联地点");
      const place = await tx.place.findUnique({
        where: { id: ev.placeId, coupleId: me.coupleId },
      });
      if (!place) throw new ApiError(404, "关联的地点不存在");
      if (place.type === "visited") return place;
      return tx.place.update({
        where: { id: place.id },
        data: { type: "visited", visitDate: ev.eventDate },
      });
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return updatedPlace;
  });
}
