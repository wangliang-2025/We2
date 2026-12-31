import { imageName, messageImage } from "./media";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { ApiError, getSecret, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { homeToday } from "@/lib/calendar";
import { visibleDiary } from "@/lib/diary";
import { publish } from "@/lib/event-bus";

const MEDIA_NAME_RE = /^[\w-]+(?:\.thumb\.webp|\.webp|\.original)$/;

export const MODULE_KEYS = [
  "diaries",
  "drafts",
  "photos",
  "messages",
  "bottles",
  "complaints",
  "anniversaries",
  "wishes",
  "places",
  "moods",
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

export type ModuleStats = {
  added: number;
  existing: number;
  pendingMedia: number;
  skippedPermission: number;
  failed: number;
};

export type MediaStats = {
  restored: number;
  originalsRestored: number;
  reused: number;
  conflicted: number;
  missing: number;
};

export type RestoreReport = {
  restored: number;
  modules: Record<ModuleKey, ModuleStats>;
  media: MediaStats;
  reasons: string[];
};

export type RestorePreview = RestoreReport & {
  previewHash: string;
};

export type ManifestPartV2 = {
  partNumber: number;
  filename: string;
  compressedBytes: number;
  uncompressedBytes: number;
  entryCount: number;
  sha256: string;
  partIndexSha256: string;
  mediaCount: number;
  recordCount: number;
};

export type BackupManifestV2 = {
  formatVersion: 2;
  batchId: string;
  exportedAt: string;
  userId: string;
  coupleId: string;
  partSizeBytes: number;
  totalParts: number;
  parts: ManifestPartV2[];
  missing: string[];
  counts: Record<ModuleKey, number>;
  mediaHashes: Record<string, string>;
  signature: string;
};

export type StagedMediaEntry = {
  filePath: string;
  sha256: string;
};

export function emptyModuleStats(): ModuleStats {
  return { added: 0, existing: 0, pendingMedia: 0, skippedPermission: 0, failed: 0 };
}

export function emptyMediaStats(): MediaStats {
  return { restored: 0, originalsRestored: 0, reused: 0, conflicted: 0, missing: 0 };
}

export function emptyModules(): Record<ModuleKey, ModuleStats> {
  return {
    diaries: emptyModuleStats(),
    drafts: emptyModuleStats(),
    photos: emptyModuleStats(),
    messages: emptyModuleStats(),
    bottles: emptyModuleStats(),
    complaints: emptyModuleStats(),
    anniversaries: emptyModuleStats(),
    wishes: emptyModuleStats(),
    places: emptyModuleStats(),
    moods: emptyModuleStats(),
  };
}

export function isValidMediaName(name: string): boolean {
  return MEDIA_NAME_RE.test(name);
}

export function mediaPath(coupleDir: string, userId: string, name: string) {
  if (!isValidMediaName(name)) {
    throw new ApiError(400, "非法媒体文件名");
  }
  return name.endsWith(".original")
    ? path.join(coupleDir, "originals", userId, name)
    : path.join(coupleDir, name);
}

export function getUploadRoot() {
  return path.resolve(process.env.UPLOAD_DIR || "./uploads");
}

export function getCoupleUploadDir(coupleId: string) {
  if (!/^[\w-]+$/.test(coupleId)) throw new ApiError(400, "非法空间标识");
  return path.join(getUploadRoot(), coupleId);
}

export function mediaNames(data: Snapshot, importing = false): Set<string> {
  const names = new Set<string>();
  const add = (url?: string | null, original = false) => {
    const id = imageName(url, data.coupleId);
    if (!id) return;
    names.add(id + ".webp");
    names.add(id + ".thumb.webp");
    if (original) names.add(id + ".original");
  };
  for (const p of data.photos) {
    if (!importing || p.authorId === data.userId) {
      add(p.url, p.authorId === data.userId);
    }
  }
  for (const m of data.messages) {
    if (!importing || m.authorId === data.userId) {
      const id = imageName(messageImage(m.text), data.coupleId);
      if (id) names.add(id + ".webp");
    }
  }
  for (const w of data.wishes) {
    const id = imageName(w.photo, data.coupleId);
    if (id) names.add(id + ".webp");
  }
  return names;
}

export async function mediaExistsOnDisk(coupleDir: string, userId: string, name: string): Promise<boolean> {
  if (!isValidMediaName(name)) return false;
  try {
    await access(mediaPath(coupleDir, userId, name), constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export async function hashFile(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const part of createReadStream(filePath)) {
    hash.update(part);
  }
  return hash.digest("hex");
}

export async function snapshot(me: Awaited<ReturnType<typeof requireUser>>) {
  const where = { coupleId: me.coupleId };
  const [
    photos,
    diaries,
    messages,
    anniversaries,
    wishes,
    places,
    moods,
    complaints,
    bottles,
    drafts,
    preferences,
    favorites,
    homeLayout,
    calendarEvents,
    eventReminderPrefs,
    dailyQuestions,
    dailyAnswersAll,
    reviewAlbums,
    stickyNotes,
    coupleHabits,
    habitCheckins,
    savingsGoals,
    savingsDeposits,
  ] = await prisma.$transaction([
      prisma.photo.findMany({ where }),
      prisma.diary.findMany({ where: { ...where, OR: [{ authorId: me.id }, { privacy: { not: "private" } }] } }),
      prisma.message.findMany({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
      prisma.anniversary.findMany({ where }),
      prisma.wish.findMany({ where }),
      prisma.place.findMany({ where }),
      prisma.mood.findMany({ where }),
      prisma.complaint.findMany({ where }),
      prisma.bottle.findMany({ where: { ...where, OR: [{ authorId: me.id }, { pickedAt: { not: null } }] } }),
      prisma.diaryDraft.findMany({ where: { ...where, userId: me.id, deleted: false } }),
      prisma.preferenceItem.findMany({ where: { ...where, userId: me.id } }),
      prisma.favorite.findMany({ where: { ...where, userId: me.id } }),
      prisma.homeLayout.findUnique({ where: { userId_coupleId: { userId: me.id, coupleId: me.coupleId } } }),
      prisma.calendarEvent.findMany({ where }),
      prisma.eventReminderPref.findMany({ where: { ...where, userId: me.id } }),
      prisma.dailyQuestion.findMany({ where }),
      prisma.dailyAnswer.findMany({ where }),
      prisma.reviewAlbum.findMany({ where: { ...where, userId: me.id } }),
      prisma.stickyNote.findMany({ where }),
      prisma.coupleHabit.findMany({ where }),
      prisma.habitCheckin.findMany({ where: { ...where, userId: me.id } }),
      prisma.savingsGoal.findMany({ where }),
      prisma.savingsDeposit.findMany({ where: { ...where, userId: me.id } }),
    ]);
  // 严格遵守每日问答未揭晓隔离：未揭晓题目仅导出本人答案，绝不导出对方未揭晓答案。
  const revealedIds = new Set(dailyQuestions.filter(q => q.revealedAt !== null).map(q => q.id));
  const dailyAnswers = dailyAnswersAll.filter(a => a.userId === me.id || revealedIds.has(a.questionId));
  const today = homeToday();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    userId: me.id,
    coupleId: me.coupleId,
    profile: { name: me.name, role: me.role, startDate: me.couple.startDate, cityA: me.couple.cityA, cityB: me.couple.cityB },
    bottles,
    drafts,
    photos,
    diaries: diaries.map(d => visibleDiary(d, today)),
    messages,
    anniversaries,
    wishes,
    places,
    moods,
    complaints,
    preferences,
    favorites,
    homeLayout,
    calendarEvents,
    eventReminderPrefs,
    dailyQuestions,
    dailyAnswers,
    reviewAlbums,
    stickyNotes,
    coupleHabits,
    habitCheckins,
    savingsGoals,
    savingsDeposits,
  };
}

// 仅恢复由本实例为当前用户导出的原始记录。避免修改备份伪造作者、路径和权限。
export function signature(data: unknown) {
  return createHmac("sha256", getSecret()).update("we2-backup-v1\n").update(JSON.stringify(data)).digest();
}

export function signatureV2(data: unknown) {
  return createHmac("sha256", getSecret()).update("we2-backup-v2\n").update(JSON.stringify(data)).digest();
}

export type Viewer = Awaited<ReturnType<typeof requireUser>>;
export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

export function verifyBackup(me: Viewer, input: Record<string, unknown>) {
  const { signature: proof, ...data } = input;
  if (
    data.version !== 1 ||
    data.userId !== me.id ||
    data.coupleId !== me.coupleId ||
    typeof proof !== "string" ||
    !/^[a-f0-9]{64}$/.test(proof) ||
    !timingSafeEqual(signature(data), Buffer.from(proof, "hex"))
  ) {
    throw new ApiError(400, "请选择本账号从当前小屋导出的完整备份");
  }
  return data as Snapshot;
}

export function verifyManifestV2(me: Viewer, input: unknown): BackupManifestV2 {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ApiError(400, "备份清单格式无效");
  }
  const { signature: proof, ...data } = input as Record<string, unknown>;
  if (
    data.formatVersion !== 2 ||
    data.userId !== me.id ||
    data.coupleId !== me.coupleId ||
    typeof data.batchId !== "string" ||
    !/^[a-f0-9]{8,32}$/.test(data.batchId) ||
    typeof proof !== "string" ||
    !/^[a-f0-9]{64}$/.test(proof) ||
    !timingSafeEqual(signatureV2(data), Buffer.from(proof, "hex"))
  ) {
    throw new ApiError(400, "备份清单签名无效，或与当前账号/小屋不匹配");
  }
  const parts = data.parts;
  const totalParts = data.totalParts;
  if (!Number.isInteger(totalParts) || (totalParts as number) < 1 || !Array.isArray(parts) || parts.length !== totalParts) {
    throw new ApiError(400, "分卷清单信息不完整");
  }
  const seen = new Set<number>();
  for (const part of parts as ManifestPartV2[]) {
    if (
      !part ||
      !Number.isInteger(part.partNumber) ||
      part.partNumber < 1 ||
      part.partNumber > (totalParts as number) ||
      seen.has(part.partNumber) ||
      typeof part.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(part.sha256) ||
      typeof part.partIndexSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(part.partIndexSha256) ||
      !Number.isFinite(part.compressedBytes) ||
      !Number.isFinite(part.uncompressedBytes) ||
      !Number.isFinite(part.entryCount) ||
      part.compressedBytes > 128 * 1024 * 1024 ||
      part.uncompressedBytes > 128 * 1024 * 1024 ||
      part.entryCount > 10000
    ) {
      throw new ApiError(400, "分卷清单条目无效或超出网页导入上限");
    }
    seen.add(part.partNumber);
  }
  return input as BackupManifestV2;
}

export async function placeStagedMedia(
  coupleId: string,
  userId: string,
  stagedFiles: Map<string, StagedMediaEntry>,
  wantedNames: Set<string>,
  onFileCreated?: (name: string) => Promise<void>
): Promise<{
  availableMedia: Set<string>;
  conflictedMedia: Set<string>;
  createdFiles: string[];
  mediaStats: MediaStats;
}> {
  const coupleDir = getCoupleUploadDir(coupleId);
  await mkdir(coupleDir, { recursive: true });
  const availableMedia = new Set<string>();
  const conflictedMedia = new Set<string>();
  const createdFiles: string[] = [];
  const mediaStats = emptyMediaStats();

  try {
    for (const name of wantedNames) {
      if (!isValidMediaName(name)) continue;
      const staged = stagedFiles.get(name);
      if (!staged) continue;
      const target = mediaPath(coupleDir, userId, name);
      await mkdir(path.dirname(target), { recursive: true });
      try {
        await copyFile(staged.filePath, target, constants.COPYFILE_EXCL);
        createdFiles.push(name);
        if (onFileCreated) await onFileCreated(name);
        availableMedia.add(name);
        mediaStats.restored++;
        if (name.endsWith(".original")) mediaStats.originalsRestored++;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        const existingHash = await hashFile(target);
        if (existingHash === staged.sha256) {
          availableMedia.add(name);
          mediaStats.reused++;
        } else {
          conflictedMedia.add(name);
          mediaStats.conflicted++;
        }
      }
    }
  } catch (err) {
    await cleanupCreatedFiles(coupleId, userId, createdFiles);
    throw err;
  }

  return { availableMedia, conflictedMedia, createdFiles, mediaStats };
}

export async function cleanupCreatedFiles(
  coupleId: string,
  userId: string,
  createdFiles: string[]
): Promise<{ removed: number; kept: number }> {
  if (!createdFiles.length) return { removed: 0, kept: 0 };
  const coupleDir = getCoupleUploadDir(coupleId);
  let removed = 0;
  let kept = 0;

  for (const name of createdFiles) {
    if (!isValidMediaName(name)) continue;
    try {
      const id = name.replace(/\.(?:thumb\.webp|webp|original)$/, "");
      const urls = ["/uploads/", "/api/uploads/"].map(prefix => `${prefix}${coupleId}/${id}.webp`);
      const thumbUrls = ["/uploads/", "/api/uploads/"].map(prefix => `${prefix}${coupleId}/${id}.thumb.webp`);
      const refs = await Promise.all([
        prisma.photo.count({
          where: { coupleId, OR: [{ url: { in: urls } }, { thumbnail: { in: thumbUrls } }] },
        }),
        prisma.wish.count({ where: { coupleId, photo: { in: urls } } }),
        prisma.message.count({ where: { coupleId, text: { in: urls.map(u => `[图片] ${u}`) } } }),
        prisma.trash.count({ where: { coupleId, data: { contains: `${id}.webp` } } }),
      ]);
      if (refs.some(Boolean)) {
        kept++;
        continue;
      }
      await rm(mediaPath(coupleDir, userId, name), { force: true });
      removed++;
    } catch {
      kept++;
    }
  }
  return { removed, kept };
}

export type RestoreOptions = {
  mode: "json" | "zip";
  availableMedia?: Set<string>;
  conflictedMedia?: Set<string>;
  mediaStats?: MediaStats;
  coupleDir?: string;
  missingFromExport?: Set<string>;
  onTransactionCommit?: (tx: Prisma.TransactionClient, report: RestoreReport) => Promise<void>;
};

type RestorePlan = {
  report: RestoreReport;
  diariesToCreate: Array<Omit<Snapshot["diaries"][number], "locked">>;
  draftsToCreate: Snapshot["drafts"];
  photosToCreate: Snapshot["photos"];
  messagesToCreate: Snapshot["messages"];
  bottlesToCreate: Snapshot["bottles"];
  complaintsToCreate: Snapshot["complaints"];
  anniversariesToCreate: Snapshot["anniversaries"];
  wishesToCreate: Snapshot["wishes"];
  placesToCreate: Snapshot["places"];
  moodsToCreate: Snapshot["moods"];
};

function addReason(reasons: string[], msg: string) {
  if (!reasons.includes(msg)) reasons.push(msg);
}

async function buildRestorePlan(
  tx: Prisma.TransactionClient,
  me: Viewer,
  backup: Snapshot,
  options: RestoreOptions
): Promise<RestorePlan> {
  const where = { coupleId: me.coupleId };
  const coupleDir = options.coupleDir ?? getCoupleUploadDir(me.coupleId);
  const available = options.availableMedia ?? new Set<string>();
  const conflicted = options.conflictedMedia ?? new Set<string>();
  const modules = emptyModules();
  const reasons: string[] = [];
  const mediaStats: MediaStats = options.mediaStats
    ? { ...options.mediaStats }
    : emptyMediaStats();
  if (options.missingFromExport?.size) {
    mediaStats.missing = Math.max(mediaStats.missing, options.missingFromExport.size);
  }
  const diskCache = new Map<string, boolean>();
  const hasUsableMedia = async (name: string) => {
    if (!isValidMediaName(name)) return false;
    if (conflicted.has(name)) return false;
    if (available.has(name)) return true;
    if (diskCache.has(name)) return diskCache.get(name)!;
    const ok = await mediaExistsOnDisk(coupleDir, me.id, name);
    diskCache.set(name, ok);
    return ok;
  };

  const select = { id: true };
  const [
    existingDiaries,
    existingDrafts,
    existingPhotos,
    existingMessages,
    existingBottles,
    existingComplaints,
    existingAnniversaries,
    existingWishes,
    existingPlaces,
    existingMoods,
  ] = await Promise.all([
    tx.diary.findMany({ where, select }),
    tx.diaryDraft.findMany({ where: { ...where, userId: me.id, deleted: false }, select: { key: true } }),
    tx.photo.findMany({ where, select }),
    tx.message.findMany({ where, select }),
    tx.bottle.findMany({ where, select }),
    tx.complaint.findMany({ where, select }),
    tx.anniversary.findMany({ where, select }),
    tx.wish.findMany({ where, select }),
    tx.place.findMany({ where, select }),
    tx.mood.findMany({ where, select: { date: true } }),
  ]);

  const own = (r: { authorId: string }) => r.authorId === me.id;
  const today = homeToday();

  // 日记
  const existingDiaryIds = new Set(existingDiaries.map(r => r.id));
  const diariesToCreate: RestorePlan["diariesToCreate"] = [];
  const newDiaryIds = new Set<string>();
  for (const d of backup.diaries ?? []) {
    if (existingDiaryIds.has(d.id)) {
      modules.diaries.existing++;
      continue;
    }
    if (!own(d) || d.locked) {
      modules.diaries.skippedPermission++;
      continue;
    }
    const { locked: _locked, ...clean } = d;
    void _locked;
    if (visibleDiary(clean, today).locked) {
      modules.diaries.skippedPermission++;
      continue;
    }
    diariesToCreate.push(clean);
    newDiaryIds.add(clean.id);
    modules.diaries.added++;
  }
  if (modules.diaries.skippedPermission) {
    addReason(reasons, "部分日记因非本人发布或时间胶囊尚未解锁而跳过。");
  }

  // 编辑草稿：允许恢复到“new”、本次即将恢复的日记，或已存在且本人可编辑的日记。
  const existingDraftKeys = new Set(existingDrafts.map(r => r.key));
  const draftsToCreate: RestorePlan["draftsToCreate"] = [];
  const seenDraftKeys = new Set<string>();
  for (const draft of backup.drafts ?? []) {
    if (draft.userId !== me.id || draft.coupleId !== me.coupleId) {
      modules.drafts.skippedPermission++;
      continue;
    }
    if (existingDraftKeys.has(draft.key) || seenDraftKeys.has(draft.key)) {
      modules.drafts.existing++;
      continue;
    }
    if (draft.key !== "new" && !newDiaryIds.has(draft.key)) {
      const row = await tx.diary.findUnique({
        where: { id: draft.key, authorId: me.id, coupleId: me.coupleId },
      });
      if (!row || visibleDiary(row, today).locked) {
        modules.drafts.skippedPermission++;
        continue;
      }
    }
    draftsToCreate.push(draft);
    seenDraftKeys.add(draft.key);
    modules.drafts.added++;
  }
  if (modules.drafts.skippedPermission) {
    addReason(reasons, "部分日记草稿因关联日记不可编辑或无权限而跳过。");
  }

  // 相册照片
  const existingPhotoIds = new Set(existingPhotos.map(r => r.id));
  const photosToCreate: RestorePlan["photosToCreate"] = [];
  for (const p of backup.photos ?? []) {
    if (existingPhotoIds.has(p.id)) {
      modules.photos.existing++;
      continue;
    }
    if (!own(p)) {
      modules.photos.skippedPermission++;
      continue;
    }
    if (options.mode === "json") {
      modules.photos.pendingMedia++;
      continue;
    }
    const name = imageName(p.url, me.coupleId);
    if (!name) {
      modules.photos.pendingMedia++;
      continue;
    }
    const hasMain = await hasUsableMedia(name + ".webp");
    const hasThumb = !p.thumbnail || (await hasUsableMedia(name + ".thumb.webp"));
    if (!hasMain || !hasThumb) {
      modules.photos.pendingMedia++;
      if (!hasMain) mediaStats.missing++;
      if (p.thumbnail && !hasThumb) mediaStats.missing++;
      continue;
    }
    photosToCreate.push(p);
    modules.photos.added++;
  }
  if (options.mode === "json" && modules.photos.pendingMedia) {
    addReason(reasons, "JSON 备份不包含图片文件，未新增相册照片；请使用 ZIP 备份恢复照片。");
  } else if (modules.photos.pendingMedia) {
    addReason(reasons, "部分相册照片缺少主图或缩略图，或与服务器已有文件冲突，已暂缓恢复。");
  }

  // 聊天消息（含图片消息依赖检查）
  const existingMsgIds = new Set(existingMessages.map(r => r.id));
  const messagesToCreate: RestorePlan["messagesToCreate"] = [];
  for (const m of backup.messages ?? []) {
    if (existingMsgIds.has(m.id)) {
      modules.messages.existing++;
      continue;
    }
    if (!own(m)) {
      modules.messages.skippedPermission++;
      continue;
    }
    const imgUrl = messageImage(m.text);
    if (imgUrl) {
      const id = imageName(imgUrl, me.coupleId);
      if (!id || !(await hasUsableMedia(id + ".webp"))) {
        modules.messages.pendingMedia++;
        continue;
      }
    }
    messagesToCreate.push(m);
    modules.messages.added++;
  }
  if (modules.messages.pendingMedia) {
    addReason(reasons, "部分图片消息因缺少对应图片文件已暂缓，补齐媒体后可重试。");
  }

  // 漂流瓶
  const existingBottleIds = new Set(existingBottles.map(r => r.id));
  const bottlesToCreate: RestorePlan["bottlesToCreate"] = [];
  for (const b of backup.bottles ?? []) {
    if (existingBottleIds.has(b.id)) {
      modules.bottles.existing++;
      continue;
    }
    if (!own(b)) {
      modules.bottles.skippedPermission++;
      continue;
    }
    bottlesToCreate.push(b);
    modules.bottles.added++;
  }

  // 吐槽
  const existingComplaintIds = new Set(existingComplaints.map(r => r.id));
  const complaintsToCreate: RestorePlan["complaintsToCreate"] = [];
  for (const c of backup.complaints ?? []) {
    if (existingComplaintIds.has(c.id)) {
      modules.complaints.existing++;
      continue;
    }
    if (!own(c)) {
      modules.complaints.skippedPermission++;
      continue;
    }
    complaintsToCreate.push(c);
    modules.complaints.added++;
  }

  // 纪念日
  const existingAnnIds = new Set(existingAnniversaries.map(r => r.id));
  const anniversariesToCreate: RestorePlan["anniversariesToCreate"] = [];
  for (const a of backup.anniversaries ?? []) {
    if (existingAnnIds.has(a.id)) {
      modules.anniversaries.existing++;
      continue;
    }
    anniversariesToCreate.push(a);
    modules.anniversaries.added++;
  }

  // 心愿（带图心愿缺图时暂缓整条，避免先写入无图记录导致补传被去重）
  const existingWishIds = new Set(existingWishes.map(r => r.id));
  const wishesToCreate: RestorePlan["wishesToCreate"] = [];
  for (const w of backup.wishes ?? []) {
    if (existingWishIds.has(w.id)) {
      modules.wishes.existing++;
      continue;
    }
    if (w.photo) {
      const id = imageName(w.photo, me.coupleId);
      if (!id || !(await hasUsableMedia(id + ".webp"))) {
        modules.wishes.pendingMedia++;
        continue;
      }
    }
    wishesToCreate.push(w);
    modules.wishes.added++;
  }
  if (modules.wishes.pendingMedia) {
    addReason(reasons, "部分带图心愿因配图不可用已暂缓整条恢复，避免丢失配图关联。");
  }

  // 地点
  const existingPlaceIds = new Set(existingPlaces.map(r => r.id));
  const placesToCreate: RestorePlan["placesToCreate"] = [];
  for (const p of backup.places ?? []) {
    if (existingPlaceIds.has(p.id)) {
      modules.places.existing++;
      continue;
    }
    placesToCreate.push(p);
    modules.places.added++;
  }

  // 心情日历
  const existingDates = new Set(existingMoods.map(m => m.date));
  const moodsToCreate: RestorePlan["moodsToCreate"] = [];
  for (const m of backup.moods ?? []) {
    if (existingDates.has(m.date)) {
      modules.moods.existing++;
      continue;
    }
    moodsToCreate.push({
      ...m,
      ...(me.role === "you" ? { theirMood: null } : { yourMood: null }),
    });
    existingDates.add(m.date);
    modules.moods.added++;
  }

  if (mediaStats.conflicted) {
    addReason(reasons, `发现 ${mediaStats.conflicted} 个媒体文件与服务器现有文件同名但内容不同，已保留原有文件。`);
  }
  if (mediaStats.reused) {
    addReason(reasons, `已复用 ${mediaStats.reused} 个服务器现有且内容一致的媒体文件。`);
  }

  const restored = MODULE_KEYS.reduce((sum, key) => sum + modules[key].added, 0);
  return {
    report: { restored, modules, media: mediaStats, reasons },
    diariesToCreate,
    draftsToCreate,
    photosToCreate,
    messagesToCreate,
    bottlesToCreate,
    complaintsToCreate,
    anniversariesToCreate,
    wishesToCreate,
    placesToCreate,
    moodsToCreate,
  };
}

export async function analyzeRestore(
  me: Viewer,
  backup: Snapshot,
  options: RestoreOptions
): Promise<RestorePreview> {
  const plan = await prisma.$transaction(tx => buildRestorePlan(tx, me, backup, options));
  const previewHash = createHash("sha256")
    .update(JSON.stringify({
      restored: plan.report.restored,
      modules: plan.report.modules,
      media: plan.report.media,
      ids: {
        diaries: plan.diariesToCreate.map(r => r.id).sort(),
        drafts: plan.draftsToCreate.map(r => r.key).sort(),
        photos: plan.photosToCreate.map(r => r.id).sort(),
        messages: plan.messagesToCreate.map(r => r.id).sort(),
        wishes: plan.wishesToCreate.map(r => r.id).sort(),
      },
    }))
    .digest("hex");
  return { ...plan.report, previewHash };
}

export async function restoreBackup(
  me: Viewer,
  backup: Snapshot,
  options: RestoreOptions = { mode: "json" }
): Promise<RestoreReport> {
  const report = await prisma.$transaction(async tx => {
    const plan = await buildRestorePlan(tx, me, backup, options);
    const where = { coupleId: me.coupleId };

    // 任务 01：先写入允许恢复的日记，再写入关联编辑草稿，避免正文与草稿同删后草稿丢失。
    // V1.3.2：兼容旧备份缺少 version / clientMessageId，恢复草稿时仅覆盖软删除墓碑。
    if (plan.diariesToCreate.length) {
      await tx.diary.createMany({
        data: plan.diariesToCreate.map(d => ({ ...d, version: d.version ?? 1 })),
      });
    }
    for (const draft of plan.draftsToCreate) {
      const draftKey = { userId: draft.userId, coupleId: draft.coupleId, key: draft.key };
      await tx.diaryDraft.upsert({
        where: { userId_coupleId_key: draftKey },
        create: { ...draftKey, content: draft.content, deleted: false, version: 1 },
        update: { content: draft.content, deleted: false, version: { increment: 1 } },
      });
    }
    if (plan.bottlesToCreate.length) await tx.bottle.createMany({ data: plan.bottlesToCreate });
    if (plan.photosToCreate.length) await tx.photo.createMany({ data: plan.photosToCreate });
    if (plan.messagesToCreate.length) {
      await tx.message.createMany({
        data: plan.messagesToCreate.map(m => ({ ...m, clientMessageId: m.clientMessageId ?? null })),
      });
    }
    if (plan.complaintsToCreate.length) await tx.complaint.createMany({ data: plan.complaintsToCreate });
    if (plan.anniversariesToCreate.length) await tx.anniversary.createMany({ data: plan.anniversariesToCreate });
    if (plan.placesToCreate.length) await tx.place.createMany({ data: plan.placesToCreate });
    if (plan.wishesToCreate.length) await tx.wish.createMany({ data: plan.wishesToCreate });
    if (plan.moodsToCreate.length) await tx.mood.createMany({ data: plan.moodsToCreate });

    // V1.4.2: 仅追加本人的偏好（恢复后强制 shared=false 须重新确认）与当前有效的本人收藏。
    const prefRows = Array.isArray((backup as { preferences?: unknown[] }).preferences)
      ? (backup as { preferences: Array<Record<string, unknown>> }).preferences
      : [];
    for (const p of prefRows) {
      if (p.userId !== me.id || p.coupleId !== me.coupleId) continue;
      if (typeof p.id !== "string" || typeof p.label !== "string" || typeof p.value !== "string" || typeof p.category !== "string") continue;
      const exists = await tx.preferenceItem.findUnique({ where: { id: p.id }, select: { id: true } });
      if (exists) continue;
      await tx.preferenceItem.create({
        data: {
          id: p.id,
          userId: me.id,
          coupleId: me.coupleId,
          category: p.category,
          label: p.label,
          value: p.value,
          note: typeof p.note === "string" ? p.note : null,
          shared: false,
        },
      });
      plan.report.restored++;
    }

    const favRows = Array.isArray((backup as { favorites?: unknown[] }).favorites)
      ? (backup as { favorites: Array<Record<string, unknown>> }).favorites
      : [];
    for (const f of favRows) {
      if (f.userId !== me.id || f.coupleId !== me.coupleId) continue;
      if ((f.targetType !== "message" && f.targetType !== "question") || typeof f.targetId !== "string") continue;
      const valid =
        f.targetType === "message"
          ? Boolean(await tx.message.findUnique({ where: { id: f.targetId, coupleId: me.coupleId }, select: { id: true } }))
          : Boolean(await tx.dailyQuestion.findFirst({ where: { id: f.targetId, coupleId: me.coupleId, revealedAt: { not: null } }, select: { id: true } }));
      if (!valid) continue;
      const exists = await tx.favorite.findUnique({
        where: {
          userId_coupleId_targetType_targetId: {
            userId: me.id,
            coupleId: me.coupleId,
            targetType: f.targetType,
            targetId: f.targetId,
          },
        },
        select: { id: true },
      });
      if (exists) continue;
      await tx.favorite.create({
        data: {
          userId: me.id,
          coupleId: me.coupleId,
          targetType: f.targetType,
          targetId: f.targetId,
        },
      });
      plan.report.restored++;
    }

    // V1.5.0: 仅在当前没有自定义布局时应用本人备份中的 homeLayout（保留现有设置）
    const hl = (backup as { homeLayout?: Record<string, unknown> | null }).homeLayout;
    if (hl && hl.userId === me.id && hl.coupleId === me.coupleId && typeof hl.order === "string" && typeof hl.hidden === "string") {
      const existsLayout = await tx.homeLayout.findUnique({
        where: { userId_coupleId: { userId: me.id, coupleId: me.coupleId } },
        select: { userId: true },
      });
      if (!existsLayout) {
        await tx.homeLayout.create({
          data: {
            userId: me.id,
            coupleId: me.coupleId,
            order: hl.order,
            hidden: hl.hidden,
            version: 1,
          },
        });
      }
    }

    // V1.5.1: 补齐共同日程、提醒偏好、每日问答（本人答案）与回忆相册的安全增量恢复。
    const calRows = Array.isArray((backup as { calendarEvents?: unknown[] }).calendarEvents)
      ? (backup as { calendarEvents: Array<Record<string, unknown>> }).calendarEvents
      : [];
    for (const ev of calRows) {
      if (ev.coupleId !== me.coupleId || typeof ev.id !== "string" || typeof ev.title !== "string" || typeof ev.eventDate !== "string") continue;
      const existsEv = await tx.calendarEvent.findUnique({ where: { id: ev.id }, select: { id: true } });
      if (existsEv) continue;
      await tx.calendarEvent.create({
        data: {
          id: ev.id,
          coupleId: me.coupleId,
          authorId: typeof ev.authorId === "string" ? ev.authorId : me.id,
          kind: typeof ev.kind === "string" ? ev.kind : "date",
          title: ev.title,
          allDay: ev.allDay !== false,
          eventDate: ev.eventDate,
          startAt: typeof ev.startAt === "string" ? new Date(ev.startAt) : null,
          timezone: typeof ev.timezone === "string" ? ev.timezone : null,
          location: typeof ev.location === "string" ? ev.location : null,
          notes: typeof ev.notes === "string" ? ev.notes : null,
          status: ev.status === "cancelled" ? "cancelled" : "active",
          wishId: typeof ev.wishId === "string" ? ev.wishId : null,
          placeId: typeof ev.placeId === "string" ? ev.placeId : null,
          version: typeof ev.version === "number" && Number.isInteger(ev.version) ? ev.version : 1,
        },
      });
      plan.report.restored++;
    }

    const remRows = Array.isArray((backup as { eventReminderPrefs?: unknown[] }).eventReminderPrefs)
      ? (backup as { eventReminderPrefs: Array<Record<string, unknown>> }).eventReminderPrefs
      : [];
    for (const pref of remRows) {
      if (pref.userId !== me.id || pref.coupleId !== me.coupleId || typeof pref.eventId !== "string" || typeof pref.offsets !== "string") continue;
      const evExists = await tx.calendarEvent.findUnique({ where: { id: pref.eventId, coupleId: me.coupleId }, select: { id: true } });
      if (!evExists) continue;
      const existsPref = await tx.eventReminderPref.findUnique({
        where: { userId_eventId: { userId: me.id, eventId: pref.eventId } },
        select: { userId: true },
      });
      if (existsPref) continue;
      await tx.eventReminderPref.create({
        data: { userId: me.id, coupleId: me.coupleId, eventId: pref.eventId, offsets: pref.offsets },
      });
      plan.report.restored++;
    }

    const dqRows = Array.isArray((backup as { dailyQuestions?: unknown[] }).dailyQuestions)
      ? (backup as { dailyQuestions: Array<Record<string, unknown>> }).dailyQuestions
      : [];
    const questionIdMap = new Map<string, string>();
    for (const dq of dqRows) {
      if (dq.coupleId !== me.coupleId || typeof dq.id !== "string" || typeof dq.date !== "string" || typeof dq.questionZh !== "string") continue;
      const existing = await tx.dailyQuestion.findUnique({
        where: { coupleId_date: { coupleId: me.coupleId, date: dq.date } },
        select: { id: true },
      });
      if (existing) {
        questionIdMap.set(dq.id, existing.id);
        continue;
      }
      await tx.dailyQuestion.create({
        data: {
          id: dq.id,
          coupleId: me.coupleId,
          date: dq.date,
          promptKey: typeof dq.promptKey === "string" ? dq.promptKey : `restored:${dq.date}`,
          category: typeof dq.category === "string" ? dq.category : "daily",
          questionZh: dq.questionZh,
          questionEn: typeof dq.questionEn === "string" ? dq.questionEn : dq.questionZh,
          skipped: dq.skipped === true,
          revealedAt: null,
          revealedOn: null,
        },
      });
      questionIdMap.set(dq.id, dq.id);
      plan.report.restored++;
    }

    // 个人导入仅允许恢复本人答案，绝不替对方作答或触发揭晓。
    const daRows = Array.isArray((backup as { dailyAnswers?: unknown[] }).dailyAnswers)
      ? (backup as { dailyAnswers: Array<Record<string, unknown>> }).dailyAnswers
      : [];
    for (const da of daRows) {
      if (da.userId !== me.id || da.coupleId !== me.coupleId || typeof da.questionId !== "string" || typeof da.content !== "string") continue;
      const targetQId = questionIdMap.get(da.questionId) ?? da.questionId;
      const qExists = await tx.dailyQuestion.findUnique({ where: { id: targetQId, coupleId: me.coupleId }, select: { id: true } });
      if (!qExists) continue;
      const existsAns = await tx.dailyAnswer.findUnique({
        where: { questionId_userId: { questionId: targetQId, userId: me.id } },
        select: { id: true },
      });
      if (existsAns) continue;
      await tx.dailyAnswer.create({
        data: {
          questionId: targetQId,
          coupleId: me.coupleId,
          userId: me.id,
          content: da.content,
        },
      });
      plan.report.restored++;
    }

    const albumRows = Array.isArray((backup as { reviewAlbums?: unknown[] }).reviewAlbums)
      ? (backup as { reviewAlbums: Array<Record<string, unknown>> }).reviewAlbums
      : [];
    for (const al of albumRows) {
      if (al.userId !== me.id || al.coupleId !== me.coupleId || typeof al.periodKey !== "string" || typeof al.photoIds !== "string") continue;
      const existsAl = await tx.reviewAlbum.findUnique({
        where: { userId_coupleId_periodKey: { userId: me.id, coupleId: me.coupleId, periodKey: al.periodKey } },
        select: { userId: true },
      });
      if (existsAl) continue;
      let parsedIds: unknown = [];
      try { parsedIds = JSON.parse(al.photoIds); } catch {}
      const rawIds = Array.isArray(parsedIds) ? parsedIds.filter((x): x is string => typeof x === "string") : [];
      const livePhotos = rawIds.length
        ? await tx.photo.findMany({ where: { coupleId: me.coupleId, id: { in: rawIds } }, select: { id: true } })
        : [];
      const liveSet = new Set(livePhotos.map(p => p.id));
      const cleanIds = rawIds.filter(id => liveSet.has(id));
      const cleanCover = typeof al.coverPhotoId === "string" && liveSet.has(al.coverPhotoId) ? al.coverPhotoId : cleanIds[0] ?? null;
      await tx.reviewAlbum.create({
        data: {
          userId: me.id,
          coupleId: me.coupleId,
          periodKey: al.periodKey,
          coverPhotoId: cleanCover,
          photoIds: JSON.stringify(cleanIds),
        },
      });
      plan.report.restored++;
    }

    // V1.7.0：冰箱贴、默契习惯与共同存钱罐（向后兼容旧备份，仅无覆盖追加）
    const noteRows = Array.isArray((backup as { stickyNotes?: unknown[] }).stickyNotes)
      ? (backup as { stickyNotes: Array<Record<string, unknown>> }).stickyNotes
      : [];
    for (const n of noteRows) {
      if (n.coupleId !== me.coupleId || n.authorId !== me.id || typeof n.id !== "string" || typeof n.content !== "string") continue;
      const exists = await tx.stickyNote.findUnique({ where: { id: n.id }, select: { id: true } });
      if (exists) continue;
      await tx.stickyNote.create({
        data: {
          id: n.id,
          coupleId: me.coupleId,
          authorId: me.id,
          content: n.content.slice(0, 160),
          color: typeof n.color === "string" ? n.color : "pink",
        },
      });
      plan.report.restored++;
    }

    const habitRows = Array.isArray((backup as { coupleHabits?: unknown[] }).coupleHabits)
      ? (backup as { coupleHabits: Array<Record<string, unknown>> }).coupleHabits
      : [];
    for (const h of habitRows) {
      if (h.coupleId !== me.coupleId || typeof h.id !== "string" || typeof h.title !== "string") continue;
      const exists = await tx.coupleHabit.findUnique({ where: { id: h.id }, select: { id: true } });
      if (exists) continue;
      await tx.coupleHabit.create({
        data: {
          id: h.id,
          coupleId: me.coupleId,
          title: h.title.slice(0, 40),
          emoji: typeof h.emoji === "string" ? h.emoji.slice(0, 8) : "✨",
          archived: h.archived === true,
        },
      });
      plan.report.restored++;
    }

    const checkinRows = Array.isArray((backup as { habitCheckins?: unknown[] }).habitCheckins)
      ? (backup as { habitCheckins: Array<Record<string, unknown>> }).habitCheckins
      : [];
    for (const c of checkinRows) {
      if (c.coupleId !== me.coupleId || c.userId !== me.id || typeof c.habitId !== "string" || typeof c.date !== "string") continue;
      const hExists = await tx.coupleHabit.findUnique({ where: { id: c.habitId, coupleId: me.coupleId }, select: { id: true } });
      if (!hExists) continue;
      const exists = await tx.habitCheckin.findUnique({
        where: { habitId_userId_date: { habitId: c.habitId, userId: me.id, date: c.date } },
        select: { id: true },
      });
      if (exists) continue;
      await tx.habitCheckin.create({
        data: { habitId: c.habitId, coupleId: me.coupleId, userId: me.id, date: c.date },
      });
      plan.report.restored++;
    }

    const goalRows = Array.isArray((backup as { savingsGoals?: unknown[] }).savingsGoals)
      ? (backup as { savingsGoals: Array<Record<string, unknown>> }).savingsGoals
      : [];
    for (const g of goalRows) {
      if (g.coupleId !== me.coupleId || typeof g.id !== "string" || typeof g.title !== "string" || typeof g.targetCents !== "number") continue;
      const exists = await tx.savingsGoal.findUnique({ where: { id: g.id }, select: { id: true } });
      if (exists) continue;
      await tx.savingsGoal.create({
        data: {
          id: g.id,
          coupleId: me.coupleId,
          title: g.title.slice(0, 60),
          emoji: typeof g.emoji === "string" ? g.emoji.slice(0, 8) : "🐷",
          targetCents: Math.max(100, Math.round(g.targetCents)),
          deadline: typeof g.deadline === "string" ? g.deadline : null,
        },
      });
      plan.report.restored++;
    }

    const depRows = Array.isArray((backup as { savingsDeposits?: unknown[] }).savingsDeposits)
      ? (backup as { savingsDeposits: Array<Record<string, unknown>> }).savingsDeposits
      : [];
    for (const d of depRows) {
      if (d.coupleId !== me.coupleId || d.userId !== me.id || typeof d.id !== "string" || typeof d.goalId !== "string" || typeof d.amountCents !== "number") continue;
      const gExists = await tx.savingsGoal.findUnique({ where: { id: d.goalId, coupleId: me.coupleId }, select: { id: true } });
      if (!gExists) continue;
      const exists = await tx.savingsDeposit.findUnique({ where: { id: d.id }, select: { id: true } });
      if (exists) continue;
      await tx.savingsDeposit.create({
        data: {
          id: d.id,
          goalId: d.goalId,
          coupleId: me.coupleId,
          userId: me.id,
          amountCents: Math.max(1, Math.round(d.amountCents)),
          note: typeof d.note === "string" ? d.note.slice(0, 80) : null,
        },
      });
      plan.report.restored++;
    }

    const trashCleanup = {
      photo: plan.photosToCreate,
      diary: plan.diariesToCreate,
      wish: plan.wishesToCreate,
      place: plan.placesToCreate,
      complaint: plan.complaintsToCreate,
      anniversary: plan.anniversariesToCreate,
    };
    for (const [kind, records] of Object.entries(trashCleanup)) {
      if (records.length) {
        await tx.trash.deleteMany({
          where: { ...where, kind, originalId: { in: records.map(item => item.id) } },
        });
      }
    }

    if (options.onTransactionCommit) {
      await options.onTransactionCommit(tx, plan.report);
    }
    return plan.report;
  });

  if (report.restored) publish(me.coupleId, { type: "sync", actorId: me.id });
  return report;
}
