import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import {
  cancelEventDeliveries,
  parseOffsets,
  serializeCalendarEvent,
  storedOffsets,
  validateEventInput,
} from "@/lib/calendar-events";

export const dynamic = "force-dynamic";

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const ev = await prisma.calendarEvent.findUnique({
      where: { id: params.id, coupleId: me.coupleId },
    });
    if (!ev) throw new ApiError(404, "日程不存在");
    const [pref, wish, place] = await Promise.all([
      prisma.eventReminderPref.findUnique({
        where: { userId_eventId: { userId: me.id, eventId: ev.id } },
      }),
      ev.wishId
        ? prisma.wish.findUnique({
            where: { id: ev.wishId, coupleId: me.coupleId },
            select: { id: true, text: true, done: true },
          })
        : null,
      ev.placeId
        ? prisma.place.findUnique({
            where: { id: ev.placeId, coupleId: me.coupleId },
            select: { id: true, name: true, type: true, visitDate: true },
          })
        : null,
    ]);
    return serializeCalendarEvent(ev, storedOffsets(pref?.offsets), { wish, place });
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as Record<string, unknown>;
    const hasOffsets = "reminderOffsets" in body;
    const nextOffsets = hasOffsets ? parseOffsets(body.reminderOffsets) : undefined;
    const baseVersion = body.baseVersion;
    if (baseVersion !== undefined && (!Number.isInteger(baseVersion) || (baseVersion as number) < 1)) {
      throw new ApiError(400, "版本号无效");
    }

    const result = await prisma.$transaction(async tx => {
      const existing = await tx.calendarEvent.findUnique({
        where: { id: params.id, coupleId: me.coupleId },
      });
      if (!existing) throw new ApiError(404, "日程不存在");

      // 仅更新本人提醒偏好时，不递增共享事件版本，也不触发编辑冲突
      const eventFieldKeys = [
        "kind",
        "title",
        "allDay",
        "eventDate",
        "localDate",
        "localTime",
        "startAt",
        "timezone",
        "dstChoice",
        "location",
        "notes",
        "status",
        "wishId",
        "placeId",
      ];
      const touchesEvent = eventFieldKeys.some(k => k in body);
      if (!touchesEvent && hasOffsets && nextOffsets) {
        await tx.eventReminderPref.upsert({
          where: { userId_eventId: { userId: me.id, eventId: existing.id } },
          create: {
            userId: me.id,
            eventId: existing.id,
            coupleId: me.coupleId,
            offsets: JSON.stringify(nextOffsets),
          },
          update: { offsets: JSON.stringify(nextOffsets) },
        });
        return { event: existing, offsets: nextOffsets };
      }

      if (baseVersion !== undefined && existing.version !== baseVersion) {
        const pref = await tx.eventReminderPref.findUnique({
          where: { userId_eventId: { userId: me.id, eventId: existing.id } },
        });
        throw new ApiError(409, "对方已修改了该日程，请刷新核对后重试", "CONFLICT", {
          current: serializeCalendarEvent(existing, storedOffsets(pref?.offsets)),
        });
      }

      const nextStatus = body.status === undefined ? existing.status : body.status;
      if (nextStatus !== "active" && nextStatus !== "cancelled") {
        throw new ApiError(400, "日程状态无效");
      }

      const merged: Record<string, unknown> = {
        kind: body.kind ?? existing.kind,
        title: body.title ?? existing.title,
        allDay: body.allDay ?? existing.allDay,
        eventDate: body.eventDate ?? existing.eventDate,
        localDate: body.localDate,
        localTime: body.localTime,
        startAt: "startAt" in body ? body.startAt : (!("localDate" in body) && !("localTime" in body) && !("allDay" in body) ? existing.startAt?.toISOString() : undefined),
        timezone: body.timezone ?? existing.timezone,
        dstChoice: body.dstChoice,
        location: "location" in body ? body.location : existing.location,
        notes: "notes" in body ? body.notes : existing.notes,
        wishId: "wishId" in body ? body.wishId : existing.wishId,
        placeId: "placeId" in body ? body.placeId : existing.placeId,
      };
      const validated = await validateEventInput(tx, me.coupleId, merged);

      const updated = await tx.calendarEvent.updateMany({
        where: { id: existing.id, coupleId: me.coupleId, version: existing.version },
        data: {
          ...validated,
          status: nextStatus,
          version: { increment: 1 },
        },
      });
      if (!updated.count) {
        const fresh = await tx.calendarEvent.findUnique({
          where: { id: existing.id, coupleId: me.coupleId },
        });
        throw new ApiError(409, "对方已修改了该日程，请刷新核对后重试", "CONFLICT", {
          current: fresh ? serializeCalendarEvent(fresh) : null,
        });
      }

      const scheduleChanged =
        validated.eventDate !== existing.eventDate ||
        validated.allDay !== existing.allDay ||
        (validated.startAt?.getTime() ?? null) !== (existing.startAt?.getTime() ?? null) ||
        nextStatus !== existing.status;
      if (scheduleChanged) {
        await cancelEventDeliveries(tx, me.coupleId, existing.id);
      }

      let offsets = nextOffsets;
      if (hasOffsets && nextOffsets) {
        await tx.eventReminderPref.upsert({
          where: { userId_eventId: { userId: me.id, eventId: existing.id } },
          create: {
            userId: me.id,
            eventId: existing.id,
            coupleId: me.coupleId,
            offsets: JSON.stringify(nextOffsets),
          },
          update: { offsets: JSON.stringify(nextOffsets) },
        });
      } else {
        const pref = await tx.eventReminderPref.findUnique({
          where: { userId_eventId: { userId: me.id, eventId: existing.id } },
        });
        offsets = storedOffsets(pref?.offsets);
      }

      const fresh = await tx.calendarEvent.findUnique({ where: { id: existing.id } });
      return { event: fresh!, offsets: offsets ?? [0, 1] };
    });

    publish(me.coupleId, { type: "sync", actorId: me.id });
    return serializeCalendarEvent(result.event, result.offsets);
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    await prisma.$transaction(async tx => {
      const existing = await tx.calendarEvent.findUnique({
        where: { id: params.id, coupleId: me.coupleId },
        select: { id: true },
      });
      if (!existing) throw new ApiError(404, "日程不存在");
      await cancelEventDeliveries(tx, me.coupleId, existing.id);
      await tx.calendarEvent.delete({ where: { id: existing.id } });
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
