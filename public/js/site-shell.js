(() => {
  'use strict';

  const header = document.querySelector('[data-site-header]');
  const footer = document.querySelector('[data-site-footer]');
  const root = document.documentElement;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const narrowScreen = matchMedia('(max-width: 52rem)');

  /* 导航结构与原站一致；en 为排版用的拉丁副标 */
  const links = [
    { title: '首页', en: 'Home', href: '/', paths: ['/', '/index'] },
    { title: '社区', en: 'Community', links: [
      { title: '圈子', en: 'Community', href: '/community' },
      { title: '问卷投票', en: 'Surveys', href: '/surveys', paths: ['/surveys', '/survey'] },
      { title: '聊天', en: 'Live Chat', href: '/chat' },
      { title: '作品展示', en: 'Gallery', href: '/gallery' }
    ] },
    { title: '服务器', en: 'Server', links: [
      { title: '监控', en: 'Monitor', href: '/monitor' },
      { title: '排行榜', en: 'Leaderboard', href: '/leaderboard' },
      { title: '收录', en: 'Collection', href: '/collection' },
      { title: '商城', en: 'Shop', href: 'https://shop.example.com/', external: true, paths: ['/shop'] }
    ] },
    { title: '游戏指南', en: 'Guide', links: [
      { title: '规则', en: 'Rules', href: '/rules' },
      { title: '命令手册', en: 'Commands', href: '/commands', paths: ['/commands', '/commands-player', '/commands-vip', '/commands-admin', '/vip-commands', '/admin-cmds'] },
      { title: '源码下载', en: 'Download', href: '/download' }
    ] },
    { title: '支持我们', en: 'Sponsor', href: '/sponsor' }
  ];
  const profile = { title: '个人中心', en: 'Profile', href: '/profile' };
  const path = location.pathname.replace(/^\/public(?=\/)/, '').replace(/\/$/, '').replace(/\.html$/, '') || '/';
  const current = item => (item.paths || [item.href]).some(p => p === path || (p === '/survey' && path.startsWith('/survey/')));
  const currentAttr = item => current(item) ? ' aria-current="page"' : '';
  const icon = (content, attr = '') => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ' + attr + '>' + content + '</svg>';
  const chevron = icon('<path d="m6 9 6 6 6-6"/>', 'class="site-chevron"');
  const user = icon('<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 20v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1"/>');
  const moon = icon('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>', 'class="ic-moon"');
  const sun = icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>', 'class="ic-sun"');
  const hamburger = icon('<path d="M4 9h16M4 15h16"/>', 'class="site-menu-icon"');
  const close = icon('<path d="m6 6 12 12M18 6 6 18"/>', 'class="site-close"');
  const brand = '<a class="site-brand" href="/"><span class="yunqi-seal" aria-hidden="true">栖</span><span class="qg-brand-meta">云栖小站<small>Yunqi MC · Java</small></span></a>';

  let counter = 0;
  const num = () => String(++counter).padStart(2, '0');
  function link(item, kind = 'site-menu-link', numbered = true) {
    const target = item.external ? ' target="_blank" rel="noopener"' : '';
    const n = numbered ? '<span class="n" aria-hidden="true">' + num() + '</span>' : '';
    const en = item.en && kind === 'site-menu-link' ? '<span class="en" aria-hidden="true">' + item.en + (item.external ? ' ↗' : '') + '</span>' : '';
    return '<a class="' + kind + '" href="' + item.href + '"' + target + currentAttr(item) + '>' + n + '<span>' + item.title + '</span>' + en + '</a>';
  }

  function desktopItem(item, index) {
    if (!item.links) return link(item, 'site-nav-link', false);
    const groupClass = item.links.some(current) ? ' is-current' : '';
    return '<div class="site-nav-group">' +
      '<button class="site-nav-link' + groupClass + '" type="button" aria-expanded="false" aria-controls="siteNavGroup' + index + '">' + item.title + chevron + '</button>' +
      '<div id="siteNavGroup' + index + '" class="site-dropdown yq-liquid" inert>' +
      item.links.map(item => link(item)).join('') + '</div></div>';
  }

  function mobileItem(item) {
    if (!item.links) return link(item);
    return '<section class="site-mobile-group"><p>' + item.title + ' — ' + item.en + '</p><div class="site-mobile-items">' +
      item.links.map(item => link(item)).join('') + '</div></section>';
  }

  if (header) {
    const desktop = links.map(desktopItem).join('');
    counter = 0;
    const mobileLinks = links.map(mobileItem).join('') + link(profile);
    header.insertAdjacentHTML('afterbegin', `
      <a class="skip-link" href="#main-content">跳至正文</a>
      <div class="site-menu-backdrop" hidden></div>
      <nav class="site-nav yq-liquid" aria-label="主导航">
        ${brand}
        <div class="site-nav-links">${desktop}</div>
        <div class="site-nav-tools">
          <a class="qg-live" href="/monitor" id="qgLive" aria-label="服务器状态：正在连接"><span class="qg-dot" aria-hidden="true"></span><span class="qg-live-text">连接中</span></a>
          <a class="site-nav-link site-profile" href="/profile" aria-label="个人中心"${currentAttr(profile)}>${user}</a>
          <button class="site-icon" id="themeToggle" type="button" aria-label="切换深浅主题">${moon}${sun}</button>
          <button class="site-icon site-mobile-toggle" id="hamburger" type="button" aria-label="菜单" aria-controls="mobileMenu" aria-expanded="false">${hamburger}${close}</button>
        </div>
        <div class="site-mobile yq-liquid" id="mobileMenu" inert>${mobileLinks}</div>
      </nav>
    `);
    const nav = header.querySelector('.site-nav');
    const mobile = header.querySelector('.site-mobile-toggle');
    const backdrop = header.querySelector('.site-menu-backdrop');
    const groupButtons = [...header.querySelectorAll('.site-nav-group button')];
    let openButton = null;

    function closeMenu(restoreFocus = false) {
      if (!openButton) return;
      const active = openButton;
      const panel = document.getElementById(active.getAttribute('aria-controls'));
      active.setAttribute('aria-expanded', 'false');
      panel.dataset.open = 'false';
      panel.inert = true;
      backdrop.hidden = true;
      delete root.dataset.menuOpen;
      openButton = null;
      if (restoreFocus) active.focus({ preventScroll: true });
    }

    function toggleMenu(button) {
      const wasOpen = openButton === button;
      closeMenu(wasOpen);
      if (wasOpen) return;
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      button.setAttribute('aria-expanded', 'true');
      panel.dataset.open = 'true';
      panel.inert = false;
      openButton = button;
      if (button === mobile) {
        backdrop.hidden = false;
        root.dataset.menuOpen = 'true';
        panel.querySelector('a').focus({ preventScroll: true });
      }
    }

    [...groupButtons, mobile].forEach(button => button.addEventListener('click', () => toggleMenu(button)));
    /* 桌面端：悬停即展开，移出后稍候收起（点击 / 键盘行为保持不变） */
    groupButtons.forEach(button => {
      const group = button.parentElement;
      let leaveTimer = 0;
      group.addEventListener('pointerenter', event => {
        if (event.pointerType !== 'mouse' || narrowScreen.matches) return;
        clearTimeout(leaveTimer);
        if (openButton !== button) toggleMenu(button);
      });
      group.addEventListener('pointerleave', event => {
        if (event.pointerType !== 'mouse') return;
        leaveTimer = setTimeout(() => { if (openButton === button) closeMenu(); }, 260);
      });
    });
    backdrop.addEventListener('click', () => closeMenu(true));
    document.addEventListener('pointerdown', event => {
      if (event.target !== backdrop && !nav.contains(event.target)) closeMenu();
    });
    nav.addEventListener('focusout', event => {
      if (!nav.contains(event.relatedTarget) && openButton !== mobile) closeMenu();
    });
    nav.addEventListener('click', event => {
      if (event.target.closest('a')) closeMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (!openButton) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
      if (event.key === 'Tab' && openButton === mobile) {
        const items = [...nav.querySelectorAll('.site-mobile a, .site-nav-tools a, .site-nav-tools button, .site-brand')];
        const first = items[0];
        const last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
    narrowScreen.addEventListener('change', () => closeMenu());
    window.addEventListener('pagehide', () => closeMenu());
    const tint = () => {
      const scrolled = String(window.scrollY > 12);
      if (nav.dataset.scrolled !== scrolled) nav.dataset.scrolled = scrolled;
    };
    tint();
    window.addEventListener('scroll', tint, { passive: true });

    /* 导航里的实时服务器状态 */
    const live = document.getElementById('qgLive');
    const liveText = live.querySelector('.qg-live-text');
    const setLive = (state, d) => {
      live.classList.toggle('is-online', state === 'online');
      if (state === 'online') {
        liveText.textContent = '在线 ' + (d.players ?? 0);
        live.setAttribute('aria-label', '服务器在线，当前 ' + (d.players ?? 0) + ' 人，查看监控');
      } else {
        liveText.textContent = state === 'pending' ? '连接中' : '离线';
        live.setAttribute('aria-label', state === 'pending' ? '服务器状态：正在连接' : '服务器暂时离线，查看监控');
      }
    };
    const pull = () => fetch('/api/status', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw 0; return r.json(); })
      .then(d => setLive(d && d.online ? 'online' : 'offline', d || {}))
      .catch(() => setLive('offline'));
    pull();
    setInterval(() => { if (!document.hidden) pull(); }, 30000);
  }

  if (footer) {
    const col = (k, items) => '<div><span class="k">' + k + '</span>' + items.map(i =>
      '<a href="' + i.href + '"' + (i.external ? ' target="_blank" rel="noopener"' : '') + '>' + i.title + (i.external ? ' ↗' : '') + '</a>').join('') + '</div>';
    footer.innerHTML = `
      <div class="qg-foot-cta">
        <div>
          <span class="q-mono">( 连接服务器 · Java 版直接连接，无需端口 )</span>
          <button class="qg-foot-addr" type="button" id="footAddr" data-copy data-cursor="复制" aria-label="复制服务器地址">mc.example.com</button>
        </div>
        <p class="qg-foot-note">东方山野间的一处落脚地。<br>点击地址即可复制，打开 Minecraft 多人游戏添加服务器。</p>
      </div>
      <nav class="qg-foot-grid" aria-label="页脚导航">
        ${col('社区 — Community', [{ title: '玩家圈子', href: '/community' }, { title: '问卷与投票', href: '/surveys' }, { title: '聊天', href: '/chat' }, { title: '作品展示', href: '/gallery' }])}
        ${col('服务器 — Server', [{ title: '服务器监控', href: '/monitor' }, { title: '排行榜', href: '/leaderboard' }, { title: '收录', href: '/collection' }, { title: '商城', href: 'https://shop.example.com/', external: true }])}
        ${col('游戏指南 — Guide', [{ title: '服务器规则', href: '/rules' }, { title: '命令手册', href: '/commands' }, { title: '源码下载', href: '/download' }])}
        ${col('云栖 — Yunqi', [{ title: '支持我们', href: '/sponsor' }, { title: '个人中心', href: '/profile' }])}
      </nav>
      <div class="qg-foot-base">
        <small>© ${new Date().getFullYear()} 云栖小站 YunqiMC · 保留所有权利</small>
        <span class="big">一座云上的家</span>
        <a href="#main-content" data-cursor="↑" id="qgToTop">回到顶部 ↑</a>
      </div>
    `;
    const top = document.getElementById('qgToTop');
    top.addEventListener('click', event => {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      document.getElementById('main-content')?.focus({ preventScroll: true });
    });
    /* 页脚地址跟随公开配置 */
    if (window.yqLoadConfig && !document.getElementById('serverSelect')) {
      window.yqLoadConfig(cfg => { const a = cfg && (cfg.copyText || cfg.publicAddress); if (a) document.getElementById('footAddr').textContent = String(a).replace(/:\d+$/, ''); });
    }
  }

  /* 云开见栖 · 开场显影（仅首页、每个会话一次；是否播放已在首帧前写入 data-opening） */
  const opening = document.querySelector('.home-opening');
  const releaseHero = () => document.querySelectorAll('[data-q-hold]').forEach(el => el.classList.add('in'));
  if (opening && root.dataset.opening === 'play') {
    const skip = opening.querySelector('button');
    const numEl = opening.querySelector('[data-ld-num]');
    const bar = opening.querySelector('[data-ld-bar]');
    let finished = false;
    const t0 = performance.now();
    const fontsReady = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3500))]) : Promise.resolve();
    let fontsOk = false;
    fontsReady.then(() => { fontsOk = true; });
    const finish = restoreFocus => {
      if (finished) return;
      finished = true;
      const focused = document.activeElement === skip;
      opening.classList.add('done');
      root.dataset.opening = 'done';
      setTimeout(releaseHero, 260);
      setTimeout(() => { opening.hidden = true; }, 1500);
      if (restoreFocus && focused) document.getElementById('main-content')?.focus({ preventScroll: true });
      document.removeEventListener('keydown', onEscape);
    };
    const onEscape = event => { if (event.key === 'Escape') finish(true); };
    (function tick(now) {
      if (finished) return;
      const k = Math.min(1, (now - t0) / 2300);
      let e = 1 - Math.pow(1 - k, 3);
      if (!fontsOk) e = Math.min(e, .93);
      if (numEl) numEl.textContent = String(Math.round(e * 100)).padStart(3, '0');
      if (bar) bar.style.transform = 'scaleX(' + e.toFixed(4) + ')';
      if (e >= 1) { setTimeout(() => finish(false), 260); return; }
      requestAnimationFrame(tick);
    })(t0);
    skip.addEventListener('click', () => finish(true), { once: true });
    document.addEventListener('keydown', onEscape);
    reducedMotion.addEventListener('change', event => { if (event.matches) finish(false); });
    window.addEventListener('pagehide', () => finish(false));
    setTimeout(() => finish(false), 7000); /* 兜底：任何情况下都不会把人锁在开场里 */
  } else {
    if (opening) opening.hidden = true;
    requestAnimationFrame(() => requestAnimationFrame(releaseHero));
  }
  document.addEventListener('visibilitychange', () => { root.dataset.scenePaused = String(document.hidden); });
})();
