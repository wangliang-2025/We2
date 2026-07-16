#!/bin/bash
# ============================================================
# 我们的小屋 - 一键部署脚本（支持香港/国内/本地）
# ============================================================
# 使用方式 1（从 GitHub 克隆）：
#   curl -sSL https://raw.githubusercontent.com/wangliang-2025/We2/main/deploy/deploy-cn.sh | bash -s your-domain.com your-email@qq.com
#
# 使用方式 2（本地已克隆仓库）：
#   chmod +x deploy/deploy-cn.sh
#   sudo ./deploy/deploy-cn.sh your-domain.com your-email@qq.com
# ============================================================

set -e

DOMAIN="${1:-}"
EMAIL="${2:-admin@example.com}"
REPO_URL="https://github.com/wangliang-2025/We2.git"
APP_DIR="/opt/love-diary"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

if [ -z "$1" ]; then
  echo -e "${RED}用法: sudo ./deploy/deploy-cn.sh your-domain.com your-email@qq.com${NC}"
  echo -e "${RED}或: curl -sSL https://...deploy-cn.sh | bash -s your-domain.com your-email@qq.com${NC}"
  exit 1
fi

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}   我们的小屋 · 部署脚本${NC}"
echo -e "${GREEN}   域名: ${DOMAIN}${NC}"
echo -e "${GREEN}   邮箱: ${EMAIL}${NC}"
echo -e "${GREEN}========================================${NC}"

# 1. 检测系统
if [ -f /etc/os-release ]; then
  . /etc/os-release
  OS=$ID
else
  echo -e "${RED}无法检测系统类型${NC}"
  exit 1
fi
echo -e "${YELLOW}[1/8] 系统: ${OS}${NC}"

# 2. 安装 Docker
if ! command -v docker &> /dev/null; then
  echo -e "${YELLOW}[2/8] 安装 Docker...${NC}"
  curl -fsSL https://get.docker.com | sh

  # 检测是否在中国大陆（通过访问百度）
  if curl -s --connect-timeout 3 https://www.baidu.com > /dev/null 2>&1; then
    echo -e "${YELLOW}  检测到国内网络，配置 Docker 镜像加速...${NC}"
    mkdir -p /etc/docker
    cat > /etc/docker/daemon.json <<'DAEMON'
{
  "registry-mirrors": [
    "https://docker.1ms.run",
    "https://docker.xuanyuan.me"
  ],
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
DAEMON
  fi

  systemctl enable docker
  systemctl restart docker
else
  echo -e "${YELLOW}[2/8] Docker 已安装${NC}"
fi

# 3. 安装 Docker Compose（新版 Docker 内置，此为兼容）
if ! docker compose version &> /dev/null; then
  echo -e "${YELLOW}[3/8] 安装 Docker Compose 插件...${NC}"
  apt-get update -qq && apt-get install -y -qq docker-compose-plugin 2>/dev/null || true
fi
echo -e "${YELLOW}[3/8] Docker Compose: $(docker compose version 2>/dev/null || echo '已安装')${NC}"

# 4. 克隆/更新代码
echo -e "${YELLOW}[4/8] 获取代码...${NC}"
if [ -d "${APP_DIR}/.git" ]; then
  echo -e "  更新已有代码..."
  cd ${APP_DIR}
  git pull origin main --ff-only 2>/dev/null || git reset --hard origin/main
else
  echo -e "  克隆仓库..."
  rm -rf ${APP_DIR}
  git clone --depth=1 ${REPO_URL} ${APP_DIR}
  cd ${APP_DIR}
fi

# 5. 如果没有 .env 则生成
if [ ! -f ".env" ]; then
  JWT_SECRET=$(openssl rand -base64 48)
  echo -e "${YELLOW}[5/8] 创建 .env 文件...${NC}"
  cat > .env <<ENVFILE
DOMAIN=${DOMAIN}
ACME_EMAIL=${EMAIL}
JWT_SECRET=${JWT_SECRET}
# AI 配置（推荐 DeepSeek，国内访问快，1元/百万token）
# AI_PROVIDER=deepseek
# AI_API_KEY=sk-你的密钥
# AI_MODEL=deepseek-chat
ENVFILE
else
  echo -e "${YELLOW}[5/8] .env 已存在，跳过${NC}"
fi

# 6. 使用国内优化版 Caddyfile（ZeroSSL 更稳定）
echo -e "${YELLOW}[6/8] 配置 Caddy...${NC}"
if [ -f "deploy/Caddyfile.cn" ]; then
  cp deploy/Caddyfile.cn Caddyfile
  echo -e "  已启用 ZeroSSL 证书（国内更稳定）"
fi

# 7. 开放防火墙端口
echo -e "${YELLOW}[7/8] 配置防火墙...${NC}"
if command -v ufw &> /dev/null; then
  ufw allow 22/tcp 2>/dev/null || true
  ufw allow 80/tcp 2>/dev/null || true
  ufw allow 443/tcp 2>/dev/null || true
  ufw --force enable 2>/dev/null || true
  echo -e "  UFW 已配置"
elif command -v firewall-cmd &> /dev/null; then
  firewall-cmd --permanent --add-port=80/tcp 2>/dev/null || true
  firewall-cmd --permanent --add-port=443/tcp 2>/dev/null || true
  firewall-cmd --reload 2>/dev/null || true
  echo -e "  firewalld 已配置"
fi

# 8. 构建并启动
echo -e "${YELLOW}[8/8] 构建镜像并启动服务...${NC}"
docker compose up -d --build

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  部署完成！${NC}"
echo -e "${GREEN}  访问地址: https://${DOMAIN}${NC}"
echo -e "${GREEN}========================================${NC}"
echo -e "${YELLOW}  提示：${NC}"
echo -e "  - HTTPS 证书自动申请需要 30 秒 ~ 2 分钟"
echo -e "  - 查看日志: docker compose logs -f caddy"
echo -e "  - 确保域名 ${DOMAIN} 已解析到本服务器 IP"
echo -e "  - 香港服务器无需 ICP 备案，80/443 端口直接可用"
echo -e ""
echo -e "${YELLOW}  常用命令：${NC}"
echo -e "  docker compose logs -f web    # Web 日志"
echo -e "  docker compose logs -f caddy  # HTTPS 日志"
echo -e "  docker compose restart        # 重启"
echo -e "  docker compose down && docker compose up -d --build  # 重建"