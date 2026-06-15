import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { publish } from "@/lib/event-bus";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    publish(me.coupleId, {
      type: "draw",
      actorId: me.id,
      payload: body,
    });
    return { ok: true };
  });
}