#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════
   云栖小站 · 薄构建脚本（纯 Node，零外部依赖）
   职责：
   1. 合并 src/styles/ → public/css/yunqi.css、public/css/home-bundle.css，
      并生成旧路径兼容产物 public/css/{style,site,qiguang,home}.css
   2. 读取 public/config/hero.json 同步更新 public/index.html 首屏 <picture>
   3. 为所有带 data-site-header / data-site-footer 的 HTML 预渲染静态壳
   4. 将所有 HTML 的本地静态资源引用更新为精确内容哈希 ?v=<sha256前10位>
      （与 static-delivery.js 算法一致，确保 immutable 长缓存开箱生效）
   ═══════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const STYLES_SRC = path.join(ROOT, 'src', 'styles');

function sha10(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
}

/* 安全的轻量 CSS 压缩：去块注释、折叠空白，绝不破坏 :not()、calc() 与字符串 */
function minifyCss(css) {
  const strings = [];
  let out = css.replace(/(["'])(?:\\.|(?!\1).)*\1/g, m => {
    strings.push(m);
    return `__STR_${strings.length - 1}__`;
  });
  out = out
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{};,>~])\s*/g, '$1')
    .replace(/:\s+/g, ':')
    .replace(/;}/g, '}')
    .replace(/\s*\)\s*\{/g, '){')
    .replace(/\s*\/\s*/g, '/')
    .replace(/(^|[: ,(\-])0(?:px|rem|em|vh|vw)(?=[; ,)}])/g, '$10')
    .replace(/(^|[: ,(\-])0\.(\d)/g, '$1.$2')
    .trim();
  /* 仅修复 : 后面紧跟属性值外，保留伪类 :not() / :is() 与 @media (min-width: ...) 合法语法 */
  return out.replace(/__STR_(\d+)__/g, (_, i) => strings[Number(i)]);
}

/* ─── 1. 构建 CSS ───────────────────────────────────────────────────── */
function buildCss() {
  const baseParts = [
    'layers.css',
    'fonts.css',
    'tokens.css',
    'base.css',
    'layout.css',
    'components-core.css',
    'utilities.css',
  ];
  const extParts = ['components-ext.css', 'compat.css'];
  const baseRaw = baseParts.map(f => fs.readFileSync(path.join(STYLES_SRC, f), 'utf8')).join('\n');
  const fullRaw = [...baseParts, ...extParts]
    .map(f => fs.readFileSync(path.join(STYLES_SRC, f), 'utf8'))
    .join('\n');
  const yunqiCss = minifyCss(fullRaw) + '\n';

  const homePageRaw = fs.readFileSync(path.join(STYLES_SRC, 'pages', 'home.css'), 'utf8');
  const homeCss = minifyCss(homePageRaw) + '\n';
  const homeBundleCss = minifyCss(baseRaw + '\n' + homePageRaw) + '\n';

  fs.writeFileSync(path.join(PUBLIC, 'css', 'yunqi.css'), yunqiCss, 'utf8');
  fs.writeFileSync(path.join(PUBLIC, 'css', 'home.css'), homeCss, 'utf8');
  fs.writeFileSync(path.join(PUBLIC, 'css', 'home-bundle.css'), homeBundleCss, 'utf8');

  /* 旧路径兼容：server.js 内联后台模板、年报、未迁移页面仍引用 style.css / site.css / qiguang.css */
  fs.writeFileSync(path.join(PUBLIC, 'css', 'style.css'), yunqiCss, 'utf8');
  fs.writeFileSync(
    path.join(PUBLIC, 'css', 'site.css'),
    '/* 已合并至 /css/yunqi.css 与 /css/style.css；保留此文件以兼容旧路径引用 */\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(PUBLIC, 'css', 'qiguang.css'),
    '/* 已合并至 /css/yunqi.css 与 /css/style.css；保留此文件以兼容旧路径引用 */\n',
    'utf8'
  );

  const coreImportant = (yunqiCss.match(/!important/g) || []).length;
  const homeImportant = (homeBundleCss.match(/!important/g) || []).length;
  const tokenVars = new Set([...baseRaw.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map(m => m[1]));
  const totalVars = new Set([...fullRaw.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map(m => m[1]));

  return {
    yunqiBytes: Buffer.byteLength(yunqiCss),
    homeBundleBytes: Buffer.byteLength(homeBundleCss),
    coreImportant,
    homeImportant,
    tokenVarCount: tokenVars.size,
    totalVarCount: totalVars.size,
  };
}

/* ─── 2. 静态壳生成（与 public/js/site-shell.js 保持结构完全一致） ─────── */
const NAV_LINKS = [
  { title: '首页', en: 'Home', href: '/', paths: ['/', '/index'] },
  {
    title: '社区', en: 'Community', links: [
      { title: '圈子', en: 'Community', href: '/community' },
      { title: '问卷投票', en: 'Surveys', href: '/surveys', paths: ['/surveys', '/survey'] },
      { title: '聊天', en: 'Live Chat', href: '/chat' },
      { title: '作品展示', en: 'Gallery', href: '/gallery' },
    ],
  },
  {
    title: '服务器', en: 'Server', links: [
      { title: '监控', en: 'Monitor', href: '/monitor' },
      { title: '排行榜', en: 'Leaderboard', href: '/leaderboard' },
      { title: '收录', en: 'Collection', href: '/collection' },
      { title: '商城', en: 'Shop', href: 'https://shop.yunqimc.cn/', external: true, paths: ['/shop'] },
    ],
  },
  {
    title: '游戏指南', en: 'Guide', links: [
      { title: '规则', en: 'Rules', href: '/rules' },
      { title: '命令手册', en: 'Commands', href: '/commands', paths: ['/commands', '/commands-player', '/commands-vip', '/commands-admin', '/vip-commands', '/admin-cmds'] },
      { title: '源码下载', en: 'Download', href: '/download' },
    ],
  },
  { title: '支持我们', en: 'Sponsor', href: '/sponsor' },
];
const PROFILE_LINK = { title: '个人中心', en: 'Profile', href: '/profile' };

const svg = (content, attr = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${attr ? ' ' + attr : ''}>${content}</svg>`;
const IC_CHEVRON = svg('<path d="m6 9 6 6 6-6"/>', 'class="site-chevron"');
const IC_USER = svg('<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 20v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1"/>');
const IC_MOON = svg('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>', 'class="ic-moon"');
const IC_SUN = svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>', 'class="ic-sun"');
const IC_HAMBURGER = svg('<path d="M4 9h16M4 15h16"/>', 'class="site-menu-icon"');
const IC_CLOSE = svg('<path d="m6 6 12 12M18 6 6 18"/>', 'class="site-close"');
const BRAND_HTML = '<a class="site-brand" href="/"><span class="yunqi-seal" aria-hidden="true">栖</span><span class="qg-brand-meta">云栖小站<small>Yunqi MC · Java</small></span></a>';

function renderHeaderInner(routePath) {
  const isCurrent = item => (item.paths || [item.href]).some(p => p === routePath || (p === '/survey' && routePath.startsWith('/survey/')));
  const curAttr = item => (isCurrent(item) ? ' aria-current="page"' : '');
  let counter = 0;
  const num = () => String(++counter).padStart(2, '0');
  const link = (item, kind = 'site-menu-link', numbered = true) => {
    const target = item.external ? ' target="_blank" rel="noopener"' : '';
    const n = numbered ? `<span class="n" aria-hidden="true">${num()}</span>` : '';
    const en = item.en && kind === 'site-menu-link' ? `<span class="en" aria-hidden="true">${item.en}${item.external ? ' ↗' : ''}</span>` : '';
    return `<a class="${kind}" href="${item.href}"${target}${curAttr(item)}>${n}<span>${item.title}</span>${en}</a>`;
  };
  const desktop = NAV_LINKS.map((item, idx) => {
    if (!item.links) return link(item, 'site-nav-link', false);
    const groupClass = item.links.some(isCurrent) ? ' is-current' : '';
    return `<div class="site-nav-group"><button class="site-nav-link${groupClass}" type="button" aria-expanded="false" aria-controls="siteNavGroup${idx}">${item.title}${IC_CHEVRON}</button><div id="siteNavGroup${idx}" class="site-dropdown yq-liquid" inert>${item.links.map(i => link(i)).join('')}</div></div>`;
  }).join('');
  counter = 0;
  const mobile = NAV_LINKS.map(item => {
    if (!item.links) return link(item);
    return `<section class="site-mobile-group"><p>${item.title} — ${item.en}</p><div class="site-mobile-items">${item.links.map(i => link(i)).join('')}</div></section>`;
  }).join('') + link(PROFILE_LINK);

  return [
    '',
    '  <a class="skip-link" href="#main-content">跳至正文</a>',
    '  <div class="site-menu-backdrop" hidden></div>',
    '  <nav class="site-nav yq-liquid" aria-label="主导航">',
    `    ${BRAND_HTML}`,
    `    <div class="site-nav-links">${desktop}</div>`,
    '    <div class="site-nav-tools">',
    '      <a class="qg-live" href="/monitor" id="qgLive" aria-label="服务器状态：正在连接"><span class="qg-dot" aria-hidden="true"></span><span class="qg-live-text">连接中</span></a>',
    `      <a class="site-nav-link site-profile" href="/profile" aria-label="个人中心"${curAttr(PROFILE_LINK)}>${IC_USER}</a>`,
    `      <button class="site-icon" id="themeToggle" type="button" aria-label="切换深浅主题">${IC_MOON}${IC_SUN}</button>`,
    `      <button class="site-icon site-mobile-toggle" id="hamburger" type="button" aria-label="菜单" aria-controls="mobileMenu" aria-expanded="false">${IC_HAMBURGER}${IC_CLOSE}</button>`,
    '    </div>',
    `    <div class="site-mobile yq-liquid" id="mobileMenu" inert>${mobile}</div>`,
    '  </nav>',
    '',
  ].join('\n');
}

function renderFooterInner() {
  const year = new Date().getFullYear();
  const col = (k, items) =>
    `<div><span class="k">${k}</span>${items.map(i => `<a href="${i.href}"${i.external ? ' target="_blank" rel="noopener"' : ''}>${i.title}${i.external ? ' ↗' : ''}</a>`).join('')}</div>`;
  return [
    '',
    '  <div class="qg-foot-cta">',
    '    <div>',
    '      <span class="q-mono">( 连接服务器 · Java 版直接连接，无需端口 )</span>',
    '      <button class="qg-foot-addr" type="button" id="footAddr" data-copy data-cursor="复制" aria-label="复制服务器地址">mc.yunqimc.cn</button>',
    '    </div>',
    '    <p class="qg-foot-note">东方山野间的一处落脚地。<br>点击地址即可复制，打开 Minecraft 多人游戏添加服务器。</p>',
    '  </div>',
    '  <nav class="qg-foot-grid" aria-label="页脚导航">',
    `    ${col('社区 — Community', [{ title: '玩家圈子', href: '/community' }, { title: '问卷与投票', href: '/surveys' }, { title: '聊天', href: '/chat' }, { title: '作品展示', href: '/gallery' }])}`,
    `    ${col('服务器 — Server', [{ title: '服务器监控', href: '/monitor' }, { title: '排行榜', href: '/leaderboard' }, { title: '收录', href: '/collection' }, { title: '商城', href: 'https://shop.yunqimc.cn/', external: true }])}`,
    `    ${col('游戏指南 — Guide', [{ title: '服务器规则', href: '/rules' }, { title: '命令手册', href: '/commands' }, { title: '源码下载', href: '/download' }])}`,
    `    ${col('云栖 — Yunqi', [{ title: '支持我们', href: '/sponsor' }, { title: '个人中心', href: '/profile' }])}`,
    '  </nav>',
    '  <div class="qg-foot-base">',
    `    <small>© ${year} 云栖小站 YunqiMC · 保留所有权利</small>`,
    '    <span class="big">一座云上的家</span>',
    '    <a href="#main-content" data-cursor="↑" id="qgToTop">回到顶部 ↑</a>',
    '  </div>',
    '',
  ].join('\n');
}

/* ─── 3. hero.json 同步注入 index.html ─────────────────────────────── */
function syncHeroBlock(html) {
  const heroPath = path.join(PUBLIC, 'config', 'hero.json');
  if (!fs.existsSync(heroPath)) return html;
  const cfg = JSON.parse(fs.readFileSync(heroPath, 'utf8'));
  const enabled = cfg.heroBackgroundEnabled !== false;
  const wide = cfg.heroBackgroundImage || '/images/hero-ink-wide.webp';
  const portrait = cfg.heroBackgroundImageMobile || wide;
  const pos = cfg.heroBackgroundPosition || '74% 45%';
  const posM = cfg.heroBackgroundPositionMobile || '50% 64%';
  const styleParts = [`--hero-position:${pos}`, `--hero-mobile-position:${posM}`];
  if (cfg.heroBackgroundOverlay) styleParts.push(`--hero-custom-overlay:${cfg.heroBackgroundOverlay}`);
  const cls = enabled ? 'hm-hero' : 'hm-hero hero-art-off';

  const block = [
    '<!-- hero:start（由 tools/build.mjs 按 public/config/hero.json 生成；运行时 app.js 仍会复核 hero.json，不同才替换） -->',
    `  <section class="${cls}" data-hero-bg data-q-sec="序" data-q-no="00" data-q-tint="1.0,0.30,0.16" data-q-focus="1" aria-labelledby="home-title" style="${styleParts.join(';')}">`,
    '    <div class="hero-artwork" aria-hidden="true">',
    '      <picture>',
    `        <source media="(max-width: 52rem)" srcset="${portrait}">`,
    `        <img src="${wide}" width="1740" height="590" decoding="async" alt="">`,
    '      </picture>',
    '    </div>',
    '  <!-- hero:end -->',
  ].join('\n');

  return html.replace(/<!-- hero:start[\s\S]*?<!-- hero:end -->/, block);
}

/* ─── 4. CSS 链接收敛与内容哈希写入 ─────────────────────────────────── */
const HASH_CACHE = new Map();
function fileHash(urlPath) {
  const clean = urlPath.replace(/^\/public(?=\/)/, '');
  const abs = path.resolve(PUBLIC, '.' + clean);
  if (!abs.startsWith(PUBLIC + path.sep) || !fs.existsSync(abs)) return null;
  if (!HASH_CACHE.has(abs)) HASH_CACHE.set(abs, sha10(fs.readFileSync(abs)));
  return HASH_CACHE.get(abs);
}

function rewriteAssetHashes(html) {
  const re = /(\b(?:href|src)\s*=\s*["'])(\/(?:(?:public\/)?(?:css|js|annual)\/)[^"'#?]+\.(?:css|js|mjs))(\?[^"'#]*)?(#[^"']*)?(["'])/gi;
  return html.replace(re, (m, pre, urlPath, qs, frag, q) => {
    const h = fileHash(urlPath);
    if (!h) return m;
    const nextQs = !qs
      ? `?v=${h}`
      : /[?&]v=[^&]*/.test(qs)
        ? qs.replace(/([?&])v=[^&]*/, `$1v=${h}`)
        : `${qs}&v=${h}`;
    return pre + urlPath + nextQs + (frag || '') + q;
  });
}

function consolidateCoreCssLinks(html, relFile) {
  /* 首页：style + site + home + qiguang → 单一 /css/home-bundle.css */
  if (relFile === 'index.html') {
    if (html.includes('/css/home-bundle.css')) return html;
    let replaced = false;
    html = html.replace(/<link rel="stylesheet" href="\/css\/style\.css[^"]*"\s*\/?>\r?\n?/g, () => {
      replaced = true;
      return '<link rel="stylesheet" href="/css/home-bundle.css">\n';
    });
    if (replaced) {
      html = html
        .replace(/[ \t]*<link rel="stylesheet" href="\/css\/site\.css[^"]*"\s*\/?>\r?\n?/g, '')
        .replace(/[ \t]*<link rel="stylesheet" href="\/css\/home\.css[^"]*"\s*\/?>\r?\n?/g, '')
        .replace(/[ \t]*<link rel="stylesheet" href="\/css\/qiguang\.css[^"]*"\s*\/?>\r?\n?/g, '');
    }
    return html;
  }

  /* 其他站点页面：style + site + qiguang → 单一 /css/yunqi.css（保留页面专属 CSS 顺序在后） */
  if (html.includes('/css/yunqi.css')) return html;
  if (!html.includes('/css/style.css')) return html;
  html = html
    .replace(/<link rel="stylesheet" href="\/css\/style\.css[^"]*"\s*\/?>/g, '<link rel="stylesheet" href="/css/yunqi.css">')
    .replace(/[ \t]*<link rel="stylesheet" href="\/css\/site\.css[^"]*"\s*\/?>\r?\n?/g, '')
    .replace(/[ \t]*<link rel="stylesheet" href="\/css\/qiguang\.css[^"]*"\s*\/?>\r?\n?/g, '');
  return html;
}

function routeForFile(relFile) {
  if (relFile === 'index.html') return '/';
  if (relFile === 'annual/index.html') return '/annual';
  return '/' + relFile.replace(/\.html$/, '');
}

function processHtmlFiles() {
  const rootHtmls = fs
    .readdirSync(PUBLIC)
    .filter(f => f.endsWith('.html') && f !== 'demo-3d.html');
  const subHtmls = ['annual/index.html', 'admin/index.html', 'admin/login.html', 'dev/design-system.html']
    .filter(f => fs.existsSync(path.join(PUBLIC, f)));
  const targets = [...rootHtmls, ...subHtmls];

  let updated = 0;
  for (const rel of targets) {
    const abs = path.join(PUBLIC, rel);
    const orig = fs.readFileSync(abs, 'utf8');
    let next = orig;

    if (rel === 'index.html') next = syncHeroBlock(next);
    next = consolidateCoreCssLinks(next, rel);
    /* 首屏字体预加载：从 369 KB 单体切换为 22 KB 首屏核心切片 */
    next = next.replace(/href="\/fonts\/yunqi-serif\.woff2"/g, 'href="/fonts/serif/yunqi-serif-00.woff2"');

    const route = routeForFile(rel);
    if (next.includes('data-site-header')) {
      next = next.replace(
        /(<header\b[^>]*\bdata-site-header\b[^>]*>)[\s\S]*?(<\/header>)/,
        `$1${renderHeaderInner(route)}$2`
      );
    }
    if (next.includes('data-site-footer')) {
      next = next.replace(
        /(<footer\b[^>]*\bdata-site-footer\b[^>]*>)[\s\S]*?(<\/footer>)/,
        `$1${renderFooterInner()}$2`
      );
    }

    next = rewriteAssetHashes(next);
    if (next !== orig) {
      fs.writeFileSync(abs, next, 'utf8');
      updated++;
    }
  }
  /* 同步更新 surveys/views/survey-admin.html 中的资源内容哈希 */
  const svAdmin = path.join(ROOT, 'surveys', 'views', 'survey-admin.html');
  if (fs.existsSync(svAdmin)) {
    const orig = fs.readFileSync(svAdmin, 'utf8');
    const next = rewriteAssetHashes(orig);
    if (next !== orig) { fs.writeFileSync(svAdmin, next, 'utf8'); updated++; }
  }
  return { total: targets.length + (fs.existsSync(svAdmin) ? 1 : 0), updated };
}

/* ─── 主流程 ────────────────────────────────────────────────────────── */
const cssStats = buildCss();
const htmlStats = processHtmlFiles();

console.log('[build] CSS:');
console.log(`  yunqi.css        : ${(cssStats.yunqiBytes / 1024).toFixed(2)} KB (${cssStats.yunqiBytes} B)`);
console.log(`  home-bundle.css  : ${(cssStats.homeBundleBytes / 1024).toFixed(2)} KB (${cssStats.homeBundleBytes} B)`);
console.log(`  !important       : core=${cssStats.coreImportant}, home-bundle=${cssStats.homeImportant}`);
console.log(`  custom properties: core=${cssStats.tokenVarCount} (with compat=${cssStats.totalVarCount})`);
console.log(`[build] HTML: processed ${htmlStats.total} files (${htmlStats.updated} updated).`);
