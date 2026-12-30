import type { DailyAnswer, DailyQuestion } from "@prisma/client";
import { ApiError } from "./auth";
import { addDaysToDateOnly, homeToday } from "./calendar";
import { prisma } from "./db";
import { publish } from "./event-bus";
import { sendNotificationToPartner } from "./notify";
import { QUESTION_BANK } from "./question-bank";

export type QuestionView = {
  id: string;
  date: string;
  category: string;
  questionZh: string;
  questionEn: string;
  skipped: boolean;
  revealed: boolean;
  revealedAt: string | null;
  revealedOn: string | null;
  myAnswer: { id: string; content: string; updatedAt: string } | null;
  partnerAnswered: boolean;
  partnerAnswer: { id: string; content: string; updatedAt: string } | null;
  bookmarked: boolean;
  state: "unanswered" | "waiting" | "revealed" | "skipped";
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export async function getOrCreateTodayQuestion(coupleId: string, date = homeToday()): Promise<DailyQuestion> {
  const existing = await prisma.dailyQuestion.findUnique({
    where: { coupleId_date: { coupleId, date } },
  });
  if (existing) return existing;

  // 优先抽取未使用的自定义问题
  const custom = await prisma.customQuestion.findFirst({
    where: { coupleId, usedOn: null },
    orderBy: { createdAt: "asc" },
  });

  let promptData: { promptKey: string; category: string; questionZh: string; questionEn: string };
  if (custom) {
    promptData = {
      promptKey: `custom:${custom.id}`,
      category: "custom",
      questionZh: custom.questionZh,
      questionEn: custom.questionEn,
    };
  } else {
    const recent = await prisma.dailyQuestion.findMany({
      where: { coupleId },
      orderBy: { date: "desc" },
      take: 30,
      select: { promptKey: true },
    });
    const usedKeys = new Set(recent.map(r => r.promptKey));
    const candidates = QUESTION_BANK.filter(p => !usedKeys.has(p.key));
    const pool = candidates.length ? candidates : QUESTION_BANK;
    const picked = pool[hashSeed(`${coupleId}:${date}`) % pool.length];
    promptData = {
      promptKey: picked.key,
      category: picked.category,
      questionZh: picked.zh,
      questionEn: picked.en,
    };
  }

  try {
    return await prisma.$transaction(async tx => {
      const created = await tx.dailyQuestion.create({
        data: { coupleId, date, ...promptData },
      });
      if (custom) {
        await tx.customQuestion.update({
          where: { id: custom.id },
          data: { usedOn: date },
        });
      }
      return created;
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "P2002") {
      return prisma.dailyQuestion.findUniqueOrThrow({
        where: { coupleId_date: { coupleId, date } },
      });
    }
    throw err;
  }
}

export function formatQuestionForViewer(
  q: DailyQuestion & { answers: DailyAnswer[] },
  viewerId: string,
  bookmarkedIds: Set<string>
): QuestionView {
  const mine = q.answers.find(a => a.userId === viewerId) ?? null;
  const partner = q.answers.find(a => a.userId !== viewerId) ?? null;
  const revealed = q.revealedAt !== null;

  let state: QuestionView["state"] = "unanswered";
  if (q.skipped && !revealed && !mine) state = "skipped";
  else if (revealed) state = "revealed";
  else if (mine) state = "waiting";

  return {
    id: q.id,
    date: q.date,
    category: q.category,
    questionZh: q.questionZh,
    questionEn: q.questionEn,
    skipped: q.skipped,
    revealed,
    revealedAt: q.revealedAt?.toISOString() ?? null,
    revealedOn: q.revealedOn,
    myAnswer: mine ? { id: mine.id, content: mine.content, updatedAt: mine.updatedAt.toISOString() } : null,
    partnerAnswered: Boolean(partner),
    // 严格隔离：未揭晓时绝不向前端返回对方答案正文
    partnerAnswer:
      revealed && partner
        ? { id: partner.id, content: partner.content, updatedAt: partner.updatedAt.toISOString() }
        : null,
    bookmarked: bookmarkedIds.has(q.id),
    state,
  };
}

// 计算双方揭晓的连续天数；今天未完成不提前打断截至昨天的连续记录。
export function computeSharedStreak(revealedDates: string[], today = homeToday()): number {
  const set = new Set(revealedDates.filter(Boolean));
  let cursor = set.has(today) ? today : addDaysToDateOnly(today, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak++;
    cursor = addDaysToDateOnly(cursor, -1);
  }
  return streak;
}

export async function getQuestionsPayload(me: { id: string; coupleId: string }) {
  const today = homeToday();
  const [memberCount, todayRow, historyRows, bookmarks, customQuestions] = await Promise.all([
    prisma.user.count({ where: { coupleId: me.coupleId } }),
    getOrCreateTodayQuestion(me.coupleId, today),
    prisma.dailyQuestion.findMany({
      where: { coupleId: me.coupleId },
      include: { answers: true },
      orderBy: { date: "desc" },
      take: 60,
    }),
    prisma.questionBookmark.findMany({
      where: { userId: me.id, coupleId: me.coupleId },
      select: { questionId: true },
    }),
    prisma.customQuestion.findMany({
      where: { coupleId: me.coupleId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  const bookmarkedIds = new Set(bookmarks.map(b => b.questionId));
  const todayWithAnswers =
    historyRows.find(r => r.id === todayRow.id) ??
    (await prisma.dailyQuestion.findUniqueOrThrow({
      where: { id: todayRow.id },
      include: { answers: true },
    }));

  const revealedDates = historyRows.filter(r => r.revealedAt && r.revealedOn).map(r => r.revealedOn!);
  const streak = computeSharedStreak(revealedDates, today);

  return {
    solo: memberCount < 2,
    today,
    streak,
    current: formatQuestionForViewer(todayWithAnswers, me.id, bookmarkedIds),
    history: historyRows
      .filter(r => r.id !== todayRow.id)
      .map(r => formatQuestionForViewer(r, me.id, bookmarkedIds)),
    customQuestions,
  };
}

export async function submitDailyAnswer(
  me: { id: string; coupleId: string; name: string },
  questionId: string,
  rawContent: unknown
) {
  if (typeof rawContent !== "string" || !rawContent.trim()) {
    throw new ApiError(400, "请输入你的回答");
  }
  const content = rawContent.trim();
  if (content.length > 2000) throw new ApiError(400, "回答不能超过 2000 字");

  const outcome = await prisma.$transaction(async tx => {
    const q = await tx.dailyQuestion.findFirst({
      where: { id: questionId, coupleId: me.coupleId },
    });
    if (!q) throw new ApiError(404, "问题不存在");
    if (q.revealedAt) throw new ApiError(409, "双方答案已揭晓，不能再修改", "ALREADY_REVEALED");

    await tx.dailyAnswer.upsert({
      where: { questionId_userId: { questionId: q.id, userId: me.id } },
      create: { questionId: q.id, coupleId: me.coupleId, userId: me.id, content },
      update: { content },
    });

    const answerCount = await tx.dailyAnswer.count({
      where: { questionId: q.id, coupleId: me.coupleId },
    });
    let justRevealed = false;
    if (answerCount >= 2) {
      const now = new Date();
      const updated = await tx.dailyQuestion.updateMany({
        where: { id: q.id, coupleId: me.coupleId, revealedAt: null },
        data: { revealedAt: now, revealedOn: homeToday(now), skipped: false },
      });
      justRevealed = updated.count === 1;
    }

    const full = await tx.dailyQuestion.findUniqueOrThrow({
      where: { id: q.id },
      include: { answers: true },
    });
    return { full, justRevealed };
  });

  publish(me.coupleId, { type: "sync", actorId: me.id });
  if (outcome.justRevealed) {
    sendNotificationToPartner(
      me,
      "question",
      {
        title: "每日问答已揭晓 💌",
        body: "你们俩都回答完啦，快去看看彼此的答案吧",
        url: "/#daily-question",
        tag: "question-" + questionId,
      },
      { eventId: "question-reveal:" + questionId }
    ).catch(() => {});
  }

  const bookmark = await prisma.questionBookmark.findUnique({
    where: { userId_questionId: { userId: me.id, questionId } },
  });
  return {
    justRevealed: outcome.justRevealed,
    question: formatQuestionForViewer(outcome.full, me.id, new Set(bookmark ? [questionId] : [])),
  };
}

export async function deleteDailyAnswer(me: { id: string; coupleId: string }, questionId: string) {
  const q = await prisma.dailyQuestion.findFirst({ where: { id: questionId, coupleId: me.coupleId } });
  if (!q) throw new ApiError(404, "问题不存在");
  await prisma.dailyAnswer.deleteMany({
    where: { questionId, coupleId: me.coupleId, userId: me.id },
  });
  publish(me.coupleId, { type: "sync", actorId: me.id });
  return { ok: true };
}
