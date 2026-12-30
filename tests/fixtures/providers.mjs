import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

export async function createProviders(t) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    const isModelsGet = req.method === "GET" && req.url.endsWith("/models");
    const body = isModelsGet
      ? {}
      : req.headers.host === "sctapi.ftqq.com"
        ? Object.fromEntries(new URLSearchParams(data))
        : data
          ? JSON.parse(data)
          : {};
    calls.push({ host: req.headers.host, path: req.url, auth: req.headers.authorization, body });
    const finish = (json, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(json));
    };
    switch (req.headers.host) {
      case "sctapi.ftqq.com":
        return finish({ code: 0, data: { errno: req.url.includes("reject") ? 40001 : 0 } });
      case "api.day.app":
        return finish({ code: body.device_key === "expired" ? 400 : 200 });
      case "ntfy.sh":
        return finish({ topic: body.topic, id: "event-id", event: "message" });
      case "model.example.test":
        if (isModelsGet) {
          if (req.headers.authorization === "Bearer sk-nomodels") return finish({}, 404);
          return finish({ data: [{ id: "gpt-4o-mini" }, { id: "deepseek-chat" }] });
        }
        if (body.model === "bad") return finish({ error: req.headers.authorization }, 401);
        if (body.model === "limit") return finish({}, 429);
        if (body.model === "empty") return finish({ choices: [] });
        if (body.model === "redirect") {
          res.writeHead(302, { Location: "https://other.example.test/redirect" });
          return res.end();
        }
        return finish({
          choices: [{ message: { content: "模型回复" } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        });
      case "other.example.test":
        return finish({
          choices: [{ message: { content: "备用模型回复" } }],
          usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
        });
      default: return finish({}, 404);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { calls, port: server.address().port };
}

export async function checkIntegrations(t, { a, b, stranger, prisma, user, calls }) {
  const save = input => a.call("integrations", input, "PATCH");
  const push = input => a.call("notify/test", input);
  const ai = input => a.call("ai/test", { channel: "ai", ...input });
  const configs = [
    { channel: "serverChan", value: "https://sctapi.ftqq.com/SCTtest_ABC.send" },
    { channel: "bark", value: "https://api.day.app/device_TEST/任意标题/内容?group=test" },
    { channel: "ntfy", value: "https://ntfy.sh/test-private-topic", token: "tk_sample" },
  ];
  const model = { channel: "ai", value: "https://model.example.test/v1/", model: "test", apiKey: "sk-demo-TEST" };
  const containsSecrets = /SCTtest_ABC|device_TEST|test-private-topic|tk_sample|sk-demo-TEST/;

  await t.test("三种推送链接分别测试，草稿不自动绑定，鉴别服务端业务失败", async () => {
    for (const input of configs) assert.equal((await push(input)).ok, true);
    assert.equal((await a.call("integrations")).serverChan, false);
    assert.equal(calls[0].path, "/SCTtest_ABC.send");
    assert.ok(calls[0].body.desp.includes("通知"));
    assert.equal(calls[1].path, "/push");
    assert.equal(calls[1].body.device_key, "device_TEST");
    assert.equal(calls[2].path, "/");
    assert.equal(calls[2].body.topic, "test-private-topic");
    assert.equal(calls[2].auth, "Bearer tk_sample");
    assert.equal((await push({ channel: "serverChan", value: "SCTreject" })).ok, false);
    assert.equal((await push({ channel: "bark", value: "https://api.day.app/expired" })).ok, false);
    for (const input of configs) assert.equal((await save(input))[input.channel], true);
    assert.equal((await a.call("notify/test", undefined, "POST")).ok, true);
    assert.equal((await b.call("integrations")).bark, false);
  });

  await t.test("个人 AI、真实业务调用、密钥隔离和测试失败不会误报成功", async () => {
    const before = calls.length;
    assert.ok((await ai(model)).ok);
    assert.equal(calls[before].body.messages[0].content, "Reply with OK.");
    assert.equal(calls[before].auth, "Bearer sk-demo-TEST");
    assert.equal(calls[before].path, "/v1/chat/completions");
    assert.equal((await a.call("integrations")).ai, null);
    const state = await save(model);
    assert.equal(state.ai.url, "https://model.example.test/v1/chat/completions");
    for (const name of ["bad", "empty", "limit", "redirect"]) {
      const result = await ai({ model: name });
      assert.equal(result.ok, false);
      assert.doesNotMatch(JSON.stringify(result), containsSecrets);
    }
    await a.call("ai/test", { channel: "ai", value: "https://other.example.test/v1", model: "test" }, "POST", 400);
    assert.ok(!calls.some(call => call.host === "other.example.test"));
    assert.equal((await a.call("ai/love-quote")).content, "模型回复");
    assert.equal((await a.call("ai/apology", { complaint: "test" })).source, "ai");
    assert.equal((await b.call("ai/love-quote")).source, "local");
    assert.equal((await b.call("ai/test", { channel: "ai" })).ok, false);
    for (const path of ["integrations", "auth/me", "profile", "backup"]) {
      assert.doesNotMatch(JSON.stringify(await a.call(path)), containsSecrets);
    }
    const row = await prisma.user.findUnique({ where: { id: user.id } });
    for (const field of ["serverChanKey", "barkConfig", "ntfyConfig", "aiConfig"]) {
      assert.match(row[field], /^v1:/);
      assert.doesNotMatch(row[field], containsSecrets);
    }
    assert.equal((await stranger.call("integrations")).ai, null);
  });

  await t.test("已保存配置可重复测试，AI 更换模型保留密钥且不向其他网址发送", async () => {
    await b.call("integrations", model, "PATCH");
    assert.ok((await b.call("ai/test", { channel: "ai" })).ok);
    assert.equal(calls.at(-1).auth, "Bearer sk-demo-TEST");
    const updated = await b.call("integrations", { channel: "ai", model: "gpt-5-test" }, "PATCH");
    assert.equal(updated.ai.model, "gpt-5-test");
    assert.ok((await b.call("ai/test", { channel: "ai" })).ok);
    assert.ok(calls.at(-1).body.max_completion_tokens > 0);
    assert.equal(calls.at(-1).body.temperature, undefined);
    await b.call("integrations", { channel: "ai", remove: true }, "PATCH");
    for (const input of configs.slice(1)) {
      await b.call("integrations", input, "PATCH");
      assert.ok((await b.call("notify/test", { channel: input.channel })).ok);
      await b.call("integrations", { channel: input.channel, remove: true }, "PATCH");
    }
  });

  await t.test("通知类型开关、默认隐私、预览、单渠道失效及解绑", async () => {
    const start = calls.length;
    const diary = await b.call("diaries", { content: "private note", privacy: "private" });
    await b.call("diaries/" + diary.id, undefined, "DELETE");
    await delay(80);
    assert.equal(calls.length, start);
    const message = await b.call("messages", { text: "PRIVATE_TEST" });
    for (let i = 0; calls.length < start + 3 && i < 50; i++) await delay(20);
    assert.equal(calls.length, start + 3);
    assert.doesNotMatch(JSON.stringify(calls.slice(start)), /PRIVATE_TEST/);
    await b.call("messages/" + message.id, undefined, "DELETE");
    await a.call("profile", { enabledNotifs: JSON.stringify({ message: false }) }, "PATCH");
    const silent = await b.call("messages", { text: "MUTED_TEST" });
    await b.call("messages/" + silent.id, undefined, "DELETE");
    await delay(80);
    assert.equal(calls.length, start + 3);
    await save({ pushPreview: true });
    await a.call("profile", { enabledNotifs: null }, "PATCH");
    await save({ channel: "bark", value: "https://api.day.app/expired" });
    const visible = await b.call("messages", { text: "PREVIEW_TEST" });
    for (let i = 0; calls.length < start + 6 && i < 50; i++) await delay(20);
    assert.equal(calls.length, start + 6);
    assert.ok(calls.slice(-3).every(c => JSON.stringify(c.body).includes("PREVIEW_TEST")));
    await b.call("messages/" + visible.id, undefined, "DELETE");
    for (const { channel } of [...configs, model]) assert.ok(!(await save({ channel, remove: true }))[channel]);
    assert.equal((await a.call("ai/love-quote")).source, "local");
    assert.equal((await a.call("integrations")).ntfy, false);
  });

  await t.test("拦截无效地址和非公网解析，兼容旧 SendKey", async () => {
    const count = calls.length;
    await b.call("integrations", { channel: "ntfy", value: "https://ntfy.sh/bad topic" }, "PATCH", 400);
    await b.call("integrations", { channel: "bark", value: "http://localhost/key" }, "PATCH", 400);
    assert.equal((await b.call("ai/test", { ...model, value: "https://private.example.test/v1" })).ok, false);
    assert.equal(calls.length, count);
    const partner = (await b.call("auth/me")).me;
    await prisma.user.update({ where: { id: partner.id }, data: { serverChanKey: "SCTlegacy" } });
    assert.ok((await b.call("notify/test", undefined, "POST")).ok);
    assert.equal(calls.at(-1).path, "/SCTlegacy.send");
    assert.equal((await a.call("notify/test", undefined, "POST", 429)), undefined);
    await b.call("profile", { serverChanKey: null }, "PATCH");
  });
}
