"use client";

// V1.3.2 本机离线持久化与多标签页发送队列协调模块
// 按 origin + userId + coupleId 严格隔离，默认关闭（仅可信设备开启）。

const DB_NAME = "we2_offline_v1";
const DB_VERSION = 1;
const STORE_DRAFTS = "drafts";
const STORE_OUTBOX = "outbox";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB
const MAX_TOTAL_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MiB
const LOCK_TTL_MS = 15000;
const CHANNEL_NAME = "we2_offline_sync";

export type LocalDraftStatus = "local_only" | "syncing" | "synced" | "conflict" | "error";

export type LocalDiaryDraft = {
  id: string;
  origin: string;
  userId: string;
  coupleId: string;
  key: string; // "new" or diaryId
  title: string;
  content: string;
  mood: 1 | 2 | 3 | 4 | 5;
  weather: string;
  privacy: "public" | "private" | "capsule";
  unlockAt: string;
  localSeq: number;
  baseVersion: number;
  cloudSyncedSeq: number;
  updatedAt: string;
  status: LocalDraftStatus;
};

export type OutboxStatus =
  | "queued"
  | "uploading"
  | "sending"
  | "uncertain"
  | "failed"
  | "paused_auth"
  | "needs_edit";

export type OutboxMessage = {
  id: string;
  origin: string;
  userId: string;
  coupleId: string;
  clientMessageId: string;
  text: string;
  type: "text" | "interaction";
  interactionType?: "poke" | "hug" | "kiss" | "pat";
  replyToId?: string;
  createdAt: string;
  status: OutboxStatus;
  attempts: number;
  lastError?: string;
  uploadedUrl?: string;
  imageBlob?: Blob;
  imageName?: string;
  imageSize?: number;
};

type SaveResult = { ok: true } | { ok: false; error: string };

const tabId =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function currentOrigin() {
  return typeof window === "undefined" ? "ssr" : window.location.origin;
}

function prefKey(userId: string, coupleId: string) {
  return `we2_offline_enabled:${userId}:${coupleId}`;
}

export function scopePrefix(userId: string, coupleId: string) {
  return `${currentOrigin()}|${userId}|${coupleId}`;
}

export function draftRecordId(userId: string, coupleId: string, key: string) {
  return `${scopePrefix(userId, coupleId)}|draft|${key}`;
}

export function outboxRecordId(userId: string, coupleId: string, clientMessageId: string) {
  return `${scopePrefix(userId, coupleId)}|msg|${clientMessageId}`;
}

export function createClientMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return "m_" + crypto.randomUUID().replace(/-/g, "");
  }
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function isOfflineEnabled(userId: string | null, coupleId: string | null): boolean {
  if (typeof window === "undefined" || !userId || !coupleId) return false;
  try {
    return localStorage.getItem(prefKey(userId, coupleId)) === "1";
  } catch {
    return false;
  }
}

export async function setOfflineEnabled(userId: string, coupleId: string, enabled: boolean, clearOnDisable = false) {
  if (typeof window === "undefined") return;
  try {
    if (enabled) localStorage.setItem(prefKey(userId, coupleId), "1");
    else localStorage.removeItem(prefKey(userId, coupleId));
  } catch {}
  if (!enabled && clearOnDisable) {
    await clearOfflineScope(userId, coupleId);
  }
  broadcastOfflineChange(userId, coupleId);
}

function canUseIDB(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDB(): Promise<IDBDatabase | null> {
  if (!canUseIDB()) return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          const drafts = db.createObjectStore(STORE_DRAFTS, { keyPath: "id" });
          drafts.createIndex("scope", ["origin", "userId", "coupleId"], { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          const outbox = db.createObjectStore(STORE_OUTBOX, { keyPath: "id" });
          outbox.createIndex("scope", ["origin", "userId", "coupleId"], { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function formatStorageError(err: unknown): string {
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  if (name === "QuotaExceededError") return "本机存储空间不足，内容仅保留在当前页面";
  return "本机存储不可用，内容仅保留在当前页面";
}

export async function saveLocalDraft(draft: Omit<LocalDiaryDraft, "id" | "origin">): Promise<SaveResult> {
  const db = await openDB();
  if (!db) return { ok: false, error: "本机存储不可用，内容仅保留在当前页面" };
  const record: LocalDiaryDraft = {
    ...draft,
    origin: currentOrigin(),
    id: draftRecordId(draft.userId, draft.coupleId, draft.key),
  };
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      tx.objectStore(STORE_DRAFTS).put(record);
      tx.oncomplete = () => {
        broadcastOfflineChange(draft.userId, draft.coupleId);
        resolve({ ok: true });
      };
      tx.onerror = () => resolve({ ok: false, error: formatStorageError(tx.error) });
      tx.onabort = () => resolve({ ok: false, error: formatStorageError(tx.error) });
    } catch (err) {
      resolve({ ok: false, error: formatStorageError(err) });
    }
  });
}

export async function getLocalDraft(userId: string, coupleId: string, key: string): Promise<LocalDiaryDraft | null> {
  const db = await openDB();
  if (!db) return null;
  const id = draftRecordId(userId, coupleId, key);
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_DRAFTS, "readonly");
      const req = tx.objectStore(STORE_DRAFTS).get(id);
      req.onsuccess = () => resolve((req.result as LocalDiaryDraft | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteLocalDraft(userId: string, coupleId: string, key: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  const id = draftRecordId(userId, coupleId, key);
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      tx.objectStore(STORE_DRAFTS).delete(id);
      tx.oncomplete = () => {
        broadcastOfflineChange(userId, coupleId);
        resolve();
      };
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listLocalDrafts(userId: string, coupleId: string): Promise<LocalDiaryDraft[]> {
  const db = await openDB();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_DRAFTS, "readonly");
      const index = tx.objectStore(STORE_DRAFTS).index("scope");
      const req = index.getAll([currentOrigin(), userId, coupleId]);
      req.onsuccess = () => resolve((req.result as LocalDiaryDraft[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function listOutboxMessages(userId: string, coupleId: string): Promise<OutboxMessage[]> {
  const db = await openDB();
  if (!db) return [];
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readonly");
      const index = tx.objectStore(STORE_OUTBOX).index("scope");
      const req = index.getAll([currentOrigin(), userId, coupleId]);
      req.onsuccess = () => {
        const list = ((req.result as OutboxMessage[]) ?? []).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt)
        );
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveOutboxMessage(msg: Omit<OutboxMessage, "id" | "origin">): Promise<SaveResult> {
  if (msg.imageBlob) {
    if (msg.imageBlob.size > MAX_IMAGE_BYTES) {
      return { ok: false, error: "待发图片超过 10 MiB 离线缓存上限" };
    }
    const existing = await listOutboxMessages(msg.userId, msg.coupleId);
    const otherBytes = existing
      .filter(m => m.clientMessageId !== msg.clientMessageId)
      .reduce((sum, m) => sum + (m.imageBlob?.size ?? 0), 0);
    if (otherBytes + msg.imageBlob.size > MAX_TOTAL_IMAGE_BYTES) {
      return { ok: false, error: "本机待发图片队列已满（上限 25 MiB），请联网发送后再试" };
    }
    if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (est.quota && est.usage !== undefined && est.quota - est.usage < msg.imageBlob.size + 1024 * 1024) {
          return { ok: false, error: "设备剩余存储空间不足，无法缓存待发图片" };
        }
      } catch {}
    }
  }

  const db = await openDB();
  if (!db) return { ok: false, error: "本机存储不可用，无法保存待发消息" };
  const record: OutboxMessage = {
    ...msg,
    origin: currentOrigin(),
    id: outboxRecordId(msg.userId, msg.coupleId, msg.clientMessageId),
  };
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readwrite");
      tx.objectStore(STORE_OUTBOX).put(record);
      tx.oncomplete = () => {
        broadcastOfflineChange(msg.userId, msg.coupleId);
        resolve({ ok: true });
      };
      tx.onerror = () => resolve({ ok: false, error: formatStorageError(tx.error) });
      tx.onabort = () => resolve({ ok: false, error: formatStorageError(tx.error) });
    } catch (err) {
      resolve({ ok: false, error: formatStorageError(err) });
    }
  });
}

export async function removeOutboxMessage(userId: string, coupleId: string, clientMessageId: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  const id = outboxRecordId(userId, coupleId, clientMessageId);
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readwrite");
      tx.objectStore(STORE_OUTBOX).delete(id);
      tx.oncomplete = () => {
        broadcastOfflineChange(userId, coupleId);
        resolve();
      };
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function pauseOutboxForAuth(userId: string, coupleId: string): Promise<void> {
  const list = await listOutboxMessages(userId, coupleId);
  for (const item of list) {
    if (["queued", "uploading", "sending", "uncertain"].includes(item.status)) {
      await saveOutboxMessage({ ...item, status: "paused_auth" });
    }
  }
}

export async function getPendingOfflineCounts(
  userId: string | null,
  coupleId: string | null
): Promise<{ drafts: number; messages: number; total: number }> {
  if (!userId || !coupleId) return { drafts: 0, messages: 0, total: 0 };
  const [drafts, messages] = await Promise.all([
    listLocalDrafts(userId, coupleId),
    listOutboxMessages(userId, coupleId),
  ]);
  const unsyncedDrafts = drafts.filter(d => d.localSeq > d.cloudSyncedSeq || d.status !== "synced").length;
  return {
    drafts: unsyncedDrafts,
    messages: messages.length,
    total: unsyncedDrafts + messages.length,
  };
}

export async function clearOfflineScope(userId: string, coupleId?: string): Promise<void> {
  const db = await openDB();
  if (!db) return;
  const origin = currentOrigin();
  const clearStore = (storeName: string) =>
    new Promise<void>(resolve => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        const os = tx.objectStore(storeName);
        const req = os.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor) return;
          const val = cursor.value as { origin?: string; userId?: string; coupleId?: string };
          if (val.origin === origin && val.userId === userId && (!coupleId || val.coupleId === coupleId)) {
            cursor.delete();
          }
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  await Promise.all([clearStore(STORE_DRAFTS), clearStore(STORE_OUTBOX)]);
  if (coupleId) broadcastOfflineChange(userId, coupleId);
}

// 跨标签页单发送者锁：确保同一账号同一小屋同时只有一个标签页执行发送队列。
export async function withOutboxLock<T>(
  userId: string,
  coupleId: string,
  fn: () => Promise<T>
): Promise<{ acquired: true; result: T } | { acquired: false }> {
  const lockName = `we2-outbox:${userId}:${coupleId}`;
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return navigator.locks.request(lockName, { ifAvailable: true }, async lock => {
      if (!lock) return { acquired: false as const };
      const result = await fn();
      return { acquired: true as const, result };
    });
  }
  const storageKey = `we2_outbox_lock:${userId}:${coupleId}`;
  const now = Date.now();
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as { tabId: string; expiresAt: number };
      if (parsed.tabId !== tabId && parsed.expiresAt > now) {
        return { acquired: false };
      }
    }
    localStorage.setItem(storageKey, JSON.stringify({ tabId, expiresAt: now + LOCK_TTL_MS }));
  } catch {}
  try {
    const result = await fn();
    return { acquired: true, result };
  } finally {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw && (JSON.parse(raw) as { tabId: string }).tabId === tabId) {
        localStorage.removeItem(storageKey);
      }
    } catch {}
  }
}

export function broadcastOfflineChange(userId: string, coupleId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("ld:offline", { detail: { userId, coupleId } }));
  try {
    const bc = new BroadcastChannel(CHANNEL_NAME);
    bc.postMessage({ userId, coupleId, ts: Date.now() });
    bc.close();
  } catch {}
}

export function subscribeOfflineChange(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onLocal = () => cb();
  window.addEventListener("ld:offline", onLocal);
  let bc: BroadcastChannel | null = null;
  try {
    bc = new BroadcastChannel(CHANNEL_NAME);
    bc.onmessage = () => cb();
  } catch {}
  return () => {
    window.removeEventListener("ld:offline", onLocal);
    try {
      bc?.close();
    } catch {}
  };
}
