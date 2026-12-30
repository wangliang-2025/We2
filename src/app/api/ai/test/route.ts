import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { requestCompletionWithMeta } from "@/lib/ai";
import { inputOf, personalAI } from "@/lib/integration-config";
import { limitTests, testConnection } from "@/lib/outbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    limitTests(me.id);
    const raw = (await req.json()) as Record<string, unknown>;
    const slot = raw.channel === "aiBackup" || raw.slot === "backup" ? "aiBackup" : "ai";
    const input = inputOf({ ...raw, channel: slot });
    if (input.channel !== "ai" && input.channel !== "aiBackup") {
      throw new ApiError(400, "请选择 AI 接口");
    }
    const existingField = slot === "aiBackup" ? me.aiBackupConfig : me.aiConfig;
    const useDefault = slot === "ai" && !existingField && !input.value && !input.apiKey && !input.model;
    const config = useDefault ? null : personalAI(me, input, slot);
    return testConnection(
      async () => {
        const res = await requestCompletionWithMeta(
          config,
          [{ role: "user", content: "Reply with OK." }],
          { test: true, maxTokens: 32 }
        );
        return res.model;
      },
      "已收到模型的有效回复。",
      config?.model
    );
  });
}
