import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const goal = await prisma.savingsGoal.findUnique({ where: { id: params.id } });
    if (!goal || goal.coupleId !== me.coupleId) throw new ApiError(404, "存钱目标不存在");

    const body = await req.json();
    const amountCents = Math.round(Number(body.amountCents));
    if (!Number.isFinite(amountCents) || amountCents < 1 || amountCents > 100_000_000) {
      throw new ApiError(400, "单笔存入金额无效");
    }
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 80) : null;

    const deposit = await prisma.savingsDeposit.create({
      data: {
        goalId: goal.id,
        coupleId: me.coupleId,
        userId: me.id,
        amountCents,
        note,
      },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return deposit;
  });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { searchParams } = new URL(req.url);
    const depositId = searchParams.get("depositId");

    if (depositId) {
      const dep = await prisma.savingsDeposit.findUnique({ where: { id: depositId } });
      if (!dep || dep.coupleId !== me.coupleId || dep.goalId !== params.id) {
        throw new ApiError(404, "存入记录不存在");
      }
      if (dep.userId !== me.id) throw new ApiError(403, "仅可撤回自己记录的存入");
      await prisma.savingsDeposit.delete({ where: { id: dep.id } });
      publish(me.coupleId, { type: "sync", actorId: me.id });
      return { ok: true };
    }

    const goal = await prisma.savingsGoal.findUnique({ where: { id: params.id } });
    if (!goal || goal.coupleId !== me.coupleId) throw new ApiError(404, "存钱目标不存在");
    await prisma.savingsGoal.delete({ where: { id: goal.id } });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return { ok: true };
  });
}
