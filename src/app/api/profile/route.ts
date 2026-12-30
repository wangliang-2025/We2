import { seal, pushConfig } from "@/lib/integration-config";
import { requiredText } from "@/lib/record-input";
import { isDateOnly } from "@/lib/calendar";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { publish } from "@/lib/event-bus";

export { GET } from "../auth/me/route";

export async function PATCH(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    if (!me.couple) throw new ApiError(400, "未加入小屋");
    const body = await req.json();

    if ("startDate" in body && !isDateOnly(body.startDate)) throw new ApiError(400, "日期无效");
    const labels = { name: "昵称", avatar: "头像", status: "状态", cityA: "城市", cityB: "城市" };
    for (const [key, label] of Object.entries(labels)) {
      if (key in body) body[key] = requiredText(body[key], label, 100);
    }
    for (const key of ["statusText", "serverChanKey", "secret", "enabledNotifs"]) {
      if (body[key] != null && (typeof body[key] !== "string" || body[key].length > 2000)) {
        throw new ApiError(400, "资料格式无效");
      }
    }
    const userPatch: Record<string, unknown> = {};
    for (const key of ["name", "avatar", "status", "statusText", "serverChanKey", "enabledNotifs"]) {
      if (key in body) userPatch[key] = body[key];
    }
    // 旧版客户端仍可用原字段保存，新客户端统一使用 integrations。
    if ("serverChanKey" in body) {
      userPatch.serverChanKey = body.serverChanKey?.trim()
        ? seal(me.id, "serverChan", pushConfig("serverChan", body.serverChanKey)) : null;
    }
    if ("status" in body || "statusText" in body) {
      userPatch.statusUpdatedAt = new Date();
    }

    const couplePatch: Record<string, unknown> = {};
    for (const key of ["startDate", "cityA", "cityB", "secret"]) {
      if (key in body) couplePatch[key] = body[key];
    }

    if (couplePatch.startDate && couplePatch.startDate !== me.couple.startDate) couplePatch.anniversarySent = null;
    const ops = [];
    if (Object.keys(userPatch).length > 0) {
      ops.push(prisma.user.update({ where: { id: me.id }, data: userPatch }));
    }
    if (Object.keys(couplePatch).length > 0) {
      ops.push(prisma.couple.update({ where: { id: me.couple.id }, data: couplePatch }));
    }
    if (ops.length > 0) {
      await prisma.$transaction(ops);
      publish(me.coupleId, { type: "status", actorId: me.id });
    }

    return { ok: true };
  });
}

export const dynamic = "force-dynamic";
