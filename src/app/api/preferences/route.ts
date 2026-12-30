import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";
import { PREFERENCE_CATEGORIES } from "@/lib/preferences";
import { optionalText, requiredText } from "@/lib/record-input";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const [mine, partnerShared] = await Promise.all([
      prisma.preferenceItem.findMany({
        where: { userId: me.id, coupleId: me.coupleId },
        orderBy: [{ category: "asc" }, { createdAt: "desc" }],
      }),
      prisma.preferenceItem.findMany({
        where: { coupleId: me.coupleId, userId: { not: me.id }, shared: true },
        orderBy: [{ category: "asc" }, { createdAt: "desc" }],
      }),
    ]);
    return { mine, partnerShared };
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as Record<string, unknown>;
    const category = body.category ?? "like";
    if (typeof category !== "string" || !(PREFERENCE_CATEGORIES as readonly string[]).includes(category)) {
      throw new ApiError(400, "偏好分类无效");
    }
    const label = requiredText(body.label, "偏好项", 80);
    const value = requiredText(body.value, "内容", 300);
    const note = optionalText(body.note, 1000);
    // 新条目默认仅自己可见，须用户显式开启共享。
    const shared = body.shared === true;
    const item = await prisma.preferenceItem.create({
      data: {
        userId: me.id,
        coupleId: me.coupleId,
        category,
        label,
        value,
        note,
        shared,
      },
    });
    if (shared) publish(me.coupleId, { type: "sync", actorId: me.id });
    return item;
  });
}
