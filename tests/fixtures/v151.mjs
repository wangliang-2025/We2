import assert from "node:assert/strict";
import sharp from "sharp";

export async function checkV151(t, { client, url }) {
  const a = client();
  const b = client();
  const stranger = client();
  const password = "v151-password";
  const regA = await a.call("auth/register", { email: "v151-a@example.com", password, name: "V151-A" });
  await b.call("auth/join", {
    email: "v151-b@example.com",
    password,
    name: "V151-B",
    inviteCode: regA.couple.inviteCode,
  });
  await stranger.call("auth/register", { email: "v151-s@example.com", password, name: "V151-S" });

  await t.test("T151-1: /api/health 探针、同源 Origin 拦截与认证限流", async () => {
    const healthRes = await fetch(url + "/api/health");
    assert.equal(healthRes.status, 200);
    assert.ok((healthRes.headers.get("cache-control") || "").includes("no-store"));
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.status, "healthy");

    // 跨站 Origin 应被 403 拦截；同源应正常通过
    const evilRes = await fetch(url + "/api/messages", {
      method: "POST",
      headers: {
        cookie: a.cookie,
        "Content-Type": "application/json",
        Origin: "https://evil.example.com",
      },
      body: JSON.stringify({ text: "csrf" }),
    });
    assert.equal(evilRes.status, 403);
    const evilJson = await evilRes.json();
    assert.equal(evilJson.code, "ORIGIN_MISMATCH");

    const okOriginRes = await fetch(url + "/api/messages", {
      method: "POST",
      headers: {
        cookie: a.cookie,
        "Content-Type": "application/json",
        Origin: url,
      },
      body: JSON.stringify({ text: "same-origin-ok" }),
    });
    assert.equal(okOriginRes.status, 200);

    // 恢复码接口按邮箱限流（5 次后第 6 次返回 429）
    for (let i = 0; i < 5; i++) {
      await a.call(
        "auth/reset-password",
        { email: "rl-v151-reset@example.com", code: "123456789012345678901234" },
        "POST",
        403
      );
    }
    await a.call(
      "auth/reset-password",
      { email: "rl-v151-reset@example.com", code: "123456789012345678901234" },
      "POST",
      429
    );
  });

  await t.test("T151-2: 私有图片强 ETag 304 复用与跨账号/未登录鉴权不妥协", async () => {
    const png = await sharp({ create: { width: 14, height: 14, channels: 3, background: "pink" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "etag.png");
    const up = await a.call("upload", form);

    const first = await fetch(url + up.url, { headers: { cookie: a.cookie } });
    assert.equal(first.status, 200);
    const etag = first.headers.get("etag");
    assert.ok(etag && etag.startsWith('"w-'));
    assert.equal(first.headers.get("cache-control"), "private, no-cache");
    const body1 = await first.arrayBuffer();
    assert.ok(body1.byteLength > 0);

    // 同小屋用户带 If-None-Match 命中 304 零字节正文
    const second = await fetch(url + up.url, {
      headers: { cookie: b.cookie, "If-None-Match": etag },
    });
    assert.equal(second.status, 304);
    assert.equal((await second.arrayBuffer()).byteLength, 0);

    // 陌生人或未登录即使带正确 ETag 也必须返回 403 / 401
    const third = await fetch(url + up.url, {
      headers: { cookie: stranger.cookie, "If-None-Match": etag },
    });
    assert.equal(third.status, 403);
    const anon = await fetch(url + up.url, { headers: { "If-None-Match": etag } });
    assert.equal(anon.status, 401);
  });

  await t.test("T151-3: 个人备份补齐共同日程、每日问答（未揭晓隔离）与回忆相册", async () => {
    const ev = await a.call("calendar/events", {
      kind: "meetup",
      title: "备份日程验证",
      allDay: true,
      eventDate: "2028-09-09",
      reminderOffsets: [0, 3],
    });
    const dq = await a.call("questions");
    await a.call("questions/" + dq.current.id + "/answer", { content: "A_PRIVATE_UNREVEALED" }, "PUT");

    // 未揭晓时 B 导出备份绝不包含 A 的未揭晓答案
    const exportB = await b.call("backup");
    assert.equal(JSON.stringify(exportB).includes("A_PRIVATE_UNREVEALED"), false);

    // A 导出备份包含日程、提醒偏好与本人答案
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "lavender" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "al.png");
    const up = await a.call("upload", form);
    const photo = await a.call("photos", { ...up, caption: "相册备份" });
    await a.call("review/album", { periodKey: "2026", coverPhotoId: photo.id, photoIds: [photo.id] }, "PUT");

    const exportA = await a.call("backup");
    assert.ok(exportA.calendarEvents.some(e => e.id === ev.id));
    assert.ok(exportA.eventReminderPrefs.some(p => p.eventId === ev.id));
    assert.ok(exportA.dailyAnswers.some(ans => ans.content === "A_PRIVATE_UNREVEALED"));
    assert.ok(exportA.reviewAlbums.some(al => al.periodKey === "2026"));

    // 删除日程和个人回答后通过备份恢复
    await a.call("calendar/events/" + ev.id, undefined, "DELETE");
    await a.call("questions/" + dq.current.id + "/answer", undefined, "DELETE");
    await a.call("backup", exportA, "POST");

    const restoredEv = await a.call("calendar/events/" + ev.id);
    assert.equal(restoredEv.title, "备份日程验证");
    assert.deepEqual(restoredEv.myReminderOffsets, [0, 3]);
    const restoredQ = await a.call("questions");
    assert.equal(restoredQ.current.myAnswer.content, "A_PRIVATE_UNREVEALED");
    assert.equal(restoredQ.current.revealed, false);
  });

  await t.test("T151-4: 单用户 SSE 连接上限保护自动淘汰最早连接", async () => {
    const controllers = [];
    const responses = [];
    try {
      for (let i = 0; i < 7; i++) {
        const ctrl = new AbortController();
        controllers.push(ctrl);
        const res = await fetch(url + "/api/events", {
          headers: { cookie: a.cookie },
          signal: ctrl.signal,
        });
        assert.equal(res.status, 200);
        responses.push(res);
      }
      // 第 7 条连接建立后，第 1 条连接应已被服务端主动关闭（流读取自然结束）
      const reader = responses[0].body.getReader();
      let done = false;
      for (let step = 0; step < 5 && !done; step++) {
        const chunk = await reader.read();
        done = chunk.done;
      }
      assert.equal(done, true, "超出单用户 SSE 上限时应自动关闭最早连接");
    } finally {
      for (const c of controllers) c.abort();
    }
  });
}
