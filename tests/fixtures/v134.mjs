import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

function extractI18nKeys(file) {
  const src = readFileSync(file, "utf8");
  return new Set([...src.matchAll(/^\s*["']?([a-zA-Z0-9_.-]+)["']?\s*:/gm)].map(m => m[1]));
}

export async function checkV134(t, { client, prisma }) {
  const a = client(), b = client(), stranger = client();
  const password = "v134-password";
  const regA = await a.call("auth/register", { email: "v134a@example.test", password, name: "V134A" });
  const coupleId = regA.couple.id;
  await b.call("auth/join", { email: "v134b@example.test", password, name: "V134B", inviteCode: regA.couple.inviteCode });
  await stranger.call("auth/register", { email: "v134s@example.test", password, name: "V134S" });

  await t.test("T134-2 同毫秒记录与游标删除后的稳定 (createdAt, id) 组合翻页", async () => {
    // 写入同毫秒 65 条照片（跨页 > 60）与同毫秒 55 条公开/私密日记
    const sameTime = new Date("2025-06-15T12:00:00.000Z");
    await prisma.photo.createMany({
      data: Array.from({ length: 65 }, (_, i) => ({
        id: `p_same_${String(i).padStart(3, "0")}`,
        coupleId,
        authorId: regA.user.id,
        url: `/api/uploads/${coupleId}/p${i}.webp`,
        caption: `same-ms-photo-${i}`,
        album: "Perf",
        createdAt: sameTime,
      })),
    });

    const p1 = await a.call("photos");
    assert.equal(p1.length, 60);
    const pivotPhoto = p1.at(-1);
    // 模拟删除当前游标边界记录后再续翻
    await prisma.photo.delete({ where: { id: pivotPhoto.id } });
    const p2 = await a.call(`photos?before=${pivotPhoto.id}&beforeAt=${encodeURIComponent(pivotPhoto.createdAt)}`);
    assert.equal(p2.length, 5);
    const collected = new Set([...p1.slice(0, -1).map(p => p.id), ...p2.map(p => p.id)]);
    assert.equal(collected.size, 64);

    // 验证日记权限过滤不会被游标 OR 覆盖
    await prisma.diary.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        id: `d_same_${String(i).padStart(3, "0")}`,
        coupleId,
        authorId: regA.user.id,
        title: `diary-${i}`,
        content: `body-${i}`,
        mood: 4,
        privacy: i % 2 === 0 ? "private" : "public",
        createdAt: sameTime,
      })),
    });
    const bFirst = await b.call("diaries");
    assert.ok(bFirst.every(d => d.privacy === "public"), "partner must never see private diaries");
    const bPivot = bFirst.at(-1);
    const bNext = await b.call(`diaries?before=${bPivot.id}&beforeAt=${encodeURIComponent(bPivot.createdAt)}`);
    assert.ok(bNext.every(d => d.privacy === "public"), "partner must never see private diaries after cursor");
  });

  await t.test("T134-3 断线新增超过 500 条消息时按 (since, sinceId) 分批追平无漏项", async () => {
    const anchor = await a.call("messages", { text: "anchor-msg" });
    const sameTs = new Date(Date.parse(anchor.createdAt) + 100);
    await prisma.message.createMany({
      data: Array.from({ length: 650 }, (_, i) => ({
        id: `m_burst_${String(i).padStart(4, "0")}`,
        coupleId,
        authorId: regA.user.id,
        text: `burst-${i}`,
        type: "text",
        createdAt: sameTs,
      })),
    });

    // 模拟前端 syncMessages 分批增量拉取（每批 500 条）
    const pulled = [];
    let cursorAt = anchor.createdAt;
    let cursorId = anchor.id;
    for (let round = 0; round < 4; round++) {
      const batch = await b.call(`messages?since=${encodeURIComponent(cursorAt)}&sinceId=${encodeURIComponent(cursorId)}`);
      if (!batch.length) break;
      pulled.push(...batch);
      const tail = batch.at(-1);
      cursorAt = tail.createdAt;
      cursorId = tail.id;
      if (batch.length < 500) break;
    }
    assert.equal(pulled.length, 650);
    assert.equal(new Set(pulled.map(m => m.id)).size, 650);
  });

  await t.test("T134-1 列表与搜索延迟基线 + 索引查询计划 + 双语键名 100% 对称", async () => {
    const listTimes = [];
    const searchTimes = [];
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now();
      await a.call("messages");
      listTimes.push(performance.now() - t0);
      const t1 = performance.now();
      await a.call("diaries/search", { query: "diary" });
      searchTimes.push(performance.now() - t1);
    }
    listTimes.sort((x, y) => x - y);
    searchTimes.sort((x, y) => x - y);
    const p95List = listTimes[Math.min(listTimes.length - 1, Math.ceil(listTimes.length * 0.95) - 1)];
    const p95Search = searchTimes[Math.min(searchTimes.length - 1, Math.ceil(searchTimes.length * 0.95) - 1)];
    assert.ok(p95List < 500, `list P95 ${p95List.toFixed(1)}ms should be < 500ms`);
    assert.ok(p95Search < 1000, `search P95 ${p95Search.toFixed(1)}ms should be < 1000ms`);

    const plan = await prisma.$queryRawUnsafe(
      `EXPLAIN QUERY PLAN SELECT id FROM "Message" WHERE coupleId = '${coupleId}' ORDER BY createdAt DESC, id DESC LIMIT 500`
    );
    const planText = plan.map(r => String(r.detail ?? "")).join(" | ");
    assert.ok(planText.includes("INDEX"), `expected indexed plan, got ${planText}`);

    // 双语词条键名对称检查
    const zh = extractI18nKeys(join(process.cwd(), "src/i18n/zh.ts"));
    const en = extractI18nKeys(join(process.cwd(), "src/i18n/en.ts"));
    const missingInEn = [...zh].filter(k => !en.has(k));
    const missingInZh = [...en].filter(k => !zh.has(k));
    assert.deepEqual(missingInEn, [], `missing in en.ts: ${missingInEn.join(", ")}`);
    assert.deepEqual(missingInZh, [], `missing in zh.ts: ${missingInZh.join(", ")}`);
    assert.deepEqual(await stranger.call("diaries/search", { query: "diary" }), []);
  });
}
