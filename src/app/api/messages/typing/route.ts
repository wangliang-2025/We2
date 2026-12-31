import { apiHandler, requireUser } from "@/lib/auth";
import { publish } from "@/lib/event-bus";

// 纯内存实时广播「正在输入」状态，不落库、不触发全量同步
export async function POST() {
  return apiHandler(async () => {
    const me = await requireUser();
    publish(me.coupleId, {
      type: "typing",
      actorId: me.id,
      payload: { name: me.name },
    });
    return { ok: true };
  });
}
