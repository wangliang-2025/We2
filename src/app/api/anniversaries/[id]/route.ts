import { recycle } from "@/lib/trash";
import { anniversaryFields } from "@/lib/record-input";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const a = await prisma.anniversary.findUnique({ where: { id: params.id } });
    if (!a || a.coupleId !== me.coupleId) throw new ApiError(404, "找不到");
    const body = await req.json();
    const data = anniversaryFields({ ...a, ...body });
    const saved = await prisma.anniversary.update({
      where: { id: a.id },
      data: { ...data, remindedOn: data.date !== a.date || data.repeat !== a.repeat ? null : undefined },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => recycle(await requireUser(), "anniversary", params.id));
}
