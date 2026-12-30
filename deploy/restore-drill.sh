#!/usr/bin/env bash
# 我们的小屋 We2 · V1.3.5 空环境恢复演练入口
# 用法：
#   bash deploy/restore-drill.sh /var/backups/love-diary/batch-<id> /tmp/we2-drill-empty
set -euo pipefail
umask 077

if [[ $# -lt 2 ]]; then
  echo "用法: bash deploy/restore-drill.sh <batch目录> <全新空目标目录>" >&2
  exit 1
fi

BATCH_DIR="$1"
TARGET_DIR="$2"
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "[1/3] 校验批次完整性与 SHA-256 摘要..."
node "$PROJECT_DIR/deploy/lib/backup-engine.mjs" --verify --batch "$BATCH_DIR"

echo "[2/3] 恢复至全新空目录并检查 SQLite 完整性与外键..."
node "$PROJECT_DIR/deploy/lib/backup-engine.mjs" --restore --batch "$BATCH_DIR" --target-dir "$TARGET_DIR" --record-drill

echo "[3/3] 演练恢复数据已就绪：$TARGET_DIR"
echo "启动隔离演练实例时请务必设置 WE2_BLOCK_OUTBOUND=1，防止向真实用户推送历史通知或调用计费 AI："
echo "  WE2_BLOCK_OUTBOUND=1 DATABASE_URL=file:$TARGET_DIR/db.sqlite UPLOAD_DIR=$TARGET_DIR/uploads PORT=3314 node .next/standalone/server.js"
