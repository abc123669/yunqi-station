# 云栖小站前端重做 · 判断与方案（第一阶段：只诊断，不动代码）

> 范围：`public/` 下的 HTML、`css/`、`js/` 及其调用的后端接口。所有数字见 [baseline/README.md](baseline/README.md)，没测到的标「未测量」。
> 本阶段只新增了 `docs/` 下的文件，站点代码一行没改。

---

## 0. 一句话判断

站点的**审美方向是对的**：水墨山水、宣纸/黛蓝双主题、朱砂只作「印」、大字号衬线、mono 小注、横向不溢出、深浅主题一致、`reduced-motion` 有照顾。真正的问题出在**工程**上：每一代新视觉都是用 `!important` 盖在上一代上面，结果为了让一张每帧都在重画的全屏 WebGL 画布跑得动，**把液态玻璃全站关掉了**，**把 hero.json 配置的山水图藏了起来**，还加了几段刻意做出来的等待。

所以这次重做不换面孔，做的是「**把同一副面孔从三层旧壳里剥出来，再装回真玻璃**」。

---

## 1. 最烂的六处（按严重程度）

### ① 全屏 WebGL 画布每帧都在画，而且连带毁掉了玻璃和可替换 hero（P0）

| 证据 | 位置 / 数字 |
|---|---|
| 主循环设计成「永远逐帧渲染、不跳帧」，所有页面都跑，包括手机 | `js/qiguang.js:6`、`:575`、`:600-635` |
| 页面静置不动时主线程占用：**397–447 ms/秒**；开启「减少动态」后只有 **0.5–0.6 ms/秒** | `cdp-idle-coverage-before.json`（SwiftShader 下，真机未测量） |
| 首页静置时每 5 秒 **300 次样式重算**（约 60 次/秒），来自主循环每帧写 `transform` 的跑马灯等钩子 | 同上；`js/qiguang.js:493-503`、`:629` |
| 为了这张画布，**全站关闭 `backdrop-filter`**：`body *:not(.site-nav):not(#qg-none){backdrop-filter:none !important}`。`style.css` 里 28 行玻璃声明全部失效，液态玻璃只剩名字 | `css/qiguang.css:186-190` |
| **hero.json 实际不起作用**：只要 WebGL 可用，`html.qg-gl .hero-artwork{display:none}` 就把配置的山水图藏掉，但图片仍以 `fetchpriority="high"` 下载（手机 65,556 B / 桌面 93,486 B） | `css/home.css:42`、`index.html:57-61`；探针 `heroVisible:"none"`、`complete:true` |
| hero 图片路径写死在 HTML 里，`hero.json` 要等 `DOMContentLoaded` 之后才去取，配置一旦和默认图不同就会下载两次并闪一下 | `index.html:57-61`、`js/app.js:95-131` |
| Lighthouse 首页移动端 Perf **58 / 63**、TBT **521 / 318 ms** | `measure-before.json` |

### ② 字体：一个 369 KB 的子集，每页都预加载，覆盖不全，方向也不对（P0）

| 证据 | 位置 / 数字 |
|---|---|
| `yunqi-serif.woff2` = Noto Serif CJK SC（思源宋体）子集，**369,232 B**，每页都 `preload`，占每页解码后字节的 **53%–67%** | `index.html:28` 等 25 个 HTML；`baseline/README.md §1` |
| 子集只有 1,080 个汉字；站点**自己的静态文案**就用到 1,201 个不同汉字，其中 **160 个不在子集里**（「年」「春」「武」……）。公告、帖子、玩家名等动态内容只会缺得更多 → 同一句话里混排两种字体 | fontTools cmap 比对 |
| 已经打包好的霞鹜文楷子集（53,300 B）**18 个页面一次都没加载**，因为 `--yq-font-display` 被 `qiguang.css` 覆盖了 | `css/site.css:1-5`、`css/style.css:289`、`css/qiguang.css:101` |
| 首页开场要等 `document.fonts.ready`（最长 3.5 s）才放行 | `js/site-shell.js:241-262` |
| 源站对字体/CSS/JS 返回 `Cache-Control: max-age=0`，并且**没有压缩**（首页关键文本 247,371 B，gzip 后约 70,250 B）。按 `server.js:191-193` 的注释，入口在海外，国内用户每次翻页都要跨洋重新验证一遍 | `server.js:1108-1116`；本地 `curl -I` |

线上前面有没有 CDN 或反代在做压缩和缓存：**未测量**，需要站长确认。

### ③ 样式是三代设计系统叠起来的「层叠战争」（P0，「改不动、越改越乱」的根源）

| 证据 | 数字 |
|---|---|
| 每页都要加载的渲染阻塞 CSS：`style.css`（Hydro 旧版 + yq v5，58,923 B）→ `site.css`（14,979）→ 页面 CSS → `qiguang.css`（「云栖山水」覆盖层，57,270 B），共 **131–152 KB** | 基线资源清单 |
| `!important` 全站 **466** 处，其中 `qiguang.css` 一个文件就占 **353** 处；它 423 个选择器里有 159 个和 `style/site.css` 重名，是在「重新装修」旧组件 | 静态统计 |
| 自定义属性 249 个，有三套前缀（`--yq-` 141 / `--q-` 29 / `--hydro-` 28）互相映射；**76 个在多个文件里重复定义，47 个定义了却没有任何地方引用** | 静态统计 |
| 覆盖率：`style.css` 在首页/社区只用到 **26.6% / 24.9%** | CDP 覆盖率 |
| 全局 `*{transition-property:…width,max-width,letter-spacing,grid-template-rows… !important}`，所有元素都带着布局属性过渡 | `css/qiguang.css:183-185` |
| 文件头注释自己写着「本文件在所有页面最后加载，通过覆盖 --yq-* Token 让既有组件整体换装」 | `css/qiguang.css:1-9` |

### ④ 刻意做出来的等待：每次点链接都要等（P1，直接违背「更快、摸起来顺」）

| 证据 | 位置 / 数字 |
|---|---|
| 每次点站内链接都先 `preventDefault`，**560 ms** 后才跳转 | `js/qiguang.js:533-547` |
| 到达新页面后还有 **1.05 s** 的云雾幕布动画 | `css/qiguang.css:264` |
| 首页首访有一段「云开见栖」开场：进度数字是**假的**（按 2.3 s 的缓动曲线走，字体没好就卡在 93%），播放期间 `body{overflow:hidden}`，标题 `data-q-hold` 要等开场结束才出现 | `js/site-shell.js:234-271`、`css/home.css:30`、`index.html:6-18` |
| 首页 LCP **5,262 / 5,265 ms**（两次几乎一样，说明是结构性的，不是网络抖动），SI 7,964 / 11,125 ms | Lighthouse |

### ⑤ JS 组织：壳靠 JS 现画、请求重复、全局变量满天飞（P1）

| 证据 | 位置 / 数字 |
|---|---|
| 导航和页脚的 HTML 只有空壳加 `<noscript>`，要等 `site-shell.js`（defer）执行完才画出来；24 个 HTML 各自复制一份 `<head>` 和手写的 `?v=20261201s` | `index.html:49-51`、`js/site-shell.js:69-87` |
| 首页一次加载里 `/api/status` 请求了 **3 次**；首页内联脚本和 `site-shell.js` **各自开了一个 30 s 轮询** | `index.html:395-401,496-498`、`js/site-shell.js:189-194` |
| 版本串不一致：`chronicle.css?v=1`（profile）和 `?v=3`（login），未登录访问 profile 时下载两次；该场景总计 **31 请求 / 1.41 MB** | 基线 `/profile.html` |
| 往 `window` 上挂了 22 个全局（`$`、`esc`、`toast`、`QG`、`qgOnFrame`……），内联脚本和问卷/后台/年报模块都依赖它们 | grep `window.X =` |
| 桌面端自定义光标会把系统光标隐藏（`cursor:none`），另有每秒刷新的「XYZ / 北京时间」HUD 和两个 `mousemove` 监听 | `css/qiguang.css:270`、`js/qiguang.js:295,322,457` |

### ⑥ 死代码和死资源（P2，不影响用户，但影响后续维护）

无人引用的资源约 **1.25 MB**：`js/animejs/anime.min.js`、9 张 `monitor_*.png`、3 张 hero `.jpg`、`demo-3d.html` + `demo-3d.css`（42,997 B）。再加上第 ③ 条里提到的 47 个死 token 和 `style.css` 约 3/4 的未用规则。

**本阶段没列**：首页 A11y 93 的具体失败项（未测量），后台 / 年报页面的细节审美。

### 做得好、必须保留的

主题在首帧前同步决定（`theme.js` 放在 head 里同步执行，不闪）；18 页 × 4 视图**横向溢出为 0**；**CLS 为 0**；`reduced-motion` 覆盖很全；导航有 `aria-expanded`、跳转链接和焦点陷阱；对话框用原生 `<dialog>`；CSP 只允许 `font-src 'self'`，因此字体已经全部自托管。

---

## 2. 目标架构

### 2.1 样式组织：一套令牌 + `@layer`，不再用 `!important` 打架

```
src/styles/
  tokens.css        原始色 → 语义色 → 组件令牌（唯一来源）
  layers.css        @layer reset, tokens, base, layout, components, pages, utilities, compat;
  base/             reset、排版（字体、字号阶梯、行高、留白节奏）
  layout/           shell（导航/页脚）、容器、栅格、section 节奏
  components/       button, glass, card, q-sec, q-row, stat, status-pill, form, dialog,
                    toast, tabs, badge, table, empty-state, marquee
  pages/            home, community, gallery, commands, commerce, survey, annual…
  compat/           --yq-* / --hydro-* 别名（给问卷自定义 HTML、年报、后台用），只映射不定义视觉
```

- **令牌分三级**：
  - 原始：墨阶 `--ink-0…9`、宣纸 `--paper`、黛 `--dai`、朱砂 `--cinnabar`、云青 `--mist`。
  - 语义：`--bg`、`--fg`、`--fg-dim`、`--line`、`--accent`、`--glass-tint`、`--glass-blur`……
  - 组件：只在确实需要时才加。
- **深浅主题**：`[data-theme]` 只切换语义令牌，组件里不出现任何主题分支。
- **目标规模**：语义令牌不超过约 80 个；`!important` 只出现在 `reduced-motion` 和 utilities 里（总数不超过 10）；死 token 为 0。
- 现有取值（`--q-bg #0b1016`、`#efe9de`、`#e0583d / #b5402a`、各级透明度）**原样迁移**。配色本次不改，只收拢。
- `compat` 层是**对外契约**：问卷系统允许管理员写自定义 HTML/CSS（见提交 `7befb66`），年报 `annual/css/main.css` 里有 237 处 `var()`，后台模板在 `server.js:493/589/701` 中。这些地方读到的 `--yq-*` 名字要一直保留。

### 2.2 液态玻璃：把真玻璃装回来，代价可控

玻璃之所以被关，是因为它下面的背景每帧都在变。**背景改成静态之后，`backdrop-filter` 的成本就只剩滚动时的局部合成。** 玻璃分三档（沿用 `style.css` 原有的三级玻璃思路）：

| 档 | 用在哪 | 做法 |
|---|---|---|
| 重玻璃 | 导航、下拉菜单、对话框、移动菜单、首页加入卡片 | `backdrop-filter: blur(14–18px) saturate(1.2)` + 1px 高光边 + 内顶高光 |
| 轻玻璃 | 内容卡片、统计块 | 半透明实底 + 发丝边 + 柔影，**不模糊** |
| 关 | 用户手动选择，或 `@supports not (backdrop-filter)` | 不透明表面 |

低端触屏机默认用轻档（沿用现有的 `yunqi-glass` 偏好和判定逻辑）。

### 2.3 背景与 hero：hero.json 成为唯一来源，画布只在需要时重画

- **首页 hero 显示 hero.json 里配置的山水图**（这是硬要求），桌面图和手机图各自取自配置。
  - 构建时读取 `public/config/hero.json`，把 `<picture>` 和 `preload` 直接写进 `index.html`，首屏不用等 JS。
  - 运行时仍以 `no-cache` 方式取一次 `hero.json`，**和构建时的值不一样才替换**。这样站长只改 JSON、不重新构建也能生效，代价只是那一次替换。
  - `heroBackgroundEnabled:false` 时退回静态水墨渐变。
- **WebGL 山水保留同一段着色器**（视觉身份不变），但改成**按需渲染**：首帧、主题切换、尺寸变化、页面氛围变化时各画一次，然后停住。
  - 可选的「云海缓动」只在桌面、hero 可见、设备够强、没开省流量/减少动态时开启，帧率上限 24 fps，hero 离开视口就停。
  - 手机上只画一帧静态图。
  - 画布脚本在 `requestIdleCallback` 里懒加载，不占首屏。
- 跑马灯、视差、逐字点亮这些效果，改用 CSS 动画或 `animation-timeline: scroll()` 实现，不支持的浏览器直接显示静态。不再挂在 JS 每帧钩子上。

### 2.4 字体：东方笔意又好读，按需下载

- 两套候选方案，请站长挑（见 §6 决策 2）。两套字体都是 OFL 授权，可以自托管：
  - **A（推荐）**：正文用**霞鹜文楷**（屏幕阅读版），标题和大字用**朱雀仿宋**，拉丁字母继续用现在的 P052（Palatino 系）子集，等宽字体用系统字体。
  - **B（最保守）**：大标题继续用思源宋体，只把正文换成霞鹜文楷。
- **按 `unicode-range` 切片**（参照 Google Fonts 的中文切片法：先按常用度把字切成约 100 片，再做全量兜底片），浏览器只下载页面实际用到的那几片。动态内容出现生僻字时会自动补片，**不再出现同一句话两种字体**。
- 首屏只预加载 1 片「标题字」（hero 标题和导航用到的约几十个字，目标不超过 15 KB），其余用 `font-display: swap`。回退字体用 `size-adjust` / `ascent-override` 对齐字面，保持 CLS 为 0。
- 朱雀仿宋的实际字符覆盖量和切片后的体积：**未测量**，Phase 3 第一步就核对。

### 2.5 组件划分（静态 HTML 优先，JS 只做交互）

| 组件 | 主要承载 | 说明 |
|---|---|---|
| Shell（导航 / 移动菜单 / 页脚） | **构建时生成的 HTML 片段** | 不再由 JS 现画；JS 只负责展开收起、焦点、当前页高亮 |
| Button / Glass / Card / Stat / StatusPill | CSS | 一个 class 名对应一套样式，不再新旧 class 并存 |
| SectionHeader（`q-sec`）/ RowList（`q-row`）/ MetaList | CSS + 少量 JS（行展开） | 编辑式排版的核心，原样保留 |
| Dialog / Toast / EmptyState / Tabs / Table / Form | CSS + `core` 里的小工具 | 继续用原生 `<dialog>` |
| AmbientCanvas | 懒加载模块 | 见 2.3 |
| Opening（云开见栖） | CSS 为主 | 见 §6 决策 3 |

现有的 `public/dev/design-system.html` 改成**活的样式指南**：每个组件在深浅两种主题下各演示一次，作为每一期视觉回归的基准页。

### 2.6 JS 组织

```
src/js/
  core/      theme.js（仍同步内联在 head）、config.js（/api/config 只取一次）、
             status.js（/api/status 单例轮询：30s、页面隐藏就暂停，导航和首页共用）、
             net.js（fetch 去重 + 超时）、dom.js（esc/copy/toast）
  shell/     nav.js、footer.js（只管交互）
  motion/    reveal.js（IntersectionObserver）、counter.js
  ambient/   canvas.js（懒加载）
  pages/     home.js、community.js、gallery.js…（每页一个入口，type="module"）
  compat/    window.toast / esc / $ / yqLoadConfig / qgCopy / qgReveal / qgCount 垫片
```

- **删掉的东西**：560 ms 的点击拦截改成跨文档 View Transitions（`@view-transition{navigation:auto}`，不支持的浏览器直接跳转，**零人为延迟**），云雾幕布样式改到 `::view-transition-*` 上，时长不超过 300 ms。
- 自定义光标、XYZ/北京时间 HUD 是否保留，见 §6 决策 7。
- 首页约 12 KB 的内联脚本挪进 `pages/home.js`。

### 2.7 是否引入构建：引入一个很薄的构建，理由如下

| 需求 | 不构建能否解决 | 构建后 |
|---|---|---|
| 资源长缓存（现在是 `max-age=0`，版本串靠手写还会写错） | 不行，只能继续手写 `?v=` | 文件名带内容哈希，`immutable` 缓存一年 |
| 首页 4 个 CSS + 5 个 JS 合并，减少跨洋往返 | 只能手工合并 | 每页 1 个 CSS + 1 个模块入口 |
| 24 份复制粘贴的 `<head>`/导航/页脚 | 只能继续复制 | HTML 片段在构建时注入 |
| 字体切片、hero.json 写进 HTML | 做不到 | 构建脚本完成 |

- **工具**：`esbuild` + `lightningcss` + 一个约 200 行的 Node 构建脚本，外加字体切片脚本（fontTools）。只加开发依赖，**运行时零依赖**，不引入框架。
- **部署不变**：构建产物提交进仓库（`public/` 下的带哈希资源和生成后的 HTML），线上依旧是 `git pull && node server.js`。CI 跑 `npm run build && git diff --exit-code`，防止源码和产物不同步。是否接受产物入库，见决策 5。
- **服务端只动静态托管层**（`server.js:1108-1116`，不碰任何 `/api`）：
  - 带哈希的资源加 `immutable`。
  - HTML 加 `no-cache`。
  - 预压缩 `.br` / `.gz` 文件，或加 `compression` 中间件。
  - 为旧路径保留兼容：`server.js` 里的后台模板、问卷模块、年报页面都还在引用 `/css/style.css`、`/css/site.css`、`/css/qiguang.css`、`/js/qiguang.js`，这些路径继续可用（指向 compat 构建产物），等各自迁移完再下线。

---

## 3. 保持「我们的」视觉身份：具体怎么做

1. **取值冻结**：现有配色、透明度、圆角（2–8px 的克制圆角）、缓动曲线 `cubic-bezier(.16,1,.3,1)` 写进 `tokens.css` 时逐项核对，不做「顺手优化」。
2. **构图冻结**：首页「序 · 连接 · 状态 · 公告 · 云开见栖 · 风景 · 动态 · 指南」的章节编号体系、竖排「一座云上的家」、印章、mono 括号小注、超大标题错位，这些全部保留。只调整留白（往更宽松的方向调）和字号阶梯的一致性。
3. **截图对比**：每一期都用同一套脚本在 1440 / 390 × 浅 / 深四个视图截图，和 `baseline/shots-before/` 做像素差异对比。
   - 「只换实现」的阶段（Phase 2），像素差异要控制在阈值以内。
   - 「有意改变」的阶段（字体、玻璃、hero），提供并排对比图，由站长确认。
4. **样式指南页**作为单一参照：任何组件改样式，都先在样式指南页改并截图。
5. **不做通用模板**：不引入 UI 库，不引入 Tailwind 之类的原子化方案，不使用默认阴影和大圆角卡片。

---

## 4. 分阶段步骤与「真的更好」的验收

每一期都跑同一套测量：基线同款脚本输出 `docs/measure-after-N.json`，CDP 探针输出 `docs/cdp-after-N.json`，Lighthouse 移动端 5 页各跑 3 次取中位数。再加上：

- `node --test backend.test.cjs annual-api.test.cjs` 全部通过；
- 前端调用的接口清单不变（同样的路径、参数、字段）；
- 18 页 × 4 视图横向溢出仍为 0，控制台错误为 0（环境缺失导致的 3 个除外）。

| 期 | 内容 | 外观变化 | 验收指标（基线 → 目标） |
|---|---|---|---|
| **P1 止血**（不改外观） | 画布按需渲染（手机只画静态帧）；删掉 560 ms 点击延迟，改用 View Transitions；开场不再阻塞（不等字体、不锁滚动，标题直接渲染）；`/api/status` 合并成单例轮询；hero.json 图片真正显示、只下载一次；静态托管加缓存与压缩 | 只有 hero 变成可见的配置图 | 静置主线程 397–447 → **不超过 20 ms/s**；静置样式重算 60/s → **0**；首页 `/api/status` 3 → **1** 次；点链接人为延迟 560 ms → **0**；首页 LCP 5.26 s → **不超过 3.0 s**；TBT 318–521 → **不超过 200 ms** |
| **P2 地基**（像素级等价） | 构建管线；`tokens.css` + `@layer`；三层 CSS 合并成一套；compat 别名层；壳改成静态 HTML；资源带哈希 | 截图差异在阈值内 | 首页 CSS 4 个 / 152,532 B → **1 个、不超过 45 KB（未压缩）**；`!important` 466 → **不超过 10**；自定义属性 249 → **不超过约 80**，死 token **0**；CSS 覆盖率 25–50% → **不低于 70%**；首页请求 25 → **不超过 14** |
| **P3 质感**（有意改变，需站长确认） | 液态玻璃三档回归；字体切片（方案 A 或 B）；排版阶梯和留白节奏统一 | 玻璃回来，字体按决策更换 | 首访字体字节 395,060 → **不超过 120 KB**；静态文案缺字 160 → **0**；滚动时（含玻璃）帧率：录制 trace 对比，手机掉帧率**未测量，P3 首日补测** |
| **P4 组件与页面迁移** | 按 首页 → 圈子 → 画廊 → 排行 / 监控 / 收录 → 规则 / 命令 / 下载 → 商城 / 赞助 → 登录 / 个人中心 / 年报 → 问卷 → 后台 的顺序逐页迁移；逐页删除旧 CSS | 逐页确认 | 每页解码后字节较基线 **至少降低 50%**；Lighthouse 移动端 Perf **不低于 90**、A11y **100**（首页基线 93）；`profile` 未登录 31 请求 / 1.41 MB → 改成服务端或首帧前跳转，**不再下载两套资源** |
| **P5 收尾** | 删除死资源（约 1.25 MB）和 compat 中已无引用的别名；完整复测；写对比报告 | — | 输出完整的前后对比表 + 截图对比 |

P1 的价值最直接，单独上线也成立。P2 是后面所有改动的前提。P3 才是「一眼觉得是顶级团队做的」那一步：真玻璃、好字体、松弛的留白。

---

## 5. 风险与后台兼容

| 风险 | 对策 |
|---|---|
| 后端 API / 数据格式 | 前端请求的路径、参数、字段一律不改。服务端只动静态托管的响应头和压缩，以及旧路径兼容。每期都跑后端测试和接口冒烟 |
| `server.js` 内联的 3 段后台 HTML 模板依赖 `/css/style.css` 等旧路径和 `?v=` | 旧路径保留为 compat 产物；后台在 P4 最后迁移，迁移时同步修改模板 |
| 问卷自定义 HTML/CSS、年报 `theme.json` 依赖 `--yq-*` 等变量名 | compat 层永久映射；P2 前用脚本盘点这些模块实际读取了哪些变量（**未测量**） |
| 22 个 `window` 全局和 `localStorage` 键（`yunqi-theme`/`hydro-theme`/`theme`/`yunqi-glass`）、`sessionStorage`（`yunqi-opening-seen`、`qg-nav`） | 由 compat 垫片继续提供；读取逻辑保持兼容 |
| 路由（`/community` 与 `/community.html` 都可访问）、`/public/*` 前缀 | 不动 |
| CSP（`script-src 'self' 'unsafe-inline' challenges.cloudflare.com`、`font-src 'self'`） | 全部资源自托管、同源，无需放宽 |
| 外部依赖在国内慢 | 站点资源已经全部同源。剩下两个外部依赖：Cloudflare Turnstile（90 KB，只有登录/验证时才加载，国内速度未测量）、`api.mineatar.io` 头像（懒加载 + 失败移除）。都不在首屏关键路径上，也不会导致黑屏 |
| View Transitions / `animation-timeline` 兼容性 | 只作为渐进增强，不支持就直接跳转或显示静态 |
| 构建产物入库造成的 diff 噪音 | CI 校验同步；生成文件统一放在固定目录并加说明 |
| 本地测量 ≠ 线上真实网络；SwiftShader ≠ 真机 GPU | 对比只在同一环境内做前后比较；P1 上线后建议在真机 Chrome（中端安卓）上补一次 Performance 录制 |
| 线上是否有 CDN / 反代 | **未知**，影响 P1 里缓存和压缩的落点（放在源站还是 CDN），需站长告知 |

---

## 6. 需要站长拍板的事（动手前）

1. **首页 hero**：hero.json 配置的山水图作为首屏主画面（按要求必须可替换），WebGL 水墨只用在内页背景和 hero 之外的区域，并且改为静态或按需渲染。**推荐采用。**
2. **字体**：方案 A（朱雀仿宋标题 + 霞鹜文楷正文，**推荐**），或方案 B（标题保留思源宋体，正文换文楷）。P3 开始前会先给出两套方案的首页并排截图。
3. **「云开见栖」开场**：保留但缩短到 ≤ 0.9 s，去掉假进度数字，不锁滚动、不挡 LCP（**推荐**）；或者直接取消。
4. **背景动效**：默认静态；桌面 hero 区可选 24 fps 的云海缓动（**推荐**）；或者全站完全静态。
5. **构建**：接受一个很薄的构建步骤，产物入库、部署方式不变（**推荐**）；还是坚持零构建（这样就无法使用带哈希的长缓存，也不能注入 HTML 片段）。
6. **主题默认**：保持「默认夜色」；还是首访跟随系统深浅、之后记住用户选择。
7. **桌面装饰**：建议去掉自定义光标（它会隐藏系统光标）和 XYZ/北京时间 HUD，保留章节索引；跑马灯改成纯 CSS 动画，离开视口就暂停。是否同意？
8. **线上拓扑**：入口前面有没有 CDN 或反代？有的话，压缩和缓存策略放在那一层做。

站长确认以上几点后进入 P1。
