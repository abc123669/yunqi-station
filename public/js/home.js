/* 云栖小站 · 首页动效：序幕视差、宣言逐字点亮、竖排诗显影、风景视差、「加入云栖」云气字
   约定：rAF 钩子里只在数值真正变化时写样式，避免每帧无谓的样式重算 */
(() => {
  'use strict';
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const S = window.QG || { mx: -9999, my: -9999 };
  const onFrame = fn => (window.qgOnFrame ? window.qgOnFrame(fn) : null);

  let vh = innerHeight;
  let manTop = 0, manH = 0, viewTop = 0, viewH = 0;

  /* ── 序幕：标题随滚动分离、淡出 ── */
  const name = $('.hm-name'), l1 = $('.hm-name .l1'), l2 = $('.hm-name .l2');
  let lastHeroP = -1;
  if (!reduced && name) onFrame(() => {
    const p = +clamp(scrollY / Math.max(1, vh), 0, 1).toFixed(4);
    if (p === lastHeroP) return;
    lastHeroP = p;
    l1.style.transform = `translate3d(${(-p * 10).toFixed(3)}vw,0,0)`;
    l2.style.transform = `translate3d(${(p * 7).toFixed(3)}vw,${(p * -4).toFixed(3)}vh,0)`;
    name.style.opacity = (1 - p * .85).toFixed(3);
  });

  /* ── 宣言：随滚动逐字点亮（中文按字切分） ── */
  const man = $('#hmManifesto');
  const words = [];
  if (man) {
    const nodes = Array.from(man.childNodes);
    man.setAttribute('aria-label', man.textContent);
    man.innerHTML = '';
    nodes.forEach(n => {
      const em = n.nodeType === 1;
      Array.from(n.textContent).forEach(c => {
        const s = document.createElement('span');
        s.className = 'mw' + (em ? ' em' : '');
        s.textContent = c; s.setAttribute('aria-hidden', 'true');
        man.appendChild(s); words.push(s);
      });
    });
    const last = new Float32Array(words.length).fill(-1);
    if (!reduced) onFrame(() => {
      if (!manH) return;
      const top = manTop - scrollY;
      if (top + manH < -vh || top > vh * 1.5) return;
      const p = clamp((vh * .85 - top) / (manH + vh * .25), 0, 1);
      const lit = p * (words.length + 4);
      for (let i = 0; i < words.length; i++) {
        const v = Math.round((.12 + clamp(lit - i, 0, 1) * .88) * 100) / 100;
        if (v !== last[i]) { last[i] = v; words[i].style.opacity = v; }
      }
    });
  }

  /* ── 竖排「云开见栖」 ── */
  const poem = $('#hmPoem');
  if (poem) {
    $$('span', poem).forEach((s, i) => { s.style.transitionDelay = (i * .22) + 's'; });
    if (reduced) poem.classList.add('in');
    else new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { poem.classList.add('in'); o.disconnect(); } }), { threshold: .4 }).observe(poem);
  }

  /* ── 风景：揭幕 + 视差 ── */
  const view = $('.hm-view'), viewImg = $('.hm-view img');
  if (view) {
    if (reduced) view.classList.add('in');
    else {
      new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { view.classList.add('in'); o.disconnect(); } }), { threshold: .25 }).observe(view);
      let lastV = '';
      onFrame(() => {
        if (!viewH) return;
        const top = viewTop - scrollY;
        if (top + viewH < 0 || top > vh) return;
        const p = (top + viewH / 2 - vh / 2) / Math.max(1, vh);
        const v = (-12 + p * 14).toFixed(2);
        if (v !== lastV) { lastV = v; viewImg.style.transform = `translate3d(0,${v}%,0)`; }
      });
    }
  }

  function measureHome() {
    vh = innerHeight;
    const sy = scrollY;
    if (man) { const r = man.getBoundingClientRect(); manTop = r.top + sy; manH = r.height; }
    if (view) { const r = view.getBoundingClientRect(); viewTop = r.top + sy; viewH = r.height; }
  }
  measureHome();
  if (window.ResizeObserver) new ResizeObserver(measureHome).observe(document.body);
  addEventListener('resize', measureHome, { passive: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureHome, () => {});

  /* ── 行列表悬停：背景画布换成该行的色调 ── */
  document.addEventListener('mouseover', e => {
    const row = e.target.closest('.q-row');
    if (!window.QG) return;
    window.QG.hoverTint = row ? [.9, .45, .3] : null; // 只轻染天光，不改变山的浓淡（不干扰阅读）
  });

  /* 「加入云栖」：原来的方块粒子字已移除（视觉上是一堆小方块，且每帧逐粒子绘制）。
     现在是一行大字 + 一缕缓慢飘过的云气（纯 CSS transform 动画，见 home.css .hm-join-mark） */
})();
