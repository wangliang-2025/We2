#!/usr/bin/env node
// 我们的小屋 We2 · V1.3.5 整站自动备份、分层保留、加密异地复制与恢复演练引擎
// 零第三方依赖，仅使用 Node 内置模块 + 系统 sqlite3 / tar（兼容 macOS 与 Alpine Linux）。

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const DEFAULT_BACKUP_DIR = "/var/backups/love-diary";
const DEFAULT_MIN_FREE_BYTES = 256 * 1024 * 1024; // 256 MiB
const DEFAULT_MAX_AGE_HOURS = 36;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function nowStamp(date = new Date()) {
  const pad = n => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}_` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

function safeReadJson(filePath, fallback = null) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + ".tmp-" + randomBytes(4).toString("hex");
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(tmp, filePath);
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

function acquireLock(backupDir) {
  mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const lockPath = path.join(backupDir, ".we2-backup.lock");
  const payload = JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() });
  try {
    writeFileSync(lockPath, payload, { flag: "wx", mode: 0o600 });
  } catch (err) {
    if (err?.code !== "EEXIST") throw err;
    const existing = safeReadJson(lockPath, {});
    const startedMs = Date.parse(existing?.startedAt || "");
    const stale = !isPidAlive(existing?.pid) || (Number.isFinite(startedMs) && Date.now() - startedMs > 6 * 3600_000);
    if (!stale) {
      throw new Error("已有整站备份任务正在运行，请等待完成后再试");
    }
    rmSync(lockPath, { force: true });
    writeFileSync(lockPath, payload, { flag: "wx", mode: 0o600 });
  }
  return () => {
    try {
      const current = safeReadJson(lockPath, {});
      if (current?.pid === process.pid) unlinkSync(lockPath);
    } catch {}
  };
}

function checkFreeSpace(targetDir, minFreeBytes) {
  mkdirSync(targetDir, { recursive: true });
  const info = statfsSync(targetDir);
  const avail = Number(info.bavail) * Number(info.bsize);
  if (avail < minFreeBytes) {
    throw new Error(`磁盘可用空间不足（当前 ${Math.round(avail / 1048576)} MiB，要求 >= ${Math.round(minFreeBytes / 1048576)} MiB）`);
  }
  return avail;
}

function extractImageRef(raw, coupleId) {
  if (typeof raw !== "string") return null;
  const m = /^\/(?:api\/)?uploads\/([\w-]+)\/([\w-]+(?:\.thumb)?\.webp)$/.exec(raw);
  if (!m || (coupleId && m[1] !== coupleId)) return null;
  return `${m[1]}/${m[2]}`;
}

function inspectMediaConsistency(dbPath, uploadsDir) {
  const queryJson = sql => {
    try {
      const out = execFileSync("sqlite3", ["-readonly", "-json", dbPath, sql], { encoding: "utf8" }).trim();
      return out ? JSON.parse(out) : [];
    } catch {
      return [];
    }
  };
  const refs = new Set();
  for (const row of queryJson("SELECT coupleId, url, thumbnail FROM Photo;")) {
    const u = extractImageRef(row.url, row.coupleId);
    if (u) refs.add(u);
    const th = extractImageRef(row.thumbnail, row.coupleId);
    if (th) refs.add(th);
  }
  for (const row of queryJson("SELECT coupleId, photo FROM Wish WHERE photo IS NOT NULL AND photo != '';")) {
    const u = extractImageRef(row.photo, row.coupleId);
    if (u) refs.add(u);
  }
  for (const row of queryJson("SELECT coupleId, text FROM Message WHERE text LIKE '[图片] %';")) {
    const m = /^\[图片\] (\/(?:api\/)?uploads\/[\w-]+\/[\w-]+\.webp)$/.exec(row.text || "");
    if (m) {
      const u = extractImageRef(m[1], row.coupleId);
      if (u) refs.add(u);
    }
  }
  const missing = [];
  for (const rel of refs) {
    if (!existsSync(path.join(uploadsDir, rel))) {
      missing.push(rel);
    }
  }
  return {
    mediaChecked: refs.size,
    mediaMissing: missing,
    mediaStatus: missing.length ? "incomplete_media" : "complete",
  };
}

function readLatestMigration(dbPath) {
  try {
    return execFileSync(
      "sqlite3",
      ["-readonly", dbPath, "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1;"],
      { encoding: "utf8" }
    ).trim() || null;
  } catch {
    return null;
  }
}

function verifyTarArchive(tarPath) {
  execFileSync("tar", ["-tzf", tarPath], { stdio: "ignore" });
}

function sqliteCheck(dbPath, pragmaSql) {
  return execFileSync("sqlite3", ["-bail", dbPath, pragmaSql], { encoding: "utf8" }).trim();
}

function encryptFile(srcPath, destPath, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = readFileSync(srcPath);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  writeFileSync(destPath, Buffer.concat([Buffer.from("WE2ENC1"), salt, iv, tag, encrypted]), { mode: 0o600 });
}

export function decryptFile(srcPath, destPath, passphrase) {
  const raw = readFileSync(srcPath);
  if (raw.subarray(0, 7).toString("ascii") !== "WE2ENC1") {
    throw new Error("无效的加密备份文件头");
  }
  const salt = raw.subarray(7, 23);
  const iv = raw.subarray(23, 35);
  const tag = raw.subarray(35, 51);
  const data = raw.subarray(51);
  const key = scryptSync(passphrase, salt, 32);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  writeFileSync(destPath, Buffer.concat([decipher.update(data), decipher.final()]), { mode: 0o600 });
}

function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

// 分层保留策略纯函数：GFS（每日7 / 每周4 / 每月6）取并集，永远保留最新1组和 KEEP 手工组。
export function computeRetention(batches, options = {}) {
  const policy = options.policy || "gfs";
  const dailyKeep = options.daily ?? 7;
  const weeklyKeep = options.weekly ?? 4;
  const monthlyKeep = options.monthly ?? 6;
  const legacyDays = options.legacyDays ?? 14;
  const now = options.now ?? new Date();

  const sorted = [...batches].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const keepSet = new Set();
  const reasons = new Map();
  const mark = (id, reason) => {
    keepSet.add(id);
    const list = reasons.get(id) ?? [];
    if (!list.includes(reason)) list.push(reason);
    reasons.set(id, list);
  };

  if (sorted.length > 0) mark(sorted[0].batchId, "latest");
  for (const b of sorted) {
    if (b.manualKeep) mark(b.batchId, "manual_keep");
  }

  if (policy === "legacy14") {
    const cutoff = now.getTime() - legacyDays * 86400_000;
    for (const b of sorted) {
      if (Date.parse(b.createdAt) >= cutoff) mark(b.batchId, "legacy14");
    }
  } else {
    const daysSeen = new Set();
    const weeksSeen = new Set();
    const monthsSeen = new Set();
    for (const b of sorted) {
      const dt = new Date(b.createdAt);
      const dayKey = dt.toISOString().slice(0, 10);
      const weekKey = isoWeekKey(dt);
      const monthKey = dt.toISOString().slice(0, 7);
      if (daysSeen.size < dailyKeep && !daysSeen.has(dayKey)) {
        daysSeen.add(dayKey);
        mark(b.batchId, "daily");
      }
      if (weeksSeen.size < weeklyKeep && !weeksSeen.has(weekKey)) {
        weeksSeen.add(weekKey);
        mark(b.batchId, "weekly");
      }
      if (monthsSeen.size < monthlyKeep && !monthsSeen.has(monthKey)) {
        monthsSeen.add(monthKey);
        mark(b.batchId, "monthly");
      }
    }
  }

  const keep = sorted.filter(b => keepSet.has(b.batchId)).map(b => ({ ...b, reasons: reasons.get(b.batchId) }));
  const prune = sorted.filter(b => !keepSet.has(b.batchId));
  return { policy, keep, prune };
}

function listCompleteBatches(backupDir) {
  if (!existsSync(backupDir)) return [];
  const results = [];
  for (const entry of readdirSync(backupDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("batch-")) continue;
    const dir = path.join(backupDir, entry.name);
    if (!existsSync(path.join(dir, "COMPLETE"))) continue;
    const manifest = safeReadJson(path.join(dir, "manifest.json"));
    if (!manifest?.batchId || !manifest?.createdAt) continue;
    results.push({
      batchId: manifest.batchId,
      dir,
      createdAt: manifest.createdAt,
      mediaStatus: manifest.mediaStatus,
      manualKeep: existsSync(path.join(dir, "KEEP")),
    });
  }
  return results;
}

function updateStatus(backupDir, patch) {
  const statusPath = path.join(backupDir, "status.json");
  const prev = safeReadJson(statusPath, { consecutiveFailures: 0 });
  const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };
  writeJsonAtomic(statusPath, next);
  return next;
}

function detectComposeFile(projectDir) {
  if (existsSync(path.join(projectDir, "docker-compose.yml"))) return "docker-compose.yml";
  if (existsSync(path.join(projectDir, "deploy/docker-compose.cn.yml"))) return "deploy/docker-compose.cn.yml";
  return null;
}

async function runBackup(args) {
  const backupDir = path.resolve(args["backup-dir"] || process.env.BACKUP_DIR || DEFAULT_BACKUP_DIR);
  const projectDir = path.resolve(args["project-dir"] || process.cwd());
  const mode = args.mode || (args.db ? "local" : detectComposeFile(projectDir) ? "docker" : "local");
  const minFreeBytes = Number(process.env.MIN_FREE_BYTES || args["min-free-bytes"] || DEFAULT_MIN_FREE_BYTES);
  const startedAt = Date.now();
  const batchId = `${nowStamp()}-${randomBytes(2).toString("hex")}`;
  const partialDir = path.join(backupDir, `.partial-${batchId}`);
  const finalDir = path.join(backupDir, `batch-${batchId}`);

  const releaseLock = acquireLock(backupDir);
  try {
    checkFreeSpace(backupDir, minFreeBytes);
    mkdirSync(partialDir, { recursive: true, mode: 0o700 });

    const snapDb = path.join(partialDir, "db.sqlite");
    let mediaReport;
    let dataTar = path.join(partialDir, "data.tar.gz");
    let configTar = null;
    let caddyTar = null;
    let latestMigration = null;

    if (mode === "docker") {
      const composeFile = detectComposeFile(projectDir);
      if (!composeFile) throw new Error("未找到 docker-compose.yml");
      const compose = (cmdArgs, opts = {}) =>
        execFileSync("docker", ["compose", "-f", composeFile, ...cmdArgs], { cwd: projectDir, ...opts });

      // 容器内执行一致性在线快照与 quick_check
      const dataBuf = compose([
        "exec", "-T", "web", "sh", "-ec",
        `tmp=$(mktemp -d)
         trap "rm -f $tmp/db.sqlite && rmdir $tmp" EXIT
         test -s /data/db.sqlite
         sqlite3 -readonly /data/db.sqlite ".timeout 5000" ".backup $tmp/db.sqlite"
         test "$(sqlite3 -readonly "$tmp/db.sqlite" "pragma quick_check")" = ok
         tar -czf - -C "$tmp" db.sqlite -C /data uploads`,
      ], { maxBuffer: 512 * 1024 * 1024 });
      writeFileSync(dataTar, dataBuf, { mode: 0o600 });
      verifyTarArchive(dataTar);

      // 提取 db.sqlite 快照仅用于检查迁移版本与外键（随后删除）
      execFileSync("tar", ["-xzf", dataTar, "-C", partialDir, "db.sqlite"]);
      const fk = execFileSync("sqlite3", ["-readonly", snapDb, "pragma foreign_key_check;"], { encoding: "utf8" }).trim();
      if (fk) throw new Error("SQLite 外键检查失败");
      latestMigration = readLatestMigration(snapDb);
      rmSync(snapDb, { force: true });
      mediaReport = { mediaChecked: -1, mediaMissing: [], mediaStatus: "docker_snapshot_ok" };

      const cfgItems = ["docker-compose.yml", "Caddyfile", ".env"].filter(f => existsSync(path.join(projectDir, f)));
      if (cfgItems.length) {
        configTar = path.join(partialDir, "config.tar.gz");
        execFileSync("tar", ["-czf", configTar, "-C", projectDir, ...cfgItems]);
        verifyTarArchive(configTar);
      }

      try {
        const caddyBuf = compose(["exec", "-T", "caddy", "tar", "-czf", "-", "-C", "/data", "."], { maxBuffer: 64 * 1024 * 1024 });
        caddyTar = path.join(partialDir, "caddy.tar.gz");
        writeFileSync(caddyTar, caddyBuf, { mode: 0o600 });
        verifyTarArchive(caddyTar);
      } catch {
        caddyTar = null;
      }
    } else {
      const dbPath = path.resolve(args.db || process.env.DB_PATH || path.join(projectDir, "prisma/local.db"));
      const uploadsDir = path.resolve(args.uploads || process.env.UPLOAD_DIR || path.join(projectDir, "uploads"));
      if (!existsSync(dbPath)) throw new Error("未找到 SQLite 数据库文件");
      mkdirSync(uploadsDir, { recursive: true });

      execFileSync("sqlite3", [dbPath, ".timeout 5000", `.backup ${snapDb}`]);
      const qc = sqliteCheck(snapDb, "pragma quick_check;");
      if (qc !== "ok") throw new Error("SQLite 快速完整性检查失败");
      const fk = sqliteCheck(snapDb, "pragma foreign_key_check;");
      if (fk) throw new Error("SQLite 外键检查失败");

      latestMigration = readLatestMigration(snapDb);
      mediaReport = inspectMediaConsistency(snapDb, uploadsDir);

      const uploadsParent = path.dirname(uploadsDir);
      const uploadsBase = path.basename(uploadsDir);
      execFileSync("tar", ["-czf", dataTar, "-C", partialDir, "db.sqlite", "-C", uploadsParent, uploadsBase]);
      verifyTarArchive(dataTar);
      rmSync(snapDb, { force: true });

      const envFile = args.env ? path.resolve(args.env) : path.join(projectDir, ".env");
      if (existsSync(envFile)) {
        configTar = path.join(partialDir, "config.tar.gz");
        execFileSync("tar", ["-czf", configTar, "-C", path.dirname(envFile), path.basename(envFile)]);
        verifyTarArchive(configTar);
      }
    }

    const pkg = safeReadJson(path.join(projectDir, "package.json"), {});
    const files = {};
    let totalBytes = 0;
    for (const full of [dataTar, configTar, caddyTar].filter(Boolean)) {
      const name = path.basename(full);
      const size = statSync(full).size;
      const sha256 = await sha256File(full);
      files[name] = { size, sha256 };
      totalBytes += size;
    }

    const durationMs = Date.now() - startedAt;
    const manifest = {
      formatVersion: 1,
      batchId,
      mode,
      appVersion: pkg?.version || "unknown",
      latestMigration,
      createdAt: new Date().toISOString(),
      durationMs,
      totalBytes,
      files,
      ...mediaReport,
    };
    writeJsonAtomic(path.join(partialDir, "manifest.json"), manifest);
    writeFileSync(path.join(partialDir, "COMPLETE"), `${manifest.createdAt}\n`, { mode: 0o600 });
    renameSync(partialDir, finalDir);

    // 可选异地加密复制（失败不影响本地有效副本）
    let offsiteStatus = "skipped";
    const offsiteDir = args["offsite-dir"] || process.env.OFFSITE_DIR;
    const passphrase = process.env.OFFSITE_PASSPHRASE;
    if (offsiteDir && passphrase) {
      try {
        mkdirSync(offsiteDir, { recursive: true, mode: 0o700 });
        const bundleTmp = path.join(backupDir, `.offsite-${batchId}.tar.gz`);
        execFileSync("tar", ["-czf", bundleTmp, "-C", backupDir, `batch-${batchId}`]);
        const encDest = path.join(offsiteDir, `we2-batch-${batchId}.tar.gz.enc`);
        encryptFile(bundleTmp, encDest, passphrase);
        const encHash = await sha256File(encDest);
        writeFileSync(`${encDest}.sha256`, `${encHash}  ${path.basename(encDest)}\n`, { mode: 0o600 });
        rmSync(bundleTmp, { force: true });
        offsiteStatus = "ok";
      } catch {
        offsiteStatus = "failed";
      }
    }

    updateStatus(backupDir, {
      lastSuccessAt: manifest.createdAt,
      lastBatchId: batchId,
      lastDurationMs: durationMs,
      lastSizeBytes: totalBytes,
      lastMediaStatus: manifest.mediaStatus,
      lastOffsiteStatus: offsiteStatus,
      consecutiveFailures: 0,
      lastError: null,
    });

    console.log(JSON.stringify({ ok: true, batchDir: finalDir, ...manifest, offsiteStatus }, null, 2));
  } catch (err) {
    rmSync(partialDir, { recursive: true, force: true });
    const message = err instanceof Error ? err.message : "备份执行失败";
    const prev = safeReadJson(path.join(backupDir, "status.json"), { consecutiveFailures: 0 });
    updateStatus(backupDir, {
      consecutiveFailures: (prev.consecutiveFailures || 0) + 1,
      lastFailureAt: new Date().toISOString(),
      lastError: message.slice(0, 300),
    });
    console.error(JSON.stringify({ ok: false, error: message }));
    process.exitCode = 1;
  } finally {
    releaseLock();
  }
}

async function verifyBatch(batchDir) {
  const resolved = path.resolve(batchDir);
  if (!existsSync(path.join(resolved, "COMPLETE"))) {
    throw new Error("缺少 COMPLETE 完成标记，批次不完整");
  }
  const manifest = safeReadJson(path.join(resolved, "manifest.json"));
  if (!manifest?.files || !manifest?.batchId) {
    throw new Error("manifest.json 缺失或损坏");
  }
  for (const [name, info] of Object.entries(manifest.files)) {
    const filePath = path.join(resolved, name);
    if (!existsSync(filePath)) throw new Error(`缺少归档文件：${name}`);
    const actualSize = statSync(filePath).size;
    if (actualSize !== info.size) throw new Error(`文件大小不匹配：${name}`);
    const actualHash = await sha256File(filePath);
    if (actualHash !== info.sha256) throw new Error(`SHA-256 校验失败：${name}`);
    verifyTarArchive(filePath);
  }
  return manifest;
}

async function runRestore(args) {
  const batchDir = args.batch;
  const targetDir = args["target-dir"];
  if (!batchDir || !targetDir) throw new Error("必须指定 --batch 与 --target-dir");
  const resolvedTarget = path.resolve(targetDir);
  if (existsSync(resolvedTarget) && readdirSync(resolvedTarget).length > 0) {
    throw new Error("目标目录非空，拒绝覆盖已有数据；请指定空目录进行恢复或演练");
  }
  const manifest = await verifyBatch(batchDir);
  mkdirSync(resolvedTarget, { recursive: true, mode: 0o700 });
  const dataTar = path.join(path.resolve(batchDir), "data.tar.gz");
  execFileSync("tar", ["-xzf", dataTar, "-C", resolvedTarget]);
  const dbPath = path.join(resolvedTarget, "db.sqlite");
  if (!existsSync(dbPath)) throw new Error("归档中缺少 db.sqlite");
  const ic = sqliteCheck(dbPath, "pragma integrity_check;");
  if (ic !== "ok") throw new Error("恢复后数据库完整性检查失败");
  const fk = sqliteCheck(dbPath, "pragma foreign_key_check;");
  if (fk) throw new Error("恢复后外键检查失败");

  if (args["record-drill"]) {
    const backupDir = path.dirname(path.resolve(batchDir));
    updateStatus(backupDir, {
      lastDrillAt: new Date().toISOString(),
      lastDrillOk: true,
      lastDrillBatchId: manifest.batchId,
    });
  }
  console.log(JSON.stringify({ ok: true, batchId: manifest.batchId, targetDir: resolvedTarget, integrity: "ok" }, null, 2));
}

function runPrune(args, dryRun) {
  const backupDir = path.resolve(args["backup-dir"] || process.env.BACKUP_DIR || DEFAULT_BACKUP_DIR);
  const policy = args.policy || "gfs";
  const batches = listCompleteBatches(backupDir);
  const plan = computeRetention(batches, { policy });
  if (!dryRun) {
    for (const item of plan.prune) {
      rmSync(item.dir, { recursive: true, force: true });
    }
  }
  console.log(JSON.stringify({ ok: true, dryRun, policy, keep: plan.keep, prune: plan.prune }, null, 2));
}

function runMonitor(args) {
  const backupDir = path.resolve(args["backup-dir"] || process.env.BACKUP_DIR || DEFAULT_BACKUP_DIR);
  const maxAgeHours = Number(args["max-age-hours"] || process.env.BACKUP_MAX_AGE_HOURS || DEFAULT_MAX_AGE_HOURS);
  const minFreeBytes = Number(args["min-free-bytes"] || process.env.MIN_FREE_BYTES || DEFAULT_MIN_FREE_BYTES);
  const status = safeReadJson(path.join(backupDir, "status.json"), {});
  const statePath = path.join(backupDir, "monitor-state.json");
  const prevState = safeReadJson(statePath, { activeAlerts: [] });

  const alerts = [];
  if (!status.lastSuccessAt) {
    alerts.push("no_successful_backup");
  } else if (Date.now() - Date.parse(status.lastSuccessAt) > maxAgeHours * 3600_000) {
    alerts.push("backup_overdue");
  }
  if ((status.consecutiveFailures || 0) >= 2) alerts.push("consecutive_failures");
  if (status.lastMediaStatus === "incomplete_media") alerts.push("incomplete_media");
  try {
    mkdirSync(backupDir, { recursive: true });
    const info = statfsSync(backupDir);
    if (Number(info.bavail) * Number(info.bsize) < minFreeBytes) alerts.push("low_disk_space");
  } catch {}

  const prevSet = new Set(prevState.activeAlerts || []);
  const newAlerts = alerts.filter(a => !prevSet.has(a));
  const resolvedAlerts = [...prevSet].filter(a => !alerts.includes(a));
  writeJsonAtomic(statePath, {
    activeAlerts: alerts,
    lastCheckedAt: new Date().toISOString(),
  });

  console.log(
    JSON.stringify({
      ok: alerts.length === 0,
      alerts,
      newAlerts,
      resolvedAlerts,
      lastSuccessAt: status.lastSuccessAt || null,
      consecutiveFailures: status.consecutiveFailures || 0,
    }, null, 2)
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.verify) {
    const manifest = await verifyBatch(args.batch);
    console.log(JSON.stringify({ ok: true, manifest }, null, 2));
  } else if (args.restore) {
    await runRestore(args);
  } else if (args["prune-preview"]) {
    runPrune(args, true);
  } else if (args.prune) {
    runPrune(args, false);
  } else if (args.monitor) {
    runMonitor(args);
  } else {
    await runBackup(args);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => {
    console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exit(1);
  });
}
