import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { ApiError, getSecret } from "./auth";
import { publicEndpoint } from "./outbound";
import {
  aiFeatureKeys,
  allNotifyEvents,
  pushChannels,
  type AIFeatureKey,
  type AIPrefs,
  type Integration,
  type IntegrationInput,
  type NotifPrefs,
  type PushChannel,
} from "./integration-types";

export const fields = {
  serverChan: "serverChanKey",
  bark: "barkConfig",
  ntfy: "ntfyConfig",
  ai: "aiConfig",
  aiBackup: "aiBackupConfig",
} as const;

export type PushUser = Pick<
  User,
  "id" | "coupleId" | "enabledNotifs" | "notifPrefs" | "pushPreview" | typeof fields[PushChannel]
>;

export type AIConfig = { url: string; apiKey: string; model: string; timeoutMs?: number };
export type PushConfig = { url: string; token?: string; topic?: string };

function key(userId: string, channel: Integration) {
  const secret = process.env.INTEGRATION_SECRET?.trim();
  if (secret && secret.length < 32) throw new ApiError(500, "服务器集成密钥长度不足，请联系管理员");
  return Buffer.from(hkdfSync("sha256", secret || getSecret(), userId, "we2/config/" + channel, 32));
}

export function seal(userId: string, channel: Integration, config: PushConfig | AIConfig) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(userId, channel), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(config), "utf8"), cipher.final()]);
  return "v1:" + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

function unseal<T>(userId: string, channel: Integration, value: string): T {
  try {
    if (!value.startsWith("v1:")) throw new Error();
    const raw = Buffer.from(value.slice(3), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(userId, channel), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8"));
  } catch {
    throw new ApiError(400, "无法读取原配置，请重新绑定或检查服务端密钥");
  }
}

export function inputOf(data: unknown): IntegrationInput {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ApiError(400, "请提供配置");
  const body = data as Record<string, unknown>;
  if (![...pushChannels, "ai", "aiBackup"].some(x => x === body.channel)) throw new ApiError(400, "不支持的服务");
  for (const k of ["value", "model", "apiKey", "token"]) {
    const v = body[k];
    if (v !== undefined && (typeof v !== "string" || v.length > 2048 || /[\r\n\0]/.test(v))) {
      throw new ApiError(400, "配置格式错误或过长");
    }
  }
  if (body.timeoutMs !== undefined) {
    const t = Number(body.timeoutMs);
    if (!Number.isFinite(t) || t < 500 || t > 60000) {
      throw new ApiError(400, "超时时间应在 500–60000 毫秒之间");
    }
  }
  return body as IntegrationInput;
}

function credential(value: string) {
  if (!/^[\x21-\x7e]+$/.test(value)) throw new ApiError(400, "密钥不能为空或包含空格");
  return value;
}

export function pushConfig(channel: PushChannel, value: string, token?: string): PushConfig {
  const raw = value.trim();
  if (channel === "serverChan") {
    const match = /^(?:https:\/\/sctapi\.ftqq\.com\/)?((?:SCT|SCU)[a-zA-Z0-9_-]+)(?:\.send)?(?:\?.*)?$/.exec(raw);
    if (!match) throw new ApiError(400, "请填写 Server酱 Turbo 的 SendKey 或 sctapi.ftqq.com 推送链接");
    return { url: "https://sctapi.ftqq.com/" + match[1] + ".send" };
  }
  const url = publicEndpoint(raw);
  const parts = url.pathname.replace(/\/+$/, "").split("/").slice(1);
  if (channel === "bark") {
    const device = parts[0];
    if (!/^[a-zA-Z0-9_-]+$/.test(device) || device === "push" || parts.length > 4) {
      throw new ApiError(400, "请粘贴 Bark App 中包含设备 Key 的推送链接");
    }
    return { url: url.origin + "/push", token: device };
  }
  const topic = parts.pop() ?? "";
  if (
    !/^[-_A-Za-z0-9]{1,64}$/.test(topic) ||
    (url.hostname === "ntfy.sh" && parts.length) ||
    url.search ||
    url.hash ||
    parts.some(p => !/^[-_A-Za-z0-9]+$/.test(p))
  ) {
    throw new ApiError(400, "请填写 ntfy 主题链接，令牌请单独填写");
  }
  return {
    url: url.origin + "/" + (parts.length ? parts.join("/") + "/" : ""),
    topic,
    token: token?.trim() ? credential(token.trim()) : undefined,
  };
}

export function savedPush(user: PushUser, channel: PushChannel): PushConfig {
  const raw = user[fields[channel]];
  if (!raw) throw new ApiError(400, "尚未绑定，请先填写推送链接");
  if (channel === "serverChan" && !raw.startsWith("v1:")) return pushConfig(channel, raw);
  return unseal<PushConfig>(user.id, channel, raw);
}

export function savedAI(user: Pick<User, "id" | "aiConfig">): AIConfig | null {
  return user.aiConfig ? unseal<AIConfig>(user.id, "ai", user.aiConfig) : null;
}

export function savedAIBackup(user: Pick<User, "id" | "aiBackupConfig">): AIConfig | null {
  return user.aiBackupConfig ? unseal<AIConfig>(user.id, "aiBackup", user.aiBackupConfig) : null;
}

export function chatUrl(base: string) {
  const trimmed = base.replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) return trimmed;
  return trimmed + (new URL(trimmed).pathname === "/" ? "/v1" : "") + "/chat/completions";
}

export function modelsUrl(chatOrBase: string) {
  const trimmed = chatOrBase.replace(/\/+$/, "");
  if (trimmed.endsWith("/chat/completions")) {
    return trimmed.slice(0, -"/chat/completions".length) + "/models";
  }
  return trimmed + (new URL(trimmed).pathname === "/" ? "/v1" : "") + "/models";
}

export function personalAI(
  user: Pick<User, "id" | "aiConfig" | "aiBackupConfig">,
  input: IntegrationInput,
  slot: "ai" | "aiBackup" = "ai"
): AIConfig {
  const providedKey = input.apiKey?.trim();
  const saved = providedKey ? null : slot === "aiBackup" ? savedAIBackup(user) : savedAI(user);
  const endpoint = publicEndpoint(input.value?.trim() ?? saved?.url ?? "");
  if (endpoint.search || endpoint.hash) throw new ApiError(400, "AI 地址不能包含查询参数或密钥");
  const url = chatUrl(endpoint.href);
  const model = (input.model ?? saved?.model)?.trim();
  if (!model || model.length > 200) throw new ApiError(400, "请填写模型名称");
  if (!providedKey && saved?.url !== url) {
    throw new ApiError(400, "首次绑定或更换地址时，请重新填写 API Key", "API_KEY_REQUIRED", {
      stage: "url_check",
      suggestion: "为避免将旧密钥发送至新域名，更换地址时请重新填写 API Key。",
    });
  }
  const timeoutMs = input.timeoutMs !== undefined ? Math.round(Number(input.timeoutMs)) : saved?.timeoutMs;
  return {
    url,
    model,
    apiKey: credential(providedKey || saved?.apiKey || ""),
    ...(timeoutMs ? { timeoutMs } : {}),
  };
}

export function defaultNotifPrefs(): NotifPrefs {
  return {
    routing: {},
    quietHours: {
      enabled: false,
      start: "23:00",
      end: "08:00",
      days: [0, 1, 2, 3, 4, 5, 6],
      timezone: process.env.HOME_TIMEZONE || "Asia/Shanghai",
      digestAfterQuiet: true,
    },
    coalesceSec: 0,
    bark: { group: "我们的小屋", sound: "" },
    ntfy: { priority: 3 },
  };
}

export function parseNotifPrefs(user: Pick<User, "notifPrefs">): NotifPrefs {
  const base = defaultNotifPrefs();
  if (!user.notifPrefs) return base;
  try {
    const raw = JSON.parse(user.notifPrefs) as Partial<NotifPrefs>;
    const qh = raw.quietHours;
    return {
      routing: raw.routing && typeof raw.routing === "object" ? raw.routing : {},
      quietHours: {
        enabled: Boolean(qh?.enabled),
        start: typeof qh?.start === "string" && /^\d{2}:\d{2}$/.test(qh.start) ? qh.start : base.quietHours.start,
        end: typeof qh?.end === "string" && /^\d{2}:\d{2}$/.test(qh.end) ? qh.end : base.quietHours.end,
        days: Array.isArray(qh?.days) ? qh.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : base.quietHours.days,
        timezone: typeof qh?.timezone === "string" && qh.timezone ? qh.timezone : base.quietHours.timezone,
        digestAfterQuiet: qh?.digestAfterQuiet !== false,
      },
      coalesceSec:
        typeof raw.coalesceSec === "number" && raw.coalesceSec >= 0 && raw.coalesceSec <= 600
          ? Math.round(raw.coalesceSec)
          : 0,
      bark: {
        group: typeof raw.bark?.group === "string" && raw.bark.group.trim() ? raw.bark.group.trim().slice(0, 32) : "我们的小屋",
        sound: typeof raw.bark?.sound === "string" ? raw.bark.sound.trim().slice(0, 32) : "",
      },
      ntfy: {
        priority:
          typeof raw.ntfy?.priority === "number" && [1, 2, 3, 4, 5].includes(raw.ntfy.priority)
            ? raw.ntfy.priority
            : 3,
      },
    };
  } catch {
    return base;
  }
}

export function sanitizeNotifPrefs(input: unknown): NotifPrefs {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "通知偏好格式无效");
  }
  const raw = input as Partial<NotifPrefs>;
  const base = defaultNotifPrefs();
  const routing: NotifPrefs["routing"] = {};
  if (raw.routing && typeof raw.routing === "object") {
    for (const event of allNotifyEvents) {
      const cfg = raw.routing[event];
      if (!cfg || typeof cfg !== "object") continue;
      routing[event] = {};
      for (const ch of ["browser", ...pushChannels] as const) {
        if (typeof cfg[ch] === "boolean") routing[event]![ch] = cfg[ch];
      }
    }
  }
  const qh = raw.quietHours;
  const tz = typeof qh?.timezone === "string" && qh.timezone.trim() ? qh.timezone.trim() : base.quietHours.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
  } catch {
    throw new ApiError(400, "时区名称无效");
  }
  return {
    routing,
    quietHours: {
      enabled: Boolean(qh?.enabled),
      start: typeof qh?.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(qh.start) ? qh.start : "23:00",
      end: typeof qh?.end === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(qh.end) ? qh.end : "08:00",
      days: Array.isArray(qh?.days)
        ? Array.from(new Set(qh.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6)))
        : [0, 1, 2, 3, 4, 5, 6],
      timezone: tz,
      digestAfterQuiet: qh?.digestAfterQuiet !== false,
    },
    coalesceSec:
      typeof raw.coalesceSec === "number" && Number.isFinite(raw.coalesceSec)
        ? Math.min(600, Math.max(0, Math.round(raw.coalesceSec)))
        : 0,
    bark: {
      group: typeof raw.bark?.group === "string" && raw.bark.group.trim() ? raw.bark.group.trim().slice(0, 32) : "我们的小屋",
      sound: typeof raw.bark?.sound === "string" ? raw.bark.sound.trim().slice(0, 32) : "",
    },
    ntfy: {
      priority:
        typeof raw.ntfy?.priority === "number" && [1, 2, 3, 4, 5].includes(raw.ntfy.priority)
          ? raw.ntfy.priority
          : 3,
    },
  };
}

export function defaultAIPrefs(): AIPrefs {
  const features = Object.fromEntries(aiFeatureKeys.map(k => [k, false])) as Record<AIFeatureKey, boolean>;
  features.loveQuote = true;
  features.apology = true;
  return {
    dailyLimit: 0,
    backupAuthorized: false,
    features,
  };
}

export function parseAIPrefs(user: Pick<User, "aiPrefs">): AIPrefs {
  const base = defaultAIPrefs();
  if (!user.aiPrefs) return base;
  try {
    const raw = JSON.parse(user.aiPrefs) as Partial<AIPrefs>;
    const features = { ...base.features };
    if (raw.features && typeof raw.features === "object") {
      for (const k of aiFeatureKeys) {
        if (typeof raw.features[k] === "boolean") features[k] = raw.features[k];
      }
    }
    return {
      dailyLimit:
        typeof raw.dailyLimit === "number" && Number.isInteger(raw.dailyLimit) && raw.dailyLimit >= 0 && raw.dailyLimit <= 10000
          ? raw.dailyLimit
          : 0,
      backupAuthorized: Boolean(raw.backupAuthorized),
      features,
    };
  } catch {
    return base;
  }
}

export function sanitizeAIPrefs(input: unknown): AIPrefs {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "AI 偏好格式无效");
  }
  const raw = input as Partial<AIPrefs>;
  const base = defaultAIPrefs();
  const features = { ...base.features };
  if (raw.features && typeof raw.features === "object") {
    for (const k of aiFeatureKeys) {
      if (typeof raw.features[k] === "boolean") features[k] = raw.features[k];
    }
  }
  const limit = Number(raw.dailyLimit ?? 0);
  if (!Number.isInteger(limit) || limit < 0 || limit > 10000) {
    throw new ApiError(400, "日上限应为 0–10000 的整数（0 表示不限）");
  }
  return {
    dailyLimit: limit,
    backupAuthorized: Boolean(raw.backupAuthorized),
    features,
  };
}
