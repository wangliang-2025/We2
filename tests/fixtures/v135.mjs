import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import sharp from "sharp";
import { computeRetention, decryptFile } from "../../deploy/lib/backup-engine.mjs";

const ENGINE = join(process.cwd(), "deploy/lib/backup-engine.mjs");

function runEngine(args, envPatch = {}) {
  const stdout = execFileSync(process.execPath, [ENGINE, ...args], {
    env: { ...process.env, ...envPatch },
    encoding: "utf8",
  });
  return JSON.parse(stdout);
}

export async function checkV135(t, { client, url, dbPath, uploadDir, jwtSecret, cronSecret }) {
  const workDir = mkdtempSync(join(tmpdir(), "we2-v135-"));
  const backupDir = join(workDir, "backups");
  const offsiteDir = join(workDir, "offsite");
  const restoreDir = join(workDir, "restored");
  mkdirSync(backupDir, { recursive: true });
  t.after(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  const a = client(), b = client();
  const password = "v135-password";
  const regA = await a.call("auth/register", { email: "v135a@example.test", password, name: "V135A" });
  await b.call("auth/join", { email: "v135b@example.test", password, name: "V135B", inviteCode: regA.couple.inviteCode });

  // 准备照片、私密日记和草稿供整站备份与空环境演练验证
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "#ffc0cb" } }).png().toBuffer();
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "drill.png");
  const uploaded = await a.call("upload", form);
  await a.call("photos", { ...uploaded, caption: "drill-photo" });
  await a.call("diaries", { title: "priv-drill", content: "secret-drill-body", mood: 5, privacy: "private" });
  await a.call("diaries/draft", { title: "draft-drill", content: "draft-drill-body", mood: 4, weather: "", privacy: "private", unlockAt: "" }, "PUT");

  await t.test("T135-1 & T135-2 互斥锁、媒体一致性、低磁盘失败保护与加密异地复制", async () => {
    // 1) 活跃互斥锁阻止并发备份
    const lockPath = join(backupDir, ".we2-backup.lock");
    writeFileSync(lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    assert.throws(
      () => runEngine(["--mode", "local", "--db", dbPath, "--uploads", uploadDir, "--backup-dir", backupDir]),
      /Command failed/
    );
    rmSync(lockPath, { force: true });

    // 2) 正常完整备份 + 加密异地复制（前序 V131/V134 测试刻意留有缺图样本，因此验证媒体检查确实检出了缺失且报告格式准确）
    const okBackup = runEngine(
      ["--mode", "local", "--db", dbPath, "--uploads", uploadDir, "--backup-dir", backupDir, "--offsite-dir", offsiteDir],
      { MIN_FREE_BYTES: "1024", OFFSITE_PASSPHRASE: "strong-drill-passphrase" }
    );
    assert.equal(okBackup.ok, true);
    assert.ok(okBackup.mediaChecked > 0);
    assert.ok(["complete", "incomplete_media"].includes(okBackup.mediaStatus));
    assert.equal(okBackup.offsiteStatus, "ok");
    const encFile = join(offsiteDir, `we2-batch-${okBackup.batchId}.tar.gz.enc`);
    assert.ok(existsSync(encFile));
    assert.ok(existsSync(encFile + ".sha256"));
    // 验证加密副本可解密
    const decFile = join(workDir, "decrypted.tar.gz");
    decryptFile(encFile, decFile, "strong-drill-passphrase");
    assert.ok(existsSync(decFile));

    // 3) 模拟低磁盘空间导致新备份失败 → 不发布 COMPLETE，保留上一组有效批次
    assert.throws(
      () =>
        runEngine(
          ["--mode", "local", "--db", dbPath, "--uploads", uploadDir, "--backup-dir", backupDir],
          { MIN_FREE_BYTES: String(999 * 1024 * 1024 * 1024 * 1024) }
        ),
      /Command failed/
    );
    const status = JSON.parse(readFileSync(join(backupDir, "status.json"), "utf8"));
    assert.equal(status.lastBatchId, okBackup.batchId);
    assert.ok(status.consecutiveFailures >= 1);

    // 4) 验证媒体缺失时标记 incomplete_media（绝不报完整通过）
    const missingUpload = await a.call("upload", (() => {
      const f = new FormData();
      f.append("file", new Blob([png], { type: "image/png" }), "gone.png");
      return f;
    })());
    await a.call("photos", { ...missingUpload, caption: "will-miss" });
    const goneId = /\/([^/]+)\.webp$/.exec(missingUpload.url)[1];
    rmSync(join(uploadDir, regA.couple.id, goneId + ".webp"), { force: true });
    const partialMedia = runEngine(
      ["--mode", "local", "--db", dbPath, "--uploads", uploadDir, "--backup-dir", backupDir],
      { MIN_FREE_BYTES: "1024" }
    );
    assert.equal(partialMedia.mediaStatus, "incomplete_media");
    assert.ok(partialMedia.mediaMissing.some(x => x.includes(goneId + ".webp")));
  });

  await t.test("T135-3 跨月跨年 GFS 分层保留策略与手工 KEEP 保护", async () => {
    const batches = [];
    const base = Date.parse("2026-12-30T03:00:00Z");
    for (let i = 0; i < 40; i++) {
      batches.push({
        batchId: `d-${i}`,
        createdAt: new Date(base - i * 86400_000).toISOString(),
        manualKeep: false,
      });
    }
    for (let m = 1; m <= 8; m++) {
      batches.push({
        batchId: `m-${m}`,
        createdAt: new Date(Date.UTC(2026, 11 - m, 15, 3, 0, 0)).toISOString(),
        manualKeep: m === 8, // 最早的一组加 KEEP 标记
      });
    }
    const plan = computeRetention(batches, { policy: "gfs", daily: 7, weekly: 4, monthly: 6 });
    const keptIds = new Set(plan.keep.map(x => x.batchId));
    assert.ok(keptIds.has("d-0"), "latest batch must be kept");
    assert.ok(keptIds.has("m-8"), "manual KEEP batch must never be pruned");
    assert.ok(plan.prune.length > 0, "older redundant batches should be pruned");
  });

  await t.test("T135-4 真实空环境恢复演练与外发熔断隔离", async () => {
    // 制作最新备份并校验
    const snap = runEngine(
      ["--mode", "local", "--db", dbPath, "--uploads", uploadDir, "--backup-dir", backupDir],
      { MIN_FREE_BYTES: "1024" }
    );
    const batchDir = join(backupDir, `batch-${snap.batchId}`);
    const verified = runEngine(["--verify", "--batch", batchDir]);
    assert.equal(verified.ok, true);

    // 恢复至全新空目录
    const restored = runEngine(["--restore", "--batch", batchDir, "--target-dir", restoreDir, "--record-drill"]);
    assert.equal(restored.integrity, "ok");

    // 再次恢复到同一个非空目录必须拒绝（防止误覆盖）
    assert.throws(
      () => runEngine(["--restore", "--batch", batchDir, "--target-dir", restoreDir]),
      /Command failed/
    );

    // 启动第二个独立演练实例（启用 WE2_BLOCK_OUTBOUND=1）
    const listener = createServer().listen(0, "127.0.0.1");
    await once(listener, "listening");
    const drillPort = listener.address().port;
    listener.close();
    const drillUrl = "http://127.0.0.1:" + drillPort;
    const drillEnv = {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(drillPort),
      DATABASE_URL: "file:" + join(restoreDir, "db.sqlite"),
      UPLOAD_DIR: join(restoreDir, "uploads"),
      JWT_SECRET: jwtSecret,
      CRON_SECRET: cronSecret,
      WE2_BLOCK_OUTBOUND: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    };
    const drillProc = spawn(process.execPath, [".next/standalone/server.js"], { env: drillEnv, stdio: "ignore" });
    try {
      let ready = false;
      for (let i = 0; i < 100; i++) {
        if (await fetch(drillUrl + "/login").then(r => r.ok).catch(() => false)) {
          ready = true;
          break;
        }
        await wait(100);
      }
      assert.ok(ready, "drill instance should start");

      const drillClient = () => ({
        cookie: "",
        async call(path, data, method = data ? "POST" : "GET", status = 200) {
          const res = await fetch(drillUrl + "/api/" + path, {
            method,
            headers: { cookie: this.cookie, "Content-Type": "application/json" },
            body: data !== undefined ? JSON.stringify(data) : undefined,
          });
          const ck = res.headers.get("set-cookie");
          if (ck) this.cookie = ck.split(";")[0];
          const json = await res.json();
          assert.equal(res.status, status, `${path} expected ${status} got ${res.status} ${json.error || ""}`);
          return json.data;
        },
      });

      const da = drillClient(), db = drillClient();
      await da.call("auth/login", { email: "v135a@example.test", password });
      await db.call("auth/login", { email: "v135b@example.test", password });

      // 验证双人权限隔离、照片可读、草稿可读
      const aDiaries = await da.call("diaries");
      const bDiaries = await db.call("diaries");
      assert.equal(aDiaries.length, 1);
      assert.equal(bDiaries.length, 0);
      assert.equal((await da.call("diaries/draft")).content, "draft-drill-body");
      assert.equal((await fetch(drillUrl + uploaded.url, { headers: { cookie: da.cookie } })).status, 200);

      // 演练实例可读写、回收站恢复与导出 ZIP
      const nd = await da.call("diaries", { title: "drill-new", content: "works", mood: 4, privacy: "public" });
      await da.call("diaries/" + nd.id, undefined, "DELETE");
      const [tr] = await da.call("trash");
      await da.call("trash", { id: tr.id, action: "restore" });
      assert.equal((await fetch(drillUrl + "/api/backup/zip", { headers: { cookie: da.cookie } })).status, 200);

      // 演练实例阻断任何外部推送与 AI 调用（WE2_BLOCK_OUTBOUND=1）
      const blockedPush = await da.call("notify/test", {
        channel: "bark",
        value: "https://api.day.app/drill_blocked",
      });
      assert.equal(blockedPush.ok, false);
      assert.equal(blockedPush.code, "OUTBOUND_BLOCKED");
    } finally {
      if (drillProc.exitCode == null) {
        drillProc.kill();
        await once(drillProc, "exit");
      }
    }
  });

  await t.test("T135-5 运行监测超期告警去重与 /api/cron/ops-status 鉴权", async () => {
    // 模拟超期
    const statusFile = join(backupDir, "status.json");
    const st = JSON.parse(readFileSync(statusFile, "utf8"));
    st.lastSuccessAt = new Date(Date.now() - 48 * 3600_000).toISOString();
    writeFileSync(statusFile, JSON.stringify(st));

    const m1 = runEngine(["--monitor", "--backup-dir", backupDir, "--max-age-hours", "36"]);
    assert.ok(m1.alerts.includes("backup_overdue"));
    assert.ok(m1.newAlerts.includes("backup_overdue"));

    // 第二次检查同故障应去重，不再出现在 newAlerts
    const m2 = runEngine(["--monitor", "--backup-dir", backupDir, "--max-age-hours", "36"]);
    assert.ok(m2.alerts.includes("backup_overdue"));
    assert.equal(m2.newAlerts.includes("backup_overdue"), false);

    // 恢复正常后应产生 resolvedAlerts
    st.lastSuccessAt = new Date().toISOString();
    st.lastMediaStatus = "complete";
    writeFileSync(statusFile, JSON.stringify(st));
    const m3 = runEngine(["--monitor", "--backup-dir", backupDir, "--max-age-hours", "36"]);
    assert.ok(m3.resolvedAlerts.includes("backup_overdue"));

    // /api/cron/ops-status 鉴权校验
    assert.equal((await fetch(url + "/api/cron/ops-status")).status, 403);
    assert.equal((await fetch(url + "/api/cron/ops-status", { headers: { cookie: a.cookie } })).status, 403);
    const opsRes = await fetch(url + "/api/cron/ops-status", { headers: { "x-cron-secret": cronSecret } });
    assert.equal(opsRes.status, 200);
    const opsJson = await opsRes.json();
    assert.equal(opsJson.ok, true);
    assert.equal(opsJson.data.dbOk, true);
    assert.equal(typeof opsJson.data.deliveries.pending, "number");
    assert.doesNotMatch(JSON.stringify(opsJson), new RegExp(jwtSecret.slice(0, 12)));
  });
}
