import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextRequest } from "next/server";
import { ZipFile } from "yazl";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  cleanupCreatedFiles,
  getCoupleUploadDir,
  getUploadRoot,
  hashFile,
  mediaNames,
  mediaPath,
  placeStagedMedia,
  restoreBackup,
  signature,
  snapshot,
  verifyBackup,
} from "@/lib/backup";
import { extractZipToStaging, MAX_ZIP_BYTES, streamBodyToTempFile } from "@/lib/backup-zip";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const me = await requireUser();
    const archive = req.nextUrl.searchParams.get("archive");
    if (archive) {
      const member = await prisma.archiveMember.findUnique({
        where: { userId_coupleId: { userId: me.id, coupleId: archive } },
        include: { couple: true },
      });
      if (!member?.couple.archivedAt) throw new ApiError(404, "归档不可见");
      Object.assign(me, { couple: member.couple, coupleId: archive, role: member.role });
    }
    const data = await snapshot(me);
    const dir = getCoupleUploadDir(me.coupleId);
    const hashes: Record<string, string> = {};
    const missing: string[] = [];
    for (const name of mediaNames(data)) {
      try {
        hashes[name] = await hashFile(mediaPath(dir, me.id, name));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        if (!name.endsWith(".original")) missing.push(name);
      }
    }
    const manifest = { ...data, hashes, missing };
    const zip = new ZipFile();
    zip.on("error", e => (zip.outputStream as Readable).destroy(e));
    zip.addBuffer(
      Buffer.from(JSON.stringify({ ...manifest, signature: signature(manifest).toString("hex") })),
      "records.json"
    );
    for (const name of Object.keys(hashes)) {
      zip.addFile(mediaPath(dir, me.id, name), "media/" + name, { compress: false });
    }
    zip.end();
    return new Response(Readable.toWeb(zip.outputStream as Readable) as ReadableStream, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/zip",
        "Content-Disposition":
          'attachment; filename="We2-' + (archive ? "archive-" : "") + data.exportedAt.slice(0, 10) + '.zip"',
        "X-Missing-Files": String(missing.length),
      },
    });
  } catch (error) {
    return apiHandler(async () => {
      throw error;
    });
  }
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const stagingDir = path.join(getUploadRoot(), ".backup-staging", "single-" + randomUUID());
    const uploadPath = path.join(stagingDir, "upload.zip");
    const extractDir = path.join(stagingDir, "extracted");
    await mkdir(stagingDir, { recursive: true });

    let createdFiles: string[] = [];
    try {
      await streamBodyToTempFile(req, uploadPath, MAX_ZIP_BYTES);
      const extracted = await extractZipToStaging(uploadPath, extractDir, {
        allowedIndexNames: ["records.json"],
        allowMedia: true,
      }).catch(err => {
        if (err instanceof ApiError) throw err;
        throw new ApiError(400, "ZIP 格式错误、已损坏或解压后超过限制");
      });

      const indexEntry = extracted.indexFiles.get("records.json");
      if (!indexEntry) throw new ApiError(400, "缺少 records.json 清单");

      let manifest: Record<string, unknown>;
      try {
        manifest = JSON.parse(await readFile(indexEntry.filePath, "utf8"));
      } catch {
        throw new ApiError(400, "备份清单 JSON 格式损坏");
      }
      const data = verifyBackup(me, manifest);
      const hashes = manifest.hashes as Record<string, string> | undefined;
      if (!hashes || typeof hashes !== "object" || Object.keys(hashes).length !== extracted.mediaFiles.size) {
        throw new ApiError(400, "媒体清单不完整");
      }
      for (const [name, expectedHash] of Object.entries(hashes)) {
        const entry = extracted.mediaFiles.get(name);
        if (!entry || entry.sha256 !== expectedHash) {
          throw new ApiError(400, "文件校验失败");
        }
      }

      const missingList = Array.isArray(manifest.missing)
        ? new Set(manifest.missing.filter((x): x is string => typeof x === "string"))
        : undefined;
      const wanted = mediaNames(data, true);
      const placed = await placeStagedMedia(me.coupleId, me.id, extracted.mediaFiles, wanted);
      createdFiles = placed.createdFiles;

      try {
        return await restoreBackup(me, data, {
          mode: "zip",
          availableMedia: placed.availableMedia,
          conflictedMedia: placed.conflictedMedia,
          mediaStats: placed.mediaStats,
          missingFromExport: missingList,
        });
      } catch (err) {
        await cleanupCreatedFiles(me.coupleId, me.id, createdFiles);
        throw err;
      }
    } finally {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    }
  });
}
