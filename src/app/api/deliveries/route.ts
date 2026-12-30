import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { deliver, retryDue } from "@/lib/notify";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    return prisma.delivery.findMany({
      where: { userId: me.id, coupleId: me.coupleId },
      select: {
        id: true,
        state: true,
        type: true,
        channel: true,
        attempts: true,
        errorCode: true,
        deferredUntil: true,
        targetUrl: true,
        createdAt: true,
        retryAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  });
}

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { id } = await req.json();
    if (id === undefined) await retryDue(me.coupleId);
    else {
      if (typeof id !== "string") throw new ApiError(400, "编号无效");
      const changed = await prisma.delivery.updateMany({
        where: {
          id,
          userId: me.id,
          coupleId: me.coupleId,
          state: { in: ["retry", "failed", "uncertain"] },
        },
        data: { state: "pending", attempts: 0, retryAt: new Date(), errorCode: null },
      });
      if (!changed.count) throw new ApiError(409, "没有可补发的通知");
      await deliver(id);
    }
    return { ok: true };
  });
}
