#!/usr/bin/env node
/**
 * We2 安全升级脚本：
 * 1. 若本地 SQLite 数据库文件存在，先在同目录生成带时间戳的只读备份；
 * 2. 运行 prisma migrate deploy（无损增量迁移）与 prisma generate。
 */
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

function resolveSqliteFile() {
  let dbUrl = process.env.DATABASE_URL || "";
  if (!dbUrl && existsSync(".env")) {
    const text = readFileSync(".env", "utf8");
    const match = text.match(/^\s*DATABASE_URL\s*=\s*"?([^"\n]+)"?/m);
    if (match) dbUrl = match[1].trim();
  }
  if (!dbUrl.startsWith("file:")) return null;
  const rawPath = dbUrl.slice("file:".length).split("?")[0];
  return path.isAbsolute(rawPath) ? rawPath : path.resolve("prisma", rawPath);
}

const dbFile = resolveSqliteFile();
if (dbFile && existsSync(dbFile)) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = `${dbFile}.bak-${stamp}`;
  copyFileSync(dbFile, backup);
  console.log(`[upgrade] 已备份数据库至: ${backup}`);
}

console.log("[upgrade] 正在执行 prisma migrate deploy && prisma generate ...");
execSync("npx prisma migrate deploy && npx prisma generate", { stdio: "inherit" });
console.log("[upgrade] 数据库迁移完成！");
