import assert from "node:assert/strict";
import sharp from "sharp";

export async function checkV170(t, { client, url }) {
  const a = client();
  const b = client();
  const stranger = client();
  const password = "v170-password";
  const regA = await a.call("auth/register", { email: "v170-a@example.com", password, name: "V170-A" });
  await b.call("auth/join", {
    email: "v170-b@example.com",
    password,
    name: "V170-B",
    inviteCode: regA.couple.inviteCode,
  });
  await stranger.call("auth/register", { email: "v170-s@example.com", password, name: "V170-S" });

  await t.test("T170-1: 首页冰箱贴 CRUD、6 张上限与跨小屋隔离", async () => {
    const created = [];
    for (let i = 1; i <= 6; i++) {
      created.push(await a.call("sticky-notes", { content: `便利贴 #${i}`, color: i % 2 === 0 ? "mint" : "pink" }));
    }
    // 第 7 张应返回 400
    await a.call("sticky-notes", { content: "超出上限" }, "POST", 400);

    // 伴侣 B 可读取并更新，陌生人 404
    const listB = await b.call("sticky-notes");
    assert.equal(listB.length, 6);
    const updated = await b.call("sticky-notes/" + created[0].id, { content: "今晚看电影 🍿", color: "lilac" }, "PATCH");
    assert.equal(updated.content, "今晚看电影 🍿");
    assert.equal(updated.color, "lilac");
    await stranger.call("sticky-notes/" + created[0].id, { content: "hack" }, "PATCH", 404);
    await stranger.call("sticky-notes/" + created[0].id, undefined, "DELETE", 404);

    // 撕掉 1 张后可继续新增
    await a.call("sticky-notes/" + created[5].id, undefined, "DELETE");
    assert.equal((await a.call("sticky-notes")).length, 5);
  });

  await t.test("T170-2: 私有语音便签上传、Range 206 流式播放与跨小屋鉴权", async () => {
    const fakeAudio = Buffer.from("OggS\x00\x02fake-voice-payload-v170-test-bytes-0123456789");
    const form = new FormData();
    form.append("file", new Blob([fakeAudio], { type: "audio/ogg" }), "voice.ogg");
    form.append("duration", "12");
    const up = await a.call("upload/audio", form);
    assert.equal(up.duration, 12);
    assert.ok(up.url.startsWith(`/api/uploads/${regA.couple.id}/voice-`));

    // 同小屋用户支持 Range 206 Partial Content
    const partial = await fetch(url + up.url, {
      headers: { cookie: b.cookie, Range: "bytes=0-15" },
    });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), `bytes 0-15/${fakeAudio.length}`);
    assert.equal((await partial.arrayBuffer()).byteLength, 16);

    // 陌生人与未登录禁止访问
    const forbidden = await fetch(url + up.url, { headers: { cookie: stranger.cookie } });
    assert.equal(forbidden.status, 403);
    const anon = await fetch(url + up.url);
    assert.equal(anon.status, 401);

    // 语音消息不泄露为普通文本搜索结果
    await a.call("messages", { text: `[语音:${up.duration}] ${up.url}` });
    const searchRes = await a.call("search?q=voice-");
    assert.equal(searchRes.messages.length, 0);
  });

  await t.test("T170-3: 情侣默契打卡双人连续天数与跨小屋隔离", async () => {
    const habit = await a.call("habits", { title: "每天说晚安", emoji: "🌙" });
    await stranger.call("habits/" + habit.id, {}, "POST", 404);

    // 仅 A 打卡时，双人空间 streak 仍为 0；B 也打卡后 streak = 1
    await a.call("habits/" + habit.id, {}, "POST");
    let view = await a.call("habits");
    let row = view.items.find(x => x.id === habit.id);
    assert.equal(row.myDoneToday, true);
    assert.equal(row.partnerDoneToday, false);
    assert.equal(row.streak, 0);

    await b.call("habits/" + habit.id, {}, "POST");
    view = await a.call("habits");
    row = view.items.find(x => x.id === habit.id);
    assert.equal(row.partnerDoneToday, true);
    assert.equal(row.streak, 1);

    // 再次点击 A 取消今日打卡
    const toggled = await a.call("habits/" + habit.id, {}, "POST");
    assert.equal(toggled.checked, false);
  });

  await t.test("T170-4: 共同存钱罐进度与权限校验 + 照片拍摄日期修改", async () => {
    const goal = await a.call("savings", { title: "北海道看雪", emoji: "🏔️", targetCents: 100000 });
    const depA = await a.call("savings/" + goal.id, { amountCents: 30000, note: "第一笔" });
    await b.call("savings/" + goal.id, { amountCents: 20000, note: "一起加油" });

    const listA = await a.call("savings");
    const found = listA.find(g => g.id === goal.id);
    assert.equal(found.totalCents, 50000);
    assert.equal(found.myCents, 30000);
    assert.equal(found.partnerCents, 20000);
    assert.equal(found.progress, 50);

    // B 不能删 A 的存入记录（403）；A 自己可以删
    await b.call(`savings/${goal.id}?depositId=${depA.id}`, undefined, "DELETE", 403);
    await stranger.call(`savings/${goal.id}`, undefined, "DELETE", 404);
    await a.call(`savings/${goal.id}?depositId=${depA.id}`, undefined, "DELETE");
    const afterUndo = (await a.call("savings")).find(g => g.id === goal.id);
    assert.equal(afterUndo.totalCents, 20000);

    // 照片拍摄日期修改
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "pink" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "old.png");
    const up = await a.call("upload", form);
    const photo = await a.call("photos", { ...up, caption: "旧照片" });
    const patched = await a.call("photos/" + photo.id, { caption: "旧照片", date: "2023-05-20" }, "PATCH");
    assert.ok(String(patched.createdAt).startsWith("2023-05-20"));
  });

  await t.test("T170-5: PWA 清单包含桌面快捷方式且不泄露隐私", async () => {
    const res = await fetch(url + "/manifest.json");
    assert.equal(res.status, 200);
    const manifest = await res.json();
    assert.ok(Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3);
    assert.ok(manifest.shortcuts.some(s => s.url === "/chat"));
    assert.ok(manifest.shortcuts.some(s => s.url === "/diary"));
  });
}
