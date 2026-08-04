# ☁️ 云栖小站 MC 服务器官网

Minecraft 服务器「云栖小站」官网 + 后端一体项目。苹果 iOS 圆润磨砂玻璃风格前端，零外部 CDN 依赖，开箱即用。

> 本项目为**开源演示版**：所有真实凭据、服务器地址、数据库内容均已清除。
> 部署到自己的服务器时，请按下方指引填入你自己的配置。

---

## ✨ 功能特性

- **MC 服务器状态检测**：mcping 握手实时检测服务器在线状态、玩家数、版本、MOTD，30 秒缓存
- **多服务器支持**：可配置多个服务器地址（主地址 + 备用），自动取在线结果
- **管理后台**：登录后可管理公告、轮播、展示内容
- **聊天桥**：WebSocket 实时通道（与游戏内聊天互通）
- **玩家数据同步**：与 AuthMe / Dynmap 等后端服务集成（可配置）
- **验证页**：Cloudflare Turnstile 人机验证支持
- **磨砂玻璃 UI**：纯 CSS 实现，零外部字体/图标/CDN，加载快、离线可用
- **SQLite 存储**：无需外部数据库，单文件即插即用

## 🛠 技术栈

| 层 | 技术 |
|---|---|
| 后端 | Node.js + Express |
| 数据库 | SQLite（better-sqlite3） |
| MC 检测 | mcping-js（TCP 握手，无需 RCON） |
| 实时通信 | ws（WebSocket） |
| 前端 | 原生 HTML/CSS/JS（无框架、无 CDN） |

## 📁 目录结构

```
yunqi-station/
├── server.js              # 后端主程序（Express + WebSocket + SQLite）
├── admin-backend.js       # 管理后台 API（独立模块）
├── config.js              # 全局配置（服务器地址、端口、集成服务）
├── package.json           # 依赖清单
├── .env.example           # 环境变量模板（复制为 .env 填入真实值）
├── .gitignore             # 排除敏感文件（.env / data / uploads）
├── data/                  # 运行时自动创建（SQLite 库、公告 JSON）
└── public/                # 前端静态页面
    ├── index.html         # 首页（服务器状态 + 公告 + 轮播）
    ├── admin.html         # 管理后台入口页
    ├── admin/             # 后台页面（index / login）
    ├── community.html     # 圈子
    ├── chat.html          # 聊天
    ├── map.html           # 地图（Dynmap 代理）
    ├── commands-*.html    # 命令查询（玩家 / VIP / 管理员）
    ├── leaderboard.html   # 排行榜
    ├── gallery.html       # 展示
    ├── sponsor.html       # 赞助（自备收款码图片后启用）
    ├── shop.html          # 商城
    ├── profile.html       # 个人中心
    ├── verify.html        # 验证页（Turnstile）
    └── css/ js/           # 样式与脚本
```

## 🚀 快速开始

### 环境要求

- Node.js ≥ 18
- npm

### 1. 克隆并安装依赖

```bash
git clone git@github.com:abc123669/yunqi-station.git
cd yunqi-station
npm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
```

编辑 `.env`，至少填写必填项：

| 变量 | 必填 | 说明 |
|---|---|---|
| `ADMIN_PW` | ✅ | 管理后台密码（未设置则后台禁用） |
| `SESSION_SECRET` | ✅ | Session 签名密钥，`openssl rand -hex 32` 生成 |
| `TURNSTILE_SECRET` | ❌ | Cloudflare Turnstile 服务端密钥（验证页用） |
| `RCON_PASSWORD` | ❌ | MC 服务器 RCON 密码（后台远程执行命令用） |
| `SYNC_TOKEN` | ❌ | 网站与 MC 服数据同步鉴权令牌 |
| `VERIFY_KEY` | ❌ | 验证页签名密钥 |

> 🔒 `.env` 已被 `.gitignore` 排除，**切勿提交**。本项目代码不包含任何默认凭据，缺失时对应功能自动降级禁用。

### 3. 修改服务器配置

编辑 `config.js`：

```js
mcServers: [
  { host: '你的服务器地址', port: 25565, label: '主地址' },
],
server: { port: 4999, cacheTTL: 30000 },   // 端口与状态缓存时间
integration: {                              // 可选：与游戏后端集成
  authmeHost: '你的服务器地址', authmePort: 17596,
  dynmapHost: '你的服务器地址', dynmapPort: 48124,
}
```

### 4. 启动

```bash
node server.js
# 或使用 PM2 守护进程
pm2 start server.js --name yunqi-station
```

访问 `http://localhost:4999` 即可。

## 📡 API 端点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/status` | MC 服务器状态（在线/人数/版本/MOTD），30 秒缓存 |
| GET | `/api/announcements` | 公告列表 |
| GET | `/api/leaderboard` | 排行榜数据 |
| POST | `/manage/login` | 管理后台登录（返回 session cookie） |
| POST | `/manage/*` | 管理操作（需登录） |
| WS | `/ws` | 聊天桥 WebSocket 通道 |
| GET | `/api/map/...` | Dynmap 地图代理（可选） |

## 📦 数据存储

- `data/yunqi.db` — SQLite 数据库（公告、轮播、展示、用户等），首次启动自动创建
- `data/announcements.json` — 公告数据（JSON 文件，修改后自动生效）
- `public/uploads/` — 上传文件目录（已 gitignore）

## 💖 赞助支持

如果这个项目帮到了你，或者你想支持云栖小站的服务器运营，可以：

- **爱发电**：[afdian.com/a/yunqi-station](https://afdian.com/a/yunqi-station)（最方便，支持支付宝/微信）
- **GitHub Sponsors**：仓库右上角 Sponsor 按钮
- **官网赞助页**：部署后自带 `sponsor.html`（自备收款码图片即可启用）

所有赞助用于覆盖服务器成本（雨云机器 / VPS / 带宽 / 域名），纯自愿，不附带任何游戏内数值回馈。感谢每一位支持者 ❤️

## 🤝 开源协议

本项目采用 **Apache License 2.0** —— 详见 [LICENSE](LICENSE) 文件。

简单来说：你可以自由使用、修改、分发、商用（含闭源），需保留版权声明与 NOTICE 信息，并附带专利授权保护。**但请注意**：你部署后产生的数据（玩家信息、图片、运营内容）归你所有，请自行妥善保管，本项目按"AS IS"提供、不对其负责。

> 版权信息：Copyright 2026 abc123669
