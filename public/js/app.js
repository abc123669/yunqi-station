/* ═══════════════════════════════════════════
   云栖小站 — 共享脚本
   主题与玻璃档位控件、公开配置与通用工具
   ═══════════════════════════════════════════ */

(function() {
  'use strict';

  // ─── 工具 ───
  const $ = id => document.getElementById(id);

  /* 安全读写 localStorage：隐私模式 / 禁用存储时不得抛错中断启动 */
  const store = {
    get(key) {
      try { return window.localStorage.getItem(key); } catch (e) { return null; }
    },
    set(key, val) {
      try { window.localStorage.setItem(key, val); return true; } catch (e) { return false; }
    }
  };

  const GLASS_KEY = 'yunqi-glass';

  function initTheme() {
    const button = $('themeToggle');
    if (!button) return;
    button.addEventListener('click', () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      window.yqApplyTheme(dark);
      store.set(window.yqThemeKey, dark ? 'dark' : 'light');
      if (button.classList.contains('login-theme')) button.textContent = dark ? '☀' : '☾';
    });
    if (button.classList.contains('login-theme')) {
      button.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
    }
  }

  // ─── 玻璃档位 ───
  function applyGlass(level) {
    const valid = ['full', 'light', 'off'];
    const lv = valid.indexOf(level) >= 0 ? level : 'full';
    document.documentElement.dataset.glass = lv;
    store.set(GLASS_KEY, lv);
    const btn = $('glassToggle');
    if (btn) btn.textContent = '玻璃：' + ({ full: '完整', light: '轻量', off: '关闭' })[lv];
    return lv;
  }

  /* 低性能设备自动 light： coarse pointer + 弱内存/核数 视为低端机 */
  function isLowEndDevice() {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const mem = navigator.deviceMemory || 8;
    const cores = navigator.hardwareConcurrency || 8;
    return coarse && (mem <= 4 || cores <= 4);
  }

  function initGlass() {
    let level = store.get(GLASS_KEY);
    if (!level) level = isLowEndDevice() ? 'light' : 'full';
    applyGlass(level);

    const btn = $('glassToggle');
    if (btn) {
      btn.onclick = () => {
        const order = ['full', 'light', 'off'];
        const next = order[(order.indexOf(document.documentElement.dataset.glass) + 1) % order.length];
        applyGlass(next);
      };
    }
  }

  const CONFIG_FALLBACK = Object.freeze({ publicAddress: 'mc.example.com', copyText: 'mc.example.com' });
  let configRequest;
  window.YQ_CONFIG = null;

  function loadConfig(callback) {
    if (window.YQ_CONFIG) {
      callback?.(window.YQ_CONFIG);
      return window.YQ_CONFIG;
    }
    configRequest ??= fetch('/api/config', { headers: { Accept: 'application/json' } })
      .then(response => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(data => window.YQ_CONFIG = data && typeof data === 'object' ? data : CONFIG_FALLBACK)
      .catch(() => window.YQ_CONFIG = CONFIG_FALLBACK);
    if (callback) configRequest.then(callback);
    return null;
  }

  window.yqLoadConfig = loadConfig;
  window.yqPublicAddress = () => window.YQ_CONFIG?.publicAddress || CONFIG_FALLBACK.publicAddress;
  window.yqCopyText = () => window.YQ_CONFIG?.copyText || window.yqPublicAddress();

  const heroDefaults = {
    heroBackgroundImage: '/images/hero-ink-wide.webp',
    heroBackgroundImageMobile: '/images/hero-ink-portrait.webp'
  };

  function applyHeroBg(config) {
    const scene = document.querySelector('[data-hero-bg]');
    const artwork = scene?.querySelector('picture img');
    if (!artwork) return;
    const source = artwork.previousElementSibling;
    const { heroBackgroundImage: wide, heroBackgroundImageMobile: portrait } = heroDefaults;
    scene.classList.toggle('hero-art-off', config.heroBackgroundEnabled === false);
    const desktopImage = config.heroBackgroundImage || wide;
    const mobileImage = config.heroBackgroundImageMobile || config.heroBackgroundImage || portrait;
    artwork.src = desktopImage;
    source.srcset = mobileImage;
    const mobile = matchMedia(source.media);
    artwork.addEventListener('error', () => {
      if (mobile.matches && source.getAttribute('srcset') !== portrait) source.srcset = portrait;
      else if (!mobile.matches && artwork.getAttribute('src') !== wide) artwork.src = wide;
    });
    if (config.heroBackgroundPosition) scene.style.setProperty('--hero-position', config.heroBackgroundPosition);
    if (config.heroBackgroundPositionMobile) scene.style.setProperty('--hero-mobile-position', config.heroBackgroundPositionMobile);
    if (config.heroBackgroundOverlay) scene.style.setProperty('--hero-custom-overlay', config.heroBackgroundOverlay);
  }
  window.yqApplyHeroBg = applyHeroBg;

  async function initHeroBg() {
    if (!document.querySelector('[data-hero-bg]')) return;
    try {
      const response = await fetch('/config/hero.json', { headers: { Accept: 'application/json' } });
      if (!response.ok) return;
      const config = await response.json();
      if (config && typeof config === 'object') applyHeroBg(config);
    } catch {
      // The initial responsive artwork is already in the document.
    }
  }

  // ─── Toast ───
  function toast(msg, duration) {
    duration = duration || 1800;
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), duration);
  }

  // Native dialogs provide focus containment, Escape and focus restoration.
  window.yqAuthDialog = dialog => {
    const tabs = [...dialog.querySelectorAll('[data-tab]')];
    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        for (const control of tabs) {
          const selected = control === tab;
          control.classList.toggle('active', selected);
          control.setAttribute('aria-pressed', String(selected));
          document.getElementById(control.getAttribute('aria-controls')).hidden = !selected;
        }
        dialog.querySelectorAll('.yq-dialog-error').forEach(error => { error.textContent = ''; });
      });
    }
    const close = () => { if (dialog.open) dialog.close(); };
    dialog.querySelector('#modalClose').addEventListener('click', close);
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    });
    return { show: () => { if (!dialog.open) dialog.showModal(); }, close };
  };

  // ─── HTML 转义 ───
  function esc(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  // ─── 数字格式化 ───
  function fmtNum(n) {
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // ─── 暴露全局 ───
  window.$ = $;
  window.toast = toast;
  window.esc = esc;
  window.fmtNum = fmtNum;
  window.yqApplyGlass = applyGlass;
  window.yqGlassKey = GLASS_KEY;

  // ─── 启动 ───

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initGlass();
    initHeroBg();
  });
})();
