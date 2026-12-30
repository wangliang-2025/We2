import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { runFeatureAI } from "@/lib/ai";
import { computeReviewReport } from "@/lib/review";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as {
      type?: string;
      period?: string;
      confirmed?: boolean;
    };
    const report = await computeReviewReport(me, body.type, body.period, "share");
    if (body.confirmed !== true) {
      throw new ApiError(400, "请先预览将发送的脱敏统计摘要并确认外发", "CONFIRM_REQUIRED");
    }

    const totalActivity =
      report.stats.photos +
      report.stats.diaries +
      report.stats.messages +
      report.stats.places +
      report.stats.wishes +
      report.stats.questions;

    // 空数据不虚构故事，也不发起外部 AI 请求
    if (totalActivity === 0) {
      return {
        source: "local" as const,
        content: report.summary.text,
        reason: "当前周期暂无记录，已使用本地摘要",
      };
    }

    // 仅传递脱敏后的统计数字与公开标题，严禁上传聊天原文、私密日记或精确坐标
    const safeDigest = [
      `周期：${report.period.periodKey}${report.period.isPartial ? `（${report.period.startDate} 至 ${report.period.clippedEndDate}）` : ""}`,
      `统计：相伴 ${report.stats.togetherDays} 天，照片 ${report.stats.photos} 张，公开日记 ${report.stats.diaries} 篇，消息 ${report.stats.messages} 条，到访 ${report.stats.places} 处，完成心愿 ${report.stats.wishes} 个，共同问答 ${report.stats.questions} 道。`,
      report.sources.places.length ? `到访地名：${report.sources.places.slice(0, 8).map(p => p.name).join("、")}` : "",
      report.sources.wishes.length ? `完成心愿：${report.sources.wishes.slice(0, 8).map(w => w.text).join("、")}` : "",
    ].filter(Boolean).join("\n");

    const ai = await runFeatureAI(
      me,
      "reviewSummary",
      [
        {
          role: "system",
          content: "请严格基于用户提供的真实统计和名称，写一段 80–140 字的温柔克制回忆小结。不得虚构未提及的事件、地点、天气或对话。",
        },
        { role: "user", content: safeDigest },
      ],
      { temperature: 0.6, maxTokens: 240 }
    );
    if (!ai.ok) {
      return {
        source: "local" as const,
        content: report.summary.text,
        reason: ai.reason,
      };
    }
    return {
      source: "ai" as const,
      content: ai.content,
      provider: ai.provider,
      model: ai.model,
    };
  });
}
