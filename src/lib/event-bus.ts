// 按 coupleId 分频道的内存事件总线，内置单用户并发连接上限保护。
// 单实例部署足够；多实例需要 Redis pub/sub。

export type RealtimeEvent = {
  type:
    | "revoke"        // 仅服务器内部使用，断开过期用户的长连接
    | "sync"          // 通用：有变动，客户端刷新
    | "message"       // 新聊天消息
    | "complaint"     // 新吐槽
    | "hammer"        // 被锤了
    | "apology"       // 收到道歉
    | "diary"         // 新日记
    | "photo"         // 新照片
    | "status"        // 对方改了头像/心情/上下线
    | "typing"        // 对方正在输入（纯内存广播，不入库）
    | "draw"          // 涂鸦板同步
    | "ping";         // SSE 保活
  actorId?: string;
  payload?: Record<string, unknown>;
  ts: number;
};

type Listener = (event: RealtimeEvent) => void;
type ConnectionHandle = { evict: () => void };

const MAX_SSE_PER_USER = 6;

const shared = globalThis as typeof globalThis & {
  loveChannels?: Map<string, Set<Listener>>;
  lovePresence?: Map<string, Map<string, ConnectionHandle[]>>;
};
const channels = (shared.loveChannels ??= new Map<string, Set<Listener>>());
const presence = (shared.lovePresence ??= new Map<string, Map<string, ConnectionHandle[]>>());

export function connect(coupleId: string, userId: string, evict?: () => void) {
  const users = presence.get(coupleId) ?? new Map<string, ConnectionHandle[]>();
  presence.set(coupleId, users);
  const handles = users.get(userId) ?? [];
  const wasOffline = handles.length === 0;
  const handle: ConnectionHandle = { evict: evict ?? (() => {}) };
  handles.push(handle);
  users.set(userId, handles);

  // 超出单用户并发连接上限时，主动回收最早建立的连接以释放句柄与定时器。
  while (handles.length > MAX_SSE_PER_USER) {
    const oldest = handles.shift();
    if (oldest && oldest !== handle) {
      try {
        oldest.evict();
      } catch {}
    }
  }

  if (wasOffline) publish(coupleId, { type: "status", actorId: userId, payload: { online: true } });

  let disconnected = false;
  return {
    partnerOnline: users.size > 1,
    disconnect() {
      if (disconnected) return;
      disconnected = true;
      const list = users.get(userId);
      if (!list) return;
      const idx = list.indexOf(handle);
      if (idx >= 0) list.splice(idx, 1);
      if (!list.length) {
        users.delete(userId);
        if (!users.size) presence.delete(coupleId);
        publish(coupleId, { type: "status", actorId: userId, payload: { online: false } });
      }
    },
  };
}

function getChannel(coupleId: string): Set<Listener> {
  let set = channels.get(coupleId);
  if (!set) {
    set = new Set();
    channels.set(coupleId, set);
  }
  return set;
}

export function subscribe(coupleId: string, listener: Listener): () => void {
  const ch = getChannel(coupleId);
  ch.add(listener);
  return () => {
    ch.delete(listener);
    if (ch.size === 0) channels.delete(coupleId);
  };
}

export function publish(coupleId: string, event: Omit<RealtimeEvent, "ts">) {
  const ch = channels.get(coupleId);
  if (!ch) return;
  const full: RealtimeEvent = { ...event, ts: Date.now() };
  ch.forEach((l) => {
    try {
      l(full);
    } catch (e) {
      console.error("event listener error", e);
    }
  });
}

export function listenerCount(coupleId: string): number {
  return channels.get(coupleId)?.size ?? 0;
}
