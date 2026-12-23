# 云栖小站前端重做 · 实施记录

> 分支：`redesign/impl`（基于方案 `docs/redesign-plan.md` 与基线 `docs/baseline/README.md`）。

---

## P1 止血与静态交付（已完成）

### 已完成内容
1. **接手 `887648d`（P1 partial）已有改动并逐项复核**：
   - WebGL 水墨山水改为按需渲染（首帧、主题切换、尺寸变化时绘制；桌面交互缓动 ≤ 30 fps 收敛即停；手机/触屏/软件光栅/减少动态仅画静态帧）。
   - 移除站内链接 560 ms 点击拦截延迟，改为浏览器原生跨文档 View Transitions（`@view-transition { navigation: auto; }`）。
   - 「云开见栖」开场改为约 0.85 s 纯 CSS 动画，不等字体、不锁滚动、`pointer-events: none` 不挡首屏渲染与点击。
   - 首页与导航共用 `window.yqStatus` 单例轮询（30 s、页面隐藏即暂停），`/api/status` 加载期从 3 次降为 1 次。
   - 取消 `html.qg-gl .hero-artwork { display: none }`，让 `public/config/hero.json` 配置的山水图在首屏真实显示；`index.html` 预填配置路径，运行时 `app.js` 仅在配置与页面不一致时替换，避免重复下载。
2. **补齐 P1 遗留：HTML 自动内容哈希改写（`static-delivery.js`）**：
   - 在 [static-delivery.js](file:///workspace/yunqi-station-redesign/static-delivery.js) 中增加 HTML 静态资源引用自动改写：通过 `middleware`、`res.sendFile`（各页面路由）与 `res.send`（`server.js` 内联的 3 个后台模板）发送 HTML 时，自动将引用的本地 `/css/*`、`/js/*`、`/annual/*`（`.css`/`.js`/`.mjs`）的 `?v=` 改写为对应磁盘文件当前内容的 `sha256` 前 10 位。
   - 哈希改写结果与 `br`/`gzip` 压缩结果按「HTML mtime + 全部引用资源内容哈希」联合缓存；站长直接修改任何静态文件后，下一次请求 HTML 时 `?v=` 与 ETag 自动刷新，零旧缓存、零额外构建门槛，同时使带匹配 `?v=<hash>` 的资源真正命中 `Cache-Control: public, max-age=31536000, immutable`。
   - 仅改写 `.css`/`.js`/`.mjs`，避免给 `<link rel="preload" as="font">` 改写 query 而与 CSS `@font-face` URL 不匹配造成重复下载字体。
   - 4xx/5xx 响应（如 404 页）跳过 `304` 协商，保留正确状态码。

### 改动文件
- [static-delivery.js](file:///workspace/yunqi-station-redesign/static-delivery.js)（承接 `887648d` 改动的 `public/css/home.css`、`public/css/qiguang.css`、`public/index.html`、`public/js/app.js`、`public/js/home.js`、`public/js/qiguang.js`、`public/js/site-shell.js`、`public/js/theme.js`、`server.js`）

### 验收实测
- 后端测试：`node backend.test.cjs`（8/8 通过）、`node annual-api.test.cjs`（1/1 通过）。
- 缓存与压缩：
  - `GET /` 返回 `Cache-Control: no-cache`、`Content-Encoding: br`、自动写入真实 10 位内容哈希（如 `/css/qiguang.css?v=24e9cb53b5`）。
  - `GET /css/qiguang.css?v=24e9cb53b5` 返回 `Cache-Control: public, max-age=31536000, immutable`、`Content-Encoding: br`。
  - 错误哈希 `?v=0000000000` 正确退回 `Cache-Control: no-cache`。
  - 不存在路径返回 `HTTP/1.1 404 Not Found`。
- 空闲探针（`node tools/visual/idle-probe.cjs`）：
  - 首页手机：静置主线程 **0.8 ms/s**（基线 397.4 ms/s），静置样式重算 **0**（基线 300），画布静置绘制 **0**，`/api/status` **1 次**（基线 3 次），`hero-artwork` `display: block` 且 `complete: true`。
  - 首页桌面：静置主线程 **0.9 ms/s**（基线 447.0 ms/s），静置样式重算 **0**，`/api/status` **1 次**。
  - 社区手机：静置主线程 **0.8 ms/s**（基线 412.7 ms/s），静置样式重算 **0**，`/api/status` **1 次**。
