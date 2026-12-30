export const HOME_CARDS = [
  { id: "avatarPair", zh: "头像与状态", en: "Avatars & status" },
  { id: "timeCounter", zh: "相恋计时", en: "Time together" },
  { id: "statsGrid", zh: "数据统计", en: "Stats summary" },
  { id: "anniversaryCountdown", zh: "纪念日倒计时", en: "Anniversary countdown" },
  { id: "weatherWidget", zh: "双城天气", en: "Weather" },
  { id: "meetupCountdown", zh: "下次见面", en: "Next meetup" },
  { id: "loveQuote", zh: "每日情话", en: "Love quote" },
  { id: "dailyQuestion", zh: "每日情侣问答", en: "Daily Q&A" },
  { id: "onThisDay", zh: "那年今日", en: "On this day" },
  { id: "quickActions", zh: "快捷操作", en: "Quick actions" },
  { id: "yearReview", zh: "年度回顾", en: "Year review" },
  { id: "recentMemories", zh: "最近回忆", en: "Recent memories" },
] as const;

export type HomeCardId = (typeof HOME_CARDS)[number]["id"];

export const DEFAULT_HOME_ORDER: HomeCardId[] = HOME_CARDS.map(c => c.id);

const VALID_IDS = new Set<string>(DEFAULT_HOME_ORDER);

export function sanitizeHomeLayout(rawOrder: unknown, rawHidden: unknown): {
  order: HomeCardId[];
  hidden: HomeCardId[];
} {
  const seen = new Set<HomeCardId>();
  const order: HomeCardId[] = [];
  if (Array.isArray(rawOrder)) {
    for (const id of rawOrder) {
      if (typeof id === "string" && VALID_IDS.has(id) && !seen.has(id as HomeCardId)) {
        seen.add(id as HomeCardId);
        order.push(id as HomeCardId);
      }
    }
  }
  // 将新增或未出现的卡片自动追加到末尾，不破坏用户现有顺序
  for (const id of DEFAULT_HOME_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }

  const hiddenSet = new Set<HomeCardId>();
  if (Array.isArray(rawHidden)) {
    for (const id of rawHidden) {
      if (typeof id === "string" && VALID_IDS.has(id)) {
        hiddenSet.add(id as HomeCardId);
      }
    }
  }
  return { order, hidden: Array.from(hiddenSet) };
}
