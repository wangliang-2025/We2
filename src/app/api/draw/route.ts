import { NextRequest } from "next/server";
import { apiHandler, ApiError, requireUser } from "@/lib/auth";
import { publish } from "@/lib/event-bus";
import { isDrawAction } from "@/lib/drawing";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    const actions = body?.actions ?? [body];
    if (!Array.isArray(actions) || !actions.length || actions.length > 128 || !actions.every(isDrawAction)) {
      throw new ApiError(400, "画笔数据无效");
    }
    publish(me.coupleId, { type: "draw", actorId: me.id, payload: { actions } });
    return { ok: true };
  });
}
