import { placeFields } from "@/lib/record-input";
import { publish } from "@/lib/event-bus";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser } from "@/lib/auth";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    return prisma.place.findMany({ where: { coupleId: me.coupleId } });
  });
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const saved = await prisma.place.create({
      data: { coupleId: me.coupleId, ...placeFields(body) },
    });
    publish(me.coupleId, { type: "sync", actorId: me.id });
    return saved;
  });
}
