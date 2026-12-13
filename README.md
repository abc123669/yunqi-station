# 云栖小站（Yunqi Station）

Minecraft 生存服务器官方网站与一体化后端（Node.js + Express + SQLite + WebSocket）。

## 核心特性

- **官网前端**：深浅色主题、服务端实时在线人数与延迟展示、公告与置顶、玩家图库、排行榜、规则与命令手册、玩家圈子与聊天桥。
- **全功能问卷与投票系统（`/surveys`、`/survey/:slug`、`/admin/surveys`）**：
  - 支持单选、多选、下拉、单行/多行文本、评分量表、说明块、纯自定义 HTML/CSS 块。
  - 支持可视化拖拽编辑、实时预览、结果统计图表与 CSV/JSON 导出。
  - 服务端结构化 CSS 作用域隔离与 HTML 白名单净化，支持 `@keyframes`、`@media`、CSS 变量、伪元素等复杂自定义样式，不污染全站外壳。
  - 支持匿名或强制游戏账号登录填写、防重复提交、限流，以及可选的提交后自动发奖桥接（`surveys/rewards.js`）。
- **管理后台与中继面板（`/manage`、`/admin/*`）**：
  - 站点内容管理：图片与首页展示（`/admin/upload`）、公告管理（`/admin/announce`）、圈子管理（`/admin/community`）、问卷与投票（`/admin/surveys`）。
  - 运维面板（`/manage`）：通过 WebSocket 中继（`/ws/relay`）接入 MC 服务器状态、实时控制台日志、RCON 命令、文件管理与配置读写。

## 快速开始

```bash
git clone https://github.com/abc123669/yunqi-station.git
cd yunqi-station
npm install
cp .env.example .env
# 编辑 .env，至少填入 SESSION_SECRET 与 ADMIN_PW
# 编辑 config.js，填入你的服务器地址与名称
npm start
```

默认监听 `http://localhost:4999`（可通过 `PORT` 环境变量修改）。

## 生产部署建议

- 使用 `systemd` 或 `pm2` 守护进程，前层配 Caddy / Nginx 提供 HTTPS 反向代理。
- `/ws/relay` 中继端口（默认 `5007`）仅建议对内网或 Tailscale 白名单开放，勿直接暴露到公网。
- `public/profile.html` 与 `public/verify.html` 中的 Cloudflare Turnstile `sitekey` 如需启用人机验证，请替换为自己的站点 Key。

## License

MIT
