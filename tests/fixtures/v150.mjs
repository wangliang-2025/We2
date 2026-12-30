import assert from "node:assert/strict";
import sharp from "sharp";

export async function checkV150(t, { client, url }) {
  const a = client();
  const b = client();
  const password = "v150-password";
  const regA = await a.call("auth/register", {
    email: "v150-a@example.com",
    password,
    name: "V150-A",
    startDate: "2024-02-01",
  });
  await b.call("auth/join", {
    email: "v150-b@example.com",
    password,
    name: "V150-B",
    inviteCode: regA.couple.inviteCode,
  });

  await t.test("T150-1 & T150-2 & T150-3: PWA 清单、图标、严格 SW 与隐私缓存头", async () => {
    const manifestRes = await fetch(url + "/manifest.json");
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.start_url, "/");
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
    // 图标与名称不含伴侣信息
    assert.equal(JSON.stringify(manifest).includes("V150-A"), false);

    for (const p of ["/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"]) {
      const r = await fetch(url + p);
      assert.equal(r.status, 200, p + " should be served");
      assert.ok((r.headers.get("content-type") || "").includes("image/png"));
    }

    const swRes = await fetch(url + "/sw.js");
    assert.equal(swRes.status, 200);
    assert.ok((swRes.headers.get("cache-control") || "").includes("no-store"));
    const swText = await swRes.text();
    assert.ok(swText.includes("DENY_PREFIXES"));
    assert.ok(swText.includes("/api/"));
    assert.ok(swText.includes("/uploads/"));
    assert.ok(swText.includes("SKIP_WAITING"));

    // 离线页可匿名访问且不包含账号内容
    const offRes = await fetch(url + "/offline");
    assert.equal(offRes.status, 200);
    const offHtml = await offRes.text();
    assert.equal(offHtml.includes("V150-A"), false);

    // API 响应头明确禁止共享缓存
    const apiRes = await fetch(url + "/api/home-layout", { headers: { cookie: a.cookie } });
    assert.ok((apiRes.headers.get("cache-control") || "").includes("no-store"));
  });

  await t.test("T150-4: 个性化首页排序/隐藏隔离、并发冲突与非法 ID 过滤", async () => {
    const defA = await a.call("home-layout");
    assert.equal(defA.isDefault, true);
    assert.equal(defA.order.length, 12);

    // A 调整顺序并隐藏全部（含非法/重复 ID，应被过滤补全）
    const savedA = await a.call(
      "home-layout",
      {
        order: ["yearReview", "yearReview", "unknownCard", "loveQuote"],
        hidden: defA.order,
        baseVersion: 0,
      },
      "PUT"
    );
    assert.equal(savedA.version, 1);
    assert.equal(savedA.order[0], "yearReview");
    assert.equal(savedA.order[1], "loveQuote");
    assert.equal(savedA.order.includes("unknownCard"), false);
    assert.equal(savedA.order.length, 12);
    assert.equal(savedA.hidden.length, 12);

    // B 的布局不受 A 影响
    const viewB = await b.call("home-layout");
    assert.equal(viewB.isDefault, true);
    assert.equal(viewB.hidden.length, 0);

    // 旧 baseVersion=0 冲突返回 409
    await a.call("home-layout", { order: defA.order, hidden: [], baseVersion: 0 }, "PUT", 409);

    // 恢复默认
    const resetA = await a.call("home-layout", { reset: true }, "PUT");
    assert.equal(resetA.isDefault, true);
    assert.equal(resetA.hidden.length, 0);
  });

  await t.test("T150-5: 闰年二月、相恋首日与相恋前统计口径核对", async () => {
    // 相恋前（2024-01）相伴天数 = 0
    const before = await a.call("review?type=month&period=2024-01&scope=personal");
    assert.equal(before.stats.togetherDays, 0);

    // 2024-02 闰年二月且 startDate = 2024-02-01（首日计 1 天） -> 29 天
    const leap = await a.call("review?type=month&period=2024-02&scope=personal");
    assert.equal(leap.stats.togetherDays, 29);

    // 跨年 2025-12 = 31 天，2025 全年 = 365 天
    const dec = await a.call("review?type=month&period=2025-12&scope=personal");
    assert.equal(dec.stats.togetherDays, 31);
    const yr2025 = await a.call("review?type=year&period=2025&scope=personal");
    assert.equal(yr2025.stats.togetherDays, 365);

    // 校验 /api/year-review 旧契约兼容
    const legacy = await a.call("year-review?start=2024-01-01");
    assert.ok(typeof legacy.messages === "number" && typeof legacy.diaries === "number");
  });

  await t.test("T150-6: 回忆相册删除失效剔除、转私密重算与分享预览脱敏", async () => {
    const year = String(new Date().getFullYear());
    const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: "pink" } }).png().toBuffer();
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "rev.png");
    const up = await a.call("upload", form);
    const photo = await a.call("photos", { ...up, caption: "回忆照片" });
    const diary = await a.call("diaries", { title: "公开回忆", content: "秘密不再展示", privacy: "public" });
    await a.call("messages", { text: "SUPER_PRIVATE_CHAT_TEXT" });
    const place = await a.call("places", { name: "外滩", type: "visited", visitDate: `${year}-01-05` });
    await a.call("places/" + place.id, { latitude: 31.2304, longitude: 121.4737 }, "PATCH");

    await a.call("review/album", { periodKey: year, coverPhotoId: photo.id, photoIds: [photo.id] }, "PUT");

    // 转私密并删除照片进回收站后，share 预览自动剔除并重算
    await a.call("diaries/" + diary.id, { privacy: "private" }, "PATCH");
    await a.call("photos/" + photo.id, undefined, "DELETE");

    const share = await a.call(`review?type=year&period=${year}&scope=share`);
    assert.equal(share.stats.diaries, 0);
    assert.equal(share.stats.photos, 0);
    assert.equal(share.album.photoIds.length, 0);
    const raw = JSON.stringify(share);
    assert.equal(raw.includes("公开回忆"), false);
    assert.equal(raw.includes("SUPER_PRIVATE_CHAT_TEXT"), false);
    assert.equal(raw.includes("31.2304"), false);
  });

  await t.test("T150-7: 未开启 AI 授权与空周期返回诚实本地摘要", async () => {
    const empty = await a.call("review/summary", { type: "month", period: "2020-01", confirmed: true });
    assert.equal(empty.source, "local");
    assert.ok(empty.content.includes("暂无") || empty.content.includes("还没有"));

    // 未确认直接拒绝
    await a.call("review/summary", { type: "year", period: String(new Date().getFullYear()), confirmed: false }, "POST", 400);

    // 默认未开启 reviewSummary AI 授权，安全降级回本地摘要
    const res = await a.call("review/summary", {
      type: "year",
      period: String(new Date().getFullYear()),
      confirmed: true,
    });
    assert.equal(res.source, "local");
  });
}
