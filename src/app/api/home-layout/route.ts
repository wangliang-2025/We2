import { NextRequest } from "next/server";
import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { DEFAULT_HOME_ORDER, sanitizeHomeLayout } from "@/lib/home-layout";

export const dynamic = "force-dynamic";

function parseJsonArr(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const row = await prisma.homeLayout.findUnique({
      where: { userId_coupleId: { userId: me.id, coupleId: me.coupleId } },
    });
    if (!row) {
      return {
        order: DEFAULT_HOME_ORDER,
        hidden: [],
        version: 0,
        isDefault: true,
      };
    }
    const clean = sanitizeHomeLayout(parseJsonArr(row.order), parseJsonArr(row.hidden));
    return {
      order: clean.order,
      hidden: clean.hidden,
      version: row.version,
      isDefault: false,
    };
  });
}

export async function PUT(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as {
      order?: unknown;
      hidden?: unknown;
      baseVersion?: unknown;
      reset?: boolean;
    };

    if (body.reset === true) {
      await prisma.homeLayout.deleteMany({
        where: { userId: me.id, coupleId: me.coupleId },
      });
      return { order: DEFAULT_HOME_ORDER, hidden: [], version: 0, isDefault: true };
    }

    const baseVersion = body.baseVersion;
    if (baseVersion !== undefined && (!Number.isInteger(baseVersion) || (baseVersion as number) < 0)) {
      throw new ApiError(400, "布局版本号无效");
    }

    const clean = sanitizeHomeLayout(body.order, body.hidden);
    const saved = await prisma.$transaction(async tx => {
      const existing = await tx.homeLayout.findUnique({
        where: { userId_coupleId: { userId: me.id, coupleId: me.coupleId } },
      });
      const currentVersion = existing?.version ?? 0;
      if (baseVersion !== undefined && currentVersion !== baseVersion) {
        throw new ApiError(409, "另一台设备已修改了首页布局，请载入最新配置", "CONFLICT", {
          current: existing
            ? {
                ...sanitizeHomeLayout(parseJsonArr(existing.order), parseJsonArr(existing.hidden)),
                version: existing.version,
                isDefault: false,
              }
            : { order: DEFAULT_HOME_ORDER, hidden: [], version: 0, isDefault: true },
        });
      }
      if (!existing) {
        return tx.homeLayout.create({
          data: {
            userId: me.id,
            coupleId: me.coupleId,
            order: JSON.stringify(clean.order),
            hidden: JSON.stringify(clean.hidden),
            version: 1,
          },
        });
      }
      const updated = await tx.homeLayout.updateMany({
        where: { userId: me.id, coupleId: me.coupleId, version: existing.version },
        data: {
          order: JSON.stringify(clean.order),
          hidden: JSON.stringify(clean.hidden),
          version: { increment: 1 },
        },
      });
      if (!updated.count) {
        const fresh = await tx.homeLayout.findUnique({
          where: { userId_coupleId: { userId: me.id, coupleId: me.coupleId } },
        });
        throw new ApiError(409, "另一台设备已修改了首页布局，请载入最新配置", "CONFLICT", {
          current: fresh
            ? {
                ...sanitizeHomeLayout(parseJsonArr(fresh.order), parseJsonArr(fresh.hidden)),
                version: fresh.version,
                isDefault: false,
              }
            : { order: DEFAULT_HOME_ORDER, hidden: [], version: 0, isDefault: true },
        });
      }
      return tx.homeLayout.findUniqueOrThrow({
        where: { userId_coupleId: { userId: me.id, coupleId: me.coupleId } },
      });
    });

    return {
      order: clean.order,
      hidden: clean.hidden,
      version: saved.version,
      isDefault: false,
    };
  });
}
