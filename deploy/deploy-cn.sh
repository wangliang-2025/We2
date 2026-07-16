#!/bin/bash
# ============================================================
# 我们的小屋 - 国内服务器一键部署脚本
# 适用：Ubuntu 22.04 / CentOS 7+ / Debian 11+
# ============================================================
# 使用方式：
#   chmod +x deploy-cn.sh
#   sudo ./deploy-cn.sh your-domain.com your-email@qq.com
# ============================================================

set -e

DOMAIN="${1:-}"
EMAIL="${2:-admin@example.com}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

if [ -z "$1" ]; then
  echo -e "${RED}用法: sudo ./deploy-cn.sh your-domain.com your-email@qq.com${NC}"
  exit 1
fi

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}   我们的小屋 · 国内服务器部署脚本${NC}"
echo -e "${GREEN}   域名: ${DOMAIN}${NC}"
echo -e "${GREEN}========================================${NC}"

# 1. 检测系统
if [ -f /etc/os-release ]; then
  . /etc/os-release
  OS=$ID
else
  echo -e "${RED}无法检测系统类型${NC}"
  exit 1
fi
echo -e "${YELLOW}[1/7] 检测系统: ${OS}${NC}"

# 2. 安装 Docker
if ! command -v docker &> /dev/null; then
  echo -e "${YELLOW}[2/7] 安装 Docker...${NC}"
  curl -fsSL https://get.docker.com | sh

  # 配置国内镜像加速（阿里云）
  mkdir -p /etc/docker
  cat > /etc/docker/daemon.json <<'DAEMON'
{
  "registry-mirrors": [
    "https://docker.1ms.run",
    "https://docker.xuanyuan.me"
  ],
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
DAEMON

  systemctl enable docker
  systemctl restart docker
else
  echo -e "${YELLOW}[2/7] Docker 已安装${NC}"
fi

# 3. 安装 Docker Compose
if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
  echo -e "${YELLOW}[3/7] 安装 Docker Compose...${NC}"
  curl -SL "https://github.com/docker/compose/releases/download/v2.24.0/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose
  chmod +x /usr/local/bin/docker-compose
else
  echo -e "${YELLOW}[3/7] Docker Compose 已安装${NC}"
fi

# 4. 创建项目目录
APP_DIR="/opt/love-diary"
echo -e "${YELLOW}[4/7] 创建目录: ${APP_DIR}${NC}"
mkdir -p ${APP_DIR}
cd ${APP_DIR}

# 5. 生成 JWT_SECRET
JWT_SECRET=$(openssl rand -base64 48)
echo -e "${YELLOW}[5/7] 生成 JWT_SECRET${NC}"

# 6. 创建 .env 文件
cat > .env <<ENVFILE
DOMAIN=${DOMAIN}
ACME_EMAIL=${EMAIL}
JWT_SECRET=${JWT_SECRET}
# AI 配置（可选，推荐 DeepSeek 国内访问快）
# AI_PROVIDER=deepseek
# AI_API_KEY=sk-xxxxx
# AI_MODEL=deepseek-chat
ENVFILE
echo -e "${GREEN}  .env 已创建${NC}"

# 7. 使用国内优化版配置
cp deploy/docker-compose.cn.yml docker-compose.yml 2>/dev/null || true
cp deploy/Caddyfile.cn Caddyfile 2>/dev/null || true

# 8. 构建并启动
echo -e "${YELLOW}[6/7] 构建镜像并启动...${NC}"
docker compose up -d --build

# 9. 检查状态
echo -e "${YELLOW}[7/7] 检查服务状态...${NC}"
sleep 10
docker compose ps

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}  部署完成！${NC}"
echo -e "${GREEN}  访问地址: https://${DOMAIN}${NC}"
echo -e "${GREEN}  数据目录: ${APP_DIR}/love-data${NC}"
echo -e "${GREEN}========================================${NC}"
echo -e "${YELLOW}  注意：${NC}"
echo -e "  1. 确保域名 ${DOMAIN} 已解析到此服务器 IP"
echo -e "  2. 确保防火墙已开放 80/443 端口"
echo -e "  3. 国内服务器需完成 ICP 备案后 80/443 端口才可用"
echo -e "  4. 如部署在香港服务器，无需 ICP 备案"
echo -e ""
echo -e "${YELLOW}  常用命令：${NC}"
echo -e "  docker compose logs -f     # 查看日志"
echo -e "  docker compose restart     # 重启服务"
echo -e "  docker compose down        # 停止服务"
echo -e "  docker compose up -d       # 启动服务"