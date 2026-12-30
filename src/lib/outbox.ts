"use client";

import { api, RequestError } from "./api-client";
import { store, type Message } from "./storage";
import {
  isOfflineEnabled,
  listOutboxMessages,
  pauseOutboxForAuth,
  removeOutboxMessage,
  saveOutboxMessage,
  withOutboxLock,
  type OutboxMessage,
} from "./offline-store";

const MAX_AUTO_ATTEMPTS = 5;

export async function processSingleOutboxItem(item: OutboxMessage): Promise<boolean> {
  const myId = store.myId();
  const coupleId = store.coupleId();
  if (!myId || !coupleId || item.userId !== myId || item.coupleId !== coupleId) return false;
  if (item.status === "paused_auth" || item.status === "needs_edit") return false;

  // 1) 若之前请求结果不明确，先查询服务端是否已存在该 clientMessageId
  if (item.status === "uncertain") {
    try {
      const found = await api.findMessageByClientId(item.clientMessageId);
      if (found.length) {
        store.messages.upsertLocal(found[0]);
        await removeOutboxMessage(item.userId, item.coupleId, item.clientMessageId);
        return true;
      }
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) {
        await pauseOutboxForAuth(item.userId, item.coupleId);
      }
      return false;
    }
  }

  let textToSend = item.text;

  // 2) 若含图片且尚未上传成功，先执行图片上传阶段
  if (item.imageBlob && !item.uploadedUrl) {
    if (isOfflineEnabled(item.userId, item.coupleId)) {
      await saveOutboxMessage({ ...item, status: "uploading", lastError: undefined });
    }
    try {
      const file = new File([item.imageBlob], item.imageName || "image.png", {
        type: item.imageBlob.type || "image/png",
      });
      const uploaded = await api.uploadImage(file);
      textToSend = `[图片] ${uploaded.url}`;
      item = { ...item, text: textToSend, uploadedUrl: uploaded.url, imageBlob: undefined };
      if (isOfflineEnabled(item.userId, item.coupleId)) {
        await saveOutboxMessage({ ...item, status: "sending", lastError: undefined });
      }
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) {
        await saveOutboxMessage({ ...item, status: "paused_auth", lastError: "登录已过期" });
        return false;
      }
      const nextAttempts = item.attempts + 1;
      const msg = err instanceof Error ? err.message : "图片上传失败";
      await saveOutboxMessage({
        ...item,
        status: nextAttempts >= MAX_AUTO_ATTEMPTS || (err instanceof RequestError && err.status >= 400 && err.status < 500)
          ? "needs_edit"
          : "failed",
        attempts: nextAttempts,
        lastError: msg,
      });
      return false;
    }
  } else if (item.uploadedUrl) {
    textToSend = `[图片] ${item.uploadedUrl}`;
  }

  // 3) 发送消息（带 clientMessageId，服务端严格幂等）
  const nextAttempts = item.attempts + 1;
  if (isOfflineEnabled(item.userId, item.coupleId)) {
    await saveOutboxMessage({ ...item, text: textToSend, status: "sending", attempts: nextAttempts, lastError: undefined });
  }
  try {
    const saved = (await api.addMessage({
      text: textToSend,
      type: item.type,
      interactionType: item.interactionType,
      clientMessageId: item.clientMessageId,
      ...(item.replyToId ? { replyToId: item.replyToId } : {}),
    })) as Message;
    store.messages.upsertLocal(saved);
    await removeOutboxMessage(item.userId, item.coupleId, item.clientMessageId);
    return true;
  } catch (err) {
    if (err instanceof RequestError) {
      if (err.status === 401) {
        await saveOutboxMessage({ ...item, text: textToSend, status: "paused_auth", attempts: nextAttempts, lastError: "登录已过期" });
        return false;
      }
      if (err.code === "CLIENT_ID_CONFLICT" || (err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429)) {
        await saveOutboxMessage({ ...item, text: textToSend, status: "needs_edit", attempts: nextAttempts, lastError: err.message });
        return false;
      }
      await saveOutboxMessage({ ...item, text: textToSend, status: "failed", attempts: nextAttempts, lastError: err.message });
      return false;
    }
    // 网络错误 / 超时：标记 uncertain，下次先查服务端避免误判
    await saveOutboxMessage({
      ...item,
      text: textToSend,
      status: nextAttempts >= MAX_AUTO_ATTEMPTS ? "failed" : "uncertain",
      attempts: nextAttempts,
      lastError: "网络中断，结果待确认",
    });
    return false;
  }
}

export async function flushOutboxQueue(): Promise<void> {
  const userId = store.myId();
  const coupleId = store.coupleId();
  if (!userId || !coupleId || !store.isLoggedIn()) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;

  await withOutboxLock(userId, coupleId, async () => {
    const items = await listOutboxMessages(userId, coupleId);
    for (const item of items) {
      if (item.attempts >= MAX_AUTO_ATTEMPTS && item.status !== "uncertain") continue;
      if (item.status === "paused_auth" || item.status === "needs_edit") continue;
      await processSingleOutboxItem(item);
    }
  });
}
