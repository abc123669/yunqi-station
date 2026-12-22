# 云栖 MC · 新春纪念册（前端）

`/annual/` 的前端实现。严格套用云栖小站官网设计系统（`css/style.css` + `css/site.css` + `js/theme.js` + `js/site-shell.js`），接入官网登录鉴权。

## 文件

| 文件 | 说明 |
| --- | --- |
| `index.html` | 页面骨架。head 引用顺序照官网：`js/theme.js` → `css/style.css` → `css/site.css` → `js/site-shell.js` → `css/main.css` → `js/app.js`。`body.site-page`，导航由 `site-shell.js` 注入。 |
| `css/main.css` | 本页面私有样式，只使用 `--yq-*` / `--page-gutter` / `--space-section` Token，无硬编码色值。 |
| `js/app.js` | 路由（hash）、接口调用、渲染、海报合成。无框架、无构建。 |
| `theme.json` | 主题配置：标题/文案/模块开关/模块顺序/技能三档阈值/称号/海报尺寸。换节日只改这里。 |
| `README.md` | 本文件。 |

`data/skins/*.png` 为生产皮肤资产（47 张），本前端只读，不修改。

## 部署

页面与官网同域，直接引用官网公共 CSS/JS（`?v=20261201s`），私有资源用 `?v=20261219a`。把本目录内容原样放到 `https://yunqimc.cn/annual/` 即可（`data/skins/` 已存在于生产）。

## 接口契约（实测）

| 接口 | 说明 |
| --- | --- |
| `GET /api/annual/global` | 公开。全服总览、五个榜单 top5、称号分布。 |
| `GET /api/annual/mine` | 需登录。未登录返回 **HTTP 401** `{"ok":false,"error":"未登录"}`；登录后只返回 session 对应的那一个玩家。 |
| `POST /api/auth/login` | `{username,password}`。成功 `{ok:true,username,from_game}`；失败也是 **HTTP 200** `{ok:false,error:...}`，必须读 `ok`。 |
| `GET /api/auth/me` | `{ok:true,username}` 或 `{ok:false,username:null}`（HTTP 200）。 |
| `POST /api/auth/logout` | `{ok:true}`。 |

前端不接收任何客户端传入的 name/uuid：个人档案一律以 session 为准。深链 `#/p/<uuid>` 会校验 `uuid === 本人 player.uuid`，不匹配（含未登录）一律显示「你只能查看自己的档案」。

## 自测（真实执行结果）

环境：树莓派起 `python3 -m http.server` 无法跨域调接口，故功能验证直接对生产 `https://yunqimc.cn/annual/`；浏览器用 mc99 的 Chromium + playwright-core。

| 项 | 结果 |
| --- | --- |
| 接口状态码 | `global` 200、`mine` 401（未登录）/200（登录后）、`me` 200 |
| 资源状态码 | `/annual/`、`main.css`、`app.js`、`theme.json`、`site.css`、`style.css`、`theme.js`、`site-shell.js`、皮肤 PNG 全部 200/304 |
| 首页渲染 | 标题、全服总览（727 人 / 2,077.7 小时 / 5,420 死 / 1,299,296 块 / 26,987.1 公里 / 46 皮肤）、排行榜入口齐全 |
| 未登录 `#/me` | 显示登录引导 + 登录表单 |
| 登录闭环 | 表单登录 → `/api/annual/mine` → 渲染本人 7 张卡片（含封面 canvas，已绘像素 140,800） |
| 深链越权 | 未登录与登录后访问 `#/p/<他人uuid>` 均显示「你只能查看自己的档案」 |
| 技能三层 | 宗师档（De_Eq，总 1200，前 2.1%）直接全显；普通档（wsc2，总 22）先遮罩，点「揭开修为」后显示 Lv. 且按钮移除 |
| 海报 | `canvas.toBlob` + `a[download]` 产出 1080×1920 PNG，校验通过 |
| 三档尺寸横向溢出 | 390×844 = 0、768×1024 = 0、1440×900 = 0 |
| reduced-motion | `prefers-reduced-motion: reduce` 下 `.an-reveal` opacity = 1（无内容被动画隐藏） |
| 外部请求 | 无（无 CDN / 外部字体 / 外部图片） |
| console | 仅 1 条 401 资源日志（探针脚本自己发的未登录 `mine` 请求）；页面本身无 JS 报错（`pageerror` 为空） |

截图存于 `annual-report/shots/`：`v4-home-guest-mobile.png`、`v4-home-guest-desktop.png`、`v4-me-mobile.png`、`v4-poster.png`、`v4-rank-desktop.png`（另有 v3-* 中间版本）。

## 已知未验证 / 边界

- 64×32 老版皮肤（4 张）在封面像素画里的拼接未逐张目视确认，仅按模板区块推演。
- 海报下载在真实手机浏览器（非无头 Chromium）上的表现未验证。
- 浅色主题仅在 Token 层验证（`--yq-*` 随 `data-theme` 切换），未逐页截图。
- 生产 `README.md` 曾被旧版占用，本次已用新版覆盖。
