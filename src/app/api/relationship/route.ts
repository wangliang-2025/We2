import { ApiError, apiHandler, clearSession, generateInviteCode, requireUser, verifyPassword } from "@/lib/auth";
import { homeToday } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { publish } from "@/lib/event-bus";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    const archives = await prisma.archiveMember.findMany({
      where: { userId: me.id }, select: { coupleId: true, couple: { select: { startDate: true, archivedAt: true } } },
      orderBy: { couple: { archivedAt: "desc" } },
    });
    const partner = await prisma.user.findFirst({
      where: { coupleId: me.coupleId, NOT: { id: me.id } }, select: { name: true },
    });
    return { archives, partner, closed: me.couple.closed, expires: me.couple.inviteExpiresAt,
      pending: !me.couple.separationBy ? null : me.couple.separationBy === me.id ? "mine" : "partner" };
  });
}

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { action, password, code } = await req.json();
    if (!["rotate", "cancel", "request", "accept", "archive", "join"].includes(action)) {
      throw new ApiError(400, "操作无效");
    }
    if (!["rotate", "cancel"].includes(action) &&
        (typeof password !== "string" || !(await verifyPassword(password, me.passwordHash)))) {
      throw new ApiError(403, "请确认当前账号密码");
    }
    const expires = new Date(Date.now() + 7 * 86400000);
    const result = await prisma.$transaction(async tx => {
      const where = { id: me.coupleId };
      const home = await tx.couple.findUnique({ where, include: { users: { select: { id: true, role: true } } } });
      if (!home || home.archivedAt || !home.users.some(u => u.id === me.id) || home.users.length > 2) throw new ApiError(409, "空间已变更");
      const solo = home.users.length === 1;
      if (action === "rotate") {
        if (!solo || home.closed) throw new ApiError(409, "当前小屋不能邀请新成员");
        await tx.couple.update({ where, data: { inviteCode: generateInviteCode(), inviteExpiresAt: expires } });
        return { logout: false };
      }
      if (action === "cancel" || action === "request") {
        if (solo || (action === "request" && home.separationBy)) throw new ApiError(409, "请刷新后重试");
        await tx.couple.update({ where, data: { separationBy: action === "cancel" ? null : me.id } });
        return { logout: false, notifyRelation: action === "request" };
      }
      if (action === "accept") {
        if (solo || !home.separationBy || home.separationBy === me.id) throw new ApiError(409, "需要对方先发起解除申请");
      } else if (!solo) throw new ApiError(409, "请先由双方确认解除绑定");

      let destination: string | undefined;
      if (action === "join") {
        const target = await tx.couple.findUnique({
          where: { inviteCode: String(code || "").trim().toUpperCase() }, include: { _count: { select: { users: true } } },
        });
        if (!target || target.closed || target.archivedAt || target.id === home.id ||
            target._count.users !== 1 || (target.inviteExpiresAt && target.inviteExpiresAt <= new Date())) {
          throw new ApiError(409, "邀请码无效、已过期或小屋已满");
        }
        destination = target.id;
      }
      await tx.couple.update({ where, data: {
        closed: true, archivedAt: new Date(), inviteCode: generateInviteCode(), separationBy: null, secret: null,
      } });
      // 取消旧小屋所有待发送/待重试/免打扰暂缓的任务
      await tx.delivery.updateMany({
        where: { coupleId: home.id, state: { in: ["pending", "retry", "deferred"] } },
        data: { state: "cancelled", retryAt: null, errorCode: "relationship_changed" },
      });
      // 归档旧小屋时停止所有偏好共享，新小屋不继承旧分享
      await tx.preferenceItem.updateMany({
        where: { coupleId: home.id, shared: true },
        data: { shared: false },
      });
      for (const member of home.users) {
        await tx.archiveMember.create({ data: { userId: member.id, coupleId: home.id, role: member.role } });
        const coupleId = destination ?? (await tx.couple.create({ data: {
          startDate: homeToday(), cityA: "北京", cityB: "上海", inviteCode: generateInviteCode(), inviteExpiresAt: expires,
        } })).id;
        await tx.dailyQuote.deleteMany({ where: { userId: member.id } });
        await tx.user.update({ where: { id: member.id, coupleId: home.id }, data: {
          coupleId, role: destination ? "them" : "you", tokenVersion: { increment: 1 },
          readId: null, readAt: null, statusText: null, status: "sunny",
        } });
      }
      return { logout: true, destination };
    });
    if (result.logout) {
      await clearSession();
      publish(me.coupleId, { type: "revoke" });
      if (result.destination) publish(result.destination, { type: "sync" });
    } else {
      publish(me.coupleId, { type: "sync" });
      if (result.notifyRelation) {
        const { sendNotificationToPartner } = await import("@/lib/notify");
        sendNotificationToPartner(me, "relationship", {
          title: "我们的小屋",
          body: "关系状态有新的确认请求，请登录后查看",
          url: "/settings",
        }).catch(() => {});
      }
    }
    return { logout: result.logout };
  });
}
