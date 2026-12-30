import assert from "node:assert/strict";

export async function checkV140(t, { client, prisma }) {
  const a = client(), b = client(), solo = client();
  const password = "v140-password";
  const regA = await a.call("auth/register", { email: "v140a@example.test", password, name: "V140A" });
  const coupleId = regA.couple.id;
  await b.call("auth/join", { email: "v140b@example.test", password, name: "V140B", inviteCode: regA.couple.inviteCode });
  await solo.call("auth/register", { email: "v140solo@example.test", password, name: "Solo" });

  await t.test("T140-1 & T140-2 & T140-3 每日问答同题、未揭晓隔离、并发原子揭晓与收藏", async () => {
    const soloRes = await solo.call("questions");
    assert.equal(soloRes.solo, true);

    // 双方并发首次打开，必须获得同一道题目
    const [qa, qb] = await Promise.all([a.call("questions"), b.call("questions")]);
    assert.equal(qa.solo, false);
    assert.equal(qa.current.id, qb.current.id);
    assert.equal(qa.current.questionZh, qb.current.questionZh);
    const qid = qa.current.id;

    // 单人提交回答：对方只能看到 partnerAnswered=true，绝不能看到答案正文
    await a.call(`questions/${qid}/answer`, { content: "TOP_SECRET_ANSWER_A" }, "PUT");
    const bView = await b.call("questions");
    assert.equal(bView.current.partnerAnswered, true);
    assert.equal(bView.current.partnerAnswer, null);
    assert.equal(bView.current.revealed, false);
    assert.ok(!JSON.stringify(bView).includes("TOP_SECRET_ANSWER_A"));

    // 未揭晓时不可收藏、不进入时光轴
    await b.call(`questions/${qid}/bookmark`, {}, "POST", 404);
    const memBefore = await b.call("memories?mode=timeline&types=question");
    assert.equal(memBefore.items.length, 0);

    // 第二人提交触发原子揭晓
    const [r1, r2] = await Promise.all([
      b.call(`questions/${qid}/answer`, { content: "ANSWER_B" }, "PUT").catch(() => null),
      b.call(`questions/${qid}/answer`, { content: "ANSWER_B" }, "PUT").catch(() => null),
    ]);
    const winner = r1 || r2;
    assert.ok(winner, "至少有一次提交成功触发揭晓");
    assert.equal(winner.question.revealed, true);
    assert.equal(winner.question.partnerAnswer.content, "TOP_SECRET_ANSWER_A");
    assert.ok((r1 === null || r1.question.revealed === true) && (r2 === null || r2.question.revealed === true));

    // 揭晓后不可修改回答
    await a.call(`questions/${qid}/answer`, { content: "changed" }, "PUT", 409);

    // 揭晓后可收藏、计算连续天数=1、进入时光轴
    await b.call(`questions/${qid}/bookmark`, {}, "POST");
    const afterB = await b.call("questions");
    assert.equal(afterB.current.bookmarked, true);
    assert.equal(afterB.streak, 1);
    const memAfter = await b.call("memories?mode=timeline&types=question");
    assert.equal(memAfter.items.length, 1);

    // 揭晓后作者仍可删除自己的回答
    await a.call(`questions/${qid}/answer`, undefined, "DELETE");
    assert.equal((await b.call("questions")).current.partnerAnswer, null);

    // 添加自定义问题
    await a.call("questions", { action: "custom", questionZh: "我们下次去哪儿看海？" });
    assert.equal((await b.call("questions")).customQuestions.length, 1);
  });

  await t.test("T140-4 & T140-5 统一时光轴分页、权限变化联动与那年今日往年匹配", async () => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
    const lastYearToday = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;

    // 插入往年今日公开日记与今年未解锁胶囊、无到访日期足迹
    const pastDiary = await prisma.diary.create({
      data: {
        coupleId,
        authorId: regA.user.id,
        title: "去年今天",
        content: "去年今天的回忆",
        mood: 5,
        privacy: "public",
        createdAt: new Date(lastYearToday + "T10:00:00+08:00"),
      },
    });
    const capsule = await a.call("diaries", { title: "future-cap", content: "secret", mood: 4, privacy: "capsule", unlockAt: "2099-09-09" });
    await a.call("places", { name: "NoDatePlace", type: "visited" });
    await a.call("places", { name: "DatedPlace", type: "visited", visitDate: lastYearToday });

    // 那年今日只匹配往年同月同日
    const otd = await b.call("memories?mode=onThisDay");
    assert.equal(otd.onThisDayGroups.length, 1);
    assert.equal(otd.onThisDayGroups[0].yearsAgo, 1);
    const otdIds = new Set(otd.onThisDayGroups[0].items.map(i => i.sourceId));
    assert.ok(otdIds.has(pastDiary.id));

    // 时光轴不含未解锁胶囊与无到访日期的足迹
    const tl = await b.call("memories?mode=timeline");
    assert.ok(!tl.items.some(i => i.sourceId === capsule.id));
    assert.ok(!tl.items.some(i => i.title === "NoDatePlace"));

    // 日记改为私密后立即从伴侣时光轴消失，再改回公开恢复原日期与 ID
    await a.call("diaries/" + pastDiary.id, { privacy: "private" }, "PATCH");
    assert.ok(!(await b.call("memories?mode=onThisDay")).items.some(i => i.sourceId === pastDiary.id));
    await a.call("diaries/" + pastDiary.id, { privacy: "public" }, "PATCH");
    assert.ok((await b.call("memories?mode=onThisDay")).items.some(i => i.sourceId === pastDiary.id));

    // 稳定性分页：limit=1 连续拉取无重复
    const p1 = await b.call("memories?mode=timeline&limit=1");
    assert.equal(p1.items.length, 1);
    if (p1.nextCursor) {
      const p2 = await b.call("memories?mode=timeline&limit=1&cursor=" + encodeURIComponent(p1.nextCursor));
      assert.ok(p2.items.length >= 1);
      assert.notEqual(p1.items[0].sourceId, p2.items[0].sourceId);
    }
  });
}
