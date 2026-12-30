import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { aiConfigured, generateAILoveQuote } from "@/lib/ai";
import { generateLoveQuote } from "@/lib/love-quotes";
import { homeToday } from "@/lib/calendar";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const partner = await prisma.user.findFirst({
      where: { coupleId: me.coupleId, NOT: { id: me.id } }, select: { name: true },
    });
    const locale = req.nextUrl.searchParams.get("locale") === "en" ? "en" : "zh";
    const name = partner?.name || (locale === "en" ? "Love" : "亲爱的");
    const local = () => ({ source: "local", content: generateLoveQuote(name, locale) });
    if (me.aiMode === "local" || (!me.aiConfig && !aiConfigured()) ||
        (me.aiMode === "manual" && req.nextUrl.searchParams.get("manual") !== "1")) return local();
    const generate = () => generateAILoveQuote(me, me.name, name, locale);
    if (me.aiMode !== "daily") return generate();

    const key = { userId: me.id, date: homeToday(), locale };
    const where = { userId_date_locale: key };
    // 先占用当日额度，防止多标签页及 React 重复挂载同时计费。
    const cached = await prisma.dailyQuote.findUnique({ where });
    if (cached && req.nextUrl.searchParams.get("manual") === "1") return local();
    if (cached) return cached.content ? { source: "ai", content: cached.content } : local();
    await prisma.dailyQuote.deleteMany({ where: { userId: me.id, date: { lt: key.date } } });
    const claimed = await prisma.$executeRaw`INSERT OR IGNORE INTO DailyQuote (userId,date,locale)
      VALUES (${key.userId},${key.date},${key.locale})`;
    if (!claimed) return local();
    const result = await generate();
    if (result.source === "ai") await prisma.dailyQuote.updateMany({
      where: { ...key, user: { coupleId: me.coupleId, aiConfig: me.aiConfig } }, data: { content: result.content },
    });
    return result;
  });
}
