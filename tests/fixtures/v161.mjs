import assert from "node:assert/strict";

export async function checkV161(t, { client }) {
  const a = client();
  const b = client();
  const stranger = client();
  const password = "v161-password";
  const regA = await a.call("auth/register", { email: "v161-a@example.com", password, name: "V161-A" });
  await b.call("auth/join", {
    email: "v161-b@example.com",
    password,
    name: "V161-B",
    inviteCode: regA.couple.inviteCode,
  });
  await stranger.call("auth/register", { email: "v161-s@example.com", password, name: "V161-S" });

  await t.test("T161-1: /api/search 检索聊天、日程与问答并严守未揭晓及跨小屋隔离", async () => {
    const msg = await a.call("messages", { text: "周六去吃海鲜火锅_V161" });
    const ev = await a.call("calendar/events", {
      kind: "date",
      title: "海鲜火锅约会_V161",
      allDay: true,
      eventDate: "2028-10-10",
    });
    const dq = await a.call("questions");
    await a.call("questions/" + dq.current.id + "/answer", { content: "A_SECRET_HOTPOT_V161" }, "PUT");

    // A 可搜到消息、日程与本人未揭晓回答
    const resA = await a.call("search?q=" + encodeURIComponent("v161"));
    assert.ok(resA.messages.some(m => m.id === msg.id));
    assert.ok(resA.events.some(e => e.id === ev.id));
    assert.ok(resA.questions.some(q => q.id === dq.current.id));

    // B 在未揭晓前绝不可搜到 A 的回答，但能搜到共同消息与日程
    const resBSecret = await b.call("search?q=" + encodeURIComponent("A_SECRET_HOTPOT_V161"));
    assert.equal(resBSecret.questions.length, 0);
    const resBShared = await b.call("search?q=" + encodeURIComponent("海鲜火锅"));
    assert.ok(resBShared.messages.some(m => m.id === msg.id));
    assert.ok(resBShared.events.some(e => e.id === ev.id));

    // 双方都回答揭晓后，B 即可搜到该问答
    await b.call("questions/" + dq.current.id + "/answer", { content: "B_REVEAL_ANSWER" }, "PUT");
    const resBRevealed = await b.call("search?q=" + encodeURIComponent("A_SECRET_HOTPOT_V161"));
    assert.ok(resBRevealed.questions.some(q => q.id === dq.current.id));

    // 陌生人无法搜到任何一条
    const resS = await stranger.call("search?q=" + encodeURIComponent("v161"));
    assert.equal(resS.messages.length, 0);
    assert.equal(resS.events.length, 0);
    assert.equal(resS.questions.length, 0);
  });

  await t.test("T161-2: 软删记录支持按 originalId 一键撤销恢复并校验权限", async () => {
    const wish = await a.call("wishes", { text: "撤销测试心愿_V161", category: "travel" });
    await a.call("wishes/" + wish.id, undefined, "DELETE");

    // 陌生人不可按 originalId 恢复
    await stranger.call("trash", { action: "restore", originalId: wish.id }, "POST", 404);
    // 非删除操作人 B 不可冒用快捷撤销（只能走回收站条目 id）
    await b.call("trash", { action: "restore", originalId: wish.id }, "POST", 404);

    // 删除者 A 按 originalId 一键恢复成功
    await a.call("trash", { action: "restore", originalId: wish.id }, "POST");
    const list = await a.call("wishes");
    assert.ok(list.some(w => w.id === wish.id && w.text === "撤销测试心愿_V161"));
  });
}
