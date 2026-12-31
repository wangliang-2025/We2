"use client";

// 云端存储抽象层
// 设计：保持原有 sync API（store.xxx.list() 同步返回），底层走 API 调用 + 内存缓存
// 组件无需修改即可享受云端同步
import { api, RequestError, setViewer, type Me, type ApiUser } from "./api-client";

// ====== 类型定义（与原 localStorage 版兼容）======

export type Profile = {
  yourName: string;
  theirName: string;
  startDate: string;
  cityA: string;
  cityB: string;
  theme: "light" | "dark" | "auto";
  secret?: string;
  yourAvatar?: string;
  theirAvatar?: string;
  yourStatus?: string;
  theirStatus?: string;
  yourStatusText?: string;
  theirStatusText?: string;
  yourStatusUpdatedAt?: string;
  theirStatusUpdatedAt?: string;
  inviteCode?: string;
  isReady?: boolean;
  partnerOnline?: boolean;
};

export type Photo = {
  id: string;
  url: string;
  thumbnail?: string;
  caption?: string;
  location?: string;
  album?: string;
  createdAt: string;
  tags?: string[];
};

export type Diary = {
  id: string;
  title: string;
  content: string;
  mood: 1 | 2 | 3 | 4 | 5;
  weather?: string;
  locked?: boolean;
  privacy: "public" | "private" | "capsule";
  unlockAt?: string;
  authorId: string;
  version?: number;
  createdAt: string;
};

export type Message = {
  id: string;
  text: string;
  type: "text" | "interaction";
  interactionType?: "poke" | "hug" | "kiss" | "pat";
  clientMessageId?: string | null;
  replyToId?: string | null;
  replyTo?: { id: string; available: boolean; authorId?: string; preview?: string; isImage?: boolean } | null;
  authorId: string;
  createdAt: string;
};

export type Bottle = {
  id: string;
  text: string;
  authorId: string;
  createdAt: string;
  pickedAt?: string;
};

export type Anniversary = {
  id: string;
  name: string;
  date: string;
  repeat: boolean;
  emoji?: string;
};

export type Wish = {
  id: string;
  text: string;
  description?: string;
  category: "travel" | "food" | "experience" | "life" | "longterm";
  done: boolean;
  doneAt?: string;
  dueDate?: string | null;
  photo?: string;
};

export type Place = {
  id: string;
  name: string;
  type: "visited" | "wishlist";
  notes?: string;
  visitDate?: string;
  latitude?: number | null;
  longitude?: number | null;
  emoji?: string;
};

export type MoodEntry = {
  date: string;
  yourMood?: 1 | 2 | 3 | 4 | 5;
  theirMood?: 1 | 2 | 3 | 4 | 5;
  note?: string;
};

export type Complaint = {
  id: string;
  authorId: string;
  category: "small" | "big" | "cute";
  content: string;
  hammered: number;
  apologized: boolean;
  apology?: string;
  createdAt: string;
  apologizedAt?: string;
};

// ====== 内存缓存 ======

type Cache = {
  me: ApiUser | null;
  partner: ApiUser | null;
  coupleId: string | null;
  inviteCode: string | null;
  startDate: string;
  cityA: string;
  cityB: string;
  secret?: string;
  theme: "light" | "dark" | "auto";
  photos: Photo[];
  diaries: Diary[];
  messages: Message[];
  anniversaries: Anniversary[];
  wishes: Wish[];
  places: Place[];
  moods: MoodEntry[];
  complaints: Complaint[];
  partnerOnline: boolean;
  lastMessageId: string | null;
  partnerReadAt: string | null;
  partnerReadId: string | null;
};

const initial: Cache = {
  me: null,
  partner: null,
  coupleId: null,
  inviteCode: null,
  startDate: new Date().toISOString().slice(0, 10),
  cityA: "北京",
  cityB: "上海",
  secret: undefined,
  theme: "auto",
  photos: [],
  diaries: [],
  messages: [],
  anniversaries: [],
  wishes: [],
  places: [],
  moods: [],
  complaints: [],
  partnerOnline: false,
  lastMessageId: null,
  partnerReadAt: null,
  partnerReadId: null,
};

let cache = { ...initial };
function readTheme(): "light" | "dark" | "auto" {
  if (typeof window === "undefined") return "auto";
  try {
    const v = localStorage.getItem("ld_theme");
    return v === "light" || v === "dark" ? v : "auto";
  } catch { return "auto"; }
}

function writeTheme(t: "light" | "dark" | "auto") {
  try { localStorage.setItem("ld_theme", t); } catch {}
}

cache.theme = typeof window !== "undefined" ? readTheme() : "auto";

function emit() {
  window.dispatchEvent(new CustomEvent("ld:storage", { detail: { key: "*" } }));
}

let lastFullSync = 0;
let lastSyncFingerprint = "";
let generation = 0;
let revision = 0;
let writes = Promise.resolve();
let syncing: Promise<void> | null = null;
let refreshAgain = false;
let counts = { messages: 0, diaries: 0 };
let pages = { messages: 1, diaries: 1, photos: 1 };
let versions: Me["versions"] | null = null;
let photoCount = 0;
let albums: Me["albums"] = [];
let unread = 0;
let reading = false;
let readRevision = 0;

export function resetStore() {
  generation++;
  setViewer(null);
  cache = { ...initial, theme: cache.theme };
  pages = { messages: 1, diaries: 1, photos: 1 };
  versions = null;
  unread = photoCount = 0;
  albums = [];
  reading = false;
  counts = { messages: 0, diaries: 0 };
  lastFullSync = 0;
  lastSyncFingerprint = "";
  syncing = null;
  refreshAgain = false;
  writes = Promise.resolve();
  // 删除旧版跨账号共用的明文缓存。
  try { localStorage.removeItem("ld_cache"); } catch {}
}

async function loadHistory<T extends { id: string; createdAt?: string }>(
  kind: keyof typeof pages, limit: number
) {
  const result: T[] = [];
  const isChat = kind === "messages";
  for (let page = 0; page < limit; page++) {
    const batch = (isChat
      ? page ? await api.olderMessages(result[0].id, result[0].createdAt) : await api.listMessages()
      : kind === "photos" ? await api.listPhotos(result.at(-1)?.id, undefined, result.at(-1)?.createdAt)
      : await api.listDiaries(result.at(-1)?.id, result.at(-1)?.createdAt)) as T[];
    if (isChat) result.unshift(...batch);
    else result.push(...batch);
    if (batch.length < (isChat ? 500 : kind === "photos" ? 60 : 50)) break;
  }
  return result;
}

async function refresh(session: number) {
  do {
    refreshAgain = false;
    const version = revision;
    const readVersion = readRevision;
    await writes;
    if (generation !== session) return;
    const account = await api.me();
    const { me, partner, couple, counts: totals, versions: latest } = account;
    if (generation !== session) return;
    if (cache.me && (cache.me.id !== me.id || cache.coupleId !== couple.id)) {
      window.location.reload();
      return;
    }
    setViewer(me.id);
    // 登录时拉取各模块首屏。后续按 SQLite 事务内更新的版本号取变化的模块。
    const changed = (key: string) => !versions || latest[key] !== versions[key];
    const [photos, diaries, messages, anniversaries, wishes, places, moods, complaints] = await Promise.all([
      changed("photos") ? loadHistory<Photo>("photos", pages.photos) : cache.photos,
      changed("diaries") || changed("day") ? loadHistory<Diary>("diaries", pages.diaries) : cache.diaries,
      changed("messages") ? syncMessages(account) : cache.messages,
      changed("anniversaries") || changed("day") ? api.listAnniversaries() : cache.anniversaries,
      changed("wishes") ? api.listWishes() : cache.wishes,
      changed("places") ? api.listPlaces() : cache.places,
      changed("moods") ? api.listMoods() : cache.moods,
      changed("complaints") ? api.listComplaints() : cache.complaints,
    ]);
    if (generation !== session) return;
    if (revision !== version) {
      refreshAgain = true;
      continue;
    }
    const prevFingerprint = lastSyncFingerprint;
    const nextFingerprint = JSON.stringify({
      latest,
      me,
      partner,
      couple,
      unread: account.unread,
      readId: account.readId,
      partnerReadAt: account.partnerReadAt ?? null,
      partnerReadId: account.partnerReadId ?? null,
    });
    versions = latest;
    albums = account.albums;
    photoCount = account.photos;
    if (!reading && readVersion === readRevision) {
      cache.lastMessageId = account.readId;
      unread = account.unread;
    }
    counts = totals;
    cache = {
      ...cache, me, partner, coupleId: couple.id, inviteCode: couple.inviteCode,
      startDate: couple.startDate, cityA: couple.cityA, cityB: couple.cityB,
      secret: couple.secret || undefined, photos: photos as Photo[], diaries, messages,
      anniversaries: anniversaries as Anniversary[], wishes: wishes as Wish[],
      places: places as Place[], moods: moods as MoodEntry[], complaints: complaints as Complaint[],
      partnerReadAt: account.partnerReadAt ?? null,
      partnerReadId: account.partnerReadId ?? null,
    };
    lastFullSync = Date.now();
    lastSyncFingerprint = nextFingerprint;
    if (prevFingerprint !== nextFingerprint) {
      emit();
    }
  } while (refreshAgain);
}

export function hydrateFromServer() {
  if (syncing) {
    refreshAgain = true;
    return syncing;
  }
  const session = generation;
  syncing = refresh(session).finally(() => {
    if (session === generation) syncing = null;
  });
  return syncing;
}

function reportFailure(err: unknown) {
  if (err instanceof RequestError && err.status === 401) {
    window.dispatchEvent(new Event("ld:expired"));
    return;
  }
  const message = err instanceof RequestError ? err.message : "同步失败，请检查网络后重试";
  window.dispatchEvent(new CustomEvent("ld:error", { detail: { message } }));
}

async function loadMore(kind: keyof typeof pages) {
  const session = generation;
  try {
    if (syncing) await syncing;
    if (generation !== session) return false;
    const first = cache.messages[0]?.id;
    if (kind === "messages" && first) {
      const previous = cache.messages;
      const older = await api.olderMessages(first, previous[0]?.createdAt) as Message[];
      if (cache.messages !== previous) return false;
      cache.messages = [...older, ...previous];
    } else if (kind === "diaries") {
      const previous = cache.diaries;
      const lastDiary = previous.at(-1);
      const older = await api.listDiaries(lastDiary?.id, lastDiary?.createdAt) as Diary[];
      if (cache.diaries !== previous) return false;
      cache.diaries = [...previous, ...older];
    } else if (kind === "photos") {
      const previous = cache.photos;
      const lastPhoto = previous.at(-1);
      const older = await api.listPhotos(lastPhoto?.id, undefined, lastPhoto?.createdAt);
      if (cache.photos !== previous) return false;
      cache.photos = [...previous, ...older];
    } else return false;
    revision++;
    pages[kind]++;
    emit();
    return true;
  } catch (err) {
    if (session === generation) reportFailure(err);
    return false;
  }
}

async function syncMessages(account: Me) {
  const last = cache.messages.at(-1);
  const delta = account.counts.messages - counts.messages;
  const verDelta = Number(account.versions.messages) - Number(versions?.messages ?? 0);
  if (last && delta > 0 && delta <= 2500 && verDelta === delta) {
    const merged = [...cache.messages];
    const seen = new Set(merged.map(m => m.id));
    let cursorAt = last.createdAt;
    let cursorId = last.id;
    let pulled = 0;
    for (let batchIdx = 0; batchIdx < 5 && pulled < delta; batchIdx++) {
      const batch = (await api.listMessages(cursorAt, cursorId)) as Message[];
      if (!batch.length) break;
      for (const m of batch) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          merged.push(m);
          pulled++;
        }
      }
      const tail = batch.at(-1)!;
      cursorAt = tail.createdAt;
      cursorId = tail.id;
      if (batch.length < 500) break;
    }
    if (pulled === delta) return merged;
  }
  return loadHistory<Message>("messages", pages.messages);
}

// ====== Profile（兼容老接口）======

function buildProfile(): Profile {
  const me = cache.me;
  const partner = cache.partner;
  return {
    yourName: me?.name || "宝贝",
    theirName: partner?.name || "亲爱的",
    startDate: cache.startDate,
    cityA: cache.cityA,
    cityB: cache.cityB,
    theme: cache.theme,
    secret: cache.secret,
    yourAvatar: me?.avatar || "🐰",
    theirAvatar: partner?.avatar || "🦁",
    yourStatus: me?.status || "sunny",
    theirStatus: partner?.status || "sunny",
    yourStatusText: me?.statusText || undefined,
    theirStatusText: partner?.statusText || undefined,
    yourStatusUpdatedAt: me?.statusUpdatedAt || undefined,
    theirStatusUpdatedAt: partner?.statusUpdatedAt || undefined,
    inviteCode: cache.inviteCode || undefined,
    isReady: !!cache.me,
    partnerOnline: cache.partnerOnline,
  };
}

// ====== Store（与原 API 相同）======

// 依次提交写操作，避免快速编辑时旧响应覆盖新值。仅在服务器确认后替换列表。
function save<T>(request: () => Promise<T>, commit?: (data: T) => void): Promise<boolean> {
  const session = generation;
  revision++;
  const result = writes.then(async () => {
    if (generation !== session || !cache.me) return false;
    try {
      const data = await request();
      if (generation !== session) return false;
      commit?.(data);
      emit();
      return true;
    } catch (err) {
      if (generation === session) {
        reportFailure(err);
        if (generation === session) void hydrateFromServer().catch(reportFailure);
      }
      return false;
    }
  });
  writes = result.then(() => {});
  return result;
}

export const store = {
  profile: {
    get: (): Profile => buildProfile(),
    set: (p: Partial<Profile>) => {
      if (p.theme) {
        cache.theme = p.theme;
        writeTheme(p.theme);
        emit();
      }
      const patch = {
        name: p.yourName?.trim(), avatar: p.yourAvatar, status: p.yourStatus,
        statusText: "yourStatusText" in p ? p.yourStatusText || null : undefined,
        cityA: p.cityA?.trim(), cityB: p.cityB?.trim(), startDate: p.startDate,
        secret: "secret" in p ? p.secret?.trim() || null : undefined,
      };
      if (Object.values(patch).some(v => v !== undefined)) {
        return save(() => api.patchProfile(patch), () => {
          if (!cache.me) return;
          if (patch.name !== undefined) cache.me.name = patch.name;
          if (patch.avatar !== undefined) cache.me.avatar = patch.avatar;
          if (patch.status !== undefined) cache.me.status = patch.status;
          if (patch.statusText !== undefined) cache.me.statusText = patch.statusText;
          if (p.yourStatusUpdatedAt) cache.me.statusUpdatedAt = p.yourStatusUpdatedAt;
          if (patch.cityA !== undefined) cache.cityA = patch.cityA;
          if (patch.cityB !== undefined) cache.cityB = patch.cityB;
          if (patch.startDate !== undefined) cache.startDate = patch.startDate;
          if (patch.secret !== undefined) cache.secret = patch.secret || undefined;
        });
      }
      return Promise.resolve(true);
    },
  },

  photos: {
    list: () => cache.photos,
    count: () => photoCount,
    albums: () => albums,
    more: () => loadMore("photos"),
    add: (photo: Omit<Photo, "id" | "createdAt">) =>
      save(() => api.addPhoto(photo), data => { cache.photos = [data as Photo, ...cache.photos]; photoCount++; }),
    update: (id: string, patch: Partial<Photo> & { date?: string }) =>
      save(() => api.patchPhoto(id, patch), data => {
        cache.photos = cache.photos.map(p => p.id === id ? data as Photo : p);
      }),
    remove: (id: string) => save(() => api.removePhoto(id), () => {
      cache.photos = cache.photos.filter(p => p.id !== id);
      photoCount--;
    }),
  },

  diaries: {
    list: () => cache.diaries,
    count: () => counts.diaries,
    more: () => loadMore("diaries"),
    add: (d: Omit<Diary, "id" | "createdAt" | "authorId">) =>
      save(() => api.addDiary(d), data => {
        cache.diaries = [data as Diary, ...cache.diaries];
        counts.diaries++;
      }),
    update: (id: string, d: Partial<Diary> & { baseVersion?: number }) => save(() => api.patchDiary(id, d), data => {
      cache.diaries = cache.diaries.map(item => item.id === id ? data as Diary : item);
    }),
    remove: (id: string) => save(() => api.removeDiary(id), () => {
      cache.diaries = cache.diaries.filter(d => d.id !== id);
      counts.diaries--;
    }),
  },

  messages: {
    list: () => cache.messages,
    count: () => counts.messages,
    more: () => loadMore("messages"),
    add: (m: Omit<Message, "id" | "createdAt" | "authorId">) =>
      save(() => api.addMessage(m), data => {
        const msg = data as Message;
        const exists = cache.messages.some(
          item => item.id === msg.id || (Boolean(msg.clientMessageId) && item.clientMessageId === msg.clientMessageId)
        );
        if (!exists) {
          cache.messages = [...cache.messages, msg];
          counts.messages++;
        } else {
          cache.messages = cache.messages.map(item =>
            item.id === msg.id || (Boolean(msg.clientMessageId) && item.clientMessageId === msg.clientMessageId)
              ? msg
              : item
          );
        }
      }),
    upsertLocal: (msg: Message) => {
      const exists = cache.messages.some(
        item => item.id === msg.id || (Boolean(msg.clientMessageId) && item.clientMessageId === msg.clientMessageId)
      );
      if (!exists) {
        cache.messages = [...cache.messages, msg];
        counts.messages++;
      } else {
        cache.messages = cache.messages.map(item =>
          item.id === msg.id || (Boolean(msg.clientMessageId) && item.clientMessageId === msg.clientMessageId)
            ? msg
            : item
        );
      }
      emit();
    },
    clear: () => save(() => api.clearMessages(), () => {
      cache.messages = [];
      counts.messages = 0;
    }),
  },

  bottles: {
    add: (text: string) => save(() => api.addBottle(text)),
    pickRandom: async () => (await api.pickBottle()).picked as Bottle | null,
  },

  anniversaries: {
    list: () => cache.anniversaries,
    add: (a: Omit<Anniversary, "id">) => save(() => api.addAnniversary(a), data => {
      cache.anniversaries = [...cache.anniversaries, data as Anniversary];
    }),
    update: (id: string, patch: Omit<Anniversary, "id">) => save(() => api.patchAnniversary(id, patch), data => {
      cache.anniversaries = cache.anniversaries.map(a => a.id === id ? data as Anniversary : a);
    }),
    remove: (id: string) => save(() => api.removeAnniversary(id), () => {
      cache.anniversaries = cache.anniversaries.filter(a => a.id !== id);
    }),
  },

  wishes: {
    list: () => cache.wishes,
    add: (w: Omit<Wish, "id" | "done">) => save(() => api.addWish(w), data => {
      cache.wishes = [data as Wish, ...cache.wishes];
    }),
    update: (id: string, patch: Partial<Omit<Wish, "id" | "doneAt">>) => save(() => api.patchWish(id, patch), data => {
      cache.wishes = cache.wishes.map(w => w.id === id ? data as Wish : w);
    }),
    remove: (id: string) => save(() => api.removeWish(id), () => {
      cache.wishes = cache.wishes.filter(w => w.id !== id);
    }),
  },

  places: {
    list: () => cache.places,
    add: (p: Omit<Place, "id">) => save(() => api.addPlace(p), data => {
      cache.places = [...cache.places, data as Place];
    }),
    update: (id: string, patch: Partial<Omit<Place, "id">>) =>
      save(() => api.patchPlace(id, patch), data => {
        cache.places = cache.places.map(p => p.id === id ? data as Place : p);
      }),
    remove: (id: string) => save(() => api.removePlace(id), () => {
      cache.places = cache.places.filter(p => p.id !== id);
    }),
  },

  moods: {
    list: () => cache.moods,
    set: (date: string, patch: Pick<MoodEntry, "yourMood" | "note">) => {
      return save(() => api.setMood(date, { mood: patch.yourMood, note: patch.note }), data => {
        const updated = data as MoodEntry;
        cache.moods = cache.moods.some(m => m.date === date)
          ? cache.moods.map(m => m.date === date ? updated : m)
          : [...cache.moods, updated];
      });
    },
    get: (date: string) => cache.moods.find(m => m.date === date),
  },

  complaints: {
    list: () => cache.complaints,
    add: (c: Pick<Complaint, "content" | "category">) => save(() => api.addComplaint(c), data => {
      cache.complaints = [data as Complaint, ...cache.complaints];
    }),
    hammer: (id: string) => save(() => api.hammerComplaint(id), data => {
      cache.complaints = cache.complaints.map(c => c.id === id ? data as Complaint : c);
    }),
    apologize: (id: string, apology: string) => save(() => api.apologizeComplaint(id, apology), data => {
      cache.complaints = cache.complaints.map(c => c.id === id ? data as Complaint : c);
    }),
    remove: (id: string) => save(() => api.removeComplaint(id), () => {
      cache.complaints = cache.complaints.filter(c => c.id !== id);
    }),
  },

  flushWrites: () => writes,

  // 当前用户辅助方法
  isLoggedIn: () => !!cache.me,
  myId: () => cache.me?.id || null,
  myRole: () => cache.me?.role || null,
  coupleId: () => cache.coupleId,
  partnerRead: () => ({ readAt: cache.partnerReadAt, readId: cache.partnerReadId }),

  setPartnerOnline: (online: boolean) => {
    cache.partnerOnline = online;
    emit();
  },

  unreadCount: () => cache.partner ? unread : 0,

  hasPartner: () => !!cache.partner,

  markRead: () => {
    const last = cache.messages.at(-1)?.id;
    if (!cache.me || !last || cache.lastMessageId === last || reading) return;
    const session = generation;
    reading = true;
    void api.readMessages(last).then(() => {
      if (session !== generation) return;
      readRevision++;
      cache.lastMessageId = last;
      if (cache.messages.at(-1)?.id === last) unread = 0;
    }).catch(() => {
      // 网络恢复或下次同步再尝试，避免清掉尚未确认的未读数。
    }).finally(() => {
      if (session !== generation) return;
      reading = false;
      if (cache.lastMessageId === last) emit();
    });
  },
};

export function useStorageEvent(handler: (key: string) => void) {
  if (typeof window === "undefined") return;
  const fn = (e: Event) => {
    const ce = e as CustomEvent<{ key: string }>;
    handler(ce.detail.key);
  };
  window.addEventListener("ld:storage", fn);
  return () => window.removeEventListener("ld:storage", fn);
}

export function getCacheStats() {
  return {
    lastFullSync,
    coupleId: cache.coupleId,
    isLoggedIn: !!cache.me,
    counts: {
      photos: cache.photos.length,
      diaries: cache.diaries.length,
      messages: cache.messages.length,
      anniversaries: cache.anniversaries.length,
      wishes: cache.wishes.length,
      places: cache.places.length,
      complaints: cache.complaints.length,
    },
  };
}
