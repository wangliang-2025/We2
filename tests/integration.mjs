import { checkV13 } from "./fixtures/v13.mjs";
import { checkV131 } from "./fixtures/v131.mjs";
import { checkV132 } from "./fixtures/v132.mjs";
import { checkV133 } from "./fixtures/v133.mjs";
import { checkV134 } from "./fixtures/v134.mjs";
import { checkV135 } from "./fixtures/v135.mjs";
import { checkV140 } from "./fixtures/v140.mjs";
import { checkV141 } from "./fixtures/v141.mjs";
import { checkV142 } from "./fixtures/v142.mjs";
import { checkV150 } from "./fixtures/v150.mjs";
import { checkV151 } from "./fixtures/v151.mjs";
import { checkV161 } from "./fixtures/v161.mjs";
import { checkV170 } from "./fixtures/v170.mjs";
import { checkV171 } from "./fixtures/v171.mjs";
import { createProviders, checkIntegrations } from "./fixtures/providers.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";

test("生产构建 + 临时 SQLite 双人回归", async t => {
  const dir = mkdtempSync(join(tmpdir(), "we2-"));
  const db = join(dir, "test.db");
  writeFileSync(db, "");
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  listener.close();
  const url = "http://127.0.0.1:" + port;
  const providers = await createProviders(t);
  const env = {
    ...process.env, MOCK_PORT: String(providers.port), INTEGRATION_SECRET: "", NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port),
    HOME_TIMEZONE: "Asia/Shanghai", CRON_SECRET: randomBytes(32).toString("hex"),
    BACKUP_PART_SIZE_OVERRIDE: "12288",
    DATABASE_URL: "file:" + db, UPLOAD_DIR: join(dir, "uploads"),
    JWT_SECRET: randomBytes(32).toString("hex"), AI_API_KEY: "", NEXT_TELEMETRY_DISABLED: "1",
  };
  const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  let app;
  t.after(async () => {
    await prisma.$disconnect();
    if (app && app.exitCode == null) {
      app.kill();
      await once(app, "exit");
    }
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], { env });
  // 与 Dockerfile 保持一致：Next.js standalone 需携带 public 静态资源目录
  cpSync(join(process.cwd(), "public"), join(process.cwd(), ".next/standalone/public"), { recursive: true });
  app = spawn(process.execPath, ["--require", join(process.cwd(), "tests/integration-transport.cjs"), ".next/standalone/server.js"], { env, stdio: "inherit" });
  for (let i = 0; i < 100; i++) {
    if (await fetch(url + "/login").then(r => r.ok).catch(() => false)) break;
    await wait(100);
  }

  function client() {
    return {
      cookie: "",
      async call(path, data, method = data ? "POST" : "GET", status = 200) {
        const form = data instanceof FormData;
        const res = await fetch(url + "/api/" + path, {
          method, headers: { cookie: this.cookie, ...(!form && { "Content-Type": "application/json" }) },
          body: form ? data : JSON.stringify(data),
        });
        const cookie = res.headers.get("set-cookie");
        if (cookie) this.cookie = cookie.split(";")[0];
        const json = await res.json();
        assert.equal(res.status, status, path + " " + res.status + " " + (json.error || ""));
        assert.equal(json.ok, status === 200);
        return json.data;
      },
    };
  }

  const a = client(), b = client(), stranger = client(), other = client();
  const password = "test-password";
  const email = "Test@Example.com";
  const account = { email, password, name: "A" };
  await a.call("auth/me", undefined, "GET", 401);
  const { couple, user } = await a.call("auth/register", account);
  await b.call("auth/join", { ...account, email: "B@example.com", name: "B", inviteCode: couple.inviteCode });
  await stranger.call("auth/register", { ...account, email: "other@example.com" });
  await other.call("auth/login", { email: email.toLowerCase(), password });

  await t.test("资料与会话隔离", async () => {
    const profile = await a.call("profile");
    assert.equal(profile.me.id, user.id);
    assert.equal(profile.partner.name, "B");
    assert.ok(!("passwordHash" in profile.me) && !("recoveryHash" in profile.me));
    await other.call("auth/logout-all", {});
    await a.call("auth/me", undefined, "GET", 401);
    await a.call("auth/login", account);
    await a.call("profile", { secret: "shared" }, "PATCH");
    await a.call("auth/reset-password", { email, secret: "shared" }, "POST", 403);
  });

  await t.test("账号切换后阻止旧页面写入，资料校验失败不破坏原数据", async () => {
    const response = await fetch(url + "/api/profile", {
      method: "PATCH", headers: { cookie: b.cookie, "x-ld-viewer": user.id, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "stale" }),
    });
    assert.equal(response.status, 401);
    await b.call("profile", { name: "   " }, "PATCH", 400);
    assert.equal((await b.call("auth/me")).me.name, "B");
    await a.call("profile", { name: " New A ", cityB: "成都" }, "PATCH");
    assert.equal((await b.call("auth/me")).partner.name, "New A");
  });

  await t.test("双方打卡、备注及日期校验", async () => {
    const date = "2026-12-01";
    await Promise.all([a.call("moods", { date, mood: 1 }), b.call("moods", { date, mood: 5 })]);
    await b.call("moods", { date, note: "ok" });
    const [mine] = await a.call("moods");
    const [theirs] = await b.call("moods");
    assert.deepEqual([mine.yourMood, mine.theirMood, theirs.yourMood, theirs.theirMood], [1, 5, 5, 1]);
    await b.call("moods", { date, theirMood: 4 }, "POST", 403);
    await a.call("anniversaries", { date: "2026-02-29", name: "x" }, "POST", 400);
  });

  await t.test("日记权限、编辑和时间胶囊", async () => {
    const d = await a.call("diaries", { content: "private", privacy: "private" });
    assert.equal((await b.call("diaries")).length, 0);
    await a.call("diaries/" + d.id, { content: "edited", privacy: "public" }, "PATCH");
    assert.equal((await b.call("diaries"))[0].content, "edited");
    await b.call("diaries/" + d.id, {}, "DELETE", 403);
    await a.call("diaries", { content: "letter", privacy: "capsule" }, "POST", 400);
    const capsule = await a.call("diaries", { title: "secret", content: "letter", privacy: "capsule", unlockAt: "2099-01-01" });
    assert.equal(capsule.content, "");
    assert.equal((await b.call("diaries")).find(x => x.id === capsule.id).title, "");
    await a.call("diaries/" + capsule.id, { privacy: "public" }, "PATCH", 403);
    assert.deepEqual(await stranger.call("diaries"), []);
  });

  await t.test("图片上传、旧地址、分组、心愿和地图", async () => {
    const form = new FormData();
    const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: "pink" } }).png().toBuffer();
    form.append("file", new Blob([png], { type: "image/png" }), "test.png");
    const photo = await a.call("upload", form);
    for (const path of [photo.url, photo.thumbnail, photo.url.replace("/api/", "/")]) {
      const r = await fetch(url + path, { headers: { cookie: b.cookie } });
      assert.equal(r.headers.get("content-type"), "image/webp");
      assert.equal((await fetch(url + path, { headers: { cookie: stranger.cookie } })).status, 403);
    }
    const { id } = await a.call("photos", { ...photo, album: "summer" });
    await a.call("photos/" + id, { album: "", caption: "test" }, "PATCH");
    assert.equal((await b.call("photos"))[0].album, null);
    await a.call("wishes", { text: "travel", description: "sea", photo: photo.url });
    const [wish] = await b.call("wishes");
    assert.equal(wish.description, "sea");
    assert.equal(wish.photo, photo.url);
    const place = await b.call("places", { name: "beach" });
    await a.call("places/" + place.id, { latitude: 31, longitude: 121 }, "PATCH");
    assert.equal((await b.call("places"))[0].longitude, 121);
  });

  await t.test("心愿编辑保留完成日期，重复确认不反向切换", async () => {
    const [wish] = await a.call("wishes");
    const path = "wishes/" + wish.id;
    const done = await a.call(path, { done: true }, "PATCH");
    const again = await b.call(path, { done: true }, "PATCH");
    assert.ok(done.done && done.doneAt);
    assert.equal(again.doneAt, done.doneAt);
    const edited = await b.call(path, { text: "new", description: "", category: "food" }, "PATCH");
    assert.equal(edited.photo, wish.photo);
    assert.equal(edited.description, null);
    assert.equal(edited.doneAt, done.doneAt);
    await a.call(path, { text: "   " }, "PATCH", 400);
    await a.call(path, { category: "invalid" }, "PATCH", 400);
    await stranger.call(path, { done: false }, "PATCH", 404);
    assert.equal((await a.call(path, { done: false }, "PATCH")).doneAt, null);
  });

  await t.test("编辑地点保留标记，转换状态清理旧到访日期", async () => {
    const [place] = await b.call("places");
    const path = "places/" + place.id;
    const visited = await b.call(path, { name: "park", visitDate: "2026-10-03" }, "PATCH");
    assert.equal(visited.longitude, 121);
    await a.call(path, { visitDate: "2025-02-29" }, "PATCH", 400);
    const wanted = await a.call(path, { type: "wishlist" }, "PATCH");
    assert.equal(wanted.visitDate, null);
    assert.equal(wanted.latitude, 31);
    await stranger.call(path, { name: "no" }, "PATCH", 404);
    await b.call(path, { latitude: 90 }, "PATCH", 400);
  });

  await t.test("纪念日编辑和日期校验", async () => {
    const a1 = await a.call("anniversaries", { name: "first", date: "2098-01-01", repeat: false });
    const path = "anniversaries/" + a1.id;
    const edited = await b.call(path, { name: "changed", date: "2098-02-10" }, "PATCH");
    assert.equal(edited.repeat, false);
    assert.equal(edited.name, "changed");
    await b.call(path, { name: "   " }, "PATCH", 400);
    await b.call(path, { date: "2024-02-31" }, "PATCH", 400);
    await stranger.call(path, { name: "wrong" }, "PATCH", 404);
  });

  await t.test("吐槽双方权限、解决状态与重复提交", async () => {
    await a.call("complaints", { content: "abc", category: "bad" }, "POST", 400);
    const c = await a.call("complaints", { content: "test" });
    const path = "complaints/" + c.id;
    const apology = { action: "apologize", apology: "sorry" };
    await a.call(path, apology, "PATCH", 403);
    await b.call(path, { ...apology, apology: " " }, "PATCH", 400);
    await b.call(path, undefined, "DELETE", 403);
    assert.equal((await b.call(path, apology, "PATCH")).apology, "sorry");
    await b.call(path, apology, "PATCH", 409);
    await a.call(path, { action: "hammer" }, "PATCH", 409);
    await a.call(path, undefined, "DELETE");
  });

  await t.test("消息与日记翻页、真实统计、漂流瓶", async () => {
    const row = { coupleId: couple.id, authorId: user.id };
    await prisma.message.createMany({ data: Array.from({ length: 501 }, (_, i) => ({ ...row, text: String(i) })) });
    await prisma.diary.createMany({ data: Array.from({ length: 51 }, () => ({ ...row, title: "", content: "entry", mood: 3, privacy: "public" })) });
    await a.call("messages", { text: "latest" });
    const recent = await b.call("messages");
    assert.equal(recent.at(-1).text, "latest");
    const older = await b.call("messages?before=" + recent[0].id);
    assert.equal(new Set([...older, ...recent].map(m => m.id)).size, 502);
    const diaries = await b.call("diaries");
    const earlier = await b.call("diaries?before=" + diaries.at(-1).id);
    assert.equal(new Set([...diaries, ...earlier].map(d => d.id)).size, 53);
    assert.deepEqual((await b.call("auth/me")).counts, { messages: 502, diaries: 53 });
    await a.call("bottles", { text: "hello" });
    const pick = { action: "pick" };
    assert.equal((await a.call("bottles", pick)).picked, null);
    const results = await Promise.all([b.call("bottles", pick), b.call("bottles", pick)]);
    assert.equal(results.filter(r => r.picked).length, 1);
  });

  await t.test("双人实时连接与纪念日并发去重", async () => {
    const controller = new AbortController();
    const listen = async who => {
      const stream = await fetch(url + "/api/events", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        headers: { cookie: who.cookie },
      });
      const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      return async pattern => {
        while (!buffer.includes(pattern)) {
          const { value, done } = await reader.read();
          assert.ok(!done);
          buffer += value;
        }
        buffer = buffer.slice(buffer.indexOf(pattern) + pattern.length);
      };
    };
    try {
      const first = await listen(a);
      await first('"partnerOnline":false');
      const second = await listen(b);
      await second('"partnerOnline":true');
      await first('"online":true');
      const stroke = { x1: 1, y1: 1, x2: 40, y2: 40, width: 200, height: 200, color: "#ff8888", size: 4, erasing: false };
      await a.call("draw", { actions: [stroke, { clear: true }] });
      await second('"type":"draw"');
      await second('"clear":true');
      await a.call("draw", { actions: [{ ...stroke, width: 0 }] }, "POST", 400);
      const now = new Date();
      const format = date => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(date);
      for (const offset of [0, 1, 7, 8, 370]) {
        await a.call("anniversaries", { name: "event", date: format(new Date(+now + offset * 86400000)), repeat: offset === 370 });
      }
      await second('"type":"sync"');
      const checks = await Promise.all([a.call("anniversary-check", {}), b.call("anniversary-check", {})]);
      assert.equal(checks[0].claimed + checks[1].claimed, 3);
      await first('"type":"anniversary"');
      await second('"type":"anniversary"');
      await a.call("cron/anniversaries", undefined, "GET", 403);
      const cron = await fetch(url + "/api/cron/anniversaries", { headers: { "x-cron-secret": env.CRON_SECRET } });
      assert.equal((await cron.json()).data.claimed, 0);
    } finally { controller.abort(); }
  });

  await t.test("备份跨页完整、胶囊脱敏、同账号幂等恢复", async () => {
    const item = await a.call("anniversaries", { name: "test", date: "2026-12-31" });
    const diary = await a.call("diaries", { content: "restore me", privacy: "private" });
    const data = await a.call("backup");
    assert.equal(data.messages.length, 502);
    assert.equal(data.diaries.length, 54);
    assert.ok(!JSON.stringify(data).includes("letter"));
    assert.ok(!("secret" in data.profile));
    await b.call("backup", data, "POST", 400);
    await a.call("backup", { ...data, wishes: [] }, "POST", 400);
    await a.call("anniversaries/" + item.id, undefined, "DELETE");
    await a.call("diaries/" + diary.id, undefined, "DELETE");
    assert.equal((await a.call("backup", data)).restored, 2);
    assert.equal((await a.call("backup", data)).restored, 0);
    assert.equal((await b.call("auth/me")).counts.diaries, 53);
  });

  await t.test("跨页搜索及详情读取执行私密日记和时间胶囊权限", async () => {
    const search = (who, query) => who.call("diaries/search", { query });
    assert.equal((await search(a, "letter")).length, 0);
    assert.equal((await search(b, "secret")).length, 0);
    const [own] = await search(a, "restore me");
    assert.ok(own);
    await b.call("diaries/" + own.id, undefined, "GET", 404);
    assert.equal((await search(b, "restore me")).length, 0);
    const [publicItem] = await search(b, "EDITED");
    assert.ok(publicItem);
    assert.equal((await b.call("diaries/" + publicItem.id)).content, "edited");
    await stranger.call("diaries/" + publicItem.id, undefined, "GET", 404);
    assert.equal((await search(stranger, "edited")).length, 0);
    assert.equal((await search(a, "%")).length, 0);
  });

  await t.test("年度统计按起点和可见范围计算，不受分页限制", async () => {
    const path = "year-review?start=" + new Date(new Date().getFullYear(), 0, 1).toISOString();
    assert.deepEqual(await a.call(path), { messages: 502, diaries: 54 });
    assert.deepEqual(await b.call(path), { messages: 502, diaries: 53 });
    assert.deepEqual(await stranger.call(path), { messages: 0, diaries: 0 });
    assert.deepEqual(await a.call("year-review?start=2099-01-01"), { messages: 0, diaries: 0 });
    await a.call("year-review?start=invalid", undefined, "GET", 400);
  });

  await t.test("无效图片和空漂流瓶返回可处理的输入错误", async () => {
    const form = new FormData();
    form.append("file", new Blob(["not an image"], { type: "image/png" }), "invalid.png");
    await a.call("upload", form, "POST", 400);
    await a.call("bottles", { text: "   " }, "POST", 400);
  });

  await checkIntegrations(t, { a, b, stranger, prisma, user, calls: providers.calls });
  await checkV13(t, { client, prisma, url, calls: providers.calls });
  await checkV131(t, { client, prisma, url, uploadDir: env.UPLOAD_DIR });
  await checkV132(t, { client, prisma, url });
  await checkV133(t, { client, prisma, calls: providers.calls });
  await checkV134(t, { client, prisma });
  await checkV135(t, { client, url, dbPath: db, uploadDir: env.UPLOAD_DIR, jwtSecret: env.JWT_SECRET, cronSecret: env.CRON_SECRET });
  await checkV140(t, { client, prisma });
  await checkV141(t, { client, prisma });
  await checkV142(t, { client, prisma });
  await checkV150(t, { client, url });
  await checkV151(t, { client, url });
  await checkV161(t, { client });
  await checkV170(t, { client, url });
  await checkV171(t, { client, url });

  await t.test("找回密码、旧登录失效与账号注销", async () => {
    const { code } = await a.call("auth/recovery-code", { password });
    const { newPassword } = await a.call("auth/reset-password", { email, code });
    await other.call("auth/me", undefined, "GET", 401);
    await a.call("auth/reset-password", { email, code }, "POST", 403);
    await a.call("auth/login", { email, password: newPassword });
    await b.call("messages", { text: "bye" });
    await b.call("auth/delete-account", { confirm: "DELETE" });
    assert.equal((await a.call("auth/me")).partner, null);
    await a.call("auth/delete-account", { confirm: "DELETE" });
    assert.ok(await stranger.call("auth/me"));
  });
});
