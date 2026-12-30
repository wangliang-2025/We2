import dns from "node:dns/promises";
import https from "node:https";
import ipaddr from "ipaddr.js";
import { ApiError } from "./auth";

export function publicEndpoint(input: string) {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new ApiError(400, "请填写完整的 HTTPS 地址", "INVALID_URL", {
      stage: "url_check",
      suggestion: "请填写以 https:// 开头的公网域名地址。",
    });
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    host.endsWith(".") ||
    !host.includes(".") ||
    ipaddr.isValid(host) ||
    host.includes(":") ||
    /\.(localhost|local|internal|lan)$/.test(host)
  ) {
    throw new ApiError(
      400,
      "只支持使用公网域名的 HTTPS 地址，请勿填写本机、内网或带账号密码的链接",
      "INVALID_URL",
      {
        stage: "url_check",
        suggestion: "请勿使用 IP、localhost、内网域名或含账号密码的链接。",
      }
    );
  }
  return url;
}

function classifyHttpError(status: number): { message: string; code: string; stage: string; suggestion: string } {
  if (status === 401 || status === 403) {
    return {
      message: "认证失败，请检查密钥和访问权限",
      code: "AUTH_FAILED",
      stage: "auth",
      suggestion: "请重新核对 API Key / 令牌是否有效且具有权限。",
    };
  }
  if (status === 404) {
    return {
      message: "未找到接口，请检查地址、主题或模型",
      code: "NOT_FOUND",
      stage: "model",
      suggestion: "请确认基础地址路径或模型名称拼写是否正确。",
    };
  }
  if (status === 429) {
    return {
      message: "请求过于频繁或额度不足，请稍后重试",
      code: "RATE_LIMITED",
      stage: "response",
      suggestion: "请检查服务商配额或稍后重试。",
    };
  }
  if (status >= 300 && status < 400) {
    return {
      message: "地址发生跳转，请填写最终 HTTPS 地址",
      code: "REDIRECT_BLOCKED",
      stage: "connect",
      suggestion: "出于安全限制不会跟随跳转，请填写最终地址。",
    };
  }
  return {
    message: "服务拒绝请求，请核对配置",
    code: "SERVER_ERROR",
    stage: "response",
    suggestion: "请检查服务商状态与请求参数。",
  };
}

async function requestExternal(
  method: "GET" | "POST",
  endpoint: string,
  body: string | undefined,
  headers: Record<string, string>,
  timeoutMs = 9000
): Promise<Record<string, unknown>> {
  if (process.env.WE2_BLOCK_OUTBOUND === "1") {
    throw new ApiError(
      503,
      "当前实例已启用演练隔离模式，已阻断外部通知与 AI 请求",
      "OUTBOUND_BLOCKED",
      {
        stage: "connect",
        suggestion: "演练结束后移除 WE2_BLOCK_OUTBOUND 环境变量即可恢复外发。",
      }
    );
  }
  const url = publicEndpoint(endpoint);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const { signal } = controller;
  try {
    const addresses = await Promise.race([
      dns.lookup(url.hostname, { all: true }),
      new Promise<never>((_, reject) =>
        signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true })
      ),
    ]);
    if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== "unicast")) {
      throw new ApiError(400, "该域名未解析到可用的公网地址", "PRIVATE_ADDRESS", {
        stage: "url_check",
        suggestion: "域名解析到了内网或保留地址，请更换为公网域名。",
      });
    }
    const address = addresses.find(item => item.family === 4) ?? addresses[0];
    return await new Promise((resolve, reject) => {
      const reqHeaders: Record<string, string> = {
        ...headers,
        Host: url.host,
        Accept: "application/json",
      };
      if (body !== undefined) {
        reqHeaders["Content-Length"] = String(Buffer.byteLength(body));
      }
      const req = https.request(
        {
          hostname: address.address,
          port: url.port || 443,
          servername: url.hostname,
          method,
          path: url.pathname + url.search,
          agent: false,
          signal,
          headers: reqHeaders,
        },
        response => {
          const status = response.statusCode ?? 0;
          response.on("error", reject);
          if (status < 200 || status >= 300) {
            const info = classifyHttpError(status);
            reject(
              new ApiError(502, info.message + " (HTTP " + status + ")", info.code, {
                stage: info.stage,
                suggestion: info.suggestion,
              })
            );
            response.destroy();
            return;
          }
          let length = 0;
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => {
            length += chunk.length;
            if (length > 512 * 1024) {
              reject(
                new ApiError(502, "服务响应过大，请检查接口地址", "INVALID_JSON", {
                  stage: "response",
                  suggestion: "返回内容超过 512 KB，请核对接口地址是否正确。",
                })
              );
              response.destroy();
            } else {
              chunks.push(chunk);
            }
          });
          response.on("end", () => {
            try {
              const json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error();
              resolve(json);
            } catch {
              reject(
                new ApiError(502, "服务没有返回有效的 JSON，请检查接口地址", "INVALID_JSON", {
                  stage: "response",
                  suggestion: "请确认接口返回 OpenAI 兼容或标准 JSON 格式。",
                })
              );
            }
          });
        }
      );
      req.on("error", reject);
      if (body !== undefined) req.end(body);
      else req.end();
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (signal.aborted) {
      throw new ApiError(502, "连接超时，请稍后重试", "TIMEOUT_UNCERTAIN", {
        stage: "connect",
        suggestion: "请求已超时，服务商可能已处理；请核对用量或先确认设备收件后再重试。",
      });
    }
    throw new ApiError(502, "连接失败，请检查域名、HTTPS 证书和服务器网络", "CONNECT_FAILED", {
      stage: "connect",
      suggestion: "请检查域名解析、TLS 证书有效性及网络连通性。",
    });
  } finally {
    clearTimeout(timer);
  }
}

// 固定连接到检查过的公网地址，保留原域名用于 TLS 证书验证。不跟随重定向。
export async function postExternal(
  endpoint: string,
  body: string,
  headers: Record<string, string>,
  timeoutMs = 9000
): Promise<Record<string, unknown>> {
  return requestExternal("POST", endpoint, body, headers, timeoutMs);
}

export async function getExternal(
  endpoint: string,
  headers: Record<string, string>,
  timeoutMs = 9000
): Promise<Record<string, unknown>> {
  return requestExternal("GET", endpoint, undefined, headers, timeoutMs);
}

const recentTests = new Map<string, number[]>();
export function limitTests(userId: string) {
  const now = Date.now();
  for (const [id, times] of recentTests) {
    if (times.at(-1)! <= now - 60000) recentTests.delete(id);
  }
  const recent = (recentTests.get(userId) ?? []).filter(time => time > now - 60000);
  if (recent.length >= 12) throw new ApiError(429, "测试过于频繁，请稍后重试");
  recentTests.set(userId, [...recent, now]);
}

export async function testConnection(
  run: () => Promise<string | void>,
  success: string,
  model?: string
) {
  const start = Date.now();
  try {
    const resolvedModel = await run();
    return {
      ok: true,
      message: success,
      elapsedMs: Date.now() - start,
      stage: "done",
      ...(resolvedModel || model ? { model: resolvedModel || model } : {}),
    };
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        elapsedMs: Date.now() - start,
        message: error.message,
        ...(error.code ? { code: error.code } : {}),
        ...(typeof error.details?.stage === "string" ? { stage: error.details.stage } : {}),
        ...(typeof error.details?.suggestion === "string" ? { suggestion: error.details.suggestion } : {}),
        ...(model ? { model } : {}),
      };
    }
    return {
      ok: false,
      elapsedMs: Date.now() - start,
      message: "测试失败，请检查配置或稍后重试",
      stage: "unknown",
    };
  }
}
