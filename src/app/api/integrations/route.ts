import type { User } from "@prisma/client";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import {
  fields,
  inputOf,
  parseAIPrefs,
  parseNotifPrefs,
  personalAI,
  sanitizeAIPrefs,
  sanitizeNotifPrefs,
  savedAI,
  savedAIBackup,
  seal,
  pushConfig,
} from "@/lib/integration-config";
import { aiConfigured } from "@/lib/ai";
import type { IntegrationStatus } from "@/lib/integration-types";

export const dynamic = "force-dynamic";

function readAiSummary(getter: () => { url: string; model: string; timeoutMs?: number } | null) {
  try {
    const saved = getter();
    if (!saved) return null;
    return { url: saved.url, model: saved.model, ...(saved.timeoutMs ? { timeoutMs: saved.timeoutMs } : {}) };
  } catch {
    return { url: "", model: "", unreadable: true };
  }
}

function status(user: User): IntegrationStatus {
  return {
    aiMode: user.aiMode,
    serverChan: Boolean(user.serverChanKey),
    bark: Boolean(user.barkConfig),
    ntfy: Boolean(user.ntfyConfig),
    pushPreview: user.pushPreview,
    ai: readAiSummary(() => savedAI(user)),
    aiBackup: readAiSummary(() => savedAIBackup(user)),
    serverAI: aiConfigured(),
    notifPrefs: parseNotifPrefs(user),
    aiPrefs: parseAIPrefs(user),
  };
}

export async function GET() {
  return apiHandler(async () => status(await requireUser()));
}

export async function PATCH(req: NextRequest) {
  return apiHandler(async () => {
    const user = await requireUser();
    const body = await req.json();
    if (["local", "manual", "daily", "auto"].includes(body?.aiMode) && !body.channel) {
      return status(await prisma.user.update({ where: { id: user.id }, data: { aiMode: body.aiMode } }));
    }
    if (typeof body?.pushPreview === "boolean" && !body.channel) {
      return status(await prisma.user.update({ where: { id: user.id }, data: { pushPreview: body.pushPreview } }));
    }
    if (body?.notifPrefs !== undefined && !body.channel) {
      const sanitized = sanitizeNotifPrefs(body.notifPrefs);
      return status(
        await prisma.user.update({
          where: { id: user.id },
          data: { notifPrefs: JSON.stringify(sanitized) },
        })
      );
    }
    if (body?.aiPrefs !== undefined && !body.channel) {
      const sanitized = sanitizeAIPrefs(body.aiPrefs);
      return status(
        await prisma.user.update({
          where: { id: user.id },
          data: { aiPrefs: JSON.stringify(sanitized) },
        })
      );
    }

    const input = inputOf(body);
    const channel = input.channel;
    let value: string | null = null;
    if (body.remove !== true) {
      if (channel !== "ai" && channel !== "aiBackup" && !input.value?.trim()) {
        throw new ApiError(400, "请输入推送链接或 SendKey");
      }
      const config =
        channel === "ai" || channel === "aiBackup"
          ? personalAI(user, input, channel)
          : pushConfig(channel, input.value!, input.token);
      value = seal(user.id, channel, config);
    }
    return status(
      await prisma.$transaction(async tx => {
        if (channel === "ai") {
          await tx.dailyQuote.deleteMany({ where: { userId: user.id } });
        } else if (channel !== "aiBackup") {
          await tx.delivery.updateMany({
            where: { userId: user.id, channel, state: { in: ["retry", "pending", "failed", "deferred"] } },
            data: { state: "cancelled", retryAt: null, errorCode: "channel_updated" },
          });
        }
        return tx.user.update({ where: { id: user.id }, data: { [fields[channel]]: value } });
      })
    );
  });
}
