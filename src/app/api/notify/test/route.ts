import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { inputOf, pushConfig, savedPush } from "@/lib/integration-config";
import { limitTests, testConnection } from "@/lib/outbound";
import { sendPush } from "@/lib/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    limitTests(me.id);
    const raw = await req.text();
    const input = inputOf(raw ? JSON.parse(raw) : { channel: "serverChan" });
    const { channel } = input;
    if (channel === "ai" || channel === "aiBackup") throw new ApiError(400, "请选择推送渠道");
    if (input.token && !input.value?.trim()) throw new ApiError(400, "更换令牌时请重新填写主题链接");
    const config = input.value?.trim() ? pushConfig(channel, input.value, input.token) : savedPush(me, channel);
    return testConnection(() => sendPush(channel, config, {
      title: "我们的小屋 · 测试通知",
      body: "收到这条消息说明通知已送达 💕 " + new Date().toISOString(),
    }), "推送服务已接受请求，请在设备上确认是否收到。");
  });
}
