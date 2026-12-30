import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { getCurrentUser } from "@/lib/auth";

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./uploads");

const TYPE_MAP: Record<string, string> = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
};

export async function GET(_: NextRequest, { params }: { params: { path: string[] } }) {
  const me = await getCurrentUser();
  if (!me) return new NextResponse("未登录", { status: 401 });

  const [coupleId, file, ...extra] = params.path;
  if (coupleId !== me.coupleId) return new NextResponse("无权访问", { status: 403 });
  if (extra.length || !file || !/^[\w-]+(?:\.thumb)?\.(?:webp|jpe?g|png|gif)$/i.test(file)) {
    return new NextResponse("非法路径", { status: 400 });
  }
  const resolved = path.join(UPLOAD_DIR, me.coupleId, file);
  try {
    const data = await readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const contentType = TYPE_MAP[ext] || "application/octet-stream";
    return new NextResponse(data, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new NextResponse("文件不存在", { status: 404 });
  }
}
