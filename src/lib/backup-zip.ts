import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { openPromise } from "yauzl";
import { ApiError } from "./auth";
import type { StagedMediaEntry } from "./backup";

export const MAX_ZIP_BYTES = 128 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 10000;

export async function streamBodyToTempFile(
  req: Request,
  destPath: string,
  maxBytes = MAX_ZIP_BYTES
): Promise<{ size: number; sha256: string }> {
  const limitError = new ApiError(413, "网页导入上限为 128 MiB");
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw limitError;
  }
  if (!req.body) {
    throw new ApiError(400, "请选择 ZIP 文件");
  }
  await mkdir(path.dirname(destPath), { recursive: true });
  const hash = createHash("sha256");
  const out = createWriteStream(destPath, { flags: "w" });
  const reader = req.body.getReader();
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw limitError;
      }
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      hash.update(chunk);
      if (!out.write(chunk)) {
        await new Promise<void>((resolve, reject) => {
          out.once("drain", resolve);
          out.once("error", reject);
        });
      }
    }
    await new Promise<void>((resolve, reject) => {
      out.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });
    return { size, sha256: hash.digest("hex") };
  } catch (err) {
    out.destroy();
    await rm(destPath, { force: true }).catch(() => {});
    throw err;
  }
}

export type ExtractZipOptions = {
  maxUncompressedBytes?: number;
  maxEntries?: number;
  allowedIndexNames?: string[];
  allowMedia?: boolean;
};

export type ExtractedZipResult = {
  indexFiles: Map<string, StagedMediaEntry>;
  mediaFiles: Map<string, StagedMediaEntry>;
  entryCount: number;
  uncompressedBytes: number;
};

function isSymlink(externalFileAttributes: number): boolean {
  const mode = (externalFileAttributes >>> 16) & 0o170000;
  return mode === 0o120000;
}

export async function extractZipToStaging(
  zipPath: string,
  stagingDir: string,
  options: ExtractZipOptions = {}
): Promise<ExtractedZipResult> {
  const maxBytes = options.maxUncompressedBytes ?? MAX_ZIP_BYTES;
  const maxEntries = options.maxEntries ?? MAX_ZIP_ENTRIES;
  const allowedIndex = new Set(options.allowedIndexNames ?? ["records.json"]);
  const allowMedia = options.allowMedia ?? true;

  await mkdir(stagingDir, { recursive: true });
  const zip = await openPromise(zipPath, { lazyEntries: true, strictFileNames: true });
  const indexFiles = new Map<string, StagedMediaEntry>();
  const mediaFiles = new Map<string, StagedMediaEntry>();
  const seen = new Set<string>();
  let totalBytes = 0;

  try {
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (isSymlink(entry.externalFileAttributes)) {
        throw new ApiError(400, "ZIP 包含不支持的符号链接");
      }
      if (name.endsWith("/") || name.includes("..") || path.isAbsolute(name) || name.includes("\\")) {
        throw new ApiError(400, "ZIP 包含非法路径条目");
      }
      if (seen.has(name)) {
        throw new ApiError(400, "ZIP 包含重复条目");
      }
      if (seen.size >= maxEntries) {
        throw new ApiError(400, "ZIP 条目数量超过上限（10,000）");
      }
      const isIndex = allowedIndex.has(name);
      const isMedia = allowMedia && /^media\/[\w-]+(?:\.thumb\.webp|\.webp|\.original)$/.test(name);
      if (!isIndex && !isMedia) {
        throw new ApiError(400, "ZIP 包含未授权的文件条目");
      }
      if (entry.uncompressedSize > maxBytes || totalBytes + entry.uncompressedSize > maxBytes) {
        throw new ApiError(400, "ZIP 解压后体积超过上限（128 MiB）");
      }
      seen.add(name);

      const safeDest = isIndex
        ? path.join(stagingDir, "index-" + name)
        : path.join(stagingDir, "media", path.basename(name));
      await mkdir(path.dirname(safeDest), { recursive: true });

      const readStream = await zip.openReadStreamPromise(entry);
      const hash = createHash("sha256");
      const meter = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            cb(new ApiError(400, "ZIP 解压后实际体积超过上限（128 MiB）"));
            return;
          }
          hash.update(chunk);
          cb(null, chunk);
        },
      });
      await pipeline(readStream, meter, createWriteStream(safeDest, { flags: "wx" }));
      const sha256 = hash.digest("hex");
      if (isIndex) {
        indexFiles.set(name, { filePath: safeDest, sha256 });
      } else {
        mediaFiles.set(name.slice("media/".length), { filePath: safeDest, sha256 });
      }
    }
    return {
      indexFiles,
      mediaFiles,
      entryCount: seen.size,
      uncompressedBytes: totalBytes,
    };
  } finally {
    zip.close();
  }
}

export async function readZipIndexOnly(
  zipPath: string,
  indexName = "part.json",
  maxIndexBytes = 16 * 1024 * 1024
): Promise<Record<string, unknown> | null> {
  const zip = await openPromise(zipPath, { lazyEntries: true, strictFileNames: true }).catch(() => null);
  if (!zip) return null;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== indexName) continue;
      if (entry.uncompressedSize > maxIndexBytes) return null;
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let len = 0;
      for await (const chunk of stream) {
        len += chunk.length;
        if (len > maxIndexBytes) return null;
        chunks.push(chunk as Buffer);
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    zip.close();
  }
}
