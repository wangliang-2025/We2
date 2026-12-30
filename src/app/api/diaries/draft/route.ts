import { visibleDiary } from "@/lib/diary";
import { NextRequest } from "next/server";
import { apiHandler, ApiError, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

async function scope(req: NextRequest) {
  const me = await requireUser();
  const key = req.nextUrl.searchParams.get("key") || "new";
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(key)) throw new ApiError(400, "草稿编号无效");
  if (key !== "new") {
    const row = await prisma.diary.findUnique({ where: { id: key, authorId: me.id, coupleId: me.coupleId } });
    if (!row || visibleDiary(row).locked) throw new ApiError(404, "日记不可编辑");
  }
  return { userId: me.id, coupleId: me.coupleId, key };
}

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const where = await scope(req);
    const row = await prisma.diaryDraft.findUnique({ where: { userId_coupleId_key: where } });
    const draft = row && !row.deleted ? JSON.parse(row.content) : null;
    if (req.nextUrl.searchParams.get("meta") === "1") {
      return {
        draft,
        version: row?.version ?? 0,
        deleted: row?.deleted ?? false,
        updatedAt: row?.updatedAt?.toISOString() ?? null,
      };
    }
    return draft;
  });
}

export async function PUT(req: NextRequest) {
  return apiHandler(async () => {
    const where = await scope(req);
    const body = await req.json();
    const { title, content, mood, weather, privacy, unlockAt, baseVersion } = body;
    if (
      ![title, content, weather, unlockAt].every(x => typeof x === "string") ||
      ![1, 2, 3, 4, 5].includes(mood) ||
      !["public", "private", "capsule"].includes(privacy) ||
      title.length > 200 ||
      content.length > 10000 ||
      weather.length > 500 ||
      unlockAt.length > 10
    ) {
      throw new ApiError(400, "草稿格式无效");
    }
    if (baseVersion !== undefined && (!Number.isInteger(baseVersion) || baseVersion < 0)) {
      throw new ApiError(400, "草稿版本号无效");
    }
    const serialized = JSON.stringify({ title, content, weather, mood, privacy, unlockAt });

    if (baseVersion !== undefined) {
      const saved = await prisma.$transaction(async tx => {
        const current = await tx.diaryDraft.findUnique({ where: { userId_coupleId_key: where } });
        if (!current) {
          if (baseVersion !== 0) {
            throw new ApiError(409, "草稿版本已变化", "CONFLICT", {
              version: 0,
              deleted: true,
              current: null,
              updatedAt: null,
            });
          }
          return tx.diaryDraft.create({
            data: { ...where, content: serialized, deleted: false, version: 1 },
          });
        }
        if (current.version !== baseVersion) {
          if (current.deleted) {
            throw new ApiError(409, "草稿已发布或已丢弃，未覆盖最新状态", "STALE_DISCARDED", {
              version: current.version,
              deleted: true,
              current: null,
              updatedAt: current.updatedAt.toISOString(),
            });
          }
          throw new ApiError(409, "另一台设备已修改此草稿", "CONFLICT", {
            version: current.version,
            deleted: false,
            current: JSON.parse(current.content),
            updatedAt: current.updatedAt.toISOString(),
          });
        }
        const updated = await tx.diaryDraft.updateMany({
          where: { ...where, version: baseVersion },
          data: { content: serialized, deleted: false, version: { increment: 1 } },
        });
        if (updated.count !== 1) {
          const latest = await tx.diaryDraft.findUnique({ where: { userId_coupleId_key: where } });
          throw new ApiError(409, "另一台设备已修改此草稿", latest?.deleted ? "STALE_DISCARDED" : "CONFLICT", {
            version: latest?.version ?? 0,
            deleted: latest?.deleted ?? true,
            current: latest && !latest.deleted ? JSON.parse(latest.content) : null,
            updatedAt: latest?.updatedAt?.toISOString() ?? null,
          });
        }
        return tx.diaryDraft.findUniqueOrThrow({ where: { userId_coupleId_key: where } });
      });
      return { ok: true, version: saved.version, updatedAt: saved.updatedAt.toISOString() };
    }

    const saved = await prisma.diaryDraft.upsert({
      where: { userId_coupleId_key: where },
      create: { ...where, content: serialized, deleted: false, version: 1 },
      update: { content: serialized, deleted: false, version: { increment: 1 } },
    });
    return { ok: true, version: saved.version, updatedAt: saved.updatedAt.toISOString() };
  });
}

export async function DELETE(req: NextRequest) {
  return apiHandler(async () => {
    const where = await scope(req);
    const rawParam = req.nextUrl.searchParams.get("baseVersion");
    let baseVersion: number | undefined;
    if (rawParam !== null && rawParam !== "") {
      const parsed = Number(rawParam);
      if (!Number.isInteger(parsed) || parsed < 0) throw new ApiError(400, "草稿版本号无效");
      baseVersion = parsed;
    }

    const saved = await prisma.$transaction(async tx => {
      if (baseVersion !== undefined) {
        const current = await tx.diaryDraft.findUnique({ where: { userId_coupleId_key: where } });
        if (current && !current.deleted && current.version !== baseVersion) {
          throw new ApiError(409, "另一台设备已修改此草稿", "CONFLICT", {
            version: current.version,
            deleted: false,
            current: JSON.parse(current.content),
            updatedAt: current.updatedAt.toISOString(),
          });
        }
      }
      return tx.diaryDraft.upsert({
        where: { userId_coupleId_key: where },
        create: { ...where, content: "", deleted: true, version: 1 },
        update: { content: "", deleted: true, version: { increment: 1 } },
      });
    });
    return { ok: true, version: saved.version };
  });
}
