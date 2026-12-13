# 云栖小站 · YUNQI STATION

> **东方山水编辑美学 × 现代极简架构的 Minecraft 生存服官网与一体化后端**
> 黛夜月白 · 宣纸淡墨 · 朱砂作印 · 动态云海画布 · 零框架原生交互 · 全功能可定制问卷引擎 · WebSocket 实时运维中继

---

## 设计语言 · 云栖山水（Editorial Oriental Minimalism）

市面上的游戏官网大多困在「霓虹渐变 + 重阴影圆角卡片 + 廉价图标堆砌」的模板里。**云栖小站**从零重构了一套面向东方审美的 **编辑式极简设计系统（`qiguang.css`）**：

### 1. 黛夜 × 宣昼：双极光影色域
- **夜 · 黛（Dark）**：以 `#0b1016` 黛蓝夜空为幕、`#e8e4da` 月白作字，焦墨远山与云海在底层缓缓流动。
- **昼 · 宣（Light）**：宣纸素底配淡墨层次，一轮朱日点题，日间阅读通透不刺眼。
- **朱砂只作「印」**：全站唯一强调色 `#e0583d`（朱砂印色）严格克制——仅用于当前态、序号、主按钮与焦点高亮；其余全部信息层级只靠墨色浓淡、大留白、细 Hairline 线条与字号比例建立，彻底告别视觉噪音。

### 2. 编辑式精密排版 × 自托管字体体系
- 全站自托管 **`Yunqi Serif`（中文衬线）** 与 **`Yunqi Latin / Italic`（西文衬线与斜体）**，严格遵守 `font-src 'self'` CSP 策略，零外部字体 CDN 拖慢首屏。
- 借由 `--q-*` / `--yq-*` 设计 Token 与 `.q-*` 编辑式排版组件驱动整站视觉，支持深浅主题瞬时无闪烁切换，桌面与移动端自适应排版。

### 3. 跟手交互与零掉帧性能纪律
- **动态云海山水画布**：首页搭载实时渲染的东方山水云海背景与磁吸按钮微交互，同时保留 `demo-3d.html` 空间交互实验页。
- **硬件合成层约束**：所有过渡动画严守 `opacity` 与 `transform`，避开全屏 `mix-blend-mode`、逐字滤镜与滥用 `backdrop-filter`，在低功耗设备与移动端同样丝滑跟手。

---

## 核心功能全景

### 官网与社区体验
- **实时服况与一键复制**：多节点 MC Ping 状态探测、在线人数、延迟与版本展示，点击地址即复制。
- **社区与内容矩阵**：公告与置顶系统、玩家圈子、光影图库（支持首页精选与 WebP 自动压缩）、排行榜、服务器规则与分层命令手册（玩家 / VIP / 管理）。
- **实时聊天桥**：基于 WebSocket（`/ws/chat`）打通网页端与游戏内聊天。
- **账号与安全**：支持本地社区账号与游戏内 AuthMe 联合验证、设备授权确认、弱密码拦截与可选 Cloudflare Turnstile 人机验证。

### 专业级问卷与投票引擎（`/surveys` · `/survey/:slug` · `/admin/surveys`）
- **8 种题型与区块**：单选（含「其他」）、多选（项数约束）、下拉选择、单行/多行文本（支持 MC ID / 邮箱 / URL / 数字 / 正则校验）、评分量表、分隔说明块、纯自定义 HTML/CSS 区块。
- **可视化工作台 + 复杂自定义 CSS / HTML**：支持拖拽排序、实时编译预览；服务端自带**结构化 CSS 作用域编译器**与 HTML 白名单净化器，完整支持 `@keyframes`（自动命名空间防冲突）、`@media`、`@supports`、CSS 变量、伪元素与 Grid/Flex，样式严格隔离在问卷容器内，绝不破坏全站外壳。
- **统计、导出与自动化联动**：内置实时聚合统计图表、答卷明细、UTF-8 BOM CSV（防公式注入）与 JSON 导出；支持匿名或强制游戏账号登录填写、防重复提交、限流，并预留提交后自动发奖桥接模块（`surveys/rewards.js`）。

### 一体化管理后台与 MC 运维中继（`/manage` · `/admin/*`）
- **站点内容管理**：图片与首页展示（`/admin/upload`）、公告管理（`/admin/announce`）、圈子管理（`/admin/community`）、问卷与投票（`/admin/surveys`），全入口双向互通。
- **WebSocket 运维中继（`/ws/relay`）**：无需暴露 RCON 或 SSH 到公网，通过内网加密中继即可在 `/manage` 实时查看多服状态与 TPS、拉取控制台日志、发送命令、在线浏览与编辑服务器文件及配置。

---

## 技术栈

- **后端**：Node.js + Express 4 + `better-sqlite3`（WAL 模式）+ `ws` + `rcon-client` + `mcping-js` + `multer` / `sharp`
- **前端**：原生 HTML / CSS / ES6 模块化架构（零前端构建步骤、极速冷启动、开箱即改）

---

## 快速开始

```bash
git clone https://github.com/abc123669/yunqi-station.git
cd yunqi-station
npm install
cp .env.example .env
# 编辑 .env，至少填入 SESSION_SECRET 与 ADMIN_PW
# 编辑 config.js，填入你的服务器地址与站点名称
npm start
```

默认监听 `http://localhost:4999`（可通过 `PORT` 环境变量覆盖）。未配置 `.env` 时也可安全降级启动以预览前端视觉与公开页面。

## 生产部署建议

- 推荐使用 `systemd` 或 `pm2` 托管进程，前层配 Caddy / Nginx 反代并启用 HTTPS。
- `/ws/relay` 中继端口（默认 `5007`）建议仅对内网或 Tailscale 白名单开放，切勿直接暴露至公网。
- 如需开启 Cloudflare Turnstile 人机验证，请将 `public/profile.html` 与 `public/verify.html` 中的 `YOUR_TURNSTILE_SITEKEY` 替换为你的站点 Key，并在 `.env` 中配置 `TURNSTILE_SECRET`。

## License

MIT
