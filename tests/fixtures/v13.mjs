import assert from "node:assert/strict";
import { fromBufferPromise } from "yauzl";
import { buffer } from "node:stream/consumers";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";

export async function checkV13(t, { client, prisma, url, calls }) {
  const a = client(), b = client(), c = client();
  const password = "testing123";
  const first = { password, email: "v13a@example.test", name: "A" };
  const second = { password, email: "v13b@example.test", name: "B" };
  const { user, couple } = await a.call("auth/register", first);
  await c.call("auth/register", { ...first, email: "v13c@example.test" });
  const zip = async (who, query = "", status = 200) => {
    const res = await fetch(url + "/api/backup/zip" + query, { headers: { cookie: who.cookie } });
    assert.equal(res.status, status);
    if (!res.ok) return;
    const bytes = Buffer.from(await res.arrayBuffer());
    const entries = new Map();
    const input = await fromBufferPromise(bytes, { lazyEntries: true });
    for await (const entry of input.eachEntry()) entries.set(entry.fileName, await buffer(await input.openReadStreamPromise(entry)));
    input.close();
    return { bytes, entries, data: JSON.parse(entries.get("records.json")) };
  };

  await t.test("邀请码轮换、到期和双人空间保护", async () => {
    await a.call("relationship", { action: "rotate" });
    await b.call("auth/join", { ...second, inviteCode: couple.inviteCode }, "POST", 404);
    const { inviteCode } = (await a.call("auth/me")).couple;
    await prisma.couple.update({ where: { id: couple.id }, data: { inviteExpiresAt: new Date(1) } });
    await b.call("auth/join", { ...second, inviteCode }, "POST", 404);
    await a.call("relationship", { action: "rotate" });
    await b.call("auth/join", { ...second, inviteCode: (await a.call("auth/me")).couple.inviteCode });
    await a.call("auth/delete-account", { confirm: "DELETE" }, "POST", 409);
  });

  await t.test("草稿与回收站隔离，私密日记恢复，过期、彻底删除和跨空间访问", async () => {
    const draft = { title: "private title", content: "personal draft", weather: "", mood: 4, privacy: "private", unlockAt: "" };
    await a.call("diaries/draft", draft, "PUT");
    assert.deepEqual(await a.call("diaries/draft"), draft);
    assert.equal(await b.call("diaries/draft"), null);
    await a.call("diaries/draft", undefined, "DELETE");
    await a.call("diaries/draft", draft, "PUT");
    const diary = await a.call("diaries", draft);
    assert.equal(await a.call("diaries/draft"), null);
    await a.call("diaries/draft?key=" + diary.id, draft, "PUT");
    await a.call("diaries/" + diary.id, { content: draft.content }, "PATCH");
    assert.equal(await a.call("diaries/draft?key=" + diary.id), null);
    await a.call("diaries/" + diary.id, undefined, "DELETE");
    const [item] = await a.call("trash");
    assert.deepEqual(await b.call("trash"), []);
    await b.call("trash", { id: item.id, action: "restore" }, "POST", 404);
    await a.call("trash", { id: item.id, action: "restore" });
    assert.equal((await a.call("diaries"))[0].content, draft.content);
    assert.deepEqual(await b.call("diaries"), []);
    const wish = await b.call("wishes", { text: "travel" });
    await b.call("wishes/" + wish.id, undefined, "DELETE");
    const [w] = await a.call("trash");
    await c.call("trash", { id: w.id, action: "restore" }, "POST", 404);
    await a.call("trash", { id: w.id, action: "purge" }, "POST", 403);
    await a.call("trash", { id: w.id, action: "restore" });
    await b.call("wishes/" + wish.id, undefined, "DELETE");
    await prisma.trash.updateMany({ where: { coupleId: couple.id }, data: { expiresAt: new Date(0) } });
    assert.deepEqual(await b.call("trash"), []);
    const locked = await a.call("diaries", { ...draft, privacy: "capsule", unlockAt: "2099-05-05" });
    await a.call("diaries/" + locked.id, undefined, "DELETE");
    assert.ok(!JSON.stringify(await b.call("trash")).includes("private title"));
  });

  await t.test("原图及 ZIP 导出、签名校验、删除后恢复和重复导入", async () => {
    const form = new FormData();
    const png = await sharp({ create: { width: 35, height: 14, channels: 3, background: "white" } }).png().toBuffer();
    form.append("file", new Blob([png], { type: "image/png" }), "photo.png");
    form.append("original", "true");
    const file = await a.call("upload", form);
    const photo = await a.call("photos", file);
    const data = await zip(a);
    const original = [...data.entries.keys()].find(k => k.endsWith(".original"));
    assert.deepEqual(data.entries.get(original), png);
    assert.ok(!(await zip(b)).entries.has(original));
    const restore = async (who, body, status = 200) => {
      const r = await fetch(url + "/api/backup/zip", { method: "POST", headers: { cookie: who.cookie }, body });
      const payload = await r.json();
      assert.equal(r.status, status, payload.error);
      return payload.data;
    };
    await restore(b, data.bytes, 400);
    await restore(a, Buffer.from("invalid"), 400);
    const edited = Buffer.from(data.bytes);
    edited[edited.indexOf(png) + 4] ^= 1;
    await restore(a, edited, 400);
    await a.call("photos/" + photo.id, undefined, "DELETE");
    const record = (await a.call("trash")).find(x => x.kind === "photo");
    await a.call("trash", { id: record.id, action: "purge" });
    assert.equal((await fetch(url + file.url, { headers: { cookie: a.cookie } })).status, 404);
    assert.equal((await restore(a, data.bytes)).restored, 1);
    assert.equal((await restore(a, data.bytes)).restored, 0);
    assert.equal((await fetch(url + file.url, { headers: { cookie: a.cookie } })).status, 200);
  });

  await t.test("相册分页、跨页搜索、版本同步与跨设备已读进度", async () => {
    const before = await a.call("auth/me");
    const rows = Array.from({ length: 65 }, (_, n) => ({
      coupleId: couple.id, authorId: user.id, caption: "old_" + n, album: "2023", createdAt: new Date(1000 + n), url: "example",
    }));
    await prisma.photo.createMany({ data: rows });
    const page = await b.call("photos");
    assert.equal(page.length, 60);
    assert.equal((await b.call("photos?before=" + page.at(-1).id)).length, 6);
    assert.equal((await a.call("photos/search", { query: "old_0" })).length, 1);
    const after = await a.call("auth/me");
    assert.equal(after.photos, 66);
    assert.equal(after.albums.find(x => x.album === "2023")._count, 65);
    assert.equal(after.versions.photos, before.versions.photos + 65);
    assert.equal(after.versions.diaries, before.versions.diaries);
    const other = client();
    await other.call("auth/login", first);
    const one = await b.call("messages", { text: "1" });
    const two = await b.call("messages", { text: "2" });
    assert.equal((await other.call("auth/me")).unread, 2);
    await a.call("messages/read", { id: two.id });
    await other.call("messages/read", { id: one.id });
    assert.equal((await other.call("auth/me")).unread, 0);
    assert.equal((await a.call("auth/me")).readId, two.id);
    await c.call("messages/read", { id: two.id }, "POST", 404);
    await prisma.photo.deleteMany({ where: { coupleId: couple.id, url: "example" } });
  });

  await t.test("AI 每日复用、手动请求和本地模式不产生额外请求", async () => {
    await a.call("integrations", { channel: "ai", value: "https://model.example.test/v1", model: "test", apiKey: "sk-demo" }, "PATCH");
    const start = calls.length;
    await Promise.all([a.call("ai/love-quote"), a.call("ai/love-quote")]);
    assert.equal((await a.call("ai/love-quote")).source, "ai");
    assert.equal(calls.length, start + 1);
    await a.call("integrations", { aiMode: "manual" }, "PATCH");
    assert.equal((await a.call("ai/love-quote")).source, "local");
    assert.equal((await a.call("ai/love-quote?manual=1")).source, "ai");
    await a.call("integrations", { aiMode: "local" }, "PATCH");
    await a.call("ai/apology", { complaint: "ok" });
    assert.equal(calls.length, start + 2);
  });

  await t.test("周年日自动提醒与按渠道独立补发", async () => {
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
    const startDate = String(Number(today.slice(0,4)) - 4) + today.slice(4);
    await a.call("profile", { startDate }, "PATCH");
    await a.call("integrations", { channel: "bark", value: "https://api.day.app/expired" }, "PATCH");
    await a.call("integrations", { channel: "ntfy", value: "https://ntfy.sh/notice" }, "PATCH");
    assert.equal((await a.call("anniversary-check", {})).claimed, 1);
    assert.equal((await b.call("anniversary-check", {})).claimed, 0);
    const records = await a.call("deliveries");
    const retry = records.find(x => x.channel === "bark");
    assert.equal(retry.state, "retry");
    assert.equal(records.find(x => x.channel === "ntfy").state, "accepted");
    await b.call("deliveries", { id: retry.id }, "POST", 409);
    const count = calls.length;
    await prisma.delivery.update({ where: { id: retry.id }, data: { retryAt: new Date(1) } });
    await a.call("deliveries", {});
    await delay(10);
    assert.equal(calls.length, count + 1);
    assert.equal(calls.at(-1).host, "api.day.app");
    assert.equal((await a.call("deliveries")).find(x => x.id === retry.id).attempts, 2);
  });

  await t.test("双方同意、旧会话撤销、归档只读与新成员隔离", async () => {
    await a.call("relationship", { action: "request", password });
    await a.call("relationship", { action: "accept", password }, "POST", 409);
    await b.call("relationship", { action: "cancel" });
    await a.call("relationship", { action: "request", password });
    await b.call("relationship", { action: "accept", password });
    await a.call("auth/me", undefined, "GET", 401);
    await a.call("auth/login", first);
    await b.call("auth/login", second);
    assert.deepEqual(await a.call("diaries"), []);
    assert.deepEqual(await b.call("messages"), []);
    const query = "?archive=" + couple.id;
    assert.equal((await zip(a, query)).data.diaries.length, 1);
    assert.equal((await zip(b, query)).data.diaries.length, 0);
    await c.call("relationship", { action: "join", code: (await a.call("auth/me")).couple.inviteCode, password });
    await c.call("auth/login", { email: "v13c@example.test", password });
    assert.deepEqual(await c.call("photos"), []);
    await zip(c, query, 404);
    await b.call("auth/delete-account", { confirm: "DELETE" });
    assert.ok(await a.call("auth/me"));
  });
}
