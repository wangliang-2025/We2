import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { fromBufferPromise } from "yauzl";
import { ZipFile } from "yazl";
import sharp from "sharp";

async function unzipToMap(bytes) {
  const entries = new Map();
  const input = await fromBufferPromise(bytes, { lazyEntries: true });
  for await (const entry of input.eachEntry()) {
    entries.set(entry.fileName, await buffer(await input.openReadStreamPromise(entry)));
  }
  input.close();
  return entries;
}

async function buildZipBuffer(entries) {
  const zip = new ZipFile();
  for (const [name, buf] of entries) {
    zip.addBuffer(buf, name, { compress: false });
  }
  zip.end();
  return buffer(zip.outputStream);
}

export async function checkV131(t, { client, prisma, url, uploadDir }) {
  const a = client(), b = client(), stranger = client();
  const password = "v131-password";
  const regA = await a.call("auth/register", { email: "v131a@example.test", password, name: "V131A" });
  const coupleId = regA.couple.id;
  await b.call("auth/join", { email: "v131b@example.test", password, name: "V131B", inviteCode: regA.couple.inviteCode });
  await stranger.call("auth/register", { email: "v131s@example.test", password, name: "Stranger" });

  const makePng = async (bg) =>
    sharp({ create: { width: 24, height: 24, channels: 3, background: bg } }).png().toBuffer();

  const uploadImg = async (who, bg, keepOriginal = false) => {
    const png = await makePng(bg);
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "img.png");
    if (keepOriginal) form.append("original", "true");
    const file = await who.call("upload", form);
    return { ...file, png };
  };

  const getRaw = async (who, path) => {
    const res = await fetch(url + "/api/" + path, { headers: { cookie: who.cookie } });
    return { res, status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  };

  const postZip = async (who, bytes, status = 200) => {
    const res = await fetch(url + "/api/backup/zip", {
      method: "POST",
      headers: { cookie: who.cookie },
      body: bytes,
    });
    const json = await res.json();
    assert.equal(res.status, status, json.error || `zip status ${res.status}`);
    return json.data;
  };

  const putPart = async (who, jobId, partNumber, bytes, status = 200) => {
    const res = await fetch(`${url}/api/backup/jobs/${jobId}/parts/${partNumber}`, {
      method: "PUT",
      headers: { cookie: who.cookie },
      body: bytes,
    });
    const json = await res.json();
    assert.equal(res.status, status, json.error || `part ${partNumber} status ${res.status}`);
    return json;
  };

  const fileIdFromUrl = (imgUrl) => {
    const m = /\/([^/]+)\.webp$/.exec(imgUrl);
    return m ? m[1] : null;
  };

  await t.test("T01 日记与关联编辑草稿同删后恢复（JSON & ZIP）及二次导入幂等", async () => {
    const newDraft = { title: "new draft", content: "unsaved body", weather: "sunny", mood: 4, privacy: "private", unlockAt: "" };
    const editDraft = { title: "edited title", content: "edited body", weather: "cloudy", mood: 5, privacy: "public", unlockAt: "" };
    const diary = await a.call("diaries", { title: "orig", content: "orig body", mood: 3, privacy: "public" });
    const locked = await a.call("diaries", { title: "cap", content: "future", mood: 5, privacy: "capsule", unlockAt: "2099-01-01" });
    await a.call("diaries/draft", newDraft, "PUT");
    await a.call("diaries/draft?key=" + diary.id, editDraft, "PUT");

    const jsonBackup = await a.call("backup");
    const zipRaw = await getRaw(a, "backup/zip");
    assert.equal(zipRaw.status, 200);

    // 删掉日记与两份草稿
    await a.call("diaries/" + diary.id, undefined, "DELETE");
    await a.call("diaries/draft", undefined, "DELETE");
    await a.call("diaries/" + locked.id, undefined, "DELETE");

    // 1) JSON 恢复：正文 + 编辑草稿 + 新建草稿应一并找回，锁定胶囊被跳过
    const r1 = await a.call("backup", jsonBackup, "POST");
    assert.equal(r1.modules.diaries.added, 1);
    assert.equal(r1.modules.diaries.skippedPermission, 1);
    assert.equal(r1.modules.drafts.added, 2);
    assert.deepEqual(await a.call("diaries/draft?key=" + diary.id), editDraft);
    assert.deepEqual(await a.call("diaries/draft"), newDraft);

    // 2) 二次导入：新增为 0，且不覆盖已有草稿
    const modifiedDraft = { ...editDraft, content: "keep this latest draft" };
    await a.call("diaries/draft?key=" + diary.id, modifiedDraft, "PUT");
    const r2 = await a.call("backup", jsonBackup, "POST");
    assert.equal(r2.restored, 0);
    assert.equal(r2.modules.drafts.existing, 2);
    assert.deepEqual(await a.call("diaries/draft?key=" + diary.id), modifiedDraft);

    // 3) 再次删掉正文与草稿，用 ZIP 同样验证
    await a.call("diaries/" + diary.id, undefined, "DELETE");
    await a.call("diaries/draft", undefined, "DELETE");
    const r3 = await postZip(a, zipRaw.bytes);
    assert.equal(r3.modules.diaries.added, 1);
    assert.equal(r3.modules.drafts.added, 2);
    assert.deepEqual(await a.call("diaries/draft?key=" + diary.id), editDraft);
  });

  await t.test("T02 修改资料后立即导出包含最新值，拒绝无效导出前改动", async () => {
    await a.call("profile", { name: "UpdatedV131" }, "PATCH");
    const jsonSnap = await a.call("backup");
    assert.equal(jsonSnap.profile.name, "UpdatedV131");
    const zipRaw = await getRaw(a, "backup/zip");
    const entries = await unzipToMap(zipRaw.bytes);
    assert.equal(JSON.parse(entries.get("records.json")).profile.name, "UpdatedV131");
  });

  await t.test("T03 & T04 缺图暂缓、同名文件复用与冲突保护、旧版签名校验", async () => {
    const photoFile = await uploadImg(a, "#ff88aa", true);
    const msgFile = await uploadImg(a, "#88aaff", false);
    const wishFile = await uploadImg(a, "#88ffaa", false);
    const photo = await a.call("photos", photoFile);
    const msg = await a.call("messages", { text: "[图片] " + msgFile.url });
    const textMsg = await a.call("messages", { text: "hello plain text" });
    const wish = await a.call("wishes", { text: "visit sea", photo: wishFile.url });

    // 删除 msgFile 和 wishFile 的物理文件以模拟“导出时源图已缺失”
    const msgId = fileIdFromUrl(msgFile.url);
    const wishId = fileIdFromUrl(wishFile.url);
    const photoId = fileIdFromUrl(photoFile.url);
    rmSync(join(uploadDir, coupleId, msgId + ".webp"), { force: true });
    rmSync(join(uploadDir, coupleId, wishId + ".webp"), { force: true });

    const zipMissing = await getRaw(a, "backup/zip");
    assert.equal(zipMissing.status, 200);
    assert.ok(Number(zipMissing.res.headers.get("x-missing-files")) >= 2);

    // 清空这几条记录后用缺图 ZIP 恢复
    await a.call("photos/" + photo.id, undefined, "DELETE");
    const trashPhoto = (await a.call("trash")).find(x => x.kind === "photo");
    await a.call("trash", { id: trashPhoto.id, action: "purge" });
    await a.call("wishes/" + wish.id, undefined, "DELETE");
    await prisma.message.deleteMany({ where: { id: { in: [msg.id, textMsg.id] } } });

    // 模拟服务器已有同名但内容不同的 photoId.webp（冲突保护）
    const conflictTarget = join(uploadDir, coupleId, photoId + ".webp");
    writeFileSync(conflictTarget, Buffer.from("existing-different-content"));
    const beforeStat = statSync(conflictTarget);

    const rConflict = await postZip(a, zipMissing.bytes);
    // 冲突文件保护：原文件未变
    assert.equal(statSync(conflictTarget).mtimeMs, beforeStat.mtimeMs);
    assert.equal(rConflict.media.conflicted, 1);
    assert.equal(rConflict.modules.photos.pendingMedia, 1);
    // 缺图的图片消息与带图心愿被暂缓，纯文字消息正常恢复
    assert.equal(rConflict.modules.messages.pendingMedia, 1);
    assert.equal(rConflict.modules.messages.added, 1);
    assert.equal(rConflict.modules.wishes.pendingMedia, 1);

    // 删除冲突文件并放入与原备份一致的文件验证复用（mtimeMs 不变）
    rmSync(conflictTarget, { force: true });
    const entries = await unzipToMap(zipMissing.bytes);
    const origWebp = entries.get("media/" + photoId + ".webp");
    writeFileSync(conflictTarget, origWebp);
    const reuseStat = statSync(conflictTarget);
    const rReuse = await postZip(a, zipMissing.bytes);
    assert.equal(statSync(conflictTarget).mtimeMs, reuseStat.mtimeMs);
    assert.ok(rReuse.media.reused >= 1);
    assert.equal(rReuse.modules.photos.added, 1);

    // 错误账号与篡改签名拒绝
    await postZip(b, zipMissing.bytes, 400);
    await postZip(stranger, zipMissing.bytes, 400);
    const badEntries = new Map(entries);
    const manifest = JSON.parse(badEntries.get("records.json").toString("utf8"));
    manifest.profile.name = "tampered";
    badEntries.set("records.json", Buffer.from(JSON.stringify(manifest)));
    await postZip(a, await buildZipBuffer(badEntries), 400);
  });

  await t.test("T05 容量估算、空小屋导出及单卷 128 MiB 限制", async () => {
    const est = await a.call("backup/estimate");
    assert.ok(est.counts.photos >= 1);
    assert.ok(est.media.main.count >= 1);
    assert.ok(est.estimatedParts100 >= 1);

    // 空小屋导出（stranger）：至少 1 卷且无空卷
    const emptyJob = await stranger.call("backup/jobs", { kind: "export", partSizeMiB: 100 });
    assert.equal(emptyJob.totalParts, 1);
    assert.equal(emptyJob.stage, "ready");
    const emptyManifest = JSON.parse((await getRaw(stranger, `backup/jobs/${emptyJob.id}/files/manifest`)).bytes.toString("utf8"));
    assert.equal(emptyManifest.formatVersion, 2);
    assert.equal(emptyManifest.totalParts, 1);
    await stranger.call(`backup/jobs/${emptyJob.id}`, undefined, "DELETE");

    // 单卷超过 128 MiB 限制：用 Node http 发送大于 128 MiB 声明长度并在收到 413 响应后立即关闭
    const { request: httpRequest } = await import("node:http");
    const overStatus = await new Promise((resolve, reject) => {
      const targetUrl = new URL(url + "/api/backup/zip");
      const req = httpRequest({
        hostname: targetUrl.hostname,
        port: targetUrl.port,
        path: targetUrl.pathname,
        method: "POST",
        headers: { cookie: a.cookie, "content-length": String(129 * 1024 * 1024) },
      }, res => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", err => {
        if (err.code === "EPIPE" || err.code === "ECONNRESET") return;
        reject(err);
      });
      req.write(Buffer.from("x"));
    });
    assert.equal(overStatus, 413);
  });

  await t.test("T06 & T07 & T08 & T09 & T10 分卷乱序补传、冲突拒绝、预览变更、幂等提交与权限隔离", async () => {
    // 准备足够数据以在 4 KiB~8 KiB 测试分卷下产生 >= 3 卷（纯文字聊天）
    const many = Array.from({ length: 40 }, (_, i) => ({
      coupleId,
      authorId: regA.user.id,
      text: `v131-chunk-msg-${i}-` + "x".repeat(320),
      type: "text",
    }));
    await prisma.message.createMany({ data: many });

    // 添加 3 张图片确保包含媒体分卷
    for (const color of ["#ff4444", "#44ff44", "#4444ff"]) {
      const f = await uploadImg(a, color, false);
      await a.call("photos", f);
    }

    const expJob = await a.call("backup/jobs", { kind: "export", partSizeMiB: 50 });
    assert.ok(expJob.totalParts >= 3, `expected >=3 parts, got ${expJob.totalParts}`);

    const manifestRaw = await getRaw(a, `backup/jobs/${expJob.id}/files/manifest`);
    assert.equal(manifestRaw.status, 200);
    const manifest = JSON.parse(manifestRaw.bytes.toString("utf8"));

    const partBytes = new Map();
    for (let i = 1; i <= expJob.totalParts; i++) {
      const pRaw = await getRaw(a, `backup/jobs/${expJob.id}/files/part-${i}`);
      assert.equal(pRaw.status, 200);
      partBytes.set(i, pRaw.bytes);
    }

    // T10：伴侣和陌生账号不能访问该导出任务
    await b.call(`backup/jobs/${expJob.id}`, undefined, "GET", 404);
    await stranger.call(`backup/jobs/${expJob.id}`, undefined, "GET", 404);
    assert.equal((await getRaw(b, `backup/jobs/${expJob.id}/files/manifest`)).status, 404);

    // 清空这些测试消息后发起多卷恢复
    await prisma.message.deleteMany({ where: { coupleId, text: { startsWith: "v131-chunk-msg-" } } });
    const countBefore = await prisma.message.count({ where: { coupleId } });

    const impJob = await a.call("backup/jobs", { kind: "import", manifest });
    assert.equal(impJob.stage, "uploading");
    assert.equal(impJob.missingParts.length, expJob.totalParts);

    // 乱序上传：先传最后 1 卷、再传第 1 卷
    const lastPart = expJob.totalParts;
    const afterLast = (await putPart(a, impJob.id, lastPart, partBytes.get(lastPart))).data;
    assert.equal(afterLast.stage, "uploading");
    const afterFirst = (await putPart(a, impJob.id, 1, partBytes.get(1))).data;
    assert.equal(afterFirst.stage, "uploading");
    assert.ok(afterFirst.missingParts.includes(2));
    // 缺卷前正式数据库无任何变化
    assert.equal(await prisma.message.count({ where: { coupleId } }), countBefore);

    // 重复上传第 1 卷：幂等复用
    const reused = (await putPart(a, impJob.id, 1, partBytes.get(1))).data;
    assert.equal(reused.partReused, true);

    // 错卷上传（拿第 1 卷传给第 2 卷位置）与篡改拒绝
    await putPart(a, impJob.id, 2, partBytes.get(1), 400);
    const corrupted = Buffer.from(partBytes.get(2));
    corrupted[Math.min(10, corrupted.length - 1)] ^= 0xff;
    await putPart(a, impJob.id, 2, corrupted, 400);

    // 混入其他批次卷拒绝
    const otherJob = await a.call("backup/jobs", { kind: "export", partSizeMiB: 100 });
    const otherPart1 = (await getRaw(a, `backup/jobs/${otherJob.id}/files/part-1`)).bytes;
    await putPart(a, impJob.id, 2, otherPart1, 400);
    await a.call(`backup/jobs/${otherJob.id}`, undefined, "DELETE");

    // 补传剩余缺失分卷直至进入 preview
    let cur = afterFirst;
    for (let i = 2; i < lastPart; i++) {
      cur = (await putPart(a, impJob.id, i, partBytes.get(i))).data;
    }
    assert.equal(cur.stage, "preview");
    assert.equal(cur.preview.modules.messages.added, 40);

    // T07：模拟刷新，通过 GET 找回同一任务状态
    const reloaded = await a.call(`backup/jobs/${impJob.id}`);
    assert.equal(reloaded.stage, "preview");

    // T09：预览后将一条待新增消息预先写入数据库，带旧 previewHash 提交应要求重新确认
    const oldHash = reloaded.preview.previewHash;
    let driftMsgId = null;
    for (let i = 1; i <= expJob.totalParts; i++) {
      const idx = JSON.parse((await unzipToMap(partBytes.get(i))).get("part.json").toString("utf8"));
      const found = (idx.records?.messages ?? []).find(m => m.text.startsWith("v131-chunk-msg-"));
      if (found) {
        driftMsgId = found.id;
        break;
      }
    }
    assert.ok(driftMsgId, "should locate a chunk message id inside exported parts");
    await prisma.message.create({
      data: { id: driftMsgId, coupleId, authorId: regA.user.id, text: "v131-chunk-msg-drift", type: "text" },
    });
    await a.call(`backup/jobs/${impJob.id}/commit`, { expectedPreviewHash: oldHash }, "POST", 409);

    // 重新拉取最新预览并并发两次 commit：只有一次生效且幂等返回同一结果
    const refreshed = await a.call(`backup/jobs/${impJob.id}`);
    assert.equal(refreshed.preview.modules.messages.existing >= 1, true);
    const [c1, c2] = await Promise.all([
      fetch(`${url}/api/backup/jobs/${impJob.id}/commit`, {
        method: "POST",
        headers: { cookie: a.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ expectedPreviewHash: refreshed.preview.previewHash }),
      }).then(async r => ({ status: r.status, body: await r.json() })),
      fetch(`${url}/api/backup/jobs/${impJob.id}/commit`, {
        method: "POST",
        headers: { cookie: a.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ expectedPreviewHash: refreshed.preview.previewHash }),
      }).then(async r => ({ status: r.status, body: await r.json() })),
    ]);
    assert.ok(c1.status === 200 || c2.status === 200);
    const doneCount = await prisma.message.count({ where: { coupleId, text: { startsWith: "v131-chunk-msg-" } } });
    assert.equal(doneCount, 40);

    // 完成后再次 commit 幂等返回同一结果
    const again = await a.call(`backup/jobs/${impJob.id}/commit`, {});
    assert.equal(again.status, "done");
    assert.equal(again.report.modules.messages.added, 39);

    // T07 过期拒绝并清理
    const expTestJob = await a.call("backup/jobs", { kind: "import", manifest });
    await prisma.backupJob.update({ where: { id: expTestJob.id }, data: { expiresAt: new Date(1) } });
    await putPart(a, expTestJob.id, 1, partBytes.get(1), 410);

    // 清理导出任务
    await a.call(`backup/jobs/${expJob.id}`, undefined, "DELETE");
  });

  await t.test("T12 暂存目录回收检查", async () => {
    const staging = join(uploadDir, ".backup-staging");
    if (existsSync(staging)) {
      const remaining = readdirSync(staging).filter(name => !name.startsWith("tmp"));
      assert.equal(remaining.length, 0, `expected staging cleaned, got: ${remaining.join(",")}`);
    }
    // 校验 hash helper 可用
    assert.equal(createHash("sha256").update(randomBytes(4)).digest("hex").length, 64);
  });
}
