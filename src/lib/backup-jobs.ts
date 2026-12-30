import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import type { BackupJob } from "@prisma/client";
import { ZipFile } from "yazl";
import { ApiError } from "./auth";
import { prisma } from "./db";
import {
  analyzeRestore,
  cleanupCreatedFiles,
  getCoupleUploadDir,
  getUploadRoot,
  hashFile,
  isValidMediaName,
  mediaNames,
  mediaPath,
  MODULE_KEYS,
  placeStagedMedia,
  restoreBackup,
  signatureV2,
  snapshot,
  verifyManifestV2,
  type BackupManifestV2,
  type ManifestPartV2,
  type ModuleKey,
  type RestorePreview,
  type RestoreReport,
  type Snapshot,
  type StagedMediaEntry,
  type Viewer,
} from "./backup";
import {
  extractZipToStaging,
  MAX_ZIP_BYTES,
  MAX_ZIP_ENTRIES,
  readZipIndexOnly,
  streamBodyToTempFile,
} from "./backup-zip";

const JOB_TTL_MS = 24 * 60 * 60 * 1000;
const STALE_COMMIT_MS = 15 * 60 * 1000;
const MAX_ACTIVE_JOBS_PER_USER = 3;
const DEFAULT_JOB_MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const DEFAULT_STAGING_MAX_BYTES = 4 * 1024 * 1024 * 1024; // 4 GiB
const DEFAULT_MIN_FREE_BYTES = 128 * 1024 * 1024; // 128 MiB
const ZIP_ENTRY_OVERHEAD = 192;

export function getStagingRoot() {
  return path.join(getUploadRoot(), ".backup-staging");
}

function getJobDir(jobId: string) {
  if (!/^[\w-]+$/.test(jobId)) throw new ApiError(400, "非法任务 ID");
  return path.join(getStagingRoot(), "job-" + jobId);
}

function envBytes(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

function resolvePartSizeBytes(requestedMiB?: number): number {
  const override = Number(process.env.BACKUP_PART_SIZE_OVERRIDE);
  if (Number.isFinite(override) && override >= 4096 && override <= 100 * 1024 * 1024) {
    return Math.floor(override);
  }
  const mib = requestedMiB === 50 ? 50 : 100;
  return mib * 1024 * 1024;
}

async function dirSizeBytes(dir: string): Promise<number> {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += await dirSizeBytes(full);
    } else if (entry.isFile()) {
      const s = await stat(full).catch(() => null);
      if (s) total += s.size;
    }
  }
  return total;
}

async function checkDiskSpace(requiredBytes = 0) {
  const minFree = envBytes("BACKUP_MIN_FREE_BYTES", DEFAULT_MIN_FREE_BYTES);
  const root = getUploadRoot();
  await mkdir(root, { recursive: true });
  try {
    const fsInfo = await statfs(root);
    const available = fsInfo.bavail * fsInfo.bsize;
    if (available < minFree + requiredBytes) {
      throw new ApiError(507, "服务器可用磁盘空间不足，请清理后再试");
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
  }
}

async function checkStagingQuota(additionalBytes = 0) {
  const maxTotal = envBytes("BACKUP_STAGING_MAX_BYTES", DEFAULT_STAGING_MAX_BYTES);
  const root = getStagingRoot();
  await mkdir(root, { recursive: true });
  const current = await dirSizeBytes(root);
  if (current + additionalBytes > maxTotal) {
    throw new ApiError(507, "当前备份暂存空间已满，请先取消或等待其他任务过期后再试");
  }
}

type JobMeta = {
  manifest?: BackupManifestV2;
  manifestFilename?: string;
  verifiedParts?: Record<string, { sha256: string; compressedBytes: number; uncompressedBytes: number; entryCount: number }>;
  createdFiles?: string[];
  preview?: RestorePreview;
  missingCount?: number;
  currentPart?: number;
  totalBytes?: number;
  exportedAt?: string;
  activeMediaCount?: number;
  mediaStatsHint?: { main: number; thumb: number; original: number };
};

export type PartStatusView = {
  partNumber: number;
  filename: string;
  compressedBytes: number;
  uncompressedBytes: number;
  entryCount: number;
  mediaCount: number;
  recordCount: number;
  status: "ready" | "verified" | "missing";
};

export type BackupJobView = {
  id: string;
  kind: "export" | "import";
  batchId: string;
  stage: string;
  partSizeBytes: number;
  totalParts: number;
  completedParts: number;
  missingParts: number[];
  manifestFilename: string | null;
  parts: PartStatusView[];
  preview: RestorePreview | null;
  result: RestoreReport | null;
  error: string | null;
  missingFromExport: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
};

function parseMeta(raw: string): JobMeta {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as JobMeta) : {};
  } catch {
    return {};
  }
}

function parseResult(raw: string | null): RestoreReport | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RestoreReport;
  } catch {
    return null;
  }
}

function toJobView(job: BackupJob): BackupJobView {
  const meta = parseMeta(job.meta);
  const manifest = meta.manifest;
  const verified = meta.verifiedParts ?? {};
  const parts: PartStatusView[] = (manifest?.parts ?? []).map(p => ({
    partNumber: p.partNumber,
    filename: p.filename,
    compressedBytes: p.compressedBytes,
    uncompressedBytes: p.uncompressedBytes,
    entryCount: p.entryCount,
    mediaCount: p.mediaCount,
    recordCount: p.recordCount,
    status: job.kind === "export"
      ? (job.stage === "ready" || job.stage === "done" ? "ready" : "missing")
      : (verified[String(p.partNumber)] ? "verified" : "missing"),
  }));
  const completedParts = job.kind === "export"
    ? (job.stage === "ready" ? job.totalParts : (meta.currentPart ?? 0))
    : parts.filter(p => p.status === "verified").length;
  const missingParts = job.kind === "import"
    ? parts.filter(p => p.status !== "verified").map(p => p.partNumber)
    : [];

  return {
    id: job.id,
    kind: job.kind as "export" | "import",
    batchId: job.batchId,
    stage: job.stage,
    partSizeBytes: job.partSize,
    totalParts: job.totalParts,
    completedParts,
    missingParts,
    manifestFilename: meta.manifestFilename ?? (manifest ? `We2-${manifest.batchId}-manifest.json` : null),
    parts,
    preview: meta.preview ?? null,
    result: parseResult(job.result),
    error: job.error,
    missingFromExport: meta.missingCount ?? manifest?.missing?.length ?? 0,
    expiresAt: job.expiresAt.toISOString(),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export async function cleanupExpiredBackupJobs() {
  const now = new Date();
  // 清理已过期任务
  const expired = await prisma.backupJob.findMany({
    where: {
      expiresAt: { lte: now },
      stage: { in: ["packing", "ready", "uploading", "preview", "failed"] },
    },
    take: 50,
  });
  for (const job of expired) {
    await prisma.backupJob.updateMany({
      where: { id: job.id, stage: job.stage },
      data: { stage: "expired" },
    });
    await rm(getJobDir(job.id), { recursive: true, force: true }).catch(() => {});
  }

  // 处理长时间卡在 committing 的僵尸任务（进程异常退出恢复）
  const staleBefore = new Date(Date.now() - STALE_COMMIT_MS);
  const stale = await prisma.backupJob.findMany({
    where: { stage: "committing", updatedAt: { lte: staleBefore } },
    take: 20,
  });
  for (const job of stale) {
    const meta = parseMeta(job.meta);
    if (meta.createdFiles?.length) {
      await cleanupCreatedFiles(job.coupleId, job.userId, meta.createdFiles);
    }
    await prisma.backupJob.updateMany({
      where: { id: job.id, stage: "committing" },
      data: { stage: "failed", error: "恢复进程意外中断，已核对并清理无引用临时文件；请重新检查后重试。" },
    });
    await rm(getJobDir(job.id), { recursive: true, force: true }).catch(() => {});
  }

  // 清理已完成或取消但仍残留的目录
  const inactive = await prisma.backupJob.findMany({
    where: { stage: { in: ["done", "cancelled", "expired"] }, updatedAt: { lte: new Date(Date.now() - 60000) } },
    take: 50,
    select: { id: true },
  });
  for (const job of inactive) {
    await rm(getJobDir(job.id), { recursive: true, force: true }).catch(() => {});
  }
}

export type BackupEstimate = {
  counts: Record<ModuleKey, number>;
  recordsBytes: number;
  media: {
    main: { count: number; bytes: number };
    thumb: { count: number; bytes: number };
    original: { count: number; bytes: number };
    missing: number;
    totalBytes: number;
  };
  totalEstimatedBytes: number;
  estimatedParts100: number;
  estimatedParts50: number;
  recommendsMultiPart: boolean;
  lastExportedAt: string | null;
  activeJobs: BackupJobView[];
};

export async function estimateBackup(me: Viewer): Promise<BackupEstimate> {
  await cleanupExpiredBackupJobs();
  const data = await snapshot(me);
  const counts = Object.fromEntries(
    MODULE_KEYS.map(key => [key, (data[key] as unknown[]).length])
  ) as Record<ModuleKey, number>;
  const recordsBytes = Buffer.byteLength(JSON.stringify(data), "utf8");
  const coupleDir = getCoupleUploadDir(me.coupleId);
  const names = mediaNames(data);

  const main = { count: 0, bytes: 0 };
  const thumb = { count: 0, bytes: 0 };
  const original = { count: 0, bytes: 0 };
  let missing = 0;

  for (const name of names) {
    try {
      const s = await stat(mediaPath(coupleDir, me.id, name));
      if (name.endsWith(".original")) {
        original.count++;
        original.bytes += s.size;
      } else if (name.endsWith(".thumb.webp")) {
        thumb.count++;
        thumb.bytes += s.size;
      } else {
        main.count++;
        main.bytes += s.size;
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        if (!name.endsWith(".original")) missing++;
      } else {
        throw e;
      }
    }
  }

  const mediaTotalBytes = main.bytes + thumb.bytes + original.bytes;
  const overheadBytes = (main.count + thumb.count + original.count + 1) * ZIP_ENTRY_OVERHEAD;
  const totalEstimatedBytes = recordsBytes + mediaTotalBytes + overheadBytes;
  const totalEntries = main.count + thumb.count + original.count + 1;

  const estimateParts = (partSizeBytes: number) => {
    const bySize = Math.max(1, Math.ceil(totalEstimatedBytes / Math.max(1, partSizeBytes)));
    const byEntries = Math.max(1, Math.ceil(totalEntries / (MAX_ZIP_ENTRIES - 1)));
    return Math.max(bySize, byEntries);
  };

  const part100 = resolvePartSizeBytes(100);
  const part50 = resolvePartSizeBytes(50);
  const [lastExport, activeRows] = await Promise.all([
    prisma.backupJob.findFirst({
      where: { userId: me.id, coupleId: me.coupleId, kind: "export", stage: { in: ["ready", "done"] } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    prisma.backupJob.findMany({
      where: {
        userId: me.id,
        coupleId: me.coupleId,
        stage: { in: ["packing", "ready", "uploading", "preview", "committing"] },
        expiresAt: { gt: new Date() },
      },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
  ]);

  return {
    counts,
    recordsBytes,
    media: {
      main,
      thumb,
      original,
      missing,
      totalBytes: mediaTotalBytes,
    },
    totalEstimatedBytes,
    estimatedParts100: estimateParts(part100),
    estimatedParts50: estimateParts(part50),
    recommendsMultiPart: totalEstimatedBytes > 100 * 1024 * 1024 || totalEntries > 9000,
    lastExportedAt: lastExport?.createdAt.toISOString() ?? null,
    activeJobs: activeRows.map(toJobView),
  };
}

type RecordSliceItem = {
  module: ModuleKey;
  record: unknown;
  bytes: number;
};

type PlannedPart = {
  records: Partial<Record<ModuleKey, unknown[]>>;
  recordsBytes: number;
  mediaNames: string[];
  mediaBytes: number;
  entryCount: number;
};

function createEmptyPart(): PlannedPart {
  return { records: {}, recordsBytes: 2, mediaNames: [], mediaBytes: 0, entryCount: 1 };
}

function appendRecord(part: PlannedPart, item: RecordSliceItem) {
  const arr = (part.records[item.module] ??= []);
  arr.push(item.record);
  part.recordsBytes += item.bytes + 2;
}

function partRecordCount(part: PlannedPart): number {
  let total = 0;
  for (const key of MODULE_KEYS) {
    total += part.records[key]?.length ?? 0;
  }
  return total;
}

export function planBackupParts(
  data: Snapshot,
  mediaInfo: Array<{ name: string; size: number }>,
  targetPartBytes: number
): PlannedPart[] {
  const hardBytes = MAX_ZIP_BYTES;
  const maxRecordsPerPart = Math.max(256, Math.min(Math.floor(targetPartBytes * 0.4), 16 * 1024 * 1024));
  const parts: PlannedPart[] = [];
  let current = createEmptyPart();

  const flush = () => {
    parts.push(current);
    current = createEmptyPart();
  };

  // 先按记录边界拆解全部模块记录，避免在每一卷重复放入完整 records.json
  for (const key of MODULE_KEYS) {
    const list = (data[key] as unknown[]) ?? [];
    for (const record of list) {
      const bytes = Buffer.byteLength(JSON.stringify(record), "utf8");
      if (bytes + 1024 > hardBytes) {
        throw new ApiError(413, `单条 ${key} 记录超过 128 MiB 硬限制，无法导出`);
      }
      if (
        partRecordCount(current) > 0 &&
        current.recordsBytes + bytes + 64 > maxRecordsPerPart
      ) {
        flush();
      }
      appendRecord(current, { module: key, record, bytes });
    }
  }

  // 再分配去重后的媒体文件
  for (const media of mediaInfo) {
    const entryCost = media.size + ZIP_ENTRY_OVERHEAD + media.name.length;
    if (media.size + 4096 > hardBytes) {
      throw new ApiError(413, `单个媒体文件超过 128 MiB 硬限制，无法通过网页分卷导出`);
    }
    const baseReserve = current.recordsBytes + 1024;
    const wouldExceedTarget =
      (current.mediaNames.length > 0 || partRecordCount(current) > 0) &&
      baseReserve + current.mediaBytes + entryCost > targetPartBytes;
    const wouldExceedHard =
      baseReserve + current.mediaBytes + entryCost > hardBytes - 4096;
    const wouldExceedEntries = current.entryCount + 1 > MAX_ZIP_ENTRIES;

    if (wouldExceedTarget || wouldExceedHard || wouldExceedEntries) {
      flush();
    }
    current.mediaNames.push(media.name);
    current.mediaBytes += entryCost;
    current.entryCount += 1;
  }

  if (parts.length === 0 || partRecordCount(current) > 0 || current.mediaNames.length > 0) {
    parts.push(current);
  }
  return parts;
}

async function writePartZip(
  zipPath: string,
  partIndexJson: Buffer,
  coupleDir: string,
  userId: string,
  mediaList: Array<{ name: string; sha256: string }>
): Promise<{ compressedBytes: number; uncompressedBytes: number; entryCount: number; sha256: string }> {
  const zip = new ZipFile();
  zip.addBuffer(partIndexJson, "part.json");
  let uncompressedBytes = partIndexJson.length;
  for (const media of mediaList) {
    const full = mediaPath(coupleDir, userId, media.name);
    const currentHash = await hashFile(full);
    if (currentHash !== media.sha256) {
      throw new ApiError(409, "导出期间有媒体文件发生变化，请重新发起备份以保证快照一致");
    }
    const fileStat = await stat(full);
    uncompressedBytes += fileStat.size;
    zip.addFile(full, "media/" + media.name, { compress: false });
  }
  zip.end();
  await pipeline(zip.outputStream as NodeJS.ReadableStream, createWriteStream(zipPath, { flags: "wx" }));
  const compressedBytes = (await stat(zipPath)).size;
  const sha256 = await hashFile(zipPath);
  const entryCount = 1 + mediaList.length;
  if (compressedBytes > MAX_ZIP_BYTES || uncompressedBytes > MAX_ZIP_BYTES || entryCount > MAX_ZIP_ENTRIES) {
    await rm(zipPath, { force: true }).catch(() => {});
    throw new ApiError(413, "生成的分卷超出网页导入上限（128 MiB / 10,000 条目），请调小分卷大小后重试");
  }
  return { compressedBytes, uncompressedBytes, entryCount, sha256 };
}

export async function createExportJob(me: Viewer, partSizeMiB = 100): Promise<BackupJobView> {
  await cleanupExpiredBackupJobs();
  const activeCount = await prisma.backupJob.count({
    where: {
      userId: me.id,
      coupleId: me.coupleId,
      stage: { in: ["packing", "uploading", "preview", "committing"] },
      expiresAt: { gt: new Date() },
    },
  });
  if (activeCount >= MAX_ACTIVE_JOBS_PER_USER) {
    throw new ApiError(429, "同时进行中的备份任务过多，请先完成或取消现有任务");
  }

  const partSizeBytes = resolvePartSizeBytes(partSizeMiB);
  const data = await snapshot(me);
  const coupleDir = getCoupleUploadDir(me.coupleId);
  const names = Array.from(mediaNames(data)).sort();

  const mediaInfo: Array<{ name: string; size: number; sha256: string }> = [];
  const mediaHashes: Record<string, string> = {};
  const missing: string[] = [];
  let totalMediaBytes = 0;

  for (const name of names) {
    try {
      const full = mediaPath(coupleDir, me.id, name);
      const s = await stat(full);
      const sha256 = await hashFile(full);
      mediaInfo.push({ name, size: s.size, sha256 });
      mediaHashes[name] = sha256;
      totalMediaBytes += s.size;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        if (!name.endsWith(".original")) missing.push(name);
      } else {
        throw e;
      }
    }
  }

  const jobMaxBytes = envBytes("BACKUP_JOB_MAX_BYTES", DEFAULT_JOB_MAX_BYTES);
  if (totalMediaBytes > jobMaxBytes) {
    throw new ApiError(413, "备份总体积超过单任务暂存配额，请使用服务器整站备份");
  }
  await checkDiskSpace(totalMediaBytes + 4 * 1024 * 1024);
  await checkStagingQuota(totalMediaBytes + 4 * 1024 * 1024);

  const plannedParts = planBackupParts(data, mediaInfo, partSizeBytes);
  const batchId = randomBytes(4).toString("hex");
  const expiresAt = new Date(Date.now() + JOB_TTL_MS);
  const manifestFilename = `We2-${batchId}-manifest.json`;

  const job = await prisma.backupJob.create({
    data: {
      userId: me.id,
      coupleId: me.coupleId,
      kind: "export",
      batchId,
      stage: "packing",
      partSize: partSizeBytes,
      totalParts: plannedParts.length,
      meta: JSON.stringify({ manifestFilename, missingCount: missing.length, currentPart: 0 }),
      expiresAt,
    },
  });

  const jobDir = getJobDir(job.id);
  await mkdir(jobDir, { recursive: true });
  const mediaHashMap = new Map(mediaInfo.map(m => [m.name, m]));

  try {
    const manifestParts: ManifestPartV2[] = [];
    const padWidth = Math.max(3, String(plannedParts.length).length);
    for (let i = 0; i < plannedParts.length; i++) {
      const partNum = i + 1;
      const plan = plannedParts[i];
      const filename = `We2-${batchId}-part-${String(partNum).padStart(padWidth, "0")}-of-${String(plannedParts.length).padStart(padWidth, "0")}.zip`;
      const partMediaHashes: Record<string, string> = {};
      const partMediaList = plan.mediaNames.map(name => {
        const info = mediaHashMap.get(name)!;
        partMediaHashes[name] = info.sha256;
        return { name, sha256: info.sha256 };
      });
      const partIndex = {
        formatVersion: 2,
        batchId,
        partNumber: partNum,
        totalParts: plannedParts.length,
        userId: me.id,
        coupleId: me.coupleId,
        exportedAt: data.exportedAt,
        ...(partNum === 1 ? { profile: data.profile } : {}),
        records: plan.records,
        mediaHashes: partMediaHashes,
      };
      const partIndexBuf = Buffer.from(JSON.stringify(partIndex), "utf8");
      const partIndexSha256 = createHash("sha256").update(partIndexBuf).digest("hex");

      const written = await writePartZip(
        path.join(jobDir, filename),
        partIndexBuf,
        coupleDir,
        me.id,
        partMediaList
      );

      manifestParts.push({
        partNumber: partNum,
        filename,
        compressedBytes: written.compressedBytes,
        uncompressedBytes: written.uncompressedBytes,
        entryCount: written.entryCount,
        sha256: written.sha256,
        partIndexSha256,
        mediaCount: partMediaList.length,
        recordCount: partRecordCount(plan),
      });

      await prisma.backupJob.update({
        where: { id: job.id },
        data: {
          meta: JSON.stringify({
            manifestFilename,
            missingCount: missing.length,
            currentPart: partNum,
          }),
        },
      });
    }

    const counts = Object.fromEntries(
      MODULE_KEYS.map(key => [key, (data[key] as unknown[]).length])
    ) as Record<ModuleKey, number>;

    const unsignedManifest = {
      formatVersion: 2 as const,
      batchId,
      exportedAt: data.exportedAt,
      userId: me.id,
      coupleId: me.coupleId,
      partSizeBytes,
      totalParts: plannedParts.length,
      parts: manifestParts,
      missing,
      counts,
      mediaHashes,
    };
    const manifest: BackupManifestV2 = {
      ...unsignedManifest,
      signature: signatureV2(unsignedManifest).toString("hex"),
    };
    await writeFile(path.join(jobDir, manifestFilename), JSON.stringify(manifest, null, 2), { flag: "wx" });

    const updated = await prisma.backupJob.update({
      where: { id: job.id },
      data: {
        stage: "ready",
        meta: JSON.stringify({
          manifest,
          manifestFilename,
          missingCount: missing.length,
          currentPart: plannedParts.length,
        }),
        expiresAt: new Date(Date.now() + JOB_TTL_MS),
      },
    });
    return toJobView(updated);
  } catch (err) {
    await rm(jobDir, { recursive: true, force: true }).catch(() => {});
    const message = err instanceof ApiError ? err.message : "生成分卷备份失败，请重试";
    await prisma.backupJob.update({
      where: { id: job.id },
      data: { stage: "failed", error: message },
    }).catch(() => {});
    throw err;
  }
}

export async function createImportJob(me: Viewer, rawManifest: unknown): Promise<BackupJobView> {
  await cleanupExpiredBackupJobs();
  const manifest = verifyManifestV2(me, rawManifest);

  const existing = await prisma.backupJob.findFirst({
    where: {
      userId: me.id,
      coupleId: me.coupleId,
      kind: "import",
      batchId: manifest.batchId,
      stage: { in: ["uploading", "preview", "committing"] },
      expiresAt: { gt: new Date() },
    },
    orderBy: { updatedAt: "desc" },
  });
  if (existing) return toJobView(existing);

  const activeCount = await prisma.backupJob.count({
    where: {
      userId: me.id,
      coupleId: me.coupleId,
      stage: { in: ["packing", "uploading", "preview", "committing"] },
      expiresAt: { gt: new Date() },
    },
  });
  if (activeCount >= MAX_ACTIVE_JOBS_PER_USER) {
    throw new ApiError(429, "同时进行中的备份任务过多，请先完成或取消现有任务");
  }

  const totalDeclared = manifest.parts.reduce((sum, p) => sum + p.compressedBytes + p.uncompressedBytes, 0);
  const jobMaxBytes = envBytes("BACKUP_JOB_MAX_BYTES", DEFAULT_JOB_MAX_BYTES);
  if (totalDeclared > jobMaxBytes * 2) {
    throw new ApiError(413, "备份总体积超过单任务暂存配额，请使用服务器整站恢复");
  }
  await checkDiskSpace(Math.min(totalDeclared, 128 * 1024 * 1024));
  await checkStagingQuota(0);

  const manifestFilename = `We2-${manifest.batchId}-manifest.json`;
  const job = await prisma.backupJob.create({
    data: {
      userId: me.id,
      coupleId: me.coupleId,
      kind: "import",
      batchId: manifest.batchId,
      stage: "uploading",
      partSize: manifest.partSizeBytes,
      totalParts: manifest.totalParts,
      meta: JSON.stringify({
        manifest,
        manifestFilename,
        verifiedParts: {},
        missingCount: manifest.missing?.length ?? 0,
      }),
      expiresAt: new Date(Date.now() + JOB_TTL_MS),
    },
  });
  await mkdir(getJobDir(job.id), { recursive: true });
  return toJobView(job);
}

async function loadOwnedJob(me: Viewer, jobId: string): Promise<BackupJob> {
  await cleanupExpiredBackupJobs();
  const job = await prisma.backupJob.findFirst({
    where: { id: jobId, userId: me.id, coupleId: me.coupleId },
  });
  if (!job) throw new ApiError(404, "备份任务不存在或无权访问");
  return job;
}

export async function listBackupJobs(me: Viewer): Promise<BackupJobView[]> {
  await cleanupExpiredBackupJobs();
  const rows = await prisma.backupJob.findMany({
    where: {
      userId: me.id,
      coupleId: me.coupleId,
      stage: { in: ["packing", "ready", "uploading", "preview", "committing"] },
      expiresAt: { gt: new Date() },
    },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });
  return rows.map(toJobView);
}

export async function getBackupJob(me: Viewer, jobId: string): Promise<BackupJobView> {
  const job = await loadOwnedJob(me, jobId);
  return toJobView(job);
}

export async function openBackupJobFile(
  me: Viewer,
  jobId: string,
  key: string
): Promise<{ filePath: string; filename: string; contentType: string }> {
  const job = await loadOwnedJob(me, jobId);
  if (job.kind !== "export" || job.stage !== "ready") {
    throw new ApiError(409, "当前任务不可下载");
  }
  if (job.expiresAt <= new Date()) {
    throw new ApiError(410, "下载链接已过期，请重新生成整套备份");
  }
  const meta = parseMeta(job.meta);
  const manifest = meta.manifest;
  if (!manifest) throw new ApiError(404, "备份清单不存在");
  const jobDir = getJobDir(job.id);

  if (key === "manifest") {
    const filename = meta.manifestFilename ?? `We2-${manifest.batchId}-manifest.json`;
    const filePath = path.join(jobDir, filename);
    await stat(filePath).catch(() => {
      throw new ApiError(404, "清单文件已清理，请重新导出");
    });
    return { filePath, filename, contentType: "application/json; charset=utf-8" };
  }

  const partMatch = /^part-(\d+)$/.exec(key);
  if (!partMatch) throw new ApiError(400, "无效的文件标识");
  const partNum = Number(partMatch[1]);
  const part = manifest.parts.find(p => p.partNumber === partNum);
  if (!part) throw new ApiError(404, "指定分卷不存在");
  const filePath = path.join(jobDir, path.basename(part.filename));
  await stat(filePath).catch(() => {
    throw new ApiError(404, "分卷文件已清理，请重新导出");
  });
  return { filePath, filename: part.filename, contentType: "application/zip" };
}

async function aggregateStagedImport(
  me: Viewer,
  jobDir: string,
  manifest: BackupManifestV2
): Promise<{ data: Snapshot; mediaFiles: Map<string, StagedMediaEntry>; missingFromExport: Set<string> }> {
  const merged: Record<ModuleKey, unknown[]> = {
    diaries: [],
    drafts: [],
    photos: [],
    messages: [],
    bottles: [],
    complaints: [],
    anniversaries: [],
    wishes: [],
    places: [],
    moods: [],
  };
  let profile = {
    name: me.name,
    role: me.role,
    startDate: me.couple.startDate,
    cityA: me.couple.cityA,
    cityB: me.couple.cityB,
  };
  const mediaFiles = new Map<string, StagedMediaEntry>();

  for (const part of [...manifest.parts].sort((a, b) => a.partNumber - b.partNumber)) {
    const partDir = path.join(jobDir, `part-${part.partNumber}`);
    const indexPath = path.join(partDir, "index-part.json");
    const parsed = JSON.parse(await readFile(indexPath, "utf8")) as {
      profile?: typeof profile;
      records?: Partial<Record<ModuleKey, unknown[]>>;
      mediaHashes?: Record<string, string>;
    };
    if (part.partNumber === 1 && parsed.profile) {
      profile = parsed.profile;
    }
    for (const key of MODULE_KEYS) {
      const items = parsed.records?.[key];
      if (Array.isArray(items)) merged[key].push(...items);
    }
    for (const [name, sha256] of Object.entries(parsed.mediaHashes ?? {})) {
      if (!isValidMediaName(name)) continue;
      mediaFiles.set(name, { filePath: path.join(partDir, "media", name), sha256 });
    }
  }

  const data = {
    version: 1 as const,
    exportedAt: manifest.exportedAt,
    userId: me.id,
    coupleId: me.coupleId,
    profile,
    ...merged,
  } as unknown as Snapshot;

  return {
    data,
    mediaFiles,
    missingFromExport: new Set(manifest.missing ?? []),
  };
}

export async function uploadImportPart(
  me: Viewer,
  jobId: string,
  partNumber: number,
  req: Request
): Promise<BackupJobView & { partReused?: boolean }> {
  const job = await loadOwnedJob(me, jobId);
  if (job.kind !== "import") throw new ApiError(400, "非导入任务");
  if (job.expiresAt <= new Date()) throw new ApiError(410, "导入任务已过期，请重新上传清单");
  if (job.stage === "done") throw new ApiError(409, "任务已完成恢复");
  if (job.stage === "committing") throw new ApiError(409, "任务正在提交恢复中，请稍后查询结果");
  if (job.stage === "cancelled" || job.stage === "expired") throw new ApiError(410, "任务已取消或过期");

  const meta = parseMeta(job.meta);
  const manifest = meta.manifest;
  if (!manifest) throw new ApiError(400, "任务缺少有效清单");
  const expectedPart = manifest.parts.find(p => p.partNumber === partNumber);
  if (!expectedPart) throw new ApiError(400, `分卷编号无效（应为 1–${manifest.totalParts}）`);

  await checkDiskSpace(expectedPart.compressedBytes + expectedPart.uncompressedBytes);
  await checkStagingQuota(expectedPart.compressedBytes + expectedPart.uncompressedBytes);

  const jobDir = getJobDir(job.id);
  const tempId = randomUUID();
  const tempZip = path.join(jobDir, `tmp-${partNumber}-${tempId}.zip`);
  const tempExtract = path.join(jobDir, `tmp-extract-${partNumber}-${tempId}`);
  const finalExtract = path.join(jobDir, `part-${partNumber}`);

  try {
    const uploaded = await streamBodyToTempFile(req, tempZip, MAX_ZIP_BYTES);

    // 若该卷此前已验证且内容 SHA-256 完全一致，直接复用
    const verifiedParts = meta.verifiedParts ?? {};
    if (verifiedParts[String(partNumber)]?.sha256 === uploaded.sha256) {
      return { ...toJobView(job), partReused: true };
    }

    if (uploaded.sha256 !== expectedPart.sha256) {
      const hint = await readZipIndexOnly(tempZip, "part.json");
      if (!hint) {
        throw new ApiError(400, `第 ${partNumber} 卷文件已损坏或不是有效的分卷备份`);
      }
      if (hint.batchId !== manifest.batchId) {
        throw new ApiError(400, `第 ${partNumber} 卷属于其他备份批次，请重新选择本批次文件`);
      }
      if (hint.partNumber !== partNumber) {
        throw new ApiError(400, `该文件实际是第 ${String(hint.partNumber ?? "?")} 卷，请对应卷号上传`);
      }
      throw new ApiError(400, `第 ${partNumber} 卷内容与清单校验值不符，请重新选择原文件`);
    }

    const extracted = await extractZipToStaging(tempZip, tempExtract, {
      allowedIndexNames: ["part.json"],
      allowMedia: true,
    });
    const indexEntry = extracted.indexFiles.get("part.json");
    if (!indexEntry || indexEntry.sha256 !== expectedPart.partIndexSha256) {
      throw new ApiError(400, `第 ${partNumber} 卷索引摘要与清单不符`);
    }
    const index = JSON.parse(await readFile(indexEntry.filePath, "utf8")) as {
      formatVersion?: number;
      batchId?: string;
      partNumber?: number;
      totalParts?: number;
      userId?: string;
      coupleId?: string;
      mediaHashes?: Record<string, string>;
    };
    if (
      index.formatVersion !== 2 ||
      index.batchId !== manifest.batchId ||
      index.partNumber !== partNumber ||
      index.totalParts !== manifest.totalParts ||
      index.userId !== me.id ||
      index.coupleId !== me.coupleId
    ) {
      throw new ApiError(400, `第 ${partNumber} 卷归属信息与当前任务不符`);
    }
    const expectedMedia = index.mediaHashes ?? {};
    if (Object.keys(expectedMedia).length !== extracted.mediaFiles.size) {
      throw new ApiError(400, `第 ${partNumber} 卷媒体条目数量与索引不符`);
    }
    for (const [name, expectedHash] of Object.entries(expectedMedia)) {
      const staged = extracted.mediaFiles.get(name);
      if (!staged || staged.sha256 !== expectedHash || manifest.mediaHashes[name] !== expectedHash) {
        throw new ApiError(400, `第 ${partNumber} 卷中的媒体文件校验失败`);
      }
    }

    // 替换当前卷暂存目录
    await rm(finalExtract, { recursive: true, force: true });
    await mkdir(finalExtract, { recursive: true });
    const { rename } = await import("node:fs/promises");
    await rename(tempExtract, finalExtract);

    const nextVerified = {
      ...verifiedParts,
      [String(partNumber)]: {
        sha256: uploaded.sha256,
        compressedBytes: uploaded.size,
        uncompressedBytes: extracted.uncompressedBytes,
        entryCount: extracted.entryCount,
      },
    };

    const allVerified = manifest.parts.every(p => Boolean(nextVerified[String(p.partNumber)]));
    let preview: RestorePreview | undefined;
    if (allVerified) {
      const aggregated = await aggregateStagedImport(me, jobDir, manifest);
      preview = await analyzeRestore(me, aggregated.data, {
        mode: "zip",
        availableMedia: new Set(aggregated.mediaFiles.keys()),
        missingFromExport: aggregated.missingFromExport,
      });
    }

    const updated = await prisma.backupJob.update({
      where: { id: job.id },
      data: {
        stage: allVerified ? "preview" : "uploading",
        error: null,
        meta: JSON.stringify({
          ...meta,
          verifiedParts: nextVerified,
          preview,
        }),
        expiresAt: new Date(Date.now() + JOB_TTL_MS),
      },
    });
    return toJobView(updated);
  } finally {
    await rm(tempZip, { force: true }).catch(() => {});
    await rm(tempExtract, { recursive: true, force: true }).catch(() => {});
  }
}

export async function commitImportJob(
  me: Viewer,
  jobId: string,
  expectedPreviewHash?: string
): Promise<{ status: "done"; report: RestoreReport; job: BackupJobView }> {
  const job = await loadOwnedJob(me, jobId);
  if (job.kind !== "import") throw new ApiError(400, "非导入任务");

  // 幂等：已完成直接返回持久化结果
  if (job.stage === "done" && job.result) {
    return { status: "done", report: JSON.parse(job.result) as RestoreReport, job: toJobView(job) };
  }
  if (job.expiresAt <= new Date()) {
    throw new ApiError(410, "导入任务已过期，请重新上传清单");
  }
  if (job.stage === "committing") {
    throw new ApiError(409, "正在确认上次恢复结果，请稍后刷新查询");
  }
  if (job.stage !== "preview") {
    throw new ApiError(409, "尚有分卷未完成校验，无法提交恢复");
  }

  // 原子抢占：同一小屋一次只允许一个恢复任务进入 committing
  const claimed = await prisma.$transaction(async tx => {
    const other = await tx.backupJob.findFirst({
      where: { coupleId: me.coupleId, kind: "import", stage: "committing", NOT: { id: job.id } },
      select: { id: true },
    });
    if (other) throw new ApiError(409, "当前小屋已有另一个恢复任务正在执行，请稍后再试");
    return tx.backupJob.updateMany({
      where: { id: job.id, stage: "preview" },
      data: { stage: "committing", error: null },
    });
  });

  if (!claimed.count) {
    const latest = await prisma.backupJob.findUnique({ where: { id: job.id } });
    if (latest?.stage === "done" && latest.result) {
      return { status: "done", report: JSON.parse(latest.result) as RestoreReport, job: toJobView(latest) };
    }
    throw new ApiError(409, "正在确认上次恢复结果，请稍后刷新查询");
  }

  const meta = parseMeta(job.meta);
  const manifest = meta.manifest;
  const jobDir = getJobDir(job.id);
  let createdFiles: string[] = [];

  try {
    if (!manifest) throw new ApiError(400, "任务缺少有效清单");
    const aggregated = await aggregateStagedImport(me, jobDir, manifest);
    const freshPreview = await analyzeRestore(me, aggregated.data, {
      mode: "zip",
      availableMedia: new Set(aggregated.mediaFiles.keys()),
      missingFromExport: aggregated.missingFromExport,
    });

    if (expectedPreviewHash && expectedPreviewHash !== freshPreview.previewHash) {
      await prisma.backupJob.update({
        where: { id: job.id },
        data: {
          stage: "preview",
          meta: JSON.stringify({ ...meta, preview: freshPreview }),
          error: "预览后小屋数据发生变化，请核对最新预览后再确认恢复。",
        },
      });
      throw new ApiError(409, "预览后小屋数据发生变化，请核对最新预览后再确认恢复");
    }

    await checkDiskSpace(Math.min(
      manifest.parts.reduce((s, p) => s + p.uncompressedBytes, 0),
      128 * 1024 * 1024
    ));

    const wanted = mediaNames(aggregated.data, true);
    const placed = await placeStagedMedia(
      me.coupleId,
      me.id,
      aggregated.mediaFiles,
      wanted,
      async name => {
        createdFiles.push(name);
        await prisma.backupJob.update({
          where: { id: job.id },
          data: { meta: JSON.stringify({ ...meta, createdFiles }) },
        });
      }
    );
    createdFiles = placed.createdFiles;

    const report = await restoreBackup(me, aggregated.data, {
      mode: "zip",
      availableMedia: placed.availableMedia,
      conflictedMedia: placed.conflictedMedia,
      mediaStats: placed.mediaStats,
      missingFromExport: aggregated.missingFromExport,
      onTransactionCommit: async (tx, committedReport) => {
        await tx.backupJob.update({
          where: { id: job.id },
          data: {
            stage: "done",
            result: JSON.stringify(committedReport),
            error: null,
            meta: JSON.stringify({ ...meta, createdFiles: [], preview: freshPreview }),
          },
        });
      },
    });

    await rm(jobDir, { recursive: true, force: true }).catch(() => {});
    const doneJob = await prisma.backupJob.findUnique({ where: { id: job.id } });
    return { status: "done", report, job: toJobView(doneJob!) };
  } catch (err) {
    if (createdFiles.length) {
      await cleanupCreatedFiles(me.coupleId, me.id, createdFiles);
    }
    const stillCommitting = await prisma.backupJob.findUnique({
      where: { id: job.id },
      select: { stage: true },
    });
    if (stillCommitting?.stage === "committing") {
      await prisma.backupJob.update({
        where: { id: job.id },
        data: {
          stage: "preview",
          meta: JSON.stringify({ ...meta, createdFiles: [] }),
          error: err instanceof ApiError ? err.message : "恢复提交失败，请重试",
        },
      }).catch(() => {});
    }
    throw err;
  }
}

export async function cancelBackupJob(me: Viewer, jobId: string): Promise<BackupJobView> {
  const job = await loadOwnedJob(me, jobId);
  if (job.stage === "committing") {
    throw new ApiError(409, "任务正在写入正式数据，暂时不能取消");
  }
  if (job.stage === "done" || job.stage === "cancelled") {
    return toJobView(job);
  }
  const updated = await prisma.backupJob.update({
    where: { id: job.id },
    data: { stage: "cancelled" },
  });
  await rm(getJobDir(job.id), { recursive: true, force: true }).catch(() => {});
  return toJobView(updated);
}
