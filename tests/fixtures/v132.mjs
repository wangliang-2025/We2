import assert from "node:assert/strict";

export async function checkV132(t, { client, prisma, url }) {
  const a = client(), b = client(), stranger = client();
  const password = "v132-password";
  const regA = await a.call("auth/register", { email: "v132a@example.test", password, name: "V132A" });
  const coupleId = regA.couple.id;
  await b.call("auth/join", { email: "v132b@example.test", password, name: "V132B", inviteCode: regA.couple.inviteCode });
  await stranger.call("auth/register", { email: "v132s@example.test", password, name: "V132S" });

  await t.test("T132-1 & T132-2 草稿元数据、双设备编辑冲突检测与解决", async () => {
    const emptyMeta = await a.call("diaries/draft?meta=1");
    assert.equal(emptyMeta.draft, null);
    assert.equal(emptyMeta.version, 0);

    // 设备 1 创建私密草稿
    const d1 = { title: "v1", content: "device 1 text", mood: 4, weather: "sunny", privacy: "private", unlockAt: "" };
    const saved1 = await a.call("diaries/draft", { ...d1, baseVersion: 0 }, "PUT");
    assert.equal(saved1.version, 1);

    // 设备 2 基于旧版本 0 提交 → 应返回 409 CONFLICT 与最新内容
    const res = await fetch(url + "/api/diaries/draft", {
      method: "PUT",
      headers: { cookie: a.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...d1, content: "device 2 stale", baseVersion: 0 }),
    });
    const conflictJson = await res.json();
    assert.equal(res.status, 409);
    assert.equal(conflictJson.code, "CONFLICT");
    assert.equal(conflictJson.details.version, 1);
    assert.equal(conflictJson.details.current.content, "device 1 text");

    // 携带最新 version=1 合并保存 → 成功并递增为 version=2
    const saved2 = await a.call("diaries/draft", { ...d1, content: "merged text", baseVersion: 1 }, "PUT");
    assert.equal(saved2.version, 2);
    const meta = await a.call("diaries/draft?meta=1");
    assert.equal(meta.draft.content, "merged text");
    assert.equal(meta.version, 2);

    // 伴侣不可见私密草稿
    assert.equal((await b.call("diaries/draft?meta=1")).draft, null);

    // 正式日记并发编辑冲突检测
    const diary = await a.call("diaries", { title: "d", content: "v1", mood: 3, privacy: "public" });
    assert.equal(diary.version, 1);
    const edited = await a.call("diaries/" + diary.id, { content: "v2", baseVersion: 1 }, "PATCH");
    assert.equal(edited.version, 2);
    const dRes = await fetch(url + "/api/diaries/" + diary.id, {
      method: "PATCH",
      headers: { cookie: a.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ content: "stale edit", baseVersion: 1 }),
    });
    const dConflict = await dRes.json();
    assert.equal(dRes.status, 409);
    assert.equal(dConflict.code, "CONFLICT");
    assert.equal(dConflict.details.current.content, "v2");
  });

  await t.test("T132-3 发布/丢弃/删除后墓碑防迟到请求复活草稿", async () => {
    const draft = { title: "new2", content: "draft body", mood: 5, weather: "", privacy: "private", unlockAt: "" };
    const metaBefore = await a.call("diaries/draft?meta=1");
    const put = await a.call("diaries/draft", { ...draft, baseVersion: metaBefore.version }, "PUT");
    const staleVersion = put.version;

    // 发布日记会将 new 草稿标记为墓碑并递增版本
    await a.call("diaries", draft);
    assert.equal((await a.call("diaries/draft?meta=1")).draft, null);

    // 迟到的旧保存请求携带 staleVersion 到达 → 必须被拦截且不复活草稿
    const lateRes = await fetch(url + "/api/diaries/draft", {
      method: "PUT",
      headers: { cookie: a.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft, content: "resurrected", baseVersion: staleVersion }),
    });
    const lateJson = await lateRes.json();
    assert.equal(lateRes.status, 409);
    assert.equal(lateJson.code, "STALE_DISCARDED");
    assert.equal((await a.call("diaries/draft?meta=1")).draft, null);

    // 丢弃草稿同样建立墓碑，且下一篇新草稿可正常写入
    const latestMeta = await a.call("diaries/draft?meta=1");
    const nextDraft = await a.call("diaries/draft", { ...draft, content: "fresh", baseVersion: latestMeta.version }, "PUT");
    await a.call("diaries/draft?baseVersion=" + nextDraft.version, undefined, "DELETE");
    const resurrectAfterDelete = await fetch(url + "/api/diaries/draft", {
      method: "PUT",
      headers: { cookie: a.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...draft, content: "bad", baseVersion: nextDraft.version }),
    });
    assert.equal(resurrectAfterDelete.status, 409);
    assert.equal((await a.call("diaries/draft?meta=1")).draft, null);
  });

  await t.test("T132-4 & T132-5 消息幂等去重、并发提交、同键不同内容冲突与跨账号隔离", async () => {
    const cid = "msg_idem_001";
    const payload = { text: "only once please", type: "text", clientMessageId: cid };
    const [m1, m2] = await Promise.all([
      a.call("messages", payload),
      a.call("messages", payload),
    ]);
    assert.equal(m1.id, m2.id);
    const total = await prisma.message.count({ where: { coupleId, clientMessageId: cid } });
    assert.equal(total, 1);

    // 精确查询原请求结果
    const found = await a.call("messages?clientMessageId=" + cid);
    assert.equal(found.length, 1);
    assert.equal(found[0].id, m1.id);

    // 同 clientMessageId 不同内容返回 409 CLIENT_ID_CONFLICT
    const conflictRes = await fetch(url + "/api/messages", {
      method: "POST",
      headers: { cookie: a.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "different body", type: "text", clientMessageId: cid }),
    });
    const conflictJson = await conflictRes.json();
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictJson.code, "CLIENT_ID_CONFLICT");

    // 伴侣与其他账号使用相同 clientMessageId 不冲突且无法读取对方记录
    const bMsg = await b.call("messages", { text: "partner own", type: "text", clientMessageId: cid });
    assert.notEqual(bMsg.id, m1.id);
    assert.deepEqual(await stranger.call("messages?clientMessageId=" + cid), []);

    // 旧客户端不传 clientMessageId 仍可正常发送
    const legacy = await a.call("messages", { text: "legacy no client id" });
    assert.equal(legacy.clientMessageId, null);
  });

  await t.test("T132-6 已读回执同步与单调推进", async () => {
    const m1 = await a.call("messages", { text: "first read check" });
    const m2 = await a.call("messages", { text: "second read check" });
    await b.call("messages/read", { id: m2.id });
    // 旧消息不能回退已读位置
    await b.call("messages/read", { id: m1.id });
    const aMe = await a.call("auth/me");
    assert.equal(aMe.partnerReadId, m2.id);
    assert.ok(aMe.partnerReadAt);
  });
}
