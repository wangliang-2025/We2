import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { optionalText, requiredText } from "@/lib/record-input";
import { PREFERENCE_CATEGORIES } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export async function GET(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const item = await prisma.preferenceItem.findUnique({
      where: { id: params.id, coupleId: me.coupleId },
    });
    if (!item || (item.userId !== me.id && !item.shared)) {
      throw new ApiError(404, "偏好条目不存在或已停止共享");
    }
    return item;
  });
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const existing = await prisma.preferenceItem.findUnique({
      where: { id: params.id, coupleId: me.coupleId },
    });
    if (!existing || existing.userId !== me.id) {
      throw new ApiError(404, "只能修改自己的偏好条目");
    }
    const body = (await req.json()) as Record<string, unknown>;
    const category = body.category === undefined ? existing.category : body.category;
    if (typeof category !== "string" || !(PREFERENCE_CATEGORIES as readonly string[]).includes(category)) {
      throw new ApiError(400, "偏好分类无效");
    }
    const label = body.label === undefined ? existing.label : requiredText(body.label, "偏好项", 80);
    const value = body.value === undefined ? existing.value : requiredText(body.value, "内容", 300);
    const note = "note" in body ? optionalText(body.note, 1000) : existing.note;
    if (body.shared !== undefined && typeof body.shared !== "boolean") {
      throw new ApiError(400, "共享设置无效");
    }
    const shared = body.shared === undefined ? existing.shared : body.shared;
    const saved = await prisma.preferenceItem.update({
      where: { id: existing.id },
      data: { category, label, value, note, shared },
    });
    if (existing.shared || saved.shared) publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const existing = await prisma.preferenceItem.findUnique({
      where: { id: params.id, coupleId: me.coupleId },
      select: { id: true, userId: true, shared: true },
    });
    if (!existing || existing.userId !== me.id) {
      throw new ApiError(404, "只能删除自己的偏好条目");
    }
    await prisma.preferenceItem.delete({ where: { id: existing.id } });
    if (existing.shared) publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
