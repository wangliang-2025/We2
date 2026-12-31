import { NextResponse } from "next/server";
import { access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { ensureDbReady, prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await ensureDbReady();
    await prisma.$queryRawUnsafe("SELECT 1");
    // 校验最新 schema 关键列与表存在，防止升级漏跑数据库迁移
    await prisma.user.findFirst({ select: { id: true, aiBackupConfig: true } });
    await prisma.homeLayout.findFirst({ select: { userId: true } });
    await prisma.stickyNote.findFirst({ select: { id: true } });
    const uploadDir = path.resolve(process.env.UPLOAD_DIR || "./uploads");
    await access(uploadDir, constants.R_OK | constants.W_OK).catch(async () => {
      // 首次启动尚未创建 uploads 目录时，仅校验父目录可写性
      await access(path.dirname(uploadDir), constants.R_OK | constants.W_OK);
    });
    return NextResponse.json({ ok: true, status: "healthy" }, { status: 200, headers });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    const schemaOutdated = code === "P2021" || code === "P2022";
    return NextResponse.json(
      {
        ok: false,
        status: "unhealthy",
        ...(schemaOutdated ? { reason: "schema_outdated" } : {}),
      },
      { status: 503, headers }
    );
  }
}
