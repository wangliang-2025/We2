import type {
  AIPrefs,
  AIUsageSummary,
  Integration,
  IntegrationInput,
  IntegrationStatus,
  NotifPrefs,
  TestResult,
} from "./integration-types";

// 统一的 API 客户端 - 所有调用都走这里
export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}

type ApiResp<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; details?: Record<string, unknown> };

let viewer: string | null = null;
export function setViewer(id: string | null) {
  viewer = id;
}

export async function request<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers = new Headers(opts.headers);
  const current = viewer;
  if (current) headers.set("x-ld-viewer", current);
  if (opts.body && !(opts.body instanceof FormData) && !(opts.body instanceof Blob)) headers.set("Content-Type", "application/json");
  const timeout = opts.body instanceof FormData || path === "/api/backup" ? 120000 : 30000;
  const res = await fetch(path, {
    credentials: "include", signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(timeout) : undefined, ...opts, headers,
  });
  if (res.status === 401 && current && current === viewer) {
    window.dispatchEvent(new Event("ld:expired"));
  }
  const json: ApiResp<T> = await res.json().catch(() => ({
    ok: false, error: res.status === 413 ? "文件过大" : "服务暂时不可用，请稍后重试",
  }));
  if (!json.ok) throw new RequestError(res.status, json.error, json.code, json.details);
  if (["/api/auth/login", "/api/auth/register", "/api/auth/join", "/api/auth/logout", "/api/auth/delete-account"].includes(path)) {
    // 只广播会话变更，不保存用户信息。
    try { localStorage.setItem("ld_session_change", String(Date.now())); } catch {}
  }
  return json.data;
}

export type ApiUser = {
  id: string;
  email: string;
  name: string;
  avatar: string;
  status: string;
  statusText?: string | null;
  statusUpdatedAt?: string | null;
  role: "you" | "them";
  enabledNotifs?: string | null;
};

export type ApiCouple = {
  id: string;
  inviteCode: string;
  startDate: string;
  cityA: string;
  cityB: string;
  secret?: string | null;
};

export type Me = {
  versions: Record<string, number | string>;
  albums: { album: string | null; _count: number }[];
  photos: number;
  unread: number;
  readId: string | null;
  partnerReadAt?: string | null;
  partnerReadId?: string | null;
  counts: { messages: number; diaries: number };
  me: ApiUser;
  partner: ApiUser | null;
  couple: ApiCouple;
};

export const api = {
  // ===== Auth =====
  register: (data: {
    email: string;
    password: string;
    name: string;
    startDate?: string;
    cityA?: string;
    cityB?: string;
  }) =>
    request<{ user: { id: string; name: string }; couple: { id: string; inviteCode: string } }>(
      "/api/auth/register",
      { method: "POST", body: JSON.stringify(data) }
    ),

  login: (email: string, password: string) =>
    request<{ user: { id: string; name: string } }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  join: (data: { inviteCode: string; email: string; password: string; name: string }) =>
    request<{ user: { id: string; name: string }; couple: { id: string } }>(
      "/api/auth/join",
      { method: "POST", body: JSON.stringify(data) }
    ),

  yearReview: (start: Date) =>
    request<{ messages: number; diaries: number; photos: number }>("/api/year-review?photos=1&start=" + encodeURIComponent(start.toISOString())),
  me: () => request<Me>("/api/auth/me"),

  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),

  logoutAll: () => request<{ message: string }>("/api/auth/logout-all", { method: "POST" }),
  recoveryCode: (password: string) =>
    request<{ code: string }>("/api/auth/recovery-code", {
      method: "POST", body: JSON.stringify({ password }),
    }),
  resetPassword: (email: string, code: string) =>
    request<{ ok: boolean; newPassword: string; message: string }>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    }),

  changePassword: (oldPassword: string, newPassword: string) =>
    request<{ ok: boolean }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ oldPassword, newPassword }),
    }),

  deleteAccount: (confirm: string) =>
    request<{ ok: boolean }>("/api/auth/delete-account", {
      method: "POST",
      body: JSON.stringify({ confirm }),
    }),

  exportData: () => request<unknown>("/api/backup"),
  importData: (body: string) => request<import("./backup").RestoreReport>("/api/backup", { method: "POST", body }),
  backupEstimate: () => request<import("./backup-jobs").BackupEstimate>("/api/backup/estimate"),
  listBackupJobs: () => request<import("./backup-jobs").BackupJobView[]>("/api/backup/jobs"),
  createBackupExportJob: (partSizeMiB: 50 | 100) =>
    request<import("./backup-jobs").BackupJobView>("/api/backup/jobs", {
      method: "POST",
      body: JSON.stringify({ kind: "export", partSizeMiB }),
    }),
  createBackupImportJob: (manifest: unknown) =>
    request<import("./backup-jobs").BackupJobView>("/api/backup/jobs", {
      method: "POST",
      body: JSON.stringify({ kind: "import", manifest }),
    }),
  getBackupJob: (id: string) =>
    request<import("./backup-jobs").BackupJobView>("/api/backup/jobs/" + encodeURIComponent(id)),
  cancelBackupJob: (id: string) =>
    request<import("./backup-jobs").BackupJobView>("/api/backup/jobs/" + encodeURIComponent(id), {
      method: "DELETE",
    }),
  uploadBackupPart: (jobId: string, partNumber: number, file: File) =>
    request<import("./backup-jobs").BackupJobView & { partReused?: boolean }>(
      `/api/backup/jobs/${encodeURIComponent(jobId)}/parts/${partNumber}`,
      { method: "PUT", body: file, signal: AbortSignal.timeout(120000) }
    ),
  commitBackupJob: (jobId: string, expectedPreviewHash?: string) =>
    request<{ status: "done"; report: import("./backup").RestoreReport; job: import("./backup-jobs").BackupJobView }>(
      `/api/backup/jobs/${encodeURIComponent(jobId)}/commit`,
      { method: "POST", body: JSON.stringify({ expectedPreviewHash }), signal: AbortSignal.timeout(120000) }
    ),

  // ===== Profile =====
  patchProfile: (patch: Record<string, unknown>) =>
    request<{ ok: true }>("/api/profile", { method: "PATCH", body: JSON.stringify(patch) }),

  // ===== Photos =====
  listPhotos: (before?: string, album?: string, beforeAt?: string) => {
    const query = new URLSearchParams();
    if (before) query.set("before", before);
    if (beforeAt) query.set("beforeAt", beforeAt);
    if (album) query.set("album", album);
    return request<import("./storage").Photo[]>("/api/photos?" + query);
  },
  searchPhotos: (query: string, signal: AbortSignal) =>
    request<import("./storage").Photo[]>("/api/photos/search", { method: "POST", body: JSON.stringify({ query }), signal }),
  readMessages: (id: string) => request("/api/messages/read", { method: "POST", body: JSON.stringify({ id }) }),
  addPhoto: (data: { url: string; thumbnail?: string; caption?: string; location?: string; album?: string }) =>
    request<unknown>("/api/photos", { method: "POST", body: JSON.stringify(data) }),
  patchPhoto: (id: string, data: { caption?: string; location?: string; album?: string; date?: string }) =>
    request<unknown>(`/api/photos/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  removePhoto: (id: string) => request<unknown>(`/api/photos/${id}`, { method: "DELETE" }),
  uploadImage: (file: File, original = false) => {
    const fd = new FormData();
    fd.append("file", file);
    if (original) fd.append("original", "true");
    return request<{ url: string; thumbnail: string; width: number; height: number }>(
      "/api/upload",
      { method: "POST", body: fd }
    );
  },
  uploadAudio: (file: Blob, duration: number, filename = "voice.webm") => {
    const fd = new FormData();
    fd.append("file", file, filename);
    fd.append("duration", String(Math.max(1, Math.round(duration))));
    return request<{ url: string; duration: number }>("/api/upload/audio", { method: "POST", body: fd });
  },

  // ===== Diaries =====
  searchDiaries: (query: string, signal: AbortSignal) =>
    request<{ id: string; title: string; preview: string }[]>("/api/diaries/search", {
      method: "POST", body: JSON.stringify({ query }), signal,
    }),
  getDiary: (id: string) => request<unknown>("/api/diaries/" + encodeURIComponent(id)),
  getDraftMeta: (key: string) =>
    request<{ draft: { title: string; content: string; mood: 1 | 2 | 3 | 4 | 5; weather: string; privacy: "public" | "private" | "capsule"; unlockAt: string } | null; version: number; deleted: boolean; updatedAt: string | null }>(
      "/api/diaries/draft?meta=1&key=" + encodeURIComponent(key)
    ),
  putDraft: (key: string, data: { title: string; content: string; mood: number; weather: string; privacy: string; unlockAt: string; baseVersion?: number }) =>
    request<{ ok: true; version: number; updatedAt: string }>(
      "/api/diaries/draft?key=" + encodeURIComponent(key),
      { method: "PUT", body: JSON.stringify(data) }
    ),
  deleteDraft: (key: string, baseVersion?: number) =>
    request<{ ok: true; version: number }>(
      "/api/diaries/draft?key=" + encodeURIComponent(key) + (baseVersion !== undefined ? "&baseVersion=" + baseVersion : ""),
      { method: "DELETE" }
    ),
  listDiaries: (before?: string, beforeAt?: string) => {
    const q = new URLSearchParams();
    if (before) q.set("before", before);
    if (beforeAt) q.set("beforeAt", beforeAt);
    const qs = q.toString();
    return request<unknown[]>("/api/diaries" + (qs ? "?" + qs : ""));
  },
  patchDiary: (id: string, data: Record<string, unknown>) =>
    request<unknown>('/api/diaries/' + id, { method: "PATCH", body: JSON.stringify(data) }),
  addDiary: (data: Record<string, unknown>) =>
    request<unknown>("/api/diaries", { method: "POST", body: JSON.stringify(data) }),
  removeDiary: (id: string) => request<unknown>(`/api/diaries/${id}`, { method: "DELETE" }),

  // ===== Messages =====
  listMessages: (since?: string, sinceId?: string) => {
    const q = new URLSearchParams();
    if (since) q.set("since", since);
    if (sinceId) q.set("sinceId", sinceId);
    const qs = q.toString();
    return request<unknown[]>("/api/messages" + (qs ? "?" + qs : ""));
  },
  olderMessages: (before: string, beforeAt?: string) => {
    const q = new URLSearchParams({ before });
    if (beforeAt) q.set("beforeAt", beforeAt);
    return request<unknown[]>("/api/messages?" + q.toString());
  },
  findMessageByClientId: (clientMessageId: string) =>
    request<import("./storage").Message[]>("/api/messages?clientMessageId=" + encodeURIComponent(clientMessageId)),
  aroundMessages: (messageId: string) =>
    request<import("./storage").Message[]>("/api/messages?around=" + encodeURIComponent(messageId)),
  addMessage: (data: Record<string, unknown>) =>
    request<unknown>("/api/messages", { method: "POST", body: JSON.stringify(data) }),
  clearMessages: () => request<unknown>("/api/messages", { method: "DELETE" }),
  removeMessage: (id: string) => request<unknown>(`/api/messages/${id}`, { method: "DELETE" }),

  // ===== Bottles =====
  addBottle: (text: string) =>
    request<{ created: unknown }>("/api/bottles", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  pickBottle: () =>
    request<{ picked: unknown | null }>("/api/bottles", {
      method: "POST",
      body: JSON.stringify({ action: "pick" }),
    }),

  // ===== Anniversaries =====
  listAnniversaries: () => request<unknown[]>("/api/anniversaries"),
  addAnniversary: (data: Record<string, unknown>) =>
    request<unknown>("/api/anniversaries", { method: "POST", body: JSON.stringify(data) }),
  patchAnniversary: (id: string, patch: Record<string, unknown>) =>
    request<unknown>("/api/anniversaries/" + id, { method: "PATCH", body: JSON.stringify(patch) }),
  removeAnniversary: (id: string) =>
    request<unknown>(`/api/anniversaries/${id}`, { method: "DELETE" }),

  // ===== Wishes =====
  listWishes: () => request<unknown[]>("/api/wishes"),
  addWish: (data: Record<string, unknown>) =>
    request<unknown>("/api/wishes", { method: "POST", body: JSON.stringify(data) }),
  patchWish: (id: string, patch: Record<string, unknown>) =>
    request<unknown>("/api/wishes/" + id, { method: "PATCH", body: JSON.stringify(patch) }),
  removeWish: (id: string) => request<unknown>(`/api/wishes/${id}`, { method: "DELETE" }),

  // ===== Places =====
  listPlaces: () => request<unknown[]>("/api/places"),
  addPlace: (data: Record<string, unknown>) =>
    request<unknown>("/api/places", { method: "POST", body: JSON.stringify(data) }),
  patchPlace: (id: string, patch: Record<string, unknown>) =>
    request<unknown>("/api/places/" + id, { method: "PATCH", body: JSON.stringify(patch) }),
  removePlace: (id: string) => request<unknown>(`/api/places/${id}`, { method: "DELETE" }),

  // ===== Moods =====
  listMoods: () => request<unknown[]>("/api/moods"),
  setMood: (date: string, patch: { mood?: number; note?: string }) =>
    request<unknown>("/api/moods", {
      method: "POST",
      body: JSON.stringify({ date, ...patch }),
    }),

  // ===== Complaints =====
  listComplaints: () => request<unknown[]>("/api/complaints"),
  addComplaint: (data: Record<string, unknown>) =>
    request<unknown>("/api/complaints", { method: "POST", body: JSON.stringify(data) }),
  hammerComplaint: (id: string) =>
    request<unknown>(`/api/complaints/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "hammer" }),
    }),
  apologizeComplaint: (id: string, apology: string) =>
    request<unknown>(`/api/complaints/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ action: "apologize", apology }),
    }),
  removeComplaint: (id: string) => request<unknown>(`/api/complaints/${id}`, { method: "DELETE" }),

  draw: (payload: unknown) => request("/api/draw", { method: "POST", body: JSON.stringify(payload) }),
  retryDue: () => request("/api/deliveries", { method: "POST", body: "{}" }),
  checkDates: () => request("/api/anniversary-check", { method: "POST" }),

  integrations: () => request<IntegrationStatus>("/api/integrations"),
  saveIntegration: (
    data:
      | { aiMode: string }
      | IntegrationInput
      | { channel: Integration; remove: true }
      | { pushPreview: boolean }
      | { notifPrefs: NotifPrefs }
      | { aiPrefs: AIPrefs }
  ) =>
    request<IntegrationStatus>("/api/integrations", { method: "PATCH", body: JSON.stringify(data) }),
  testIntegration: (data: IntegrationInput) =>
    request<TestResult>(
      data.channel === "ai" || data.channel === "aiBackup" ? "/api/ai/test" : "/api/notify/test",
      { method: "POST", body: JSON.stringify(data) }
    ),
  fetchAIModels: (data: { slot: "primary" | "backup"; value?: string; apiKey?: string }) =>
    request<{ ok: boolean; models: string[]; message: string }>("/api/ai/models", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  getAIUsage: () => request<AIUsageSummary>("/api/ai/usage"),
  aiAssist: (data: { feature: string; input: string; confirmed: boolean }) =>
    request<{ source: "ai" | "original"; content: string; provider?: string; model?: string; reason?: string }>(
      "/api/ai/assist",
      { method: "POST", body: JSON.stringify(data) }
    ),

  // ===== AI =====
  memories: (params: { mode?: "timeline" | "onThisDay"; types?: string[]; year?: number; month?: number; cursor?: string | null; limit?: number }) => {
    const q = new URLSearchParams();
    if (params.mode) q.set("mode", params.mode);
    if (params.types?.length) q.set("types", params.types.join(","));
    if (params.year) q.set("year", String(params.year));
    if (params.month) q.set("month", String(params.month));
    if (params.cursor) q.set("cursor", params.cursor);
    if (params.limit) q.set("limit", String(params.limit));
    return request<import("./memories").MemoryQueryResult>("/api/memories?" + q.toString());
  },
  questions: () =>
    request<{
      solo: boolean;
      today: string;
      streak: number;
      current: import("./questions").QuestionView;
      history: import("./questions").QuestionView[];
      customQuestions: { id: string; questionZh: string; questionEn: string; usedOn: string | null }[];
    }>("/api/questions"),
  submitAnswer: (questionId: string, content: string) =>
    request<{ justRevealed: boolean; question: import("./questions").QuestionView }>(
      `/api/questions/${encodeURIComponent(questionId)}/answer`,
      { method: "PUT", body: JSON.stringify({ content }) }
    ),
  deleteAnswer: (questionId: string) =>
    request<{ ok: true }>(`/api/questions/${encodeURIComponent(questionId)}/answer`, { method: "DELETE" }),
  bookmarkQuestion: (questionId: string, active: boolean) =>
    request<{ ok: true; bookmarked: boolean }>(`/api/questions/${encodeURIComponent(questionId)}/bookmark`, {
      method: active ? "POST" : "DELETE",
    }),
  skipQuestion: (questionId: string) =>
    request<{ ok: true }>("/api/questions", { method: "POST", body: JSON.stringify({ action: "skip", questionId }) }),
  addCustomQuestion: (questionZh: string, questionEn?: string) =>
    request<unknown>("/api/questions", {
      method: "POST",
      body: JSON.stringify({ action: "custom", questionZh, questionEn }),
    }),

  aiLoveQuote: (locale: "zh" | "en" = "zh", manual = false) =>
    request<{ source: "ai" | "local"; content: string }>(`/api/ai/love-quote?locale=${locale}&manual=${manual ? 1 : 0}`),
  aiApology: (complaint: string) =>
    request<{ source: "ai" | "fallback"; content: string }>("/api/ai/apology", {
      method: "POST",
      body: JSON.stringify({ complaint }),
    }),
};
