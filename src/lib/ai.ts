// 多 provider 的 AI 抽象层
// 支持：openai / deepseek / zhipu / kimi / qwen / custom（任何 OpenAI 兼容协议）

import type { User } from "@prisma/client";
import { ApiError } from "./auth";
import { homeToday } from "./calendar";
import { prisma } from "./db";
import {
  modelsUrl,
  parseAIPrefs,
  savedAI,
  savedAIBackup,
  type AIConfig,
} from "./integration-config";
import type { AIFeatureKey, AIUsageSummary } from "./integration-types";
import { getExternal, postExternal } from "./outbound";
import { generateLoveQuote } from "./love-quotes";

type Provider = "openai" | "deepseek" | "zhipu" | "kimi" | "qwen" | "custom" | "";

const presets: Record<Exclude<Provider, "" | "custom">, { baseUrl: string; defaultModel: string }> = {
  openai: { baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini" },
  deepseek: { baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat" },
  zhipu: { baseUrl: "https://open.bigmodel.cn/api/paas/v4", defaultModel: "glm-4-flash" },
  kimi: { baseUrl: "https://api.moonshot.cn/v1", defaultModel: "moonshot-v1-8k" },
  qwen: {
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-turbo",
  },
};

function getConfig() {
  const provider = (process.env.AI_PROVIDER || "") as Provider;
  const apiKey = process.env.AI_API_KEY || "";
  if (!provider || !apiKey) return null;

  let baseUrl = process.env.AI_BASE_URL;
  let model = process.env.AI_MODEL;

  if (provider !== "custom" && presets[provider]) {
    baseUrl = baseUrl || presets[provider].baseUrl;
    model = model || presets[provider].defaultModel;
  }

  if (!baseUrl) return null;
  if (!model) model = "gpt-4o-mini";

  return { provider, apiKey, baseUrl, model };
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

type Viewer = Pick<User, "id" | "coupleId" | "aiConfig" | "aiBackupConfig" | "aiPrefs" | "aiMode">;
type ChatOptions = { temperature?: number; maxTokens?: number; test?: boolean };

export type CompletionResult = {
  content: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
};

export async function requestCompletionWithMeta(
  config: AIConfig | null,
  messages: ChatMessage[],
  opts: ChatOptions = {}
): Promise<CompletionResult> {
  // 管理员的环境变量独立使用，绝不将环境密钥与用户指定的地址组合。
  const server = config ? null : getConfig();
  if (!config && !server) {
    throw new ApiError(400, "请先配置 AI 接口", "NOT_CONFIGURED", {
      stage: "url_check",
      suggestion: "请填写有效的 HTTPS 接口地址、API Key 和模型名称。",
    });
  }
  const model = config?.model ?? server!.model;
  const timeoutMs = config?.timeoutMs ?? 18000;
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + (config?.apiKey ?? server!.apiKey),
  };
  const reasoning = /^(?:openai\/)?(?:o[134](?:-|$)|gpt-5(?:[.-]|$))/i.test(model);
  const modern = reasoning || new URL(config?.url ?? server!.baseUrl).hostname === "api.openai.com";
  const limit = opts.maxTokens ?? 200;
  const body = JSON.stringify({
    model,
    messages,
    stream: false,
    ...(reasoning ? {} : { temperature: opts.temperature ?? 0.9 }),
    [modern ? "max_completion_tokens" : "max_tokens"]: reasoning ? (opts.test ? 256 : 768) : limit,
  });

  let json: Record<string, unknown>;
  if (config) {
    json = await postExternal(config.url, body, headers, timeoutMs);
  } else {
    const base = server!.baseUrl.replace(/\/+$/, "");
    const endpoint = base.endsWith("/chat/completions") ? base : base + "/chat/completions";
    const res = await fetch(endpoint, {
      method: "POST",
      body,
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new ApiError(502, "服务器默认 AI 请求失败 (HTTP " + res.status + ")", "SERVER_ERROR", {
        stage: "response",
      });
    }
    json = (await res.json()) as Record<string, unknown>;
  }

  const choices = json?.choices as Array<{ message?: { content?: unknown } }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ApiError(
      502,
      "没有收到有效的对话内容，请检查模型及 Chat Completions 兼容性",
      "INVALID_RESPONSE",
      {
        stage: "response",
        suggestion: "请确认所选模型支持 OpenAI Chat Completions 协议且返回了非空 text。",
      }
    );
  }

  const rawUsage = json?.usage as
    | { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown }
    | undefined;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);
  const promptTokens = num(rawUsage?.prompt_tokens);
  const completionTokens = num(rawUsage?.completion_tokens);
  const totalTokens =
    num(rawUsage?.total_tokens) ??
    (promptTokens !== undefined && completionTokens !== undefined ? promptTokens + completionTokens : undefined);

  return {
    content: content.trim(),
    model,
    usage:
      promptTokens !== undefined || completionTokens !== undefined || totalTokens !== undefined
        ? { promptTokens, completionTokens, totalTokens }
        : undefined,
  };
}

export async function requestCompletion(
  config: AIConfig | null,
  messages: ChatMessage[],
  opts: ChatOptions = {}
) {
  return (await requestCompletionWithMeta(config, messages, opts)).content;
}

export async function fetchAvailableModels(
  config: Pick<AIConfig, "url" | "apiKey" | "timeoutMs">
): Promise<{ ok: boolean; models: string[]; message: string }> {
  try {
    const endpoint = modelsUrl(config.url);
    const json = await getExternal(
      endpoint,
      { Authorization: "Bearer " + config.apiKey },
      config.timeoutMs ?? 9000
    );
    const data = json.data;
    if (!Array.isArray(data)) {
      return { ok: false, models: [], message: "接口未返回标准模型列表，请手动填写模型名称。" };
    }
    const models = data
      .map(item => (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string" ? (item as { id: string }).id : ""))
      .filter(Boolean)
      .slice(0, 100);
    return {
      ok: true,
      models,
      message: models.length ? `已获取 ${models.length} 个模型` : "未找到可用模型，请手动填写。",
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      message: err instanceof ApiError ? err.message : "获取模型列表失败，请手动填写。",
    };
  }
}

export async function reserveAiQuota(
  me: Pick<User, "id" | "coupleId" | "aiPrefs">,
  feature: AIFeatureKey,
  provider: "primary" | "backup" | "server",
  model?: string
): Promise<{ id: string } | null> {
  const prefs = parseAIPrefs(me);
  const date = homeToday();
  const month = date.slice(0, 7);

  return prisma.$transaction(async tx => {
    if (prefs.dailyLimit > 0) {
      const used = await tx.aiUsage.count({
        where: {
          userId: me.id,
          date,
          outcome: { in: ["reserved", "success", "unknown_usage"] },
        },
      });
      if (used >= prefs.dailyLimit) return null;
    }
    return tx.aiUsage.create({
      data: {
        userId: me.id,
        coupleId: me.coupleId,
        date,
        month,
        feature,
        outcome: "reserved",
        provider,
        model: model ?? null,
      },
      select: { id: true },
    });
  });
}

export async function finalizeAiQuota(
  usageId: string,
  outcome: "success" | "failed" | "unknown_usage",
  meta?: { provider?: "primary" | "backup" | "server"; model?: string; usage?: CompletionResult["usage"] }
) {
  await prisma.aiUsage
    .update({
      where: { id: usageId },
      data: {
        outcome,
        ...(meta?.provider ? { provider: meta.provider } : {}),
        ...(meta?.model ? { model: meta.model } : {}),
        promptTokens: meta?.usage?.promptTokens ?? null,
        completionTokens: meta?.usage?.completionTokens ?? null,
        totalTokens: meta?.usage?.totalTokens ?? null,
      },
    })
    .catch(() => {});
}

export async function getAIUsageSummary(
  me: Pick<User, "id" | "aiPrefs">
): Promise<AIUsageSummary> {
  const date = homeToday();
  const month = date.slice(0, 7);
  const prefs = parseAIPrefs(me);
  const [dailyUsed, monthlyRows] = await Promise.all([
    prisma.aiUsage.count({
      where: {
        userId: me.id,
        date,
        outcome: { in: ["reserved", "success", "unknown_usage"] },
      },
    }),
    prisma.aiUsage.findMany({
      where: { userId: me.id, month },
      select: { feature: true, outcome: true, totalTokens: true },
    }),
  ]);

  let monthlyTokens = 0;
  let hasUnknownUsage = false;
  const byFeature: Record<string, number> = {};
  const byOutcome: Record<string, number> = {};
  for (const row of monthlyRows) {
    byFeature[row.feature] = (byFeature[row.feature] ?? 0) + 1;
    byOutcome[row.outcome] = (byOutcome[row.outcome] ?? 0) + 1;
    if (typeof row.totalTokens === "number") {
      monthlyTokens += row.totalTokens;
    } else if (row.outcome === "unknown_usage" || row.outcome === "success") {
      hasUnknownUsage = true;
    }
  }

  return {
    date,
    month,
    dailyUsed,
    dailyLimit: prefs.dailyLimit,
    monthlyCount: monthlyRows.length,
    monthlyTokens,
    hasUnknownUsage,
    byFeature,
    byOutcome,
  };
}

export async function runFeatureAI(
  viewer: Viewer,
  feature: AIFeatureKey,
  messages: ChatMessage[],
  opts: ChatOptions = {}
): Promise<
  | { ok: true; content: string; provider: "primary" | "backup" | "server"; model: string }
  | { ok: false; reason: "local_mode" | "feature_disabled" | "not_configured" | "quota_exceeded" | "uncertain" | "failed" }
> {
  if (viewer.aiMode === "local") return { ok: false, reason: "local_mode" };
  const prefs = parseAIPrefs(viewer);
  if (!prefs.features[feature]) return { ok: false, reason: "feature_disabled" };

  let primaryConfig: AIConfig | null = null;
  try {
    primaryConfig = savedAI(viewer);
  } catch {
    primaryConfig = null;
  }
  const hasServer = aiConfigured();
  if (!primaryConfig && !hasServer) return { ok: false, reason: "not_configured" };

  const providerLabel = primaryConfig ? "primary" : "server";
  const reservation = await reserveAiQuota(viewer, feature, providerLabel, primaryConfig?.model);
  if (!reservation) return { ok: false, reason: "quota_exceeded" };

  try {
    const result = await requestCompletionWithMeta(primaryConfig, messages, opts);
    await finalizeAiQuota(
      reservation.id,
      result.usage?.totalTokens !== undefined ? "success" : "unknown_usage",
      { provider: providerLabel, model: result.model, usage: result.usage }
    );
    return { ok: true, content: result.content, provider: providerLabel, model: result.model };
  } catch (err) {
    const code = err instanceof ApiError ? err.code : undefined;
    // 超时结果不明时绝不自动切换备用服务或重复发起付费请求
    if (code === "TIMEOUT_UNCERTAIN") {
      await finalizeAiQuota(reservation.id, "unknown_usage", { provider: providerLabel });
      return { ok: false, reason: "uncertain" };
    }

    // 仅在用户明确授权备用服务时才进行故障切换
    if (prefs.backupAuthorized && viewer.aiBackupConfig) {
      let backupConfig: AIConfig | null = null;
      try {
        backupConfig = savedAIBackup(viewer);
      } catch {
        backupConfig = null;
      }
      if (backupConfig) {
        try {
          const backupRes = await requestCompletionWithMeta(backupConfig, messages, opts);
          await finalizeAiQuota(
            reservation.id,
            backupRes.usage?.totalTokens !== undefined ? "success" : "unknown_usage",
            { provider: "backup", model: backupRes.model, usage: backupRes.usage }
          );
          return { ok: true, content: backupRes.content, provider: "backup", model: backupRes.model };
        } catch (backupErr) {
          const bCode = backupErr instanceof ApiError ? backupErr.code : undefined;
          await finalizeAiQuota(reservation.id, bCode === "TIMEOUT_UNCERTAIN" ? "unknown_usage" : "failed", {
            provider: "backup",
          });
          return { ok: false, reason: bCode === "TIMEOUT_UNCERTAIN" ? "uncertain" : "failed" };
        }
      }
    }

    await finalizeAiQuota(reservation.id, "failed", { provider: providerLabel });
    return { ok: false, reason: "failed" };
  }
}

export async function chatComplete(
  viewer: Viewer,
  messages: ChatMessage[],
  opts: ChatOptions = {},
  feature: AIFeatureKey = "apology"
) {
  const res = await runFeatureAI(viewer, feature, messages, opts);
  if (res.ok) return { ok: true as const, content: res.content, provider: res.provider };
  return { ok: false as const, reason: res.reason };
}

// 情话生成 - 优先用 AI，没配、超额或失败就 fallback 到本地模板
export async function generateAILoveQuote(
  viewer: Viewer,
  yourName: string,
  theirName: string,
  locale: "zh" | "en" = "zh"
): Promise<{ source: "ai" | "local"; content: string; reason?: string }> {
  if (!viewer.aiConfig && !aiConfigured()) {
    return { source: "local", content: generateLoveQuote(theirName, locale) };
  }

  const sysZh = `你是一个温柔浪漫的情话创作者。给"${yourName}"写一句送给恋人"${theirName}"的情话。要求：
- 中文，1-2 句，30 字以内
- 真挚、有画面感、不油腻
- 必须自然地包含恋人的名字"${theirName}"
- 直接输出情话本身，不要加引号、不要加前缀`;

  const sysEn = `You are a gentle romantic love-line writer. Write one sweet message from "${yourName}" to their lover "${theirName}". Requirements:
- English, 1-2 sentences, under 30 words
- Heartfelt, evocative, never cheesy
- Must naturally include the lover's name "${theirName}"
- Output the line directly, no quotes, no prefix`;

  const result = await runFeatureAI(
    viewer,
    "loveQuote",
    [
      { role: "system", content: locale === "zh" ? sysZh : sysEn },
      { role: "user", content: locale === "zh" ? "写一句情话" : "Write one love line" },
    ],
    { temperature: 1.0, maxTokens: 100 }
  );

  if (!result.ok || !result.content) {
    return { source: "local", content: generateLoveQuote(theirName, locale), reason: result.ok ? undefined : result.reason };
  }
  return { source: "ai", content: result.content };
}

export function aiConfigured() {
  return getConfig() !== null;
}
