import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function checkV133(t, { client, prisma, calls }) {
  const a = client(), b = client();
  const password = "v133-password";
  const regA = await a.call("auth/register", { email: "v133a@example.test", password, name: "V133A" });
  const coupleId = regA.couple.id;
  await b.call("auth/join", { email: "v133b@example.test", password, name: "V133B", inviteCode: regA.couple.inviteCode });

  await t.test("T133-2 & T133-4 分事件渠道路由、鉴权失败停止重试、连续消息合并与渠道个性设置", async () => {
    await a.call("integrations", { channel: "bark", value: "https://api.day.app/v133bark" }, "PATCH");
    await a.call("integrations", { channel: "ntfy", value: "https://ntfy.sh/v133ntfy" }, "PATCH");
    await a.call("integrations", { channel: "serverChan", value: "SCTv133key" }, "PATCH");

    // 聊天仅发 Bark，纪念日发微信 + ntfy，开启 60s 消息合并及个性参数
    await a.call("integrations", {
      notifPrefs: {
        routing: {
          message: { bark: true, ntfy: false, serverChan: false, browser: false },
          anniversary: { serverChan: true, ntfy: true, bark: false, browser: false },
        },
        quietHours: { enabled: false, start: "23:00", end: "08:00", days: [0, 1, 2, 3, 4, 5, 6], timezone: "Asia/Shanghai", digestAfterQuiet: true },
        coalesceSec: 60,
        bark: { group: "SweetHome", sound: "chime" },
        ntfy: { priority: 4 },
      },
    }, "PATCH");

    const start = calls.length;
    await b.call("messages", { text: "first coalesce" });
    await b.call("messages", { text: "second coalesce" });
    for (let i = 0; calls.length < start + 1 && i < 40; i++) await delay(20);
    await delay(80);
    const msgCalls = calls.slice(start);
    // 60 秒合并 + 仅 Bark：两条连续消息只发一次 Bark
    assert.equal(msgCalls.length, 1);
    assert.equal(msgCalls[0].host, "api.day.app");
    assert.equal(msgCalls[0].body.group, "SweetHome");
    assert.equal(msgCalls[0].body.sound, "chime");

    // HTTP 401/403 鉴权失败停止自动重试（标记 failed 且 retryAt=null）
    await a.call("integrations", { channel: "serverChan", value: "SCTreject" }, "PATCH");
    await a.call("integrations", {
      notifPrefs: {
        routing: { message: { serverChan: true, bark: false, ntfy: false, browser: false } },
        quietHours: { enabled: false, start: "23:00", end: "08:00", days: [0, 1, 2, 3, 4, 5, 6], timezone: "Asia/Shanghai", digestAfterQuiet: true },
        coalesceSec: 0,
        bark: { group: "SweetHome", sound: "" },
        ntfy: { priority: 4 },
      },
    }, "PATCH");
    await b.call("messages", { text: "trigger auth fail" });
    await delay(80);
    const latest = (await a.call("deliveries")).find(d => d.channel === "serverChan");
    assert.equal(latest.state, "failed");
    assert.equal(latest.errorCode, "auth_failed");
    assert.equal(latest.retryAt, null);
  });

  await t.test("T133-3 全天候免打扰暂缓，已读后不补发", async () => {
    await a.call("integrations", { channel: "bark", value: "https://api.day.app/v133ok" }, "PATCH");
    // 计算当前上海时间前后构建必命中的免打扰区间
    const nowStr = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    const [h, m] = nowStr.split(":").map(Number);
    const endH = (h + 2) % 24;
    const startH = (h + 23) % 24;
    const fmt = (hh, mm) => `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    await a.call("integrations", {
      notifPrefs: {
        routing: { message: { bark: true, ntfy: false, serverChan: false, browser: false } },
        quietHours: {
          enabled: true,
          start: fmt(startH, m),
          end: fmt(endH, m),
          days: [0, 1, 2, 3, 4, 5, 6],
          timezone: "Asia/Shanghai",
          digestAfterQuiet: true,
        },
        coalesceSec: 0,
        bark: { group: "We2", sound: "" },
        ntfy: { priority: 3 },
      },
    }, "PATCH");

    const before = calls.length;
    const m1 = await b.call("messages", { text: "quiet msg" });
    await delay(80);
    assert.equal(calls.length, before);
    const deferred = (await a.call("deliveries")).find(d => d.state === "deferred");
    assert.ok(deferred, "message delivery should be deferred during quiet hours");
    assert.equal(deferred.errorCode, "quiet_deferred");

    // 模拟已读并解除免打扰后唤醒投递：应取消不补发
    await a.call("messages/read", { id: m1.id });
    await a.call("integrations", {
      notifPrefs: {
        routing: { message: { bark: true, ntfy: false, serverChan: false, browser: false } },
        quietHours: { enabled: false, start: "23:00", end: "08:00", days: [0, 1, 2, 3, 4, 5, 6], timezone: "Asia/Shanghai", digestAfterQuiet: true },
        coalesceSec: 0,
        bark: { group: "We2", sound: "" },
        ntfy: { priority: 3 },
      },
    }, "PATCH");
    await prisma.delivery.update({ where: { id: deferred.id }, data: { retryAt: new Date(1) } });
    await a.call("deliveries", {});
    await delay(80);
    assert.equal(calls.length, before);
    const resolved = (await a.call("deliveries")).find(d => d.id === deferred.id);
    assert.equal(resolved.state, "cancelled");
    assert.equal(resolved.errorCode, "already_read");
  });

  await t.test("T133-5 & T133-6 AI 模型列表、用量统计、日上限、功能授权与备用故障切换", async () => {
    await a.call("integrations", {
      channel: "ai",
      value: "https://model.example.test/v1",
      model: "gpt-4o-mini",
      apiKey: "sk-v133-main",
    }, "PATCH");
    await a.call("integrations", {
      channel: "aiBackup",
      value: "https://other.example.test/v1",
      model: "backup-model",
      apiKey: "sk-v133-backup",
    }, "PATCH");

    // 按需获取模型列表：成功 & 失败降级
    const modelsOk = await a.call("ai/models", { slot: "primary" });
    assert.equal(modelsOk.ok, true);
    assert.ok(modelsOk.models.includes("gpt-4o-mini"));
    const modelsFail = await a.call("ai/models", { slot: "primary", value: "https://model.example.test/v1", apiKey: "sk-nomodels" });
    assert.equal(modelsFail.ok, false);

    // 辅助功能未确认或未授权时不能外发
    await a.call("ai/assist", { feature: "diaryPolish", input: "hello", confirmed: false }, "POST", 400);
    const disabledRes = await a.call("ai/assist", { feature: "diaryPolish", input: "keep me", confirmed: true });
    assert.equal(disabledRes.source, "original");
    assert.equal(disabledRes.content, "keep me");
    assert.equal(disabledRes.reason, "feature_disabled");

    // 开启 diaryPolish 并设置日上限 = 1
    await a.call("integrations", {
      aiPrefs: {
        dailyLimit: 1,
        backupAuthorized: false,
        features: {
          loveQuote: true,
          apology: true,
          diaryPolish: true,
          loveLetter: false,
          anniversaryCopy: false,
          datePlan: false,
          giftIdea: false,
          comfort: false,
        },
      },
    }, "PATCH");

    const okAssist = await a.call("ai/assist", { feature: "diaryPolish", input: "draft text", confirmed: true });
    assert.equal(okAssist.source, "ai");
    assert.equal(okAssist.provider, "primary");

    // 超出每日上限后降级保留原文
    const overAssist = await a.call("ai/assist", { feature: "diaryPolish", input: "second text", confirmed: true });
    assert.equal(overAssist.source, "original");
    assert.equal(overAssist.reason, "quota_exceeded");

    // 用量统计精准反映次数与 Token
    const usage = await a.call("ai/usage");
    assert.equal(usage.dailyUsed, 1);
    assert.equal(usage.dailyLimit, 1);
    assert.ok(usage.monthlyTokens >= 15);

    // 主服务失败且备用未授权 → 绝不请求备用地址
    await a.call("integrations", { channel: "ai", model: "bad" }, "PATCH");
    await a.call("integrations", {
      aiPrefs: {
        dailyLimit: 10,
        backupAuthorized: false,
        features: {
          loveQuote: true,
          apology: true,
          diaryPolish: true,
          loveLetter: false,
          anniversaryCopy: false,
          datePlan: false,
          giftIdea: false,
          comfort: false,
        },
      },
    }, "PATCH");
    const backupBefore = calls.filter(c => c.host === "other.example.test").length;
    const unauthFallback = await a.call("ai/assist", { feature: "diaryPolish", input: "private diary", confirmed: true });
    assert.equal(unauthFallback.source, "original");
    assert.equal(calls.filter(c => c.host === "other.example.test").length, backupBefore);

    // 显式授权备用服务后故障切换成功
    await a.call("integrations", {
      aiPrefs: {
        dailyLimit: 10,
        backupAuthorized: true,
        features: {
          loveQuote: true,
          apology: true,
          diaryPolish: true,
          loveLetter: false,
          anniversaryCopy: false,
          datePlan: false,
          giftIdea: false,
          comfort: false,
        },
      },
    }, "PATCH");
    const switched = await a.call("ai/assist", { feature: "diaryPolish", input: "authorized diary", confirmed: true });
    assert.equal(switched.source, "ai");
    assert.equal(switched.provider, "backup");
    assert.equal(switched.content, "备用模型回复");

    // 诊断测试返回分阶段字段且不泄露密钥
    const diag = await a.call("ai/test", { channel: "ai", model: "bad" });
    assert.equal(diag.ok, false);
    assert.equal(diag.code, "AUTH_FAILED");
    assert.equal(diag.stage, "auth");
    assert.ok(diag.suggestion);
    assert.doesNotMatch(JSON.stringify(diag), /sk-v133-main|sk-v133-backup/);
    assert.ok(coupleId);
  });
}
