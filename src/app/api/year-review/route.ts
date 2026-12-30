import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser, ApiError } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const { id, coupleId } = await requireUser();
    const start = new Date(req.nextUrl.searchParams.get("start") ?? "");
    if (!Number.isFinite(start.getTime())) throw new ApiError(400, "无效的起始日期");
    const createdAt = { gte: start, lte: new Date() };
    const [messages, diaries, photos] = await prisma.$transaction([
      prisma.message.count({ where: { coupleId, createdAt } }),
      prisma.diary.count({ where: {
        coupleId, createdAt, OR: [{ privacy: { not: "private" } }, { authorId: id }],
      } }),
      prisma.photo.count({ where: { coupleId, createdAt } }),
    ]);
    return req.nextUrl.searchParams.has("photos") ? { messages, diaries, photos } : { messages, diaries };
  });
}
