# 我们的小屋 · 国内部署指南

## 方案对比

| 方案 | 月费 | 延迟 | ICP备案 | 推荐度 |
|------|------|------|---------|--------|
| 🇭🇰 香港轻量云 | ~24元 | 30-60ms | ❌ 不需要 | ⭐⭐⭐⭐⭐ 最推荐 |
| 🇨🇳 国内云(已备案) | ~8元 | 5-10ms | ✅ 需要 | ⭐⭐⭐⭐ 最便宜 |
| ☁️ Cloudflare Tunnel | 0元 | 80-150ms | ❌ 不需要 | ⭐⭐⭐ 免费方案 |
| 🔧 内网穿透(frp) | ~5元 | 10-30ms | ❌ 不需要 | ⭐⭐⭐ 有公网 IP 时 |

---

## 方案一：香港服务器（推荐，无需备案）

### 1. 购买服务器
- **阿里云香港**：轻量应用服务器 2C2G 30Mbps，约 24元/月
- 选择 Ubuntu 22.04 系统
- 开放端口：22（SSH）、80（HTTP）、443（HTTPS）

### 2. 购买域名
- 推荐：Namesilo / Cloudflare / 阿里云万网
- 建议 `.cn` 或 `.com` 域名

### 3. 域名解析
- 将域名 A 记录指向服务器 IP

### 4. 上传代码
```bash
# 在服务器上
cd /opt
git clone https://github.com/wangliang-2025/We2.git love-diary
cd love-diary

# 运行部署脚本
chmod +x deploy/deploy-cn.sh
sudo ./deploy/deploy-cn.sh your-domain.com your-email@qq.com
```

### 5. 配置 AI（可选）
```bash
# 编辑 .env 文件
nano .env

# 添加以下内容（推荐 DeepSeek，国内访问快）
AI_PROVIDER=deepseek
AI_API_KEY=sk-你的API密钥
AI_MODEL=deepseek-chat

# 重启
docker compose up -d
```

---

## 方案二：国内服务器（需 ICP 备案）

### 备案流程（7-20 天）
1. 购买域名 + 国内服务器（阿里云/腾讯云）
2. 在云平台提交 ICP 备案申请
3. 上传身份证、拍照核验
4. 等待管局审核（通常 7-15 个工作日）
5. 备案通过后，80/443 端口自动开放

### 备案注意事项
- 个人备案：网站名不能含"博客""论坛""社区"等
- 建议用"个人学习笔记"或"个人生活记录"作为网站名
- 备案期间域名不能访问

### 部署步骤（备案通过后）
```bash
# 同上，使用一键部署脚本
sudo ./deploy/deploy-cn.sh your-domain.com your-email@qq.com
```

---

## 方案三：Cloudflare Tunnel（免费，无需备案）

### 优势
- 完全免费
- 不需要开放端口
- 不需要 ICP 备案
- 自动 HTTPS

### 部署步骤
```bash
# 1. 安装 cloudflared
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared
chmod +x /usr/local/bin/cloudflared

# 2. 登录 Cloudflare（需要 Cloudflare 账号，域名需托管在 Cloudflare）
cloudflared tunnel login

# 3. 创建隧道
cloudflared tunnel create love-diary

# 4. 配置隧道
cat > ~/.cloudflared/config.yml <<EOF
tunnel: <隧道ID>
credentials-file: /root/.cloudflared/<隧道ID>.json

ingress:
  - hostname: your-domain.com
    service: http://localhost:3000
  - service: http_status:404
EOF

# 5. 启动 Next.js（不用 Docker，直接跑）
npm install
npx prisma generate
npx prisma migrate deploy
npm run build
npm start &

# 6. 启动隧道
cloudflared tunnel run love-diary
```

---

## 方案四：内网穿透（frp，有公网 IP 时）

### 前提
- 有一台有公网 IP 的机器作服务端
- 或者使用免费的 frp 服务

### 部署
```bash
# 服务端（有公网 IP 的机器）
wget https://github.com/fatedier/frp/releases/download/v0.52.0/frp_0.52.0_linux_amd64.tar.gz
tar -xzf frp_0.52.0_linux_amd64.tar.gz
cd frp_0.52.0_linux_amd64

# 编辑 frps.toml
cat > frps.toml <<EOF
bindPort = 7000
vhostHTTPPort = 8080
EOF

./frps -c frps.toml &

# 客户端（运行 We2 的机器）
cat > frpc.toml <<EOF
serverAddr = "你的公网IP"
serverPort = 7000

[[proxies]]
name = "web"
type = "http"
localPort = 3000
customDomains = ["your-domain.com"]
EOF

./frpc -c frpc.toml &
```

---

## 国内优化说明

### 1. Docker 镜像加速
`docker-compose.yml` 已配置阿里云镜像加速器，解决 Docker Hub 拉取慢的问题。

### 2. npm 镜像
`Dockerfile` 已使用 `registry.npmmirror.com`（淘宝 npm 镜像），构建速度大幅提升。

### 3. HTTPS 证书
`Caddyfile.cn` 使用 ZeroSSL 替代 Let's Encrypt，国内访问更稳定。

### 4. AI 推荐
国内用户推荐使用 **DeepSeek**（deepseek-chat），价格低（1元/百万token），国内访问快。

### 5. 天气 API
使用 Open-Meteo（免费、无需 API Key），服务器端调用，不受客户端网络限制。

### 6. 地图
使用 OpenStreetMap 免费瓦片，无需 API Key。

---

## 防火墙配置

```bash
# Ubuntu
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable

# 阿里云/腾讯云安全组
# 在云控制台添加入方向规则：
# - 22 (SSH)
# - 80 (HTTP)
# - 443 (HTTPS)
```

---

## 备份与恢复

```bash
# 备份数据库和上传文件
tar -czf love-backup-$(date +%Y%m%d).tar.gz /opt/love-diary/love-data

# 恢复
tar -xzf love-backup-20240101.tar.gz -C /opt/love-diary/

# 自动备份（crontab）
0 3 * * * tar -czf /backup/love-$(date +\%Y\%m\%d).tar.gz /opt/love-diary/love-data
```

---

## 常见问题

**Q: 80/443 端口被屏蔽？**
A: 国内服务器在 ICP 备案通过前，运营商默认屏蔽 80/443 端口。备案通过后自动开放。建议先用香港服务器或 Cloudflare Tunnel。

**Q: Docker 构建很慢？**
A: 已配置国内镜像加速。如果仍然慢，可以先手动拉取基础镜像：
```bash
docker pull docker.1ms.run/node:22-alpine
docker tag docker.1ms.run/node:22-alpine node:22-alpine
docker pull docker.1ms.run/caddy:2-alpine
docker tag docker.1ms.run/caddy:2-alpine caddy:2-alpine
```

**Q: Caddy 证书申请失败？**
A: 确保域名已正确解析到服务器 IP。如果使用 Cloudflare CDN（橙色云朵），需要关闭代理或使用 DNS 挑战方式。

**Q: 如何更新？**
```bash
cd /opt/love-diary
git pull
docker compose up -d --build
```

---

## 香港服务器常见问题

**Q: 香港服务器需要备案吗？**
A: 不需要。香港服务器不受中国大陆 ICP 备案限制，80/443 端口直接可用。

**Q: 香港服务器访问速度如何？**
A: 中国大陆到香港延迟约 30-60ms。阿里云香港 BGP 线路对电信/联通/移动优化较好，实际体验流畅。

**Q: 香港服务器 GitHub 访问慢？**
A: 可以改用国内镜像拉取：
```bash
git clone https://gitee.com/mirrors/We2.git  # 如果没有镜像
# 或者使用代理
git clone https://ghproxy.com/https://github.com/wangliang-2025/We2.git
```

**Q: Docker 镜像拉取慢？**
A: 香港服务器可以直接访问 Docker Hub，通常不需要镜像加速。如果仍然慢，可手动拉取：
```bash
docker pull node:22-alpine
docker pull caddy:2-alpine
```

**Q: Caddy 证书申请失败？**
A: 香港服务器 Let's Encrypt/ZeroSSL 都可正常访问。常见失败原因：
1. 域名 DNS 未正确解析到服务器 IP（用 `dig your-domain.com` 检查）
2. 防火墙未开放 80 端口（Caddy 需要 80 端口做 HTTP-01 验证）
3. 域名使用了 Cloudflare CDN（橙色云朵），需关闭代理或改用 DNS 挑战

**Q: 数据存储在哪里？**
A: Docker volume `love-data` 存储在 `/var/lib/docker/volumes/` 下。备份建议：
```bash
# 备份到 /opt/backup
docker run --rm -v love-data:/data -v /opt/backup:/backup alpine tar czf /backup/love-$(date +%Y%m%d).tar.gz -C /data .
```

**Q: 如何迁移到新服务器？**
```bash
# 旧服务器
docker run --rm -v love-data:/data -v $(pwd):/backup alpine tar czf /backup/love-backup.tar.gz -C /data .

# 新服务器（部署后恢复）
tar xzf love-backup.tar.gz -C /var/lib/docker/volumes/love-data/_data/
docker compose restart
```