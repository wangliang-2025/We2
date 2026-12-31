import { NextRequest } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./uploads");
const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MiB

function extForMime(mime: string): string | null {
  const clean = mime.split(";")[0]?.trim().toLowerCase() || "";
  if (clean === "audio/webm" || clean === "video/webm") return ".webm";
  if (clean === "audio/mp4" || clean === "audio/x-m4a" || clean === "audio/aac") return ".m4a";
  if (clean === "audio/ogg" || clean === "application/ogg") return ".ogg";
  if (clean === "audio/mpeg" || clean === "audio/mp3") return ".mp3";
  return null;
}

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError(400, "缺少语音文件");
    if (file.size <= 0) throw new ApiError(400, "语音文件为空");
    if (file.size > MAX_AUDIO_BYTES) throw new ApiError(413, "语音文件不能超过 8MB");

    const ext = extForMime(file.type);
    if (!ext) throw new ApiError(400, "不支持的语音格式");

    const rawDuration = Number(form.get("duration"));
    const duration = Number.isFinite(rawDuration) ? Math.max(1, Math.min(180, Math.round(rawDuration))) : 1;

    const dir = path.join(UPLOAD_DIR, me.coupleId);
    await mkdir(dir, { recursive: true });
    const filename = `voice-${randomUUID()}${ext}`;
    const buf = Buffer.from(await file.arrayBuffer());
    await writeFile(path.join(dir, filename), buf);

    return {
      url: `/api/uploads/${me.coupleId}/${filename}`,
      duration,
    };
  });
}
