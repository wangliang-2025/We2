import type { Prisma, Trash, User } from "@prisma/client";
import path from "node:path";
import { rm } from "node:fs/promises";
import { ApiError } from "./auth";
import { prisma } from "./db";
import { publish } from "./event-bus";
import { imageName } from "./media";
import { visibleDiary } from "./diary";

type Kind = "photo" | "diary" | "wish" | "place" | "anniversary" | "complaint";
type Actor = Pick<User, "id" | "coupleId">;

export async function recycle(me: Actor, kind: Kind, id: string) {
  const item = await prisma.$transaction(async tx => {
    const where = { id, coupleId: me.coupleId };
    const take = {
      photo: () => tx.photo.delete({ where }), diary: () => tx.diary.delete({ where }),
      wish: () => tx.wish.delete({ where }), place: () => tx.place.delete({ where }),
      anniversary: () => tx.anniversary.delete({ where }), complaint: () => tx.complaint.delete({ where }),
    };
    const row = await take[kind]().catch((e: {code?:string}) => {
      if (e.code === "P2025") throw new ApiError(404, "记录不存在");
      throw e;
    });
    // 权限失败会回滚整个事务，数据快照与被移除的行严格一致。
    if ((kind === "diary" || kind === "complaint") && "authorId" in row && row.authorId !== me.id)
      throw new ApiError(403, "仅作者可以删除");
    if (kind === "diary") {
      const draftKey = { coupleId: me.coupleId, userId: me.id, key: id };
      await tx.diaryDraft.upsert({
        where: { userId_coupleId_key: draftKey },
        create: { ...draftKey, content: "", deleted: true, version: 1 },
        update: { content: "", deleted: true, version: { increment: 1 } },
      });
    }
    return tx.trash.create({ data: {
      kind, originalId: id, coupleId: me.coupleId, deletedBy: me.id,
      ownerId: "authorId" in row ? row.authorId : null,
      data: JSON.stringify(row), expiresAt: new Date(Date.now() + 30 * 86400000),
    } });
  });
  if (item.kind !== "diary" || JSON.parse(item.data).privacy !== "private")
    publish(me.coupleId, { type: "sync", actorId: me.id });
  return { ok: true };
}

export function trashInfo(item: Trash, me: Actor) {
  const row = JSON.parse(item.data);
  const mine = item.ownerId === me.id;
  if (item.kind === "diary" && row.privacy === "private" && !mine) return null;
  const locked = item.kind === "diary" && visibleDiary(row).locked;
  const label = locked ? "⏳ " + row.unlockAt : row.name || row.text || row.title || row.content || row.caption || row.album || "📷";
  return {
    id: item.id, kind: item.kind, deletedAt: item.deletedAt, expiresAt: item.expiresAt,
    label: String(label).slice(0, 65), byMe: item.deletedBy === me.id,
    canRestore: !["diary","complaint"].includes(item.kind) || mine,
    canPurge: item.ownerId ? mine : item.deletedBy === me.id,
  };
}

export async function restore(tx: Prisma.TransactionClient, item: Trash) {
  const data = JSON.parse(item.data);
  switch (item.kind) {
    case "photo": return tx.photo.create({ data });
    case "diary": return tx.diary.create({ data });
    case "place": return tx.place.create({ data });
    case "wish": return tx.wish.create({ data });
    case "complaint": return tx.complaint.create({ data });
    case "anniversary": return tx.anniversary.create({ data });
    default: throw new ApiError(400, "不支持的记录");
  }
}

export async function removeMedia(item: Trash) {
  if (item.kind !== "photo" && item.kind !== "wish") return;
  const row = JSON.parse(item.data);
  const { coupleId } = item;
  const name = imageName(row.url ?? row.photo, coupleId);
  if (!name) return;
  const urls = ["/uploads/", "/api/uploads/"].map(prefix => prefix + coupleId + "/" + name + ".webp");
  const references = await Promise.all([
    prisma.photo.count({ where: { coupleId, url: { in: urls } } }),
    prisma.wish.count({ where: { coupleId, photo: { in: urls } } }),
    prisma.message.count({ where: { coupleId, text: { in: urls.map(url => "[图片] " + url) } } }),
    prisma.trash.count({ where: { coupleId, data: { contains: name + ".webp" } } }),
  ]);
  if (references.some(Boolean)) return;
  const dir = path.resolve(process.env.UPLOAD_DIR || "./uploads", coupleId);
  if (item.ownerId) await rm(path.join(dir, "originals", item.ownerId, name + ".original"), { force: true }).catch(() => console.warn("Original cleanup failed"));
  for (const suffix of [".webp", ".thumb.webp"]) {
    await rm(path.join(dir, name + suffix), { force: true }).catch(() => console.warn("Media cleanup failed"));
  }
}

export async function purgeTargetInteractions(
  tx: Pick<Prisma.TransactionClient, "photoLike" | "entryComment">,
  coupleId: string,
  kind: string,
  originalId: string
) {
  if (kind === "photo") {
    await tx.photoLike.deleteMany({ where: { coupleId, photoId: originalId } });
    await tx.entryComment.deleteMany({ where: { coupleId, targetType: "photo", targetId: originalId } });
  } else if (kind === "diary") {
    await tx.entryComment.deleteMany({ where: { coupleId, targetType: "diary", targetId: originalId } });
  }
}

export async function expireTrash(coupleId?: string) {
  const rows = await prisma.trash.findMany({ where: { coupleId, expiresAt: { lte: new Date() } }, take: 100 });
  for (const row of rows) {
    const removed = await prisma.$transaction(async tx => {
      const result = await tx.trash.deleteMany({ where: { id: row.id } });
      if (result.count) {
        await purgeTargetInteractions(tx, row.coupleId, row.kind, row.originalId);
      }
      return result.count;
    });
    if (removed) await removeMedia(row);
  }
}
