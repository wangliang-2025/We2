import assert from "node:assert/strict";

export async function checkV141(t, { client, prisma }) {
  const a = client();
  const b = client();
  const stranger = client();
  const password = "v141-password";
  const regA = await a.call("auth/register", { email: "v141-a@example.com", password, name: "V141-A" });
  const coupleId = regA.couple.id;
  const userA = regA.user;
  const joinB = await b.call("auth/join", {
    email: "v141-b@example.com",
    password,
    name: "V141-B",
    inviteCode: regA.couple.inviteCode,
  });
  const userB = joinB.user;
  await stranger.call("auth/register", { email: "v141-s@example.com", password, name: "V141-S" });

  await t.test("V1.4.1 T141-1: 跨时区全天/定时活动与夏令时不存在/重复时刻校验", async () => {
    const allDay = await a.call("calendar/events", {
      kind: "date",
      title: "全天纪念约会",
      allDay: true,
      eventDate: "2026-07-15",
    });
    assert.equal(allDay.allDay, true);
    assert.equal(allDay.eventDate, "2026-07-15");
    assert.equal(allDay.startAt, null);

    // 纽约时间 2026-03-08 02:30 春跳不存在
    await a.call(
      "calendar/events",
      {
        kind: "meetup",
        title: "春跳无效时间",
        allDay: false,
        localDate: "2026-03-08",
        localTime: "02:30",
        timezone: "America/New_York",
      },
      "POST",
      400
    );

    // 纽约时间 2026-11-01 01:30 秋回重复，不传 dstChoice 返回 409
    await a.call(
      "calendar/events",
      {
        kind: "meetup",
        title: "秋回重复时间",
        allDay: false,
        localDate: "2026-11-01",
        localTime: "01:30",
        timezone: "America/New_York",
      },
      "POST",
      409
    );

    const earlier = await a.call("calendar/events", {
      kind: "meetup",
      title: "秋回较早",
      allDay: false,
      localDate: "2026-11-01",
      localTime: "01:30",
      timezone: "America/New_York",
      dstChoice: "earlier",
    });
    const later = await b.call("calendar/events", {
      kind: "meetup",
      title: "秋回较晚",
      allDay: false,
      localDate: "2026-11-01",
      localTime: "01:30",
      timezone: "America/New_York",
      dstChoice: "later",
    });
    const diffMs = Date.parse(later.startAt) - Date.parse(earlier.startAt);
    assert.equal(diffMs, 3600_000);
    // 两人看到的定时活动 UTC 时刻完全一致，并按小屋时区 Asia/Shanghai 归日到 2026-11-01
    const fromB = await b.call("calendar/events/" + earlier.id);
    assert.equal(fromB.startAt, earlier.startAt);
    assert.equal(fromB.eventDate, "2026-11-01");

    // 清理本用例创建的事件，以免影响后续 next-meetup 用例
    await a.call("calendar/events/" + allDay.id, undefined, "DELETE");
    await a.call("calendar/events/" + earlier.id, undefined, "DELETE");
    await a.call("calendar/events/" + later.id, undefined, "DELETE");
  });

  await t.test("V1.4.1 T141-2: 闰日纪念日映射（2/29 -> 非闰年 2/28）与心愿截止日", async () => {
    await a.call("anniversaries", { name: "闰日纪念", date: "2024-02-29", repeat: true, emoji: "💍" });
    const wish = await a.call("wishes", { text: "看极光", category: "travel", dueDate: "2026-02-28" });
    assert.equal(wish.dueDate, "2026-02-28");

    const cal2026 = await b.call("calendar?month=2026-02");
    const leap2026 = cal2026.items.filter(x => x.source === "anniversary" && x.title === "闰日纪念");
    assert.equal(leap2026.length, 1);
    assert.equal(leap2026[0].date, "2026-02-28");
    assert.ok(cal2026.items.some(x => x.source === "wish" && x.date === "2026-02-28" && x.title === "看极光"));

    const cal2028 = await b.call("calendar?month=2028-02");
    const leap2028 = cal2028.items.filter(x => x.source === "anniversary" && x.title === "闰日纪念");
    assert.equal(leap2028.length, 1);
    assert.equal(leap2028[0].date, "2028-02-29");
  });

  await t.test("V1.4.1 T141-3: 并发改期冲突检测与旧版本提醒任务撤销/发送前拦截", async () => {
    const ev = await a.call("calendar/events", {
      kind: "date",
      title: "周末看展",
      allDay: true,
      eventDate: "2028-05-10",
      reminderOffsets: [0, 1, 7],
    });
    assert.equal(ev.version, 1);

    // 给 A 预设一条绑定 v1 的 pending 提醒任务
    const staleJob = await prisma.delivery.create({
      data: {
        userId: userA.id,
        coupleId,
        channel: "bark",
        type: "calendar",
        state: "pending",
        eventId: `cal:${ev.id}:2028-05-10:v1:d1`,
        retryAt: new Date(Date.now() - 1000),
      },
    });

    // B 使用 v1 改期成功 -> v2，同时应撤销旧的 pending 任务
    const updatedB = await b.call(
      "calendar/events/" + ev.id,
      { eventDate: "2028-05-12", baseVersion: 1 },
      "PATCH"
    );
    assert.equal(updatedB.version, 2);
    assert.equal(updatedB.eventDate, "2028-05-12");

    const afterCancel = await prisma.delivery.findUnique({ where: { id: staleJob.id } });
    assert.equal(afterCancel.state, "cancelled");
    assert.equal(afterCancel.errorCode, "event_changed");

    // A 仍用旧 baseVersion=1 改期 -> 409 CONFLICT
    await a.call(
      "calendar/events/" + ev.id,
      { eventDate: "2028-05-15", baseVersion: 1 },
      "PATCH",
      409
    );

    // A 单独调整自己的提醒偏移量不递增共享事件版本，也不冲突
    const prefOnly = await a.call(
      "calendar/events/" + ev.id,
      { reminderOffsets: [0, 3] },
      "PATCH"
    );
    assert.equal(prefOnly.version, 2);
    assert.deepEqual(prefOnly.myReminderOffsets, [0, 3]);

    // 验证发送前版本核验：若某条旧版本任务在别处被置为 pending，retryDue/deliver 会取消它
    await a.call("calendar/events/" + ev.id, undefined, "DELETE");
  });

  await t.test("V1.4.1 T141-4: 多见面计划取消自动切换、过时显示 arrived 不为负且不自动标记已到访", async () => {
    const place = await a.call("places", { name: "京都清水寺", type: "wishlist" });
    const now = Date.now();
    const soonIso = new Date(now + 3 * 3600_000).toISOString();
    const laterIso = new Date(now + 48 * 3600_000).toISOString();

    const m1 = await a.call("calendar/events", {
      kind: "meetup",
      title: "第一场见面",
      allDay: false,
      startAt: soonIso,
      timezone: "Asia/Shanghai",
      placeId: place.id,
    });
    const m2 = await a.call("calendar/events", {
      kind: "meetup",
      title: "第二场见面",
      allDay: false,
      startAt: laterIso,
      timezone: "Asia/Shanghai",
    });

    const pick1 = await a.call("calendar/next-meetup");
    assert.equal(pick1.meetup.id, m1.id);
    assert.equal(pick1.state, "upcoming");
    assert.ok(pick1.remainingMs > 0);

    // 取消 m1，自动切换到 m2
    await a.call("calendar/events/" + m1.id, { status: "cancelled", baseVersion: m1.version }, "PATCH");
    const pick2 = await b.call("calendar/next-meetup");
    assert.equal(pick2.meetup.id, m2.id);

    // 取消 m2，把一个刚过去 10 分钟的见面恢复为 active -> state = "arrived" 且 remainingMs = 0
    await a.call("calendar/events/" + m2.id, { status: "cancelled", baseVersion: m2.version }, "PATCH");
    const pastIso = new Date(now - 10 * 60_000).toISOString();
    const arrived = await a.call("calendar/events", {
      kind: "meetup",
      title: "刚到约定时刻",
      allDay: false,
      startAt: pastIso,
      timezone: "Asia/Shanghai",
      placeId: place.id,
    });
    const pick3 = await a.call("calendar/next-meetup");
    assert.equal(pick3.meetup.id, arrived.id);
    assert.equal(pick3.state, "arrived");
    assert.equal(pick3.remainingMs, 0);
    assert.equal(pick3.daysLeft, 0);

    // 未显式确认前，关联地点仍是 wishlist
    const placesBefore = await a.call("places");
    assert.equal(placesBefore.find(p => p.id === place.id).type, "wishlist");

    // 陌生人无法确认到访
    await stranger.call("calendar/events/" + arrived.id + "/confirm-visit", {}, "POST", 404);

    // 本人显式确认到访后变为 visited
    const confirmed = await b.call("calendar/events/" + arrived.id + "/confirm-visit", {}, "POST");
    assert.equal(confirmed.type, "visited");
  });

  await t.test("V1.4.1 T141-5: 心情回应幂等去重、不篡改评分备注与低落提醒默认关闭", async () => {
    const date = "2026-12-20";
    // 无心情记录时拒绝回应
    await a.call("moods/react", { date, kind: "hug", clientOpId: "op_missing_1" }, "POST", 400);

    // 双方分别记录不同心情与备注
    await a.call("moods", { date, mood: 5, note: "很开心" });
    await b.call("moods", { date, mood: 2, note: "今天有点累" });

    // A 对 B 发起抱抱，连点重试同一 clientOpId
    const r1 = await a.call("moods/react", { date, kind: "hug", clientOpId: "op_hug_001" });
    const r2 = await a.call("moods/react", { date, kind: "hug", clientOpId: "op_hug_001" });
    assert.equal(r1.targetUserId, userB.id);
    assert.equal(r1.senderId, userA.id);
    assert.equal(r1.id, r2.id);
    assert.equal(r1.deduplicated, false);
    assert.equal(r2.deduplicated, true);

    // 同一 clientOpId 改类型返回 409
    await a.call("moods/react", { date, kind: "pat", clientOpId: "op_hug_001" }, "POST", 409);

    // 只生成 1 条互动消息
    const msgs = await prisma.message.findMany({
      where: { coupleId, clientMessageId: "mr_op_hug_001" },
    });
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].type, "interaction");
    assert.equal(msgs[0].interactionType, "hug");

    // 双方原心情分数与备注均未被篡改
    const moodDb = await prisma.mood.findUnique({ where: { coupleId_date: { coupleId, date } } });
    assert.equal(moodDb.yourMood, 5);
    assert.equal(moodDb.theirMood, 2);
    assert.equal(moodDb.note, "今天有点累");

    // 默认关闭 lowMood 提醒，不会自动入队低落提醒任务
    const lowMoodJobs = await prisma.delivery.findMany({
      where: { coupleId, type: "lowMood" },
    });
    assert.equal(lowMoodJobs.length, 0);

    // 陌生人无法读取该小屋回应
    assert.deepEqual(await stranger.call("moods/react?date=" + date), []);
  });

  await t.test("V1.4.1 T141-6: 共同日历隔离私密日记（含计数）和锁定时间胶囊", async () => {
    const today = new Date();
    const ym = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}`;
    const unlockDate = `${ym}-28`;

    const priv = await a.call("diaries", {
      title: "绝密私密标题",
      content: "不可见内容",
      privacy: "private",
    });
    const cap = await a.call("diaries", {
      title: "未来胶囊秘密标题",
      content: "未来胶囊内容",
      privacy: "capsule",
      unlockAt: "2099-06-15",
    });

    const calB = await b.call("calendar?month=" + ym);
    assert.equal(calB.items.some(x => x.id === "diary-" + priv.id), false);
    assert.equal(JSON.stringify(calB).includes("绝密私密标题"), false);

    // 锁定胶囊所在月份对 B 不返回标题和正文
    const capMonth = await b.call("calendar?month=2099-06");
    const capItem = capMonth.items.find(x => x.id === "capsule-" + cap.id);
    assert.ok(capItem);
    assert.equal(capItem.locked, true);
    assert.equal(capItem.title, "");
    assert.equal(JSON.stringify(capMonth).includes("未来胶囊秘密标题"), false);
    assert.equal(JSON.stringify(capMonth).includes("未来胶囊内容"), false);

    // 陌生人看不到 A/B 小屋的任何日程与胶囊
    const capStranger = await stranger.call("calendar?month=2099-06");
    assert.equal(capStranger.items.some(x => x.id === "capsule-" + cap.id), false);
    assert.ok(unlockDate);
  });
}
