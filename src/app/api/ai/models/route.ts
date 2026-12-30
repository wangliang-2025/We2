import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { fetchAvailableModels } from "@/lib/ai";
import { chatUrl, savedAI, savedAIBackup } from "@/lib/integration-config";
import { limitTests } from "@/lib/outbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    limitTests(me.id);
    const body = (await req.json()) as {
      slot?: "primary" | "backup";
      value?: string;
      apiKey?: string;
    };
    const slot = body.slot === "backup" ? "backup" : "primary";
    const providedKey = body.apiKey?.trim();
    const saved = slot === "backup" ? savedAIBackup(me) : savedAI(me);
    const url = body.value?.trim() ? chatUrl(body.value.trim()) : saved?.url;
    if (!url) throw new ApiError(400, "请先填写接口地址");
    if (!providedKey && saved?.url !== url) {
      throw new ApiError(400, "更换接口地址时请重新填写 API Key");
    }
    const apiKey = providedKey || saved?.apiKey;
    if (!apiKey) throw new ApiError(400, "请先填写 API Key");
    return fetchAvailableModels({ url, apiKey, timeoutMs: saved?.timeoutMs });
  });
}
