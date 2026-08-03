# ☁️ 云栖小站 MC 服务器官网

MC 服务器「云栖小站」官网 + 后端，苹果 iOS 圆润磨砂风格。

## 📦 项目结构

```
yunqi-station/
├── config.js              # 全局配置（MC地址、端口、开服时间）
├── package.json           # 依赖
├── server.js              # 后端主程序（Express + mcping-js）
├── README.md              # 本文件
├── data/
│   └── announcements.json # 公告数据（修改后自动生效）
└── public/
    └── index.html         # 前端官网（磨砂玻璃风，零外部依赖）
```

## 🚀 部署步骤

### 1. 环境要求
- Node.js ≥ 20
- npm

### 2. 安装依赖
```bash
cd yunqi-station
npm install
```

### 3. 配置
编辑 `config.js`，修改以下参数：
- `mcServer.host` — MC 服务器地址
- `mcServer.port` — MC 服务器端口
- `server.port` — 后端服务端口（默认 3000）
- `schedule` — 开服时间规则

### 4. 修改公告
编辑 `data/announcements.json`，修改后自动生效，无需重启。

### 5. 启动
```bash
npm start
# 或 node server.js
```

访问 http://localhost:3000 打开官网。

### 6. 生产部署（建议）
```bash
# 使用 pm2 守护进程
npm install -g pm2
pm2 start server.js --name yunqi-station
pm2 save
pm2 startup
```

## 🔌 API 接口

| 接口 | 方法 | 说明 |
|------|------|------|
| `/api/status` | GET | MC 服务器在线状态、人数、开服倒计时 |
| `/api/announcements` | GET | 公告列表（置顶优先） |

### `/api/status` 返回示例
```json
{
  "online": false,
  "players": 0,
  "maxPlayers": 0,
  "motd": "",
  "version": "1.21.11",
  "scheduleStatus": "offline",
  "nextOpen": "2026-05-08T10:00:00.000Z",
  "nextOpenText": "5天1小时40分"
}
```

## ⚙️ 技术栈
- **前端**: 纯 HTML + CSS + Vanilla JS，零外部依赖
- **后端**: Node.js + Express + cors + mcping-js
- **缓存**: 内存缓存，status 30秒 / 公告 60秒自动刷新
