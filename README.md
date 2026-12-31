<div align="center">

# 💕 我们的小屋 · We2

**一个属于你们两个人的私密花园 · A Private Space Just for Two**

[![Version](https://img.shields.io/badge/version-v1.6.0-ff8fa3?style=flat-square)](https://github.com/wangliang-2025/We2/releases/tag/v1.6.0)
[![Next.js](https://img.shields.io/badge/Next.js-14-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-SQLite-2d3748?style=flat-square&logo=prisma)](https://www.prisma.io/)
[![PWA](https://img.shields.io/badge/PWA-Ready-c084fc?style=flat-square)](#-pwa-桌面安装与离线体验)
[![License](https://img.shields.io/badge/license-MIT-34d399?style=flat-square)](#license)

用 **Next.js 14 (App Router)** 与 **SQLite** 打造的可自托管情侣专属 Web 应用。  
**马卡龙撞色 + 液态玻璃质感** · **中英双语** · **PWA 桌面安装** · **SSE 实时同步** · **隐私优先**

</div>

---

## ✨ 为什么是「我们的小屋」

- **真正私密的自托管空间**：数据完全保存在你自己的 SQLite 与本地目录中，支持私密日记、时间胶囊解锁、个人私密收藏、默认仅自己可见的偏好档案与严格权限隔离。
- **双人实时陪伴体验**：相恋计时、双城天气、下次见面倒计时、每日情侣问答（双方答完原子揭晓）、悄悄话引用回复与已读回执、心情打卡与抱抱/摸摸头互动。
- **把回忆沉淀成时间线**：自动汇聚「那年今日」、跨模块恋爱时光轴、共同月历，以及按统一口径生成的月度/年度回忆报告、回忆相册与脱敏分享卡片。
- **为长期使用而设计的工程细节**：个人分卷 ZIP 备份与整站 GFS 自动备份恢复演练、可选本机离线草稿与消息幂等重试、分事件多渠道推送与免打扰、以及 71 项端到端集成测试守护。

---

## 🧭 功能一览

| 模块 | 核心能力 |
|---|---|
| 🏠 **个性化首页** | 12 张可自由排序与显隐的个人卡片（隐藏零请求开销）、相恋计时、双城天气、纪念日与下次见面倒计时、每日情话、每日情侣问答、那年今日、年度回顾摘要 |
| 📸 **相册** | 4 种视图（网格 / 瀑布流 / 拍立得 / 时间线）、相册分组、原图可选留存、大图轻量点赞与按需单层评论 |
| 📖 **日记 & 时间胶囊** | 公开 / 私密 / 未来解锁时间胶囊、跨设备草稿版本冲突检测、离线临时便签一键导入、公开日记单层评论 |
| 💬 **悄悄话** | 文字 / 图片 / 戳抱亲摸头互动、引用回复与上下文精准定位、个人私密收藏、漂流瓶、已发送/已读回执与弱网幂等重试 |
| 🗓️ **纪念日 & 共同日历** | 纪念日倒计时（闰日 `2/29` 兼容）、共同月历汇总全模块日期、全天/定时共同日程（含跨时区与夏令时校验）、按人独立提前量提醒 |
| 🕰️ **时光轴 & 回忆报告** | 恋爱时光轴（`/timeline`）按年月串联全站回忆；月度/年度回忆（`/review`）支持源记录溯源、回忆相册编排、可选 AI 总结与脱敏 HTML 分享卡片导出 |
| ✅ **心愿清单** | 5 大分类、目标截止日（联动共同日历）、完成进度可视化与心愿配图 |
| 🗺️ **恋爱地图** | Leaflet 交互选点、想去 / 去过足迹管理、低缩放点位聚合、见面日程确认到访联动 |
| 😊 **心情日历** | 双方每日打分、共享备注、近 30 天趋势；对方心情旁支持「抱抱你 / 摸摸头 / 陪你聊聊」回应与可选低落关怀提醒 |
| 😤 **吐槽墙 & 趣味游戏** | 吐槽分类、锤子互动、AI 道歉生成；每日情话、暗号解锁、实时同步涂鸦板 |
| 🔍 **全局搜索与快捷操作** | 支持 `⌘K / Ctrl+K` 随时呼出，覆盖照片、日记、心愿、纪念日与足迹，空查询提供快捷直达与键盘导航 |
| ⚙️ **设置与数据安全** | 中英双语、深浅色主题、情侣偏好档案、多渠道推送与免打扰、外部 AI 限额与备用切换、30 天回收站、关系归档、个人分卷备份与恢复 |

---

## 🚀 快速开始

### 本地开发（推荐 Node.js 22）

端口默认 **`1314`**（一生一世）。首次运行会自动安装依赖、生成 `.env` 并初始化本地 `prisma/local.db`。

- **macOS / Linux**：
  ```bash
  bash start.sh
  ```
- **Windows**：
  ```powershell
  .\start.ps1
  ```
- **手动启动**：
  ```bash
  # 仅在没有 .env 时创建，请按文件说明填写随机 JWT_SECRET
  test -f .env || cp .env.example .env
  npm ci
  npx prisma generate
  touch prisma/local.db
  npx prisma migrate deploy
  npm run dev   # 打开 http://localhost:1314
  ```

### 双人加入流程

1. **第一位成员**访问 `/register` 注册账号并创建小屋，获得 **6 位邀请码**。
2. **第二位成员**访问 `/join` 输入邀请码加入同一空间。
3. 双方进入 **设置页** 完善昵称、相恋日期、所在城市、主题、通知渠道，并分别生成 **个人恢复码** 离线妥善保存（用于忘记密码找回）。

---

## 📱 PWA 桌面安装与离线体验

- **安装到主屏**：支持 Android / 桌面端 Chrome、Edge 一键安装及 iPhone Safari「分享 → 添加到主屏幕」；图标与应用名均为中性品牌视觉，不暴露任何隐私或伴侣信息。
- **严格隐私缓存**：`public/sw.js` 仅缓存版本化静态资源与无账号信息的 `/offline` 页面，**绝不缓存** `/api/*`、`/uploads/*`、登录认证响应与个性化 HTML。
- **离线草稿与平滑更新**：离线冷启动进入 `/offline` 可先写临时便签，联网登录后在日记页一键导入；在设置中可选开启「本机保留未同步内容」（仅建议个人可信设备）；检测到新版本时提示「保存后更新」，不打断编辑或上传。

---

## 🔔 手机推送与外部 AI

在 **「设置 → 通知与 AI」** 中按账号独立配置，密钥全部加密存储且不包含在个人导出中：

| 通知渠道 | 说明 |
|---|---|
| **微信 · [Server酱 Turbo](https://sct.ftqq.com/sendkey/)** | 粘贴 SendKey 或推送链接，确认微信通道已开启 |
| **iPhone · [Bark](https://bark.day.app/)** | 粘贴 App 中的设备推送链接，支持分组与铃声设置及自建服务 |
| **安卓 · [ntfy](https://docs.ntfy.sh/subscribe/phone/)** | 订阅随机长主题名后粘贴主题链接，受保护主题可另填访问令牌 |

- **精细控制**：支持分事件独立路由、跨午夜免打扰时段、免打扰结束后未读汇总摘要、连续消息合并秒数与推送记录重试追踪；私密日记与未解锁胶囊内容绝不外发。
- **外部 AI（可选）**：兼容任意 OpenAI Chat Completions 接口（DeepSeek / 通义 / 智谱 / OpenAI 等），支持主备服务配置、每日调用上限、月度用量统计与功能级开关；主服务超时不自动切换备用，回忆总结与礼物建议均需先预览脱敏内容并显式确认后才外发。

---

## 🐳 生产部署与运维备份

> **推荐使用 Docker + Caddy 自托管**（不建议 Vercel 等无状态 Serverless 平台，因为数据保存在服务端 SQLite 文件与本地上传目录）。

```bash
cp .env.production.example .env
# 填写 DOMAIN、ACME_EMAIL、JWT_SECRET、CRON_SECRET 等配置
docker compose up -d --build
```

- 详细部署步骤与国内镜像加速：见 [DEPLOY.md](./DEPLOY.md) / [DEPLOY-CN.md](./DEPLOY-CN.md)
- **离线定时提醒（可选）**：配置随机 `CRON_SECRET`（至少 16 位）并设置定时任务，用于在双方关闭页面时触发纪念日与共同日程提醒：
  ```bash
  */5 * * * * curl -fsS -H "x-cron-secret: YOUR_CRON_SECRET" https://your-domain/api/cron/anniversaries
  ```
- **个人备份与整站快照**：
  - 网页端「设置 → 个人备份与恢复」支持 JSON、单卷 ZIP 与 100 MiB / 50 MiB 多卷流式备份恢复（带签名校验、缺图暂缓与防覆盖保护）。
  - 服务器整站备份与空环境恢复演练内置于 [deploy/backup.sh](./deploy/backup.sh) 与 [deploy/restore-drill.sh](./deploy/restore-drill.sh)（支持 SQLite 在线快照、外键校验、GFS 7d/4w/6m 分层保留、AES-256-GCM 异地加密复制与演练外发熔断 `WE2_BLOCK_OUTBOUND=1`）。

### 从旧版本升级

```bash
# 1. 先在项目目录外备份数据库、uploads 目录与 .env
# 2. 拉取最新代码后执行：
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
```

> 非 Docker standalone 模式运行时，请同步复制 `public/` 与 `.next/static/` 到 `.next/standalone/`（项目 `Dockerfile` 已自动处理）。

---

## 🧪 开发验证与回归测试

项目内置 71 项全链路集成测试（启动真实 production standalone 服务与临时 SQLite，结束后自动清理）：

```bash
npm run lint
npx tsc --noEmit --incremental false
npm run build
npm test
```

---

## 🛠️ 技术栈与项目结构

- **前端**：Next.js 14（App Router）、React 18、TypeScript、Tailwind CSS、Framer Motion、Lucide Icons、Leaflet
- **后端与数据**：Prisma + SQLite（WAL 模式，可按需切换 PostgreSQL）、JWT + HttpOnly Cookie + bcrypt、SSE 实时事件总线、Sharp WebP 压缩

```text
src/
├── app/              # 页面（首页、相册、日记、悄悄话、共同日历、时光轴、回忆报告、离线页等）与 API 路由
├── components/       # UI 组件（首页卡片、日历、评论、PWA、设置面板等）
├── i18n/             # 中英双语词典（自动校验键名 100% 对称）
└── lib/              # 认证、存储、同步、备份、通知、AI、日历、回忆统计核心模块
prisma/               # 数据模型与增量迁移脚本
deploy/               # Docker 国内配置、整站备份引擎与恢复演练脚本
tests/                # 覆盖 V1.3.0 → V1.5.0 的端到端集成测试套件
```

---

## 📋 版本更新记录

### V1.6.0（当前版本）· 液态玻璃精雕、深浅主题修复与全站交互美化
- **主题与玻璃材质精修**：修复 Tailwind `dark:` 选择器与手动深浅主题对齐（解决 126 处深浅错位及深色模式输入框聚焦/按钮悬停白底问题），补齐 `mint` 色阶修复全站 11 处渐变断色；新增微磨砂背景纹理、柔光流光骨架与马卡龙按钮光泽回弹。
- **全站原生弹窗清零**：新增全局液态玻璃确认弹窗 `ConfirmProvider`，彻底替换全站 36 处浏览器原生 `confirm()` 对话框。
- **导航与快捷操作升级**：`SideNav` 与 `MobileNav` 接入 Framer Motion `layoutId` 弹性滑动胶囊；侧边栏补齐「恋爱时光轴」「回忆报告」顶层入口与三段轻分组，新增一键切换浅色/深色/自动主题按钮；移动端横向导航新增右侧羽化与自动居中滚动。
- **高频页面细节打磨**：首页头像区去除伴侣侧误导编辑图标并补齐双语在线状态、6 张统计卡片支持一键直达对应模块、最近回忆日记卡换用专属图标；聊天支持 3 分钟内同人连续消息气泡分组与时间戳收紧；相册拍立得与日记深色阅读排版全面精修。

### V1.5.1 · 零 UI 改动底层加固、性能与 CI 升级
- **安全加固**：新增带容量上限与自动淘汰的统一限流器覆盖登录、注册、邀请码加入、恢复码重置与改密接口；`apiHandler` 增加同源 `Origin` CSRF 校验与带 `reqId` 的脱敏错误日志。
- **性能与资源**：私有图片接口改用流式传输并增加强 `ETag` 304 复用（每次仍必经会话与归属鉴权，兼顾隐私与零字节重传）；补齐 SQLite WAL 并发 PRAGMA，单用户 SSE 连接上限保护自动回收过期句柄。
- **备份与运维**：个人备份补齐共同日程、提醒偏好、每日问答（严守未揭晓隔离）与回忆相册；新增轻量 `GET /api/health` 探针升级 Docker 健康检查，并接入 GitHub Actions CI 自动验证构建与 71 项全链路集成测试。

### V1.5.0 · 桌面安装、个性化首页与月度年度回忆
- 完整 PWA 清单、中性马卡龙图标、严格允许列表 Service Worker、安全区与深浅色主题适配，以及 `/offline` 离线启动页与临时便签导入日记。
- 按账号隔离的个性化首页卡片排序与显隐（隐藏卡片零请求开销、乐观锁冲突检测、键盘/触控等价排序）。
- 全新 `/review` 月度与年度回忆详情页：按小屋时区统一统计口径、回忆相册挑选/排序/换封面、可选 AI 总结与脱敏 HTML 分享卡片本地导出。
- 体验打磨：全站清零原生 `alert()` 统一使用液态玻璃 Toast；新增 `⌘K / Ctrl+K` 全局搜索直达与键盘导航、移动端聊天快捷操作条、返回顶部按钮、实时断网感知与系统减弱动效适配。

<details>
<summary>展开查看历史版本（V1.4.2 → V1.3.0）</summary>

- **V1.4.2 · 聊天引用与收藏、照片和日记互动、偏好档案**：聊天引用回复与上下文精准定位、个人私密收藏（消息与已揭晓问答）、照片幂等点赞、照片与公开/已解锁日记单层评论、10 分类情侣偏好档案（默认私密、显式共享与 AI 权限复核）。
- **V1.4.1 · 共同日历、下次见面与心情回应**：纪念日页切换进入共同月历、全天/定时共同日程（含跨时区与夏令时春跳/秋回校验）、首页下次见面倒计时、按人独立提前量提醒与发送前版本复核、心情日历抱抱/摸摸头/陪你聊聊回应与可选低落关怀提醒。
- **V1.4.0 · 那年今日、每日情侣问答与恋爱时光轴**：统一回忆查询 `/api/memories`、首页「那年今日」与「每日情侣问答」（30 题双语内置题库 + 自定义问题、未揭晓隔离、原子揭晓与连续天数）、恋爱时光轴 `/timeline`。
- **V1.3.5 · 整站自动备份、监测与恢复演练**：零依赖跨平台备份引擎 `deploy/lib/backup-engine.mjs`、SQLite 在线快照与媒体一致性核对、GFS 保留策略、AES-256-GCM 加密异地复制、空环境恢复演练与 `/api/cron/ops-status` 监测。
- **V1.3.4 · 大数据性能、手机体验与双语优化**：SQLite WAL + `busy_timeout` 与 7 组复合索引、`(createdAt, id)` 稳定组合游标分页、断线增量分批追平、会话窗口化渲染、地图网格聚合、输入法组词拦截与中英词典键名对称校验。
- **V1.3.3 · 通知渠道与外部 AI 升级**：分事件多渠道路由、跨午夜免打扰与未读摘要、连续消息合并、确定性错误停试与超时 `uncertain` 保护；外部 AI 主备服务、模型列表拉取、每日上限、月度统计与 8 项功能级授权。
- **V1.3.2 · 离线草稿、消息重试与多设备同步**：可选本机 IndexedDB 离线存储（按账号与小屋隔离）、日记草稿与正文版本冲突面板、软删除墓碑、消息 `clientMessageId` 幂等去重与伴侣已读回执。
- **V1.3.1 · 个人备份与恢复升级**：修复日记与草稿同删恢复、统一媒体依赖与缺图暂缓保护、低内存流式 ZIP 处理、100/50 MiB 多卷导出与乱序补传恢复报告。
- **V1.3.0 · 回收站、草稿与关系归档**：30 天回收站、自动保存个人草稿、双人确认解除绑定与归档只读空间、个人恢复码与全局登出。

</details>

---

## 💡 常见问题

**Q：对方看不到我新发布的内容？**  
A：请确认双方已通过邀请码加入同一小屋且处于登录状态；数据通过 SSE 实时同步，网络波动时会自动轮询补齐。私密日记、未解锁胶囊、个人收藏和未开启共享的偏好仅作者本人可见。

**Q：照片和数据库存在哪里？**  
A：本地开发默认位于 `prisma/local.db` 和 `uploads/`；Docker 部署持久化在 `/data/db.sqlite` 与 `/data/uploads` 卷中。

**Q：如何修改整体配色？**  
A：可调整 `tailwind.config.ts` 中的 `macaron` 色板与 `src/app/globals.css` 中的玻璃背景变量。

---

## License

MIT — 自由使用、修改与再创作。
