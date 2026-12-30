// 浏览器、Server酱、Bark 和 ntfy 共用分事件渠道路由、免打扰、消息合并与投递队列。
import { ApiError } from "./auth";
import { postExternal } from "./outbound";
import {
  fields,
  parseNotifPrefs,
  savedPush,
  type PushConfig,
  type PushUser,
} from "./integration-config";
import {
  legacyNotifyEvents,
  pushChannels,
  type DeliveryChannel,
  type NotifPrefs,
  type NotifyEventType,
  type PushChannel,
  type QuietHoursConfig,
} from "./integration-types";
import { prisma } from "./db";
import { publish } from "./event-bus";

export type NotifyType = NotifyEventType;

export type NotifyPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

type EnabledMap = Partial<Record<NotifyEventType, boolean>>;

const ALLOWED_TARGET_PREFIXES = [
  "/chat",
  "/diary",
  "/album",
  "/wishlist",
  "/anniversary",
  "/calendar",
  "/complaint",
  "/map",
  "/mood",
  "/settings",
];

const NON_RETRYABLE_CODES = new Set([
  "AUTH_FAILED",
  "NOT_FOUND",
  "INVALID_URL",
  "PRIVATE_ADDRESS",
  "REDIRECT_BLOCKED",
]);

function parseEnabled(json: string | null): EnabledMap {
  try {
    return json ? (JSON.parse(json) ?? {}) : {};
  } catch {
    return {};
  }
}

export function safeTargetUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\r\n\\]/.test(trimmed)) return undefined;
  const pathOnly = trimmed.split("?")[0];
  if (!ALLOWED_TARGET_PREFIXES.some(p => pathOnly === p || pathOnly.startsWith(p + "/"))) return undefined;
  return trimmed.slice(0, 200);
}

const notices: Record<NotifyType, string> = {
  message: "收到一条悄悄话",
  complaint: "吐槽墙有新内容",
  hammer: "收到一次互动",
  apology: "收到一条道歉",
  photo: "相册有新照片",
  diary: "收到一篇新日记",
  anniversary: "有新的纪念日提醒",
  wish: "心愿清单有新变化",
  capsule: "有新的时间胶囊提醒",
  bottle: "收到一个新漂流瓶",
  question: "每日问答已揭晓",
  calendar: "有新的共同日程提醒",
  lowMood: "对方今天心情有些低落，去看看 TA 吧",
  comment: "收到一条新评论",
  reply: "收到一条新回复",
  like: "对方给照片点了赞",
  relationship: "关系状态有新通知",
};

const isLegacyEvent = (type: NotifyType) =>
  (legacyNotifyEvents as readonly string[]).includes(type);

export function isChannelEnabledForEvent(
  user: Pick<PushUser, "enabledNotifs" | "notifPrefs">,
  type: NotifyType,
  channel: DeliveryChannel
): boolean {
  const prefs = parseNotifPrefs(user);
  const specific = prefs.routing[type]?.[channel];
  if (typeof specific === "boolean") return specific;
  // 若该事件配置了部分渠道规则而未指定此渠道，则未勾选视为关闭
  const eventRouting = prefs.routing[type];
  if (eventRouting && Object.keys(eventRouting).length > 0) return false;
  // 兼容旧 enabledNotifs：仅原有 7 类事件默认开启，新事件默认关闭
  if (!isLegacyEvent(type)) return false;
  return parseEnabled(user.enabledNotifs)[type] !== false;
}

function getLocalClock(now: Date, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const wk = parts.find(p => p.type === "weekday")?.value ?? "Mon";
  let hour = Number(parts.find(p => p.type === "hour")?.value ?? 0);
  if (hour === 24) hour = 0;
  const minute = Number(parts.find(p => p.type === "minute")?.value ?? 0);
  return { day: dayMap[wk] ?? 0, minutes: hour * 60 + minute };
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// 开始时间含、结束时间不含，支持跨午夜（如 23:00–08:00）。
export function isInQuietHours(qh: QuietHoursConfig, now = new Date()): boolean {
  if (!qh.enabled) return false;
  const start = parseMinutes(qh.start);
  const end = parseMinutes(qh.end);
  if (start === end) return false;
  let clock: { day: number; minutes: number };
  try {
    clock = getLocalClock(now, qh.timezone);
  } catch {
    return false;
  }
  const days = qh.days?.length ? qh.days : [0, 1, 2, 3, 4, 5, 6];
  if (start < end) {
    return days.includes(clock.day) && clock.minutes >= start && clock.minutes < end;
  }
  // 跨午夜：当天 >= start，或前一天属于启用星期且当天 < end
  const prevDay = (clock.day + 6) % 7;
  return (days.includes(clock.day) && clock.minutes >= start) || (days.includes(prevDay) && clock.minutes < end);
}

export function nextQuietEnd(qh: QuietHoursConfig, now = new Date()): Date {
  const endMin = parseMinutes(qh.end);
  let clock: { day: number; minutes: number };
  try {
    clock = getLocalClock(now, qh.timezone);
  } catch {
    return new Date(now.getTime() + 3600_000);
  }
  let deltaMin = endMin - clock.minutes;
  if (deltaMin <= 0) deltaMin += 1440;
  return new Date(now.getTime() + deltaMin * 60_000);
}

export async function sendPush(
  channel: PushChannel,
  config: PushConfig,
  payload: NotifyPayload,
  prefs?: NotifPrefs
) {
  const title = [...payload.title].slice(0, 32).join("");
  const body = [...payload.body].slice(0, 500).join("") || "打开小屋查看";
  if (channel === "serverChan") {
    const response = await postExternal(
      config.url,
      new URLSearchParams({ title, desp: body }).toString(),
      { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }
    );
    const detail = response.data as { errno?: number | string } | undefined;
    if (response.code !== 0 || (detail?.errno != null && Number(detail.errno) !== 0)) {
      const code = Number(detail?.errno || response.code);
      throw new ApiError(
        502,
        "Server酱未接受推送，请检查 SendKey、微信通道与额度" +
          (Number.isSafeInteger(code) ? "（错误码 " + code + "）" : ""),
        code === 40001 ? "AUTH_FAILED" : "SERVER_ERROR"
      );
    }
    return;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (channel === "bark") {
    const barkBody: Record<string, unknown> = {
      device_key: config.token,
      title,
      body,
      group: prefs?.bark.group || "我们的小屋",
    };
    if (prefs?.bark.sound) barkBody.sound = prefs.bark.sound;
    const result = await postExternal(config.url, JSON.stringify(barkBody), headers);
    if (result.code !== 200) {
      throw new ApiError(502, "Bark 未接受推送，请检查设备 Key 和服务器地址", "SERVER_ERROR");
    }
    return;
  }

  if (config.token) headers.Authorization = "Bearer " + config.token;
  const ntfyBody: Record<string, unknown> = {
    topic: config.topic,
    title,
    message: body,
  };
  if (prefs?.ntfy.priority && prefs.ntfy.priority !== 3) {
    ntfyBody.priority = prefs.ntfy.priority;
  }
  const result = await postExternal(config.url, JSON.stringify(ntfyBody), headers);
  if (result.topic !== config.topic || result.event !== "message" || !result.id) {
    throw new ApiError(502, "ntfy 未确认发布，请检查主题及令牌权限", "AUTH_FAILED");
  }
}

export const pushSelect = {
  id: true,
  coupleId: true,
  enabledNotifs: true,
  notifPrefs: true,
  serverChanKey: true,
  barkConfig: true,
  ntfyConfig: true,
  pushPreview: true,
} as const;

export async function sendNotificationToPartner(
  actor: { id: string; coupleId: string },
  type: NotifyType,
  payload: NotifyPayload,
  opts?: { eventId?: string }
) {
  const partner = await prisma.user.findFirst({
    where: { coupleId: actor.coupleId, NOT: { id: actor.id } },
    select: pushSelect,
  });
  if (!partner) return;
  const safeUrl = safeTargetUrl(payload.url);
  const jobs = await enqueue(prisma, partner, type, { eventId: opts?.eventId, targetUrl: safeUrl });
  await notifyUser(partner, type, { ...payload, url: safeUrl }, jobs, actor.id);
}

// 纪念日标记与发送任务在同一个事务内落库，网络调用只在提交后进行。
export async function enqueue(
  tx: Pick<typeof prisma, "delivery">,
  partner: PushUser,
  type: NotifyType,
  opts?: { eventId?: string; targetUrl?: string; now?: Date }
) {
  const prefs = parseNotifPrefs(partner);
  const now = opts?.now ?? new Date();
  const quiet = type !== "relationship" && isInQuietHours(prefs.quietHours, now);
  const deferredUntil = quiet ? nextQuietEnd(prefs.quietHours, now) : null;
  const targetUrl = safeTargetUrl(opts?.targetUrl);
  const results: { id: string }[] = [];

  for (const channel of pushChannels) {
    if (!partner[fields[channel]]) continue;
    if (!isChannelEnabledForEvent(partner, type, channel)) continue;

    // 连续聊天消息合并（仅在收件人显式开启 coalesceSec > 0 且非免打扰时生效）
    if (type === "message" && prefs.coalesceSec > 0 && !quiet) {
      const since = new Date(now.getTime() - prefs.coalesceSec * 1000);
      const recent = await tx.delivery.findFirst({
        where: {
          userId: partner.id,
          coupleId: partner.coupleId,
          channel,
          type: "message",
          createdAt: { gte: since },
          state: { in: ["pending", "sending", "accepted"] },
        },
        select: { id: true },
      });
      if (recent) continue;
    }

    try {
      const row = await tx.delivery.create({
        data: {
          userId: partner.id,
          coupleId: partner.coupleId,
          channel,
          type,
          state: quiet ? "deferred" : "pending",
          eventId: opts?.eventId ?? null,
          targetUrl: targetUrl ?? null,
          errorCode: quiet ? "quiet_deferred" : null,
          deferredUntil,
          retryAt: deferredUntil ?? now,
        },
        select: { id: true },
      });
      results.push(row);
    } catch (err) {
      if ((err as { code?: string })?.code !== "P2002") throw err;
    }
  }
  return results;
}

export async function notifyUser(
  partner: PushUser,
  type: NotifyType,
  payload: NotifyPayload,
  jobs: { id: string }[],
  actorId?: string
) {
  const prefs = parseNotifPrefs(partner);
  const quiet = type !== "relationship" && isInQuietHours(prefs.quietHours, new Date());

  // 1. 浏览器 SSE 通知遵循分事件 browser 渠道开关及免打扰
  if (!quiet && isChannelEnabledForEvent(partner, type, "browser")) {
    publish(partner.coupleId, {
      type: "sync",
      actorId,
      payload: {
        notifyTo: partner.id,
        notify: {
          type,
          title: payload.title,
          body: payload.body,
          url: safeTargetUrl(payload.url),
          tag: payload.tag,
        },
      },
    });
  }

  // 免打扰时任务处于 deferred 状态，暂不立即外发
  if (!quiet) {
    await Promise.all(jobs.map(job => deliver(job.id, payload)));
  }
}

// 同一任务一次只允许一个发送者，进程异常退出后两分钟可重新领取。
export async function deliver(id: string, initial?: NotifyPayload) {
  const now = new Date();
  const claimed = await prisma.delivery.updateMany({
    where: {
      id,
      retryAt: { lte: now },
      state: { in: ["pending", "sending", "retry", "deferred"] },
      attempts: { lt: 4 },
    },
    data: { state: "sending", attempts: { increment: 1 }, retryAt: new Date(Date.now() + 120000) },
  });
  if (!claimed.count) return;
  const job = await prisma.delivery.findUnique({
    where: { id },
    include: { user: { select: { ...pushSelect, readAt: true, readId: true } } },
  });
  if (!job) return;
  const { user } = job;
  const channel = job.channel as PushChannel;
  const type = job.type as NotifyType;
  const where = { id, attempts: job.attempts, state: "sending" };

  // 发送前复核：关系、绑定状态、事件渠道开关
  if (
    job.coupleId !== user.coupleId ||
    !user[fields[channel]] ||
    !isChannelEnabledForEvent(user, type, channel)
  ) {
    await prisma.delivery.updateMany({
      where,
      data: { state: "cancelled", retryAt: null, errorCode: "cancelled_policy" },
    });
    return;
  }

  // 共同日程提醒在发送前复核事件状态、日期与版本，防止改期/取消/归档后误发旧任务。
  if (type === "calendar" && job.eventId?.startsWith("cal:")) {
    const match = /^cal:([^:]+):(\d{4}-\d{2}-\d{2}):v(\d+):d\d+$/.exec(job.eventId);
    if (!match) {
      await prisma.delivery.updateMany({
        where,
        data: { state: "cancelled", retryAt: null, errorCode: "event_version_stale" },
      });
      return;
    }
    const [, eventId, expectedDate, expectedVerStr] = match;
    const expectedVersion = Number(expectedVerStr);
    const ev = await prisma.calendarEvent.findUnique({
      where: { id: eventId },
      include: { couple: { select: { archivedAt: true } } },
    });
    if (
      !ev ||
      ev.coupleId !== job.coupleId ||
      ev.couple.archivedAt !== null ||
      ev.status !== "active" ||
      ev.eventDate !== expectedDate ||
      ev.version !== expectedVersion
    ) {
      await prisma.delivery.updateMany({
        where,
        data: { state: "cancelled", retryAt: null, errorCode: "event_version_stale" },
      });
      return;
    }
  }

  const prefs = parseNotifPrefs(user);
  // 发送前再次复核免打扰（仅非 relationship 且非手动补发）
  if (type !== "relationship" && isInQuietHours(prefs.quietHours, now)) {
    const end = nextQuietEnd(prefs.quietHours, now);
    await prisma.delivery.updateMany({
      where,
      data: {
        state: "deferred",
        retryAt: end,
        deferredUntil: end,
        attempts: { decrement: 1 },
        errorCode: "quiet_deferred",
      },
    });
    return;
  }

  // 若是由免打扰结束唤醒的历史消息，核查未读状态并合并发送一条摘要
  let notification: NotifyPayload;
  if (job.deferredUntil && type === "message") {
    if (!prefs.quietHours.digestAfterQuiet) {
      await prisma.delivery.updateMany({
        where,
        data: { state: "cancelled", retryAt: null, errorCode: "quiet_suppressed" },
      });
      return;
    }
    const unreadCount = await prisma.message.count({
      where: {
        coupleId: user.coupleId,
        authorId: { not: user.id },
        ...(user.readAt
          ? {
              OR: [
                { createdAt: { gt: user.readAt } },
                { createdAt: user.readAt, id: { gt: user.readId ?? "" } },
              ],
            }
          : {}),
      },
    });
    // 取消同渠道其他旧 deferred 消息
    await prisma.delivery.updateMany({
      where: {
        userId: user.id,
        coupleId: user.coupleId,
        channel,
        type: "message",
        state: "deferred",
        NOT: { id },
      },
      data: { state: "cancelled", retryAt: null, errorCode: "quiet_digested" },
    });
    if (unreadCount === 0) {
      await prisma.delivery.updateMany({
        where,
        data: { state: "cancelled", retryAt: null, errorCode: "already_read" },
      });
      return;
    }
    notification = {
      title: "我们的小屋",
      body: `安静时段内收到 ${unreadCount} 条未读悄悄话`,
      url: "/chat",
    };
  } else {
    notification =
      initial && user.pushPreview
        ? initial
        : {
            title: "我们的小屋",
            body: type === "anniversary" && initial ? initial.title : notices[type],
            url: job.targetUrl ?? undefined,
          };
  }

  try {
    await sendPush(channel, savedPush(user, channel), notification, prefs);
    await prisma.delivery.updateMany({
      where,
      data: { state: "accepted", retryAt: null, errorCode: null },
    });
  } catch (err) {
    const code = err instanceof ApiError ? err.code : "CONNECT_FAILED";
    if (code === "TIMEOUT_UNCERTAIN") {
      // 超时可能已投递，标记 uncertain 且停止自动重试，避免重复打扰
      await prisma.delivery.updateMany({
        where,
        data: { state: "uncertain", retryAt: null, errorCode: "timeout_uncertain" },
      });
      return;
    }
    if (code && NON_RETRYABLE_CODES.has(code)) {
      await prisma.delivery.updateMany({
        where,
        data: { state: "failed", retryAt: null, errorCode: code.toLowerCase() },
      });
      return;
    }
    const wait = [60000, 300000, 1800000][job.attempts - 1];
    await prisma.delivery.updateMany({
      where,
      data: {
        state: wait ? "retry" : "failed",
        retryAt: wait ? new Date(Date.now() + wait) : null,
        errorCode: (code || "delivery_failed").toLowerCase(),
      },
    });
  }
}

export async function retryDue(coupleId?: string) {
  const due = { coupleId, retryAt: { lte: new Date() } };
  await prisma.delivery.updateMany({
    where: { ...due, state: "sending", attempts: { gte: 4 } },
    data: { state: "failed", retryAt: null, errorCode: "max_attempts" },
  });
  const rows = await prisma.delivery.findMany({
    where: { ...due, state: { in: ["pending", "retry", "sending", "deferred"] } },
    orderBy: { retryAt: "asc" },
    take: 12,
    select: { id: true },
  });
  await Promise.all(rows.map(row => deliver(row.id)));
  await prisma.delivery.deleteMany({
    where: { coupleId, createdAt: { lt: new Date(Date.now() - 30 * 86400000) } },
  });
}
