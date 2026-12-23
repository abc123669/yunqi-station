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

---

## P2 地基：令牌体系 + `@layer` + 三层 CSS 合并 + 静态壳构建（已完成）

### 已完成内容
1. **建立单源令牌 + `@layer` 样式架构（`src/styles/`）**：
   - 定义 8 层清晰层叠序：`@layer reset, tokens, base, layout, components, pages, utilities, compat;`（[layers.css](file:///workspace/yunqi-station-redesign/src/styles/layers.css)）。
   - 收拢核心语义令牌（[tokens.css](file:///workspace/yunqi-station-redesign/src/styles/tokens.css)）：完整冻结原站夜色（黛蓝 `#0b1016` / 月白 `#e8e4da` / 朱砂 `#e0583d`）与宣纸白昼（`#efe9de` / `#1b1e22` / `#b5402a`）色值、透明度、圆角与缓动曲线，深浅主题仅切换语义令牌，核心令牌 **37 个**，零死 token。
   - 拆分核心样式与扩展组件（[base.css](file:///workspace/yunqi-station-redesign/src/styles/base.css)、[layout.css](file:///workspace/yunqi-station-redesign/src/styles/layout.css)、[components-core.css](file:///workspace/yunqi-station-redesign/src/styles/components-core.css)、[components-ext.css](file:///workspace/yunqi-station-redesign/src/styles/components-ext.css)、[utilities.css](file:///workspace/yunqi-station-redesign/src/styles/utilities.css)），首页按需打包（不携带后台/表格/模态/兼容别名等冗余规则）。
   - 彻底移除旧 `qiguang.css` 的全局 `*, *::before, *::after { transition-property: ... !important }` 与 353 处层叠覆盖 `!important`；同时将 [home.css](file:///workspace/yunqi-station-redesign/src/styles/pages/home.css) 纳入 `@layer pages` 并清零其中的 60 处 `!important`。最终全站核心 CSS `!important` 从 **466 处 → 8 处**（仅用于 `[hidden]`、`.visually-hidden`、`qg-no-tr` 与 `prefers-reduced-motion`）。
   - 建立对外契约别名层 [compat.css](file:///workspace/yunqi-station-redesign/src/styles/compat.css)：完整映射全站盘点确认被问卷自定义 HTML、年报 `annual/css/main.css`、后台模板与未迁移页引用的 `--yq-*` 与 `--accent`/`--text-secondary`/`--glass-border` 变量，只映射不覆写视觉。
2. **薄构建管线（零额外 npm 依赖，[tools/build.mjs](file:///workspace/yunqi-station-redesign/tools/build.mjs)）**：
   - 合并编译 `public/css/yunqi.css`（全站单一核心包，51.8 KB，替换原 `style.css` + `site.css` + `qiguang.css` 共 131 KB）与 `public/css/home-bundle.css`（首页单一 CSS 包，45.96 KB / gzip 约 11.8 KB，替换原 4 个 CSS 共 152.5 KB）。
   - 生成旧路径兼容产物 `public/css/style.css`（等价于 `yunqi.css`）以及极小兼容桩 `public/css/site.css`、`public/css/qiguang.css`，保障 `server.js` 内联后台模板、年报、问卷等旧路径引用无缝继续工作且无重复样式打架。
   - 按 `public/config/hero.json` 自动同步首页 `<section data-hero-bg>` 与 `<picture>`。
   - 预渲染静态壳 HTML：将 `<header data-site-header>` 导航栏（含每页精确 `aria-current="page"` / `.is-current`）与 `<footer data-site-footer>` 页脚直接注入全部带壳 HTML；同步升级 [site-shell.js](file:///workspace/yunqi-station-redesign/public/js/site-shell.js)，检测到静态壳已就位时直接水合交互、不再运行时拼装 DOM。
   - 所有 HTML 自动收敛核心 CSS 引用并写入与 `static-delivery.js` 一致的 10 位 `sha256` 内容哈希 `?v=`。

### 改动文件
- 新增：`src/styles/{layers,tokens,base,layout,components-core,components-ext,utilities,compat}.css`、`src/styles/pages/home.css`、`tools/build.mjs`
- 更新：`package.json`（新增 `build` 脚本）、`public/js/site-shell.js`、构建产物 `public/css/{yunqi,home-bundle,home,style,site,qiguang}.css` 及 26 个 HTML 文件

### 验收实测
- 后端测试：`node backend.test.cjs`（8/8 通过）、`node annual-api.test.cjs`（1/1 通过）。
- 静态指标：
  - 首页 CSS：4 个 / 152,532 B → **1 个 / 47,060 B（45.96 KB，gzip 后约 11.8 KB）**。
  - 核心样式 `!important`：466 → **8**（目标 ≤ 10）。
  - 核心自定义属性：249 → **37 个核心令牌**（含 compat 共 113 个），首页零死 token。
- 16 页面（桌面/手机）自动巡检：全部横向溢出 **0**、静态导航/页脚 **1/1** 无重复注入、正文色一致、JS 运行异常 **0**。
- 视觉截图核对：首页（桌面夜/昼、手机夜）、社区、画廊截图与基线保持同一副面孔；修复了初版压缩器误改 `:not()` 空格及 `.yq-liquid` 规则影响 `.site-dropdown` 定位的两处问题。
