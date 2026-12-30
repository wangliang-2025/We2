import assert from "node:assert/strict";
import sharp from "sharp";

export async function checkV142(t, { client, prisma }) {
  const a = client();
  const b = client();
  const stranger = client();
  const password = "v142-password";
  const regA = await a.call("auth/register", { email: "v142-a@example.com", password, name: "V142-A" });
  const coupleId = regA.couple.id;
  await b.call("auth/join", {
    email: "v142-b@example.com",
    password,
    name: "V142-B",
    inviteCode: regA.couple.inviteCode,
  });
  await stranger.call("auth/register", { email: "v142-s@example.com", password, name: "V142-S" });

  await t.test("T142-1 & T142-2: 聊天引用定位、图片占位、删除后无残留原文与问答收藏隔离", async () => {
    const oldMsg = await a.call("messages", { text: "最初的秘密约定", type: "text" });
    const quoteMsg = await b.call("messages", { text: "我记得这一句", type: "text", replyToId: oldMsg.id });
    assert.equal(quoteMsg.replyTo.available, true);
    assert.equal(quoteMsg.replyTo.preview, "最初的秘密约定");

    // 定位窗口返回目标消息
    const around = await b.call("messages?around=" + encodeURIComponent(oldMsg.id));
    assert.ok(around.some(m => m.id === oldMsg.id));
    assert.ok(around.some(m => m.id === quoteMsg.id));

    // A 收藏 oldMsg（仅 A 可见）
    await a.call("favorites", { targetType: "message", targetId: oldMsg.id });
    const favA = await a.call("favorites?type=message&q=秘密");
    assert.equal(favA.length, 1);
    const favB = await b.call("favorites?type=message");
    assert.equal(favB.length, 0);

    // 删除原消息后，引用只返回 available: false，绝不保留原文副本；收藏与搜索清空
    await a.call("messages/" + oldMsg.id, undefined, "DELETE");
    const listAfter = await b.call("messages");
    const updatedQuote = listAfter.find(m => m.id === quoteMsg.id);
    assert.equal(updatedQuote.replyTo.available, false);
    assert.equal(JSON.stringify(updatedQuote).includes("最初的秘密约定"), false);
    assert.deepEqual(await a.call("favorites?type=message&q=秘密"), []);

    // 发送前原消息已删返回 404 REPLY_TARGET_UNAVAILABLE
    await b.call("messages", { text: "迟到引用", type: "text", replyToId: oldMsg.id }, "POST", 404);

    // 图片消息引用显示 [图片]
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "pink" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "q.png");
    const up = await a.call("upload", form);
    const imgMsg = await a.call("messages", { text: "[图片] " + up.url, type: "text" });
    const replyImg = await b.call("messages", { text: "好好看", type: "text", replyToId: imgMsg.id });
    assert.equal(replyImg.replyTo.isImage, true);
    assert.equal(replyImg.replyTo.preview, "[图片]");

    // 未揭晓问答不可收藏，揭晓后可收藏
    const dq = await a.call("questions");
    await a.call("questions/" + dq.current.id + "/answer", { content: "A answer" }, "PUT");
    await a.call("favorites", { targetType: "question", targetId: dq.current.id }, "POST", 403);
    await b.call("questions/" + dq.current.id + "/answer", { content: "B answer" }, "PUT");
    await a.call("favorites", { targetType: "question", targetId: dq.current.id });
    const qFavs = await a.call("favorites?type=question");
    assert.equal(qFavs.length, 1);
  });

  await t.test("T142-3: 照片幂等点赞、评论去重与单层回复软删占位", async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "lavender" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "like.png");
    const up = await a.call("upload", form);
    const photo = await a.call("photos", { ...up, caption: "互动测试" });

    // 并发点赞幂等，无重复计数
    await Promise.all([
      a.call("photos/" + photo.id + "/like", { liked: true }, "PUT"),
      a.call("photos/" + photo.id + "/like", { liked: true }, "PUT"),
      b.call("photos/" + photo.id + "/like", { liked: true }, "PUT"),
    ]);
    const st1 = await a.call("photos/" + photo.id + "/like");
    assert.equal(st1.count, 2);
    assert.equal(st1.likedByMe, true);
    assert.equal(st1.likedByPartner, true);

    await b.call("photos/" + photo.id + "/like", { liked: false }, "PUT");
    const st2 = await a.call("photos/" + photo.id + "/like");
    assert.equal(st2.count, 1);
    assert.equal(st2.likedByPartner, false);

    // 拒绝空白评论
    await a.call("comments", { targetType: "photo", targetId: photo.id, content: "   " }, "POST", 400);

    // 重复提交同 clientOpId 仅创建一条评论
    const c1 = await a.call("comments", {
      targetType: "photo",
      targetId: photo.id,
      content: "第一条评论",
      clientOpId: "c_op_001",
    });
    const c2 = await a.call("comments", {
      targetType: "photo",
      targetId: photo.id,
      content: "第一条评论",
      clientOpId: "c_op_001",
    });
    assert.equal(c1.id, c2.id);
    assert.equal(c2.deduplicated, true);

    // B 回复 A 的评论（1 层）
    const r = await b.call("comments", {
      targetType: "photo",
      targetId: photo.id,
      parentId: c1.id,
      content: "我也喜欢",
      clientOpId: "r_op_001",
    });

    // A 删除有回复的父评论 -> 软删占位保留 B 的合法回复
    const delParent = await a.call("comments/" + c1.id, undefined, "DELETE");
    assert.equal(delParent.mode, "soft_deleted");
    const list1 = await b.call("comments?targetType=photo&targetId=" + photo.id);
    assert.equal(list1.count, 1);
    assert.equal(list1.items[0].deleted, true);
    assert.equal(list1.items[0].content, "");
    assert.equal(list1.items[0].replies.length, 1);
    assert.equal(list1.items[0].replies[0].content, "我也喜欢");

    // B 删除最后一条回复 -> 父占位一并清理
    await b.call("comments/" + r.id, undefined, "DELETE");
    const list2 = await a.call("comments?targetType=photo&targetId=" + photo.id);
    assert.equal(list2.count, 0);
    assert.equal(list2.items.length, 0);
  });

  await t.test("T142-4: 日记转私密/恢复与照片进回收站/彻底清空同步处理互动", async () => {
    const diary = await a.call("diaries", { title: "公开日记", content: "天气很好", privacy: "public" });
    await b.call("comments", { targetType: "diary", targetId: diary.id, content: "真棒" });

    // 转私密后：B 读取 404，A 读取 allowed=false 且隐藏计数
    await a.call("diaries/" + diary.id, { privacy: "private" }, "PATCH");
    await b.call("comments?targetType=diary&targetId=" + diary.id, undefined, "GET", 404);
    const hiddenA = await a.call("comments?targetType=diary&targetId=" + diary.id);
    assert.equal(hiddenA.allowed, false);
    assert.equal(hiddenA.count, 0);
    await a.call("comments", { targetType: "diary", targetId: diary.id, content: "私密不能评" }, "POST", 403);

    // 恢复公开后评论重新可见
    await a.call("diaries/" + diary.id, { privacy: "public" }, "PATCH");
    const backB = await b.call("comments?targetType=diary&targetId=" + diary.id);
    assert.equal(backB.allowed, true);
    assert.equal(backB.count, 1);

    // 照片进回收站 -> 404；恢复 -> 点赞与评论重现；再删并彻底清空 -> 清零
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "skyblue" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "trash.png");
    const up = await a.call("upload", form);
    const photo = await a.call("photos", { ...up, caption: "回收测试" });
    await a.call("photos/" + photo.id + "/like", { liked: true }, "PUT");
    await b.call("comments", { targetType: "photo", targetId: photo.id, content: "保留测试" });

    await a.call("photos/" + photo.id, undefined, "DELETE");
    await a.call("photos/" + photo.id + "/like", undefined, "GET", 404);
    await b.call("comments?targetType=photo&targetId=" + photo.id, undefined, "GET", 404);

    let trashRows = await a.call("trash");
    const tRow1 = trashRows.find(x => x.kind === "photo" && x.label === "回收测试");
    await a.call("trash", { id: tRow1.id, action: "restore" });
    assert.equal((await b.call("photos/" + photo.id + "/like")).count, 1);
    assert.equal((await a.call("comments?targetType=photo&targetId=" + photo.id)).count, 1);

    await a.call("photos/" + photo.id, undefined, "DELETE");
    trashRows = await a.call("trash");
    const tRow2 = trashRows.find(x => x.kind === "photo" && x.label === "回收测试");
    await a.call("trash", { id: tRow2.id, action: "purge" });
    assert.equal(await prisma.photoLike.count({ where: { coupleId, photoId: photo.id } }), 0);
    assert.equal(await prisma.entryComment.count({ where: { coupleId, targetType: "photo", targetId: photo.id } }), 0);
  });

  await t.test("T142-5: 偏好档案默认仅自己、共享撤销后阻止详情与 AI 外发、备份恢复强制不共享", async () => {
    const p1 = await a.call("preferences", { category: "flower", label: "喜欢的花", value: "粉色芍药" });
    assert.equal(p1.shared, false);
    assert.equal((await b.call("preferences")).partnerShared.length, 0);
    await b.call("preferences/" + p1.id, undefined, "GET", 404);

    // 共享后 B 可见
    await a.call("preferences/" + p1.id, { shared: true }, "PATCH");
    const bView = await b.call("preferences");
    assert.equal(bView.partnerShared.length, 1);
    assert.equal(bView.partnerShared[0].value, "粉色芍药");

    // 模拟 B 复制为独立心愿
    const wish = await b.call("wishes", { text: "喜欢的花：粉色芍药", category: "experience" });

    // A 撤销共享后：B 读取旧详情 404、AI 选择该偏好 403、既有独立心愿不受影响
    await a.call("preferences/" + p1.id, { shared: false }, "PATCH");
    await b.call("preferences/" + p1.id, undefined, "GET", 404);
    await b.call(
      "ai/assist",
      { feature: "giftIdea", input: "送礼物", confirmed: true, preferenceIds: [p1.id] },
      "POST",
      403
    );
    const wishesB = await b.call("wishes");
    assert.ok(wishesB.some(w => w.id === wish.id));

    // 个人备份导出含本人偏好；删除后导入强制 shared=false
    await a.call("preferences/" + p1.id, { shared: true }, "PATCH");
    const exported = await a.call("backup");
    assert.ok(exported.preferences.some(x => x.id === p1.id));
    await a.call("preferences/" + p1.id, undefined, "DELETE");
    await a.call("backup", exported, "POST");
    const restored = await a.call("preferences/" + p1.id);
    assert.equal(restored.shared, false);
  });

  await t.test("T142-6: 跨账号/跨小屋隔离与解除关系后停止偏好共享", async () => {
    const sMsg = await stranger.call("messages", { text: "陌生消息" });
    await a.call("messages", { text: "越权引用", replyToId: sMsg.id }, "POST", 404);
    await a.call("favorites", { targetType: "message", targetId: sMsg.id }, "POST", 404);

    // 创建一个共享偏好后解除关系归档旧小屋
    const pShared = await a.call("preferences", { category: "food", label: "最爱", value: "火锅", shared: true });
    await a.call("relationship", { action: "request", password });
    await b.call("relationship", { action: "accept", password });

    // 旧小屋偏好在数据库内已被强制置为 shared=false
    const dbPref = await prisma.preferenceItem.findUnique({ where: { id: pShared.id } });
    assert.equal(dbPref.shared, false);

    // A 重新登录后进入新小屋，无旧偏好共享与旧收藏
    await a.call("auth/login", { email: "v142-a@example.com", password });
    const freshPrefs = await a.call("preferences");
    assert.equal(freshPrefs.mine.length, 0);
    assert.equal(freshPrefs.partnerShared.length, 0);
    assert.deepEqual(await a.call("favorites"), []);
  });
}
