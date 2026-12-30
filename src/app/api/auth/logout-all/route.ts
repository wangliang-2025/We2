import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, createSession } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const updated = await prisma.user.update({
      where: { id: me.id, tokenVersion: me.tokenVersion },
      data: { tokenVersion: { increment: 1 } },
    });
    await createSession({
      userId: me.id,
      coupleId: me.coupleId,
      role: me.role as "you" | "them",
      tokenVersion: updated.tokenVersion,
    });
    publish(me.coupleId, { type: "revoke", actorId: me.id });
    return { ok: true, message: "所有其他设备已登出" };
  });
}