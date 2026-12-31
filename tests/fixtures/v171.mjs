import assert from "node:assert/strict";
import sharp from "sharp";

export async function checkV171(t, { client, url }) {
  const a = client();
  const b = client();
  const password = "v171-password";
  const regA = await a.call("auth/register", { email: "v171-a@example.com", password, name: "V171-A" });
  await b.call("auth/join", {
    email: "v171-b@example.com",
    password,
    name: "V171-B",
    inviteCode: regA.couple.inviteCode,
  });

  await t.test("T171-1: 语音魔数校验拦截伪造文件、nosniff 响应头、引用/收藏脱敏与删消息清孤儿音频", async () => {
    // 伪造 HTML 冒充 audio/webm 必须被 400 拒绝
    const fakeHtml = new FormData();
    fakeHtml.append("file", new Blob(["<html><script>alert(1)</script></html>"], { type: "audio/webm" }), "evil.webm");
    fakeHtml.append("duration", "5");
    await a.call("upload/audio", fakeHtml, "POST", 400);

    // 合法 OggS 魔数头正常上传，返回 nosniff 响应头
    const validOgg = Buffer.from("OggS\x00\x02valid-audio-v171-stream-content");
    const form = new FormData();
    form.append("file", new Blob([validOgg], { type: "audio/ogg" }), "ok.ogg");
    form.append("duration", "12");
    const up = await a.call("upload/audio", form);

    const mediaRes = await fetch(url + up.url, { headers: { cookie: a.cookie } });
    assert.equal(mediaRes.status, 200);
    assert.equal(mediaRes.headers.get("x-content-type-options"), "nosniff");

    // 语音消息被引用与收藏时应格式化为 [语音 12″]，绝不暴露 /api/uploads 路径
    const voiceMsg = await a.call("messages", { text: `[语音:12] ${up.url}` });
    const reply = await b.call("messages", { text: "听到了！", replyToId: voiceMsg.id });
    assert.equal(reply.replyTo.preview, "[语音 12″]");
    assert.equal(reply.replyTo.preview.includes("/api/uploads"), false);

    await b.call("favorites", { targetType: "message", targetId: voiceMsg.id });
    const favs = await b.call("favorites?type=message");
    const favVoice = favs.find(f => f.targetId === voiceMsg.id);
    assert.equal(favVoice.preview, "[语音 12″]");

    // 删除语音消息后，磁盘上的孤儿语音文件应被自动清理（再访问返回 404）
    await a.call("messages/" + voiceMsg.id, undefined, "DELETE");
    const afterDel = await fetch(url + up.url, { headers: { cookie: a.cookie } });
    assert.equal(afterDel.status, 404);
  });

  await t.test("T171-2: 存钱罐超过 40 笔全量精确汇总（无截断）+ 照片非法日期 400 校验", async () => {
    const goal = await a.call("savings", { title: "45笔测试罐", emoji: "🐷", targetCents: 100000 });
    for (let i = 0; i < 45; i++) {
      await a.call("savings/" + goal.id, { amountCents: 520 }); // 45 * ¥5.20 = ¥234.00 (23400 分)
    }
    const list = await a.call("savings");
    const found = list.find(g => g.id === goal.id);
    assert.equal(found.totalCents, 45 * 520);
    assert.equal(found.myCents, 45 * 520);
    assert.equal(found.deposits.length, 12); // 明细仅返最近 12 条，总额仍全量准确

    // 照片修改为非法历法日期 2023-02-31 应返回 400
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "pink" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "d.png");
    const up = await a.call("upload", form);
    const photo = await a.call("photos", { ...up, caption: "日期校验" });
    await a.call("photos/" + photo.id, { date: "2023-02-31" }, "PATCH", 400);
  });

  await t.test("T171-3: 习惯打卡拒绝未来/非法日期 + V1.7.0 个人备份与恢复", async () => {
    const habit = await a.call("habits", { title: "早睡打卡_V171", emoji: "🌙" });
    await a.call("habits/" + habit.id, { date: "2099-01-01" }, "POST", 400);
    await a.call("habits/" + habit.id, { date: "2026-02-31" }, "POST", 400);
    await a.call("habits/" + habit.id, {}, "POST");

    const note = await a.call("sticky-notes", { content: "备份测试便利贴_V171", color: "mint" });
    const goal = await a.call("savings", { title: "备份测试存钱罐_V171", targetCents: 50000 });
    await a.call("savings/" + goal.id, { amountCents: 1314, note: "一生一世" });

    const snap = await a.call("backup");
    assert.ok(snap.stickyNotes.some(n => n.id === note.id));
    assert.ok(snap.coupleHabits.some(h => h.id === habit.id));
    assert.ok(snap.savingsGoals.some(g => g.id === goal.id));
    assert.ok(snap.savingsDeposits.some(d => d.goalId === goal.id && d.amountCents === 1314));

    // 删除后从个人备份完整恢复
    await a.call("sticky-notes/" + note.id, undefined, "DELETE");
    await a.call("habits/" + habit.id, undefined, "DELETE");
    await a.call("savings/" + goal.id, undefined, "DELETE");
    await a.call("backup", snap, "POST");

    assert.ok((await a.call("sticky-notes")).some(n => n.id === note.id));
    assert.ok((await a.call("habits")).items.some(h => h.id === habit.id && h.myDoneToday === true));
    assert.ok((await a.call("savings")).some(g => g.id === goal.id && g.totalCents === 1314));
  });

  await t.test("T171-4: 认证接口密码上限（>128 位拒绝）与昵称超长校验", async () => {
    const hugePwd = "a".repeat(129);
    await a.call("auth/register", { email: "huge@example.com", password: hugePwd, name: "ok" }, "POST", 400);
    await a.call("auth/register", { email: "longname@example.com", password: "valid-password", name: "x".repeat(41) }, "POST", 400);
    await a.call("auth/login", { email: "v171-a@example.com", password: hugePwd }, "POST", 401);
    await a.call("auth/change-password", { oldPassword: password, newPassword: hugePwd }, "POST", 400);
  });

  await t.test("T180-1: 恋爱地图地名智能搜索鉴权与坐标创建/更新/清除", async () => {
    // 未登录拒绝访问
    const unauth = await fetch(url + "/api/places/search?q=%E5%A4%A7%E7%90%86");
    assert.equal(unauth.status, 401);

    // 登录后命中内置热门城市词典并返回有效坐标（支持自然语言如「京都看樱花」）
    const search = await a.call("places/search?q=%E5%A4%A7%E7%90%86");
    assert.ok(Array.isArray(search.results) && search.results.length >= 1);
    const dali = search.results.find(r => r.name.includes("大理"));
    assert.ok(dali && Math.abs(dali.latitude - 25.6) < 0.5 && Math.abs(dali.longitude - 100.2) < 0.5);
    const kyotoWish = await a.call("places/search?q=" + encodeURIComponent("京都看樱花"));
    assert.ok(kyotoWish.results.some(r => r.name.includes("京都")));

    // 创建时直接携带坐标
    const created = await a.call("places", {
      name: "大理洱海_V180",
      type: "visited",
      visitDate: "2026-05-20",
      emoji: "🏔️",
      latitude: dali.latitude,
      longitude: dali.longitude,
    });
    assert.equal(created.latitude, dali.latitude);
    assert.equal(created.longitude, dali.longitude);

    // 同时修改文案和坐标，以及清除坐标
    const updated = await a.call("places/" + created.id, {
      name: "大理双廊_V180",
      latitude: 25.91,
      longitude: 100.19,
    }, "PATCH");
    assert.equal(updated.name, "大理双廊_V180");
    assert.equal(updated.latitude, 25.91);

    const cleared = await a.call("places/" + created.id, {
      latitude: null,
      longitude: null,
    }, "PATCH");
    assert.equal(cleared.latitude, null);
    assert.equal(cleared.longitude, null);

    // 非法坐标仍被 400 拦截
    await a.call("places", { name: "非法坐标", type: "visited", latitude: 199, longitude: 100 }, "POST", 400);
    await a.call("places/" + created.id, undefined, "DELETE");
  });

  await t.test("T200-1: 悄悄话正在输入纯内存广播鉴权 + SW 静态白名单覆盖地图 Worker", async () => {
    const unauth = await fetch(url + "/api/messages/typing", { method: "POST" });
    assert.equal(unauth.status, 401);

    const res = await a.call("messages/typing", {}, "POST");
    assert.equal(res.ok, true);

    const swText = await (await fetch(url + "/sw.js")).text();
    assert.ok(swText.includes("/maplibre-gl-worker.js"));
  });
}
