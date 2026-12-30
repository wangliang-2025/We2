import { homeToday } from "@/lib/calendar";
import { prisma } from "@/lib/db";
import { apiHandler, getCurrentUser, ApiError } from "@/lib/auth";

export async function GET() {
  return apiHandler(async () => {
    const me = await getCurrentUser();
    if (!me) throw new ApiError(401, "未登录");

    const partner = await prisma.user.findFirst({
      where: { coupleId: me.coupleId, NOT: { id: me.id } },
      select: {
        id: true,
        name: true,
        avatar: true,
        status: true,
        statusText: true,
        statusUpdatedAt: true,
        role: true,
        readAt: true,
        readId: true,
      },
    });

    const [versions, photos, albums, unread, messages, diaries] = await prisma.$transaction([
      prisma.syncVersion.findMany({ where: { coupleId: me.coupleId } }),
      prisma.photo.count({ where: { coupleId: me.coupleId } }),
      prisma.photo.groupBy({ by: ["album"], orderBy: { album: "asc" }, where: { coupleId: me.coupleId }, _count: true }),
      prisma.message.count({ where: { coupleId: me.coupleId, authorId: { not: me.id },
        ...(me.readAt ? { OR: [{ createdAt: { gt: me.readAt } }, { createdAt: me.readAt, id: { gt: me.readId ?? "" } }] } : {}),
      } }),
      prisma.message.count({ where: { coupleId: me.coupleId } }),
      prisma.diary.count({ where: {
        coupleId: me.coupleId, OR: [{ privacy: { not: "private" } }, { authorId: me.id }],
      } }),
    ]);
    return {
      versions: { ...Object.fromEntries(versions.map(row => [row.module, row.version])), day: homeToday() },
      photos, albums, unread, readId: me.readId,
      partnerReadAt: partner?.readAt?.toISOString() ?? null,
      partnerReadId: partner?.readId ?? null,
      counts: { messages, diaries },
      me: {
        id: me.id,
        email: me.email,
        name: me.name,
        avatar: me.avatar,
        status: me.status,
        statusText: me.statusText,
        statusUpdatedAt: me.statusUpdatedAt,
        role: me.role,
        enabledNotifs: me.enabledNotifs,
      },
      partner,
      couple: {
        id: me.couple.id,
        inviteCode: me.couple.closed || partner ? "" : me.couple.inviteCode,
        startDate: me.couple.startDate,
        cityA: me.couple.cityA,
        cityB: me.couple.cityB,
        secret: me.couple.secret,
      },
    };
  });
}

export const dynamic = "force-dynamic";
