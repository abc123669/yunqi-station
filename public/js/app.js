/* ═══════════════════════════════════════════
   云栖小站 — 共享脚本
   主题切换、导航菜单、通用工具
   ═══════════════════════════════════════════ */

(function() {
  'use strict';

  // ─── 工具 ───
  const $ = id => document.getElementById(id);

  // ─── 主题系统 ───
  function initTheme() {
    const saved = localStorage.getItem('theme');
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved !== null ? saved === 'dark' : sysDark;
    document.documentElement.classList.toggle('dark', isDark);

    const btn = $('themeToggle');
    if (btn) {
      btn.textContent = isDark ? '☀️' : '🌙';
      btn.onclick = () => {
        const d = !document.documentElement.classList.contains('dark');
        document.documentElement.classList.toggle('dark', d);
        localStorage.setItem('theme', d ? 'dark' : 'light');
        btn.textContent = d ? '☀️' : '🌙';
      };
    }

    // 跟随系统
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
      if (localStorage.getItem('theme') !== null) return;
      const d = e.matches;
      document.documentElement.classList.toggle('dark', d);
      if (btn) btn.textContent = d ? '☀️' : '🌙';
    });
  }

  // ─── 移动端菜单 ───
  function initMenu() {
    const hamburger = $('hamburger');
    const links = document.querySelector('nav .links');
    if (!hamburger || !links) return;

    hamburger.onclick = () => {
      links.classList.toggle('open');
      hamburger.classList.toggle('open');
    };

    // 点击链接后关闭菜单
    links.querySelectorAll('a').forEach(a => {
      a.addEventListener('click', () => {
        links.classList.remove('open');
        hamburger.classList.remove('open');
      });
    });
  }

  // ─── Scroll Reveal ───
  function initReveal() {
    const els = document.querySelectorAll('.reveal');
    if (!els.length) return;
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); }
      });
    }, { threshold: 0.04, rootMargin: "0px 0px -40px 0px" });
    els.forEach(el => io.observe(el));
  }

  // ─── Toast ───
  function toast(msg, duration) {
    duration = duration || 1800;
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), duration);
  }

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

  // ─── 启动 ───


  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initMenu();
    initReveal();
  });
})();
