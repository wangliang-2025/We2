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
  if (extra.length || !file || !/^[\w-]+(?:\.thumb)?\.(?:webp|jpe?g|png|gif)$/i.test(file)) {
    return new NextResponse("非法路径", { status: 400 });
  }
  const resolved = path.join(UPLOAD_DIR, me.coupleId, file);
  try {
    const info = await stat(resolved);
    if (!info.isFile()) return new NextResponse("文件不存在", { status: 404 });

    // 每次必经会话鉴权，再结合强 ETag 返回 304 避免同一用户重复下载图片字节。
    const etag = `"w-${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
    const baseHeaders = {
      ETag: etag,
      "Cache-Control": "private, no-cache",
      Vary: "Cookie",
    };

    if (matchesEtag(req.headers.get("if-none-match"), etag)) {
      return new NextResponse(null, { status: 304, headers: baseHeaders });
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = TYPE_MAP[ext] || "application/octet-stream";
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
