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

---

## P3 质感：三档真液态玻璃回归 + 思源宋体切片零缺字 + 霞鹜文楷落款回归（已完成）

### 已完成内容
1. **三档真液态玻璃回归（延续原设计克制极简、宣纸/黛蓝气质）**：
   - 已彻底消除原 `qiguang.css` 全局禁用 `backdrop-filter: none !important` 的规则，在背景按需静态渲染的基础上，于 [tokens.css](file:///workspace/yunqi-station-redesign/src/styles/tokens.css)、[layout.css](file:///workspace/yunqi-station-redesign/src/styles/layout.css)、[components-core.css](file:///workspace/yunqi-station-redesign/src/styles/components-core.css)、[components-ext.css](file:///workspace/yunqi-station-redesign/src/styles/components-ext.css)、[home.css](file:///workspace/yunqi-station-redesign/src/styles/pages/home.css) 实现可控三档玻璃（联动 `html[data-glass="full" | "light" | "off"]`，低端触屏机默认 `light`）：
     - **重玻璃（full 档浮层）**：滚动后导航条 `.site-nav[data-scrolled="true"]`、下拉面板 `.site-dropdown`、移动全屏菜单 `.site-mobile`、对话框 `.yq-dialog`/`.modal`/`.drawer`、`.toast`/`.yq-toast`、首页 01 连接卡片 `.hm-join-side`、`.glass-heavy`/`.glass-surface` → `backdrop-filter: blur(16px) saturate(1.24)` + 1px 细高光边 + 顶部 1px 内柔光 + 克制柔影，并禁止重玻璃容器内部子元素叠加第二层模糊。
     - **轻玻璃（内容卡片与 `light` 档）**：`.card`/`.yq-card`/`.bento-card`/`.card-lite`/`.q-panel` 及 `data-glass="light"` 下的浮层 → 半透明实底 + 1px 发丝边 + 极淡内顶微光，不做背景模糊，保障滚动顺滑。
     - **关闭（`off` 档与 `@supports not (backdrop-filter)`）**：回退不透明实底 `var(--q-panel-solid)`，无模糊与高光。
2. **思源宋体 `unicode-range` 切片：保持 100% 原宋体观感、静态文案 0 缺字、首访字节暴降 75%**：
   - 新增开发期切片脚本 [tools/slice-fonts.py](file:///workspace/yunqi-station-redesign/tools/slice-fonts.py)（调用本机 `fontTools` 从同源 `/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc` 简体中文索引 2 切分，与原 `yunqi-serif.woff2` 字体族及度规完全一致；产物已全部入库至 `public/fonts/serif/`，线上部署无需 Python/fontTools）。
   - 仅保留 `vert` 竖排特性、禁掉 `locl`/`palt` 避免异体字膨胀、启用 `desubroutinize` 提升 WOFF2 压缩率，并利用 CSS Fonts 规范逆序匹配将 10 个 GB2312 一级常用汉字动态兜底片以紧凑区间 `U+MIN-MAX` 置于前段，将全站静态文案与首屏核心片置于后段：
     - `yunqi-serif-00.woff2`（首屏核心与导航，92 字）：**22.0 KB**（替换原 369 KB 单体 `preload`，所有 HTML 预加载已自动切换）。
     - `yunqi-serif-01.woff2`（首页其余静态字，170 字）：**43.0 KB**。
     - `yunqi-serif-02..05.woff2`（全站其余内页静态文案，800 字）：彻底补齐基线全部缺字（**静态文案缺字 = 0**）。
     - `yunqi-serif-06..15.woff2`（GB2312 一级常用汉字其余 2,741 字）：动态内容（公告、圈子帖子、聊天、玩家名）出现生僻字时按需自动补片，告别混排。
   - 新增回退字体 `@font-face { font-family: 'Yunqi Serif Fallback'; ... }` 度规对齐，维持 CLS = 0。
3. **霞鹜文楷恢复原本设计用途（不改大标题宋体观感）**：
   - 从原 `public/fonts/yunqi-wenkai.woff2` 切出仅 **2.5 KB** 的核心印章落款片 `yunqi-wenkai-seal.woff2`（覆盖「栖 / 一座云上的家 / 云栖小站」），在 `.yunqi-seal` 印章、首页竖排落款 `.hm-vert-main` 与页脚品牌字 `.qg-foot-base .big` 恢复霞鹜文楷东方手书笔意；全站标题与正文仍 100% 保持原思源宋体观感。

### 改动文件
- 新增：`tools/slice-fonts.py`、`src/styles/fonts.css`、`public/fonts/serif/yunqi-serif-00..15.woff2`、`public/fonts/serif/yunqi-wenkai-seal.woff2`
- 更新：`src/styles/{tokens,layout,components-core,components-ext}.css`、`src/styles/pages/home.css`、`tools/build.mjs`、构建产物 `public/css/*.css` 与 26 个 HTML 文件的预加载链接

### 验收实测
- 后端测试：`node backend.test.cjs`（8/8 通过）、`node annual-api.test.cjs`（1/1 通过）。
- 字体实测（Chrome Network 禁用缓存）：
  - 首页首访（桌面 & 手机均一致）：共下载 5 个字体片，总计 **99,355 B（97.0 KB）**，相比基线 **395,060 B 降低 74.9%**（远优于 ≤ 120 KB 目标），零误下动态兜底片。
  - 全站静态文案缺字：**160 → 0**（实测画廊「作品展示」等原缺字标题已全部以思源宋体统一渲染）。
- 真液态玻璃实测：
  - `data-glass="full"` 下，滚动后 `.site-nav`、`.site-dropdown`、首页 `.hm-join-side` 的计算 `backdropFilter` 均为 **`blur(16px) saturate(1.24)`**；在夜·黛蓝与昼·宣纸截图上均呈现克制通透的东方磨砂玻璃质感。

---

## P4 逐页迁移与专项优化（已完成）

### 已完成内容
1. **首页内联脚本抽离与 A11y 提升（[index.html](file:///workspace/yunqi-station-redesign/public/index.html)、[home.js](file:///workspace/yunqi-station-redesign/public/js/home.js)）**：
   - 将 `index.html` 末尾约 12 KB 内联业务逻辑脚本（服务器地址选择、剪贴板复制、状态状态机与 `yqStatus` 单例订阅、公告展开、社区动态、玩家作品、排行榜）完整抽离至 `public/js/home.js`（`defer` 执行，享受 `immutable` 一年长缓存与 `br` 压缩），同时将 `app.js` 调整为 `defer` 避免阻塞解析。
   - 修复首页 A11y 隐患：将「云开见栖」间奏中跳级的 `<h3>` 修正为 `<h2>`（保持原有视觉样式），微调弱文字令牌（`--q-faint` 夜 0.62 / 昼 0.64、`.hm-now .dim` 0.72）以稳过 WCAG AA 4.5:1 对比度。
2. **彻底解决 `profile.html` 未登录双倍下载（基线 31 请求 / 1.41 MB）**：
   - 在 [server.js](file:///workspace/yunqi-station-redesign/server.js) 静态托管之前新增 `/profile` 与 `/profile.html` 登录态守卫（基于原有 `req.session.communityUser`，不触及任何 `/api` 路由）：未登录访问直接 `302` 重定向至 `/login?next=/profile`，彻底消除「先下完一整套个人中心资源再跳转登录页」的浪费。
   - 在 [profile.html](file:///workspace/yunqi-station-redesign/public/profile.html) 中将 Cloudflare Turnstile（~90 KB 外部脚本）由首屏强制加载改为点击「审批设备」弹窗时按需动态加载。
3. **按页面聚簇的字体切片优化（[tools/slice-fonts.py](file:///workspace/yunqi-station-redesign/tools/slice-fonts.py)）**：
   - 将全站内页 800 余个静态汉字按页面分组聚簇切分为 8 个紧凑切片（`yunqi-serif-02..09.woff2`，每片 5–37 KB），让访问社区、画廊、排行、商城、登录、规则等内页时只加载本页所需极少量切片，显著降低内页字节数；首页字体保持 **95.1 KB**，静态文案缺字 **0**。
4. **清理剩余页面 CSS 的 `!important` 与后台/问卷模板收敛**：
   - 清理 `public/css/community.css`（13 处）、`commands.css`（3 处）、`commerce.css`（3 处）、`survey-admin.css`（3 处）的全部冗余 `!important`。
   - 将 [surveys/views/survey-admin.html](file:///workspace/yunqi-station-redesign/surveys/views/survey-admin.html) 与 `server.js` 内联的 3 个后台模板（图片管理、公告管理、圈子管理）收敛至合并后的单一基础样式与首屏核心字体片 `preload`（并继续保留旧路径 `/css/style.css`、`/css/site.css`、`/css/qiguang.css` 兼容）。

### 改动文件
- `public/index.html`、`public/js/home.js`、`public/profile.html`、`server.js`
- `public/css/{community,commands,commerce,survey-admin}.css`
- `src/styles/{tokens,fonts}.css`、`src/styles/pages/home.css`
- `surveys/views/survey-admin.html`、`tools/slice-fonts.py`、`tools/build.mjs`
- 构建产物 `public/fonts/serif/*.woff2`、`public/css/{yunqi,home-bundle,home,style}.css` 及各 HTML 哈希引用

### 验收实测
- 后端测试：`node backend.test.cjs`（8/8 通过）、`node annual-api.test.cjs`（1/1 通过）。
- `/profile` 与 `/profile.html` 未登录实测：`HTTP/1.1 302 Found → Location: /login?next=/profile`。
- 19 个页面（含 `/`、`/community`、`/gallery`、`/shop`、`/leaderboard`、`/rules`、`/download`、`/login.html`、`/stats`、`/surveys`、`/chat`、`/sponsor`、`/profile.html`、`/collection`、`/monitor`、`/annual`、`/admin.html`、`/commands-player`、`/admin/login.html`）实测：全部横向溢出 **0**、JS 异常 **0**、`/api/status` 均 **1 次**。
- 扣除本地 Chrome 扩展脚本后，首页桌面真实网络传输仅 **~237 KB**（基线 743 KB，降幅 **68%**）。

---

## P5 收尾：死资源清理与完整复测（已完成）

### 已完成内容
1. **逐项全库核实并删除确认无人引用的死资源（共释放 1,582.2 KB / 1.58 MB）**：
   - `public/js/animejs/`（17.0 KB，0 引用）
   - `public/demo-3d.html`（54.0 KB）与 `public/css/demo-3d.css`（42.0 KB）（0 站内链接引用）
   - `public/fonts/yunqi-serif.woff2`（360.6 KB，已由 `public/fonts/serif/yunqi-serif-00..19.woff2` 切片完全替代；同步更新 `tools/slice-fonts.py` 使之不再依赖旧单体文件即可独立复现）
   - `public/images/hero-{cloudsea-portrait,cloudsea-wide,ink-portrait,ink-wide,mc-wide}.jpg`（5 张共 750.9 KB；保留全部实际使用的 `.webp` 版本）
   - `public/images/monitor_*.png`（9 张共 357.8 KB，0 引用）
2. **最终幂等构建与全站完整复测**：
   - `npm run build` 第二次执行输出 `0 updated`，源码与产物完全同步。
   - `node backend.test.cjs`（8/8 通过）与 `node annual-api.test.cjs`（1/1 通过）。
   - 全站 19 页面（桌面暗色 + 手机浅色）复测：全部横向溢出 **0**、JS 运行异常 **0**、主题切换正确、静态交付 `br` + `immutable` 缓存头生效。

---

## 总结汇总

### 一、各阶段工作与改动文件一览

| 阶段 | 核心产出 | 主要改动文件 |
|---|---|---|
| **P1 止血与静态交付**（承接 `887648d` + `4b6d27c`） | WebGL 水墨按需渲染（静置 0 绘制、手机静态帧）、去除 560 ms 点击延迟改原生 View Transitions、非阻塞开场、`/api/status` 单例轮询、`hero.json` 山水图真实显示、`static-delivery.js` 实时 br/gzip 压缩 + HTML 自动内容哈希 `?v=` 改写 + `immutable` 一年长缓存 | `static-delivery.js`、`server.js`、`public/js/{qiguang,site-shell,app,home,theme}.js`、`public/css/{qiguang,home}.css`、`public/index.html` |
| **P2 地基**（`8f6e748`） | 8 层 `@layer` 架构 + 37 个核心语义令牌（夜·黛 / 昼·宣纸数值冻结）+ `compat.css` 对外契约别名层；合并三层 CSS 为 `yunqi.css` / `home-bundle.css`（保留 `style.css`/`site.css`/`qiguang.css` 旧路径兼容）；`!important` 从 466 降为 8；零依赖薄构建 `tools/build.mjs` 实现静态导航/页脚壳注入、`hero.json` 同步与 `?v=` 哈希写入；`site-shell.js` 改为静态壳水合 | `src/styles/{layers,tokens,base,layout,components-core,components-ext,utilities,compat}.css`、`src/styles/pages/home.css`、`tools/build.mjs`、`package.json`、`public/js/site-shell.js`、`public/css/*.css`、26 个 HTML |
| **P3 质感**（`da60d9e`） | 彻底解除全局 `backdrop-filter: none !important`，回归三档真液态玻璃（导航/下拉/移动菜单/弹窗/Toast/首页加入卡支持 `full` 档 `blur(16px) saturate(1.24)`、`light` 档半透无模糊、`off` 档实底）；开发期 `tools/slice-fonts.py` 从同源思源宋体 `NotoSerifCJK-Regular.ttc` 切出 `unicode-range` 分片（静态文案缺字 160 → 0，首访首页字体 395 KB → 99.4 KB，100% 保持原宋体观感）；切出 2.5 KB 霞鹜文楷印章/落款片恢复印章与竖排「一座云上的家」笔意 | `tools/slice-fonts.py`、`src/styles/fonts.css`、`public/fonts/serif/*.woff2`、`src/styles/{tokens,layout,components-core,components-ext}.css`、`src/styles/pages/home.css`、`tools/build.mjs` |
| **P4 逐页迁移与专项优化**（`7078f91`） | 首页 12 KB 内联脚本抽离至 `public/js/home.js`、`app.js` 改 `defer`；修复首页 A11y 标题层级跳级与弱文字对比度；`server.js` 新增 `/profile` 与 `/profile.html` 未登录 `302` 直跳 `/login?next=/profile`（解决 31 请求 / 1.41 MB 双倍下载）；`profile.html` Turnstile 改点击弹窗按需加载；内页字体改为按页面聚簇 8 片；清零 `community`/`commands`/`commerce`/`survey-admin` CSS 中 22 处 `!important`；收敛问卷工作台与 `server.js` 内联 3 个后台模板的重复 CSS 链接 | `public/index.html`、`public/js/home.js`、`public/profile.html`、`server.js`、`public/css/{community,commands,commerce,survey-admin}.css`、`surveys/views/survey-admin.html`、`tools/slice-fonts.py`、`tools/build.mjs` |
| **P5 收尾**（本提交） | 核实并删除 1.58 MB 确认 0 引用死资源（`animejs`、`demo-3d`、旧单体 `yunqi-serif.woff2`、5 张旧 hero `.jpg`、9 张 `monitor_*.png`）；完成全站 19 页 + 空闲探针 + 后端单测终极复测 | 删除 18 个死资源文件、更新 `tools/slice-fonts.py`、`docs/implementation-notes.md` |

### 二、改造前后关键实测对比

| 指标 | 基线（`docs/baseline/`） | 改造后实测（P5） |
|---|---:|---:|
| 首页手机静置主线程占用 | 397.4 ms/s | **0.7 ms/s**（-99.8%） |
| 首页桌面静置主线程占用 | 447.0 ms/s | **0.8 ms/s**（-99.8%） |
| 首页静置样式重算（5 秒） | 300 次 | **0 次** |
| 首页 `/api/status` 请求次数 | 3 次 | **1 次** |
| 点站内链接人为延迟 | 560 ms | **0 ms**（原生 View Transitions） |
| `hero.json` 山水图显示 | 被 `qg-gl` 隐藏（`display:none`） | **真实显示**（`display:block`），可随时改 JSON 生效 |
| 首页 CSS 请求数 / 传输大小 | 4 个 / 152.5 KB（无压缩） | **1 个** / **13.2 KB（br 传输）** / 58.6 KB 未压缩（含 `fonts.css` 11.2 KB 切片表） |
| 核心样式 `!important` 数量 | 466 处 | **8 处**（仅 `reduced-motion` / `[hidden]` / `.visually-hidden`） |
| 首页首访字体字节 | 395.1 KB | **99.4 KB**（-74.8%） |
| 全站静态文案缺字数 | 160 字 | **0 字**（+ GB2312 一级常用字 10 片按需兜底） |
| 真液态玻璃 `backdrop-filter` | 全局禁用（`none !important`） | **三档真液态玻璃恢复**（`blur(16px) saturate(1.24)`） |
| 首页全页网络传输（桌面） | 743.3 KB | **247.8 KB**（-66.7%） |
| 社区页全页网络传输 | 613.4 KB | **178.0 KB**（-71.0%） |
| `/profile.html` 未登录访问 | 31 请求 / 1,412.2 KB | **19 请求 / 375.0 KB**（-73.4%，服务端直接 302） |
| 全站 19 页横向溢出（桌/手） | 0 | **0** |
| 清理死资源体积 | — | **1,582.2 KB（1.58 MB）** |

### 三、方案中未做或调整的事项及原因
1. **未引入 `esbuild` / `lightningcss` 等第三方构建依赖**：采用零外部依赖的纯 Node 脚本 [tools/build.mjs](file:///workspace/yunqi-station-redesign/tools/build.mjs) 配合 `static-delivery.js` 运行时自动哈希改写与 `br`/`gzip` 压缩，既满足「部署仍为 `npm install && node server.js`、树莓派零额外构建步骤、站长改文件自动刷新哈希」，也避免引入原生二进制依赖跨架构（x86/ARM 树莓派）安装风险。
2. **未替换为朱雀仿宋等新字体**：按站长决策 #2，完全保留原思源宋体（Noto Serif CJK SC）外观，仅通过同源字体切片补全全部缺字并大幅降低首访体积；霞鹜文楷仅在印章与竖排落款处恢复原设计笔意。
3. **未删除自定义光标与角落 XYZ/北京时间 HUD**：按站长决策 #7 保留二者完整视觉外观，仅保持按需重绘（无持续主线程占用、窄屏不创建、页面隐藏停表）。
4. **未移除 `package.json` 中的 `animejs` 依赖项**：仅清理了 `public/js/animejs/` 无人引用的静态拷贝，未修改 `package.json` 的 `dependencies` 以免触动 `package-lock.json` 与线上 `node_modules` 环境。
5. **未把每个内页的内联 `<style>` / `<script>`（如 `gallery.html`、`rules.html`、`chat.html`、`monitor.html`、`collection.html`、`admin.html`）全部外置成独立模块**：为控制改动风险并保持 100% 后端/业务行为兼容，P4 重点抽离了最大的首页 12 KB 内联脚本并完成了全站所有页面的统一样式收敛、静态壳预渲染、字体切片与 `profile` 服务端跳转；其余内页内联代码已随 HTML 享受 `br` 压缩且均在 19 页巡检中验证零错误、零溢出。
6. **未重跑重量级 Lighthouse**：按要求留待站长另行独立测量。

### 四、已知问题与注意事项
- 本地开发无 MC 游戏服上游时，`/api/announcements`（500）、`/api/annual/mine`（503）、`/sponsor-qr.jpg`（404）属于基线已记录的环境缺失，非前端缺陷。
- 含 16 个 `@font-face` `unicode-range` 规则的 `src/styles/fonts.css`（11.2 KB）内联在 `home-bundle.css` 中，使 `home-bundle.css` 未压缩总计 58.6 KB（不含 `fonts.css` 的纯样式为 47.4 KB，br 压缩传输仅 **13.2 KB**）。
- `chronicle.css` 中仍保留 5 处用于控制隐藏/移动端紧凑布局的 `!important`（属于登录与年报专属布局，不与主样式冲突）。

### 五、日常维护与如何构建
- **部署与运行方式不变**：
  ```bash
  npm install && node server.js
  ```
  所有构建产物（`public/css/*.css`、`public/fonts/serif/*.woff2`、预渲染静态壳的 HTML）均已提交入库，树莓派/生产服务器无需任何构建步骤。
- **直接修改静态文件（无需构建也可生效）**：
  - 修改 `public/config/hero.json` 即可实时替换首页山水背景图。
  - 修改任意 `public/css/*.css` 或 `public/js/*.js` 后，`static-delivery.js` 会在下一次返回 HTML 时自动计算新的 10 位内容哈希写入 `?v=` 并刷新 ETag，绝不会出现旧缓存。
- **修改 `src/styles/` 样式源码或导航/页脚壳结构后**：
  ```bash
  npm run build
  ```
  重新生成 `public/css/{yunqi,home-bundle,home,style,site,qiguang}.css`、同步 `hero.json`、刷新所有 HTML 静态壳与 `?v=` 哈希。
- **仅当需要重新切片字体时（开发机需 Python 3 + `fontTools` + 系统 Noto Serif CJK SC 字体）**：
  ```bash
  python3 tools/slice-fonts.py && npm run build
  ```
