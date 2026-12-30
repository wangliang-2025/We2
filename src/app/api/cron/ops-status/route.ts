import { readFile, statfs } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { apiHandler, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return apiHandler(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret || secret.length < 16 || request.headers.get("x-cron-secret") !== secret) {
      throw new ApiError(403, "定时任务未配置或密钥错误");
    }

    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }

    let diskFreeBytes: number | null = null;
    try {
      const uploadDir = path.resolve(process.env.UPLOAD_DIR || "./uploads");
      const info = await statfs(uploadDir);
      diskFreeBytes = info.bavail * info.bsize;
    } catch {
      diskFreeBytes = null;
    }

    const [deliveryRows, activeBackupJobs] = await Promise.all([
      prisma.delivery.groupBy({
        by: ["state"],
        _count: true,
        where: { state: { in: ["pending", "retry", "failed", "deferred", "uncertain"] } },
      }),
      prisma.backupJob.count({
        where: { stage: { in: ["packing", "uploading", "preview", "committing"] } },
      }),
    ]);

    const deliveries = { pending: 0, retry: 0, failed: 0, deferred: 0, uncertain: 0 };
    for (const row of deliveryRows) {
      if (row.state in deliveries) {
        deliveries[row.state as keyof typeof deliveries] = row._count;
      }
    }

    let appVersion = "1.3.5";
    try {
      const pkg = JSON.parse(await readFile(path.join(process.cwd(), "package.json"), "utf8")) as { version?: string };
      if (pkg.version) appVersion = pkg.version;
    } catch {}

    let backupStatus: Record<string, unknown> | null = null;
    const statusFile = process.env.OPS_STATUS_FILE;
    if (statusFile) {
      try {
        const raw = JSON.parse(await readFile(statusFile, "utf8")) as Record<string, unknown>;
        const lastSuccessAt = typeof raw.lastSuccessAt === "string" ? raw.lastSuccessAt : null;
        const maxAgeHours = Number(process.env.BACKUP_MAX_AGE_HOURS) || 36;
        const backupOverdue = lastSuccessAt
          ? Date.now() - Date.parse(lastSuccessAt) > maxAgeHours * 3600_000
          : true;
        backupStatus = {
          lastSuccessAt,
          lastBatchId: typeof raw.lastBatchId === "string" ? raw.lastBatchId : null,
          lastDurationMs: typeof raw.lastDurationMs === "number" ? raw.lastDurationMs : null,
          lastSizeBytes: typeof raw.lastSizeBytes === "number" ? raw.lastSizeBytes : null,
          lastMediaStatus: typeof raw.lastMediaStatus === "string" ? raw.lastMediaStatus : null,
          consecutiveFailures: typeof raw.consecutiveFailures === "number" ? raw.consecutiveFailures : 0,
          backupOverdue,
          lastDrillAt: typeof raw.lastDrillAt === "string" ? raw.lastDrillAt : null,
          lastDrillOk: typeof raw.lastDrillOk === "boolean" ? raw.lastDrillOk : null,
        };
      } catch {
        backupStatus = { unreadable: true };
      }
    }

    return {
      version: appVersion,
      uptimeSec: Math.round(process.uptime()),
      dbOk,
      diskFreeBytes,
      deliveries,
      activeBackupJobs,
      backupStatus,
      outboundBlocked: process.env.WE2_BLOCK_OUTBOUND === "1",
      checkedAt: new Date().toISOString(),
    };
  });
}
