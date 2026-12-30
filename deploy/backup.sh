#!/usr/bin/env bash
# 我们的小屋 We2 · V1.3.5 统一整站备份、保留策略预览与监测入口
# 默认自动识别 Docker Compose 或非 Docker 部署，生成带 COMPLETE 标记与 SHA-256 校验的批次。
# 常用用法：
#   bash deploy/backup.sh                    # 执行一次完整备份
#   bash deploy/backup.sh --prune-preview    # 预览 GFS 分层保留策略（每日7/每周4/每月6）
#   bash deploy/backup.sh --prune            # 按策略清理过期批次（永不删除最新组与 KEEP 手工组）
#   bash deploy/backup.sh --monitor          # 检查超期、连续失败、媒体缺失与剩余空间（告警去重）
#   bash deploy/backup.sh --install-cron     # 显式安装每日 03:00 定时任务（检测已有计划防重复）
set -euo pipefail
umask 077

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

if [[ "${1:-}" == "--install-cron" ]]; then
  BACKUP_DIR="${BACKUP_DIR:-/var/backups/love-diary}"
  CRON_LINE="0 3 * * * cd \"$PROJECT_DIR\" && BACKUP_DIR=\"$BACKUP_DIR\" bash deploy/backup.sh >> \"$BACKUP_DIR/cron.log\" 2>&1"
  EXISTING="$(crontab -l 2>/dev/null || true)"
  if echo "$EXISTING" | grep -q "deploy/backup.sh"; then
    echo "[OK] 已检测到现有 We2 备份计划，跳过重复安装。"
    exit 0
  fi
  mkdir -p "$BACKUP_DIR"
  (echo "$EXISTING"; echo "$CRON_LINE") | sed '/^$/d' | crontab -
  echo "[OK] 已安装每日 03:00 整站备份定时任务。"
  exit 0
fi

exec node "$PROJECT_DIR/deploy/lib/backup-engine.mjs" --project-dir "$PROJECT_DIR" "$@"
