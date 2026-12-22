# 云栖小站 · 源码交付包

MC 服务器「云栖小站」的官网 **前端 + 后端完整源码**，从生产环境（Oracle OCI 伦敦节点）
打包并**脱敏**后导出，用于交给外部模型做优化/重构。

- 打包时间：2026-12-22
- 来源：`https://yunqimc.cn/`（生产，Express :4999 + 静态前端）
- 技术栈：**Node.js + Express 4 + better-sqlite3**，前端为**原生 HTML/CSS/JS（无构建步骤）**
- 包大小：约 7 MB（不含 `node_modules` 与二进制产物）

---

## 1. 目录结构

```
├── server.js              # 主后端（~1500 行）：页面路由、MC 状态探测、聊天桥、监控
├── admin-backend.js       # 管理后台（会话鉴权 + 运维中继 WebSocket）
├── station-runtime.js     # 启动/运行时装配
├── annual-api.js          # 年度数据 API
├── config.js              # 站点配置（公开地址 / 探测列表 / 集成地址）
├── package.json
├── surveys/               # 问卷与投票系统（独立模块，含服务端渲染的管理页）
│   ├── index.js  routes.js  store.js  schema.js
│   ├── sanitizer.js  validator.js  rewards.js
│   └── views/survey-admin.html
├── public/                # 前端全部资源（141 个文件，约 5.2 MB）
│   ├── index.html         # 首页
│   ├── chat.html  community.html  collection.html  leaderboard.html
│   ├── profile.html  gallery.html  rules.html  shop.html  sponsor.html
│   ├── commands-player.html  commands-admin.html  commands-vip.html
│   ├── stats.html  monitor.html  survey.html  surveys.html  verify.html
│   ├── download.html  login.html  404.html  demo-3d.html
│   ├── admin/             # 管理后台页面
│   ├── annual/            # 年度页（独立皮肤）
│   ├── css/  js/  fonts/  images/  uploads/
│   └── config/hero.json   # 首页 Hero 背景配置
├── data/                  # 内容数据（公告 / 收录 / 圈子 / 展品 / 弱密码表）
├── annual-data/           # 年度统计（交付包只保留了汇总，玩家明细已剔除）
└── .env.example           # 环境变量示例（复制为 .env 使用）
```

## 2. 跑起来

```bash
cp .env.example .env        # 按需填写
npm install                 # 需要 Node 18+；better-sqlite3 / sharp 会编译原生模块
npm start                   # 监听 :4999
```

打开 `http://127.0.0.1:4999/`。

> ⚠️ 站点依赖 MC 服侧的 Stats API / AuthMe / 聊天桥等内部服务。交付包已把这些地址
> 脱敏为 `127.0.0.1`（见 `config.js` 的 `integration` 段与 `server.js`），
> 没有这些后端时部分页面会显示「服务离线」，属正常。

## 3. 设计与体验现状（重要，别破坏）

- **设计语言**：Hydro 主题 —— 液态玻璃（`backdrop-filter`）、单一强调色（青瓷）、
  大留白、精密排版。设计令牌集中在 `public/css/` 的 `--yq-*` 变量。
- **字体**：品牌标题走 `--yq-font-display`（朱雀仿宋，SIL OFL-1.1）；
  正文/导航/按钮保持现代黑体。字体文件在 `public/fonts/`（已子集化）。
- **主题**：浅/深两套，`html` 上的 `.dark` class 驱动（**不是** `data-theme` 属性），
  切换逻辑在 `public/js/app.js`。
- **移动端**：导航菜单是独立结构，展开在导航栏正下方，不遮挡 Logo / 主题按钮。
- **动效**：只用 `transform` + `opacity`；遵守 `prefers-reduced-motion`。
- 全站页面共享 `public/css/style.css` 与 `public/js/app.js`，
  引用处带 `?v=<版本串>` 缓存控制——**改公共 CSS/JS 必须同步升级所有页面里的 `?v=`**。

## 4. 已知坑（改之前先读）

1. **不要逐页复制粘贴导航/CSS**：历史上有页面副本覆盖公共 `.nav-shell` 定位，
   导致该页导航与其它页不一致。
2. **JS 注入的 SVG 必须显式给尺寸**，否则按默认盒子撑满容器。
3. **内联脚本的主题选择器必须与 CSS 完全一致**（`.dark` class）。
4. **推理型模型生成整页重构时容易把 CSS 规则拦腰截断**，
   出现 `.a-.b{` 这类无效选择器吞掉后一条规则——合并后务必跑一遍样式回归。
5. `server.js` 的会话/鉴权逻辑较老（`express-session`），改动需保持
   `dotenv.config()` 在任何读取 env 的 `require` **之前**。

## 5. 优化建议方向（仅供参考，不受此限）

- 信息架构与首屏节奏、移动端可用性、可访问性（对比度/焦点/语义化）
- CSS 体量与令牌一致性（清理硬编码 hex、统一 spacing token）
- 后端路由与错误处理、安全性（鉴权/限流/输入校验）
- 性能：图片尺寸、缓存策略、首屏渲染
- 代码可读性与模块边界

---

## 6. 脱敏说明（本包已处理）

| 项目 | 处理 |
|---|---|
| `.env`（含全部密钥） | **未包含**，只给 `.env.example` |
| `data/users.json` 密码哈希 | 已清空为 `{}` |
| `data/unsafe_passwords.txt` | 保留（公开的弱密码字典，注册校验依赖） |
| RCON 硬编码密码 | 改为读 `RCON_*` 环境变量 |
| 内网 IP（192.168 / 100.x / 103.40 / 140.238） | 统一改为 `127.0.0.1` 或移除 |
| `public/s-*.yaml`（含 VLESS UUID + REALITY 私钥） | **已删除** |
| `public/app/*.apk`（指向内网构建产物的符号链接） | **已删除**，仅留说明 |
| `annual-data/` 玩家明细 | **已剔除**，只留汇总 |
| `public/downloads/*.tar.gz`（旧整站包） | **已剔除** |
| `node_modules/`、`*.db`、`*.bak-*` | **未包含** |

> 本包不含任何生产凭据与玩家个人数据。公开域名（`yunqimc.cn` 等）与
> 页面里已公开的内容文案保留原样，因为它们本来就是网站上人人可见的。
