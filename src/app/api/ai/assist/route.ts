import { NextRequest } from "next/server";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { runFeatureAI } from "@/lib/ai";
import type { AIFeatureKey } from "@/lib/integration-types";

export const dynamic = "force-dynamic";

const ASSIST_PROMPTS: Record<Exclude<AIFeatureKey, "loveQuote" | "apology" | "reviewSummary">, string> = {
  diaryPolish: "请温柔润色下面的日记文字，保留原意和语气，直接输出润色后的正文：",
  loveLetter: "请根据下面的主题或片段，写一封真诚克制、不油腻的短情书（150字以内）：",
  anniversaryCopy: "请根据下面的纪念日信息，写一段温馨的纪念日寄语（60字以内）：",
  datePlan: "请根据下面的偏好和城市，给出一个贴心可执行的约会方案（3个小步骤）：",
  giftIdea: "请根据下面的偏好描述，推荐3个有心意的礼物思路：",
  comfort: "请以温柔陪伴的语气安慰对方，简洁真诚（80字以内）：",
};

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as {
      feature?: string;
      input?: string;
      confirmed?: boolean;
      preferenceIds?: unknown;
    };
    const feature = body.feature as keyof typeof ASSIST_PROMPTS;
    if (!feature || !(feature in ASSIST_PROMPTS)) {
      throw new ApiError(400, "不支持的辅助功能");
    }
    if (body.confirmed !== true) {
      throw new ApiError(400, "请先预览将发送的内容并确认外发", "CONFIRM_REQUIRED");
    }
    let text = typeof body.input === "string" ? body.input.trim() : "";

    // 若指定了偏好条目 ID，逐条复核同小屋及本人/已共享权限，严禁外发已撤销的偏好。
    if (body.preferenceIds !== undefined) {
      if (!Array.isArray(body.preferenceIds) || body.preferenceIds.length > 20) {
        throw new ApiError(400, "偏好条目选择无效");
      }
      const ids = Array.from(
        new Set(body.preferenceIds.filter((x): x is string => typeof x === "string" && x.trim().length > 0))
      );
      if (ids.length > 0) {
        const rows = await prisma.preferenceItem.findMany({
          where: {
            id: { in: ids },
            coupleId: me.coupleId,
            OR: [{ userId: me.id }, { shared: true }],
          },
          select: { id: true, category: true, label: true, value: true },
        });
        if (rows.length !== ids.length) {
          throw new ApiError(403, "所选偏好中包含已撤销共享或无权访问的条目，已阻止外发", "PREFERENCE_ACCESS_DENIED");
        }
        const prefSummary = rows.map(r => `${r.label}: ${r.value}`).join("；");
        text = text ? `${text}\n参考偏好：${prefSummary}` : `参考偏好：${prefSummary}`;
      }
    }

    if (!text || text.length > 4000) {
      throw new ApiError(400, "请输入 1–4000 字的内容");
    }
    const result = await runFeatureAI(
      me,
      feature,
      [
        { role: "system", content: ASSIST_PROMPTS[feature] },
        { role: "user", content: text },
      ],
      { temperature: 0.8, maxTokens: 320 }
    );
    if (!result.ok) {
      return {
        source: "original" as const,
        content: text,
        reason: result.reason,
      };
    }
    return {
      source: "ai" as const,
      content: result.content,
      provider: result.provider,
      model: result.model,
    };
  });
}
