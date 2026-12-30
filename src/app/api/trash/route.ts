import { apiHandler, requireUser, ApiError } from "@/lib/auth";
import { expireTrash, purgeTargetInteractions, removeMedia, restore, trashInfo } from "@/lib/trash";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    await expireTrash(me.coupleId);
    const rows = await prisma.trash.findMany({
      where: { coupleId: me.coupleId, expiresAt: { gt: new Date() } }, orderBy: { deletedAt: "desc" },
    });
    return rows.map(row => trashInfo(row, me)).filter(Boolean);
  });
}

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { id, action } = await req.json();
    if (typeof id !== "string" || !["restore", "purge"].includes(action)) throw new ApiError(400, "操作无效");
    const item = await prisma.$transaction(async tx => {
      const row = await tx.trash.findFirst({ where: { id, coupleId: me.coupleId, expiresAt: { gt: new Date() } } });
      const info = row && trashInfo(row, me);
      if (!row || !info) throw new ApiError(404, "记录不存在或已过期");
      if (action === "restore" ? !info.canRestore : !info.canPurge) throw new ApiError(403, "没有操作权限");
      if (action === "restore") await restore(tx, row);
      if (action === "purge") await purgeTargetInteractions(tx, row.coupleId, row.kind, row.originalId);
      await tx.trash.delete({ where: { id } });
      return row;
    });
    if (action === "purge") await removeMedia(item);
    if (item.kind !== "diary" || JSON.parse(item.data).privacy !== "private")
      publish(me.coupleId, { type: "sync" });
    return { ok: true };
  });
}
