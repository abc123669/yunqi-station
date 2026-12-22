/* 云栖小站 · 首页动效
   序幕视差、宣言逐字点亮、风景视差：改由 CSS 滚动驱动动画完成（animation-timeline，见 home.css），
   不支持的浏览器直接显示静态画面。这里只做一次性的 DOM 准备与少量事件，不再挂逐帧钩子。 */
(() => {
  'use strict';
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── 宣言：按字切分，供 CSS 逐字点亮（中文按字、强调词保留朱砂） ── */
  const man = $('#hmManifesto');
  if (man) {
    const nodes = Array.from(man.childNodes);
    man.setAttribute('aria-label', man.textContent);
    const frag = document.createDocumentFragment();
    nodes.forEach(n => {
      const em = n.nodeType === 1;
      Array.from(n.textContent).forEach(c => {
        const s = document.createElement('span');
        s.className = 'mw' + (em ? ' em' : '');
        s.textContent = c; s.setAttribute('aria-hidden', 'true');
        frag.appendChild(s);
      });
    });
    man.textContent = '';
    man.appendChild(frag);
  }

  /* ── 竖排「云开见栖」：进入视口时依次显影 ── */
  const poem = $('#hmPoem');
  if (poem) {
    $$('span', poem).forEach((s, i) => { s.style.transitionDelay = (i * .22) + 's'; });
    if (reduced || !window.IntersectionObserver) poem.classList.add('in');
    else new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { poem.classList.add('in'); o.disconnect(); } }), { threshold: .4 }).observe(poem);
  }

  /* ── 风景：揭幕（视差由 CSS view-timeline 驱动） ── */
  const view = $('.hm-view');
  if (view) {
    if (reduced || !window.IntersectionObserver) view.classList.add('in');
    else new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { view.classList.add('in'); o.disconnect(); } }), { threshold: .25 }).observe(view);
  }

  /* ── 行列表悬停：背景画布轻染该行的色调（仅桌面可交互画布会响应，按需重画一次缓动） ── */
  let lastRow = null;
  document.addEventListener('mouseover', e => {
    const QG = window.QG;
    if (!QG) return;
    const row = e.target.closest('.q-row');
    if (row === lastRow) return;
    lastRow = row;
    QG.hoverTint = row ? [.9, .45, .3] : null; // 只轻染天光，不改变山的浓淡（不干扰阅读）
    if (QG.kick) QG.kick();
  });
})();
