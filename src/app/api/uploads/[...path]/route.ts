import { NextRequest, NextResponse } from "next/server";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { getCurrentUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./uploads");

const TYPE_MAP: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
};

function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map(part => part.trim().replace(/^W\//, ""))
    .some(token => token === "*" || token === etag);
}

export async function GET(req: NextRequest, { params }: { params: { path: string[] } }) {
  const me = await getCurrentUser();
  if (!me) return new NextResponse("未登录", { status: 401 });

  const [coupleId, file, ...extra] = params.path;
  if (coupleId !== me.coupleId) return new NextResponse("无权访问", { status: 403 });
  if (extra.length || !file || !/^[\w-]+(?:\.thumb)?\.(?:webp|jpe?g|png|gif|webm|m4a|mp4|ogg|mp3)$/i.test(file)) {
    return new NextResponse("非法路径", { status: 400 });
  }
  const resolved = path.join(UPLOAD_DIR, me.coupleId, file);
  try {
    const info = await stat(resolved);
    if (!info.isFile()) return new NextResponse("文件不存在", { status: 404 });

    // 每次必经会话鉴权，再结合强 ETag 返回 304 避免同一用户重复下载媒体字节。
    const etag = `"w-${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const baseHeaders = {
      ETag: etag,
      "Cache-Control": "private, no-cache",
      Vary: "Cookie",
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    };

    const range = req.headers.get("range");
    if (!range && matchesEtag(req.headers.get("if-none-match"), etag)) {
      return new NextResponse(null, { status: 304, headers: baseHeaders });
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = TYPE_MAP[ext] || "application/octet-stream";

    // 支持 HTTP Range（206 Partial Content），确保 Safari/iOS 语音便签流式播放与拖动进度
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (m) {
        const total = info.size;
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
        if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end < total) {
          const stream = createReadStream(resolved, { start, end });
          const body = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
          return new NextResponse(body, {
            status: 206,
            headers: {
              ...baseHeaders,
              "Content-Type": contentType,
              "Content-Range": `bytes ${start}-${end}/${total}`,
              "Content-Length": String(end - start + 1),
            },
          });
        }
        return new NextResponse("范围无效", {
          status: 416,
          headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
        });
      }
    }

    const stream = createReadStream(resolved);
    const body = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
    return new NextResponse(body, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Type": contentType,
        "Content-Length": String(info.size),
      },
    });
  } catch {
    return new NextResponse("文件不存在", { status: 404 });
  }
}
