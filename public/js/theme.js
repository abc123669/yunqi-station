(() => {
  const root = document.documentElement;
  const keys = ['yunqi-theme', 'hydro-theme', 'theme'];
  function saved() {
    try {
      for (const key of keys) {
        const value = localStorage.getItem(key);
        if (value === 'true' || value === 'dark') return 'dark';
        if (value === 'light') return value;
      }
    } catch {}
    return null;
  }
  function meta() {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', root.dataset.theme === 'dark' ? '#0b1016' : '#efe9de');
  }
  function set(dark) {
    root.dataset.theme = dark ? 'dark' : 'light';
    root.classList.toggle('dark', dark);
    meta();
  }
  /* 夜色是本站的默认面貌；玩家手动切换过的偏好（宣纸 / 夜）始终优先 */
  set((saved() ?? 'dark') === 'dark');
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', meta, { once: true });

  /* 主题切换：整页交叉淡化（View Transitions）。
     旧画面是一张静态快照，新画面在同一帧里已经完整换成新主题（qiguang.js 会在属性变化的
     微任务里同步重绘背景画布），所以过渡期间不会出现「一半新一半旧」或旧主题残留。
     不支持 View Transitions 或开启「减少动态」时：瞬时切换（同样不会残留）。 */
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let busy = false;
  function apply(dark) {
    if ((root.dataset.theme === 'dark') === !!dark) return;
    const ready = document.readyState !== 'loading' && document.visibilityState === 'visible';
    if (!ready || busy || reduced.matches || typeof document.startViewTransition !== 'function') { set(dark); return; }
    busy = true;
    root.classList.add('qg-theme-x');
    try {
      const vt = document.startViewTransition(() => set(dark));
      vt.finished.finally(() => { busy = false; root.classList.remove('qg-theme-x'); });
    } catch {
      busy = false; root.classList.remove('qg-theme-x'); set(dark);
    }
  }
  window.yqApplyTheme = apply;
  window.yqThemeKey = keys[0];

  /* 旧版跨页幕布的时间戳已不再使用（改为原生跨文档 View Transitions），顺手清掉残留 */
  try { sessionStorage.removeItem('qg-nav'); } catch {}
})();
