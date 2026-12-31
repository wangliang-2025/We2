import { apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { messageAudio, messageImage } from "@/lib/media";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { searchParams } = new URL(req.url);
    const raw = (searchParams.get("q") || "").trim();
    if (!raw || raw.length > 200) {
      return { messages: [], questions: [], events: [] };
    }
    const q = raw.toLowerCase();

    // 使用数据库 contains 覆盖全量历史消息与日程（不再截断于最近 400 条）；SQLite LIKE 对 ASCII 不区分大小写
    const [matchedMessages, recentQuestions, matchedEvents] = await Promise.all([
      prisma.message.findMany({
        where: { coupleId: me.coupleId, text: { contains: raw } },
        orderBy: [{ createdAt: "desc" }],
        take: 40,
        select: { id: true, text: true, type: true, createdAt: true },
      }),
      prisma.dailyQuestion.findMany({
        where: { coupleId: me.coupleId },
        include: { answers: true },
        orderBy: [{ date: "desc" }],
        take: 400,
      }),
      prisma.calendarEvent.findMany({
        where: {
          coupleId: me.coupleId,
          OR: [
            { title: { contains: raw } },
            { location: { contains: raw } },
            { notes: { contains: raw } },
            { eventDate: { contains: raw } },
          ],
        },
        orderBy: [{ eventDate: "desc" }],
        take: 25,
        select: {
          id: true,
          title: true,
          eventDate: true,
          kind: true,
          location: true,
          notes: true,
          status: true,
        },
      }),
    ]);

    const messages = matchedMessages
      .filter((m) => {
        if (messageImage(m.text) || messageAudio(m.text)) return false;
        return m.text.toLowerCase().includes(q);
      })
      .slice(0, 15)
      .map((m) => ({
        id: m.id,
        preview: m.text.slice(0, 120),
        createdAt: m.createdAt.toISOString(),
      }));

    const questions: Array<{
      id: string;
      date: string;
      questionZh: string;
      questionEn: string;
      preview?: string;
    }> = [];
    for (const row of recentQuestions) {
      const visibleAnswers = row.answers.filter(
        (a) => a.userId === me.id || row.revealedAt != null
      );
      const titleHit =
        row.questionZh.toLowerCase().includes(q) ||
        row.questionEn.toLowerCase().includes(q);
      const answerHit = visibleAnswers.find((a) => a.content.toLowerCase().includes(q));
      if (titleHit || answerHit) {
        questions.push({
          id: row.id,
          date: row.date,
          questionZh: row.questionZh,
          questionEn: row.questionEn,
          preview: answerHit ? answerHit.content.slice(0, 100) : undefined,
        });
        if (questions.length >= 10) break;
      }
    }

    const events = matchedEvents.slice(0, 12).map((ev) => ({
      id: ev.id,
      title: ev.title,
      eventDate: ev.eventDate,
      kind: ev.kind,
      location: ev.location,
      status: ev.status,
    }));

    return { messages, questions, events };
  });
}
