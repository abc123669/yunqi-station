/* 云栖 MC · 新春纪念册 —— 前端逻辑
   数据一律走后端只读接口；个人档案只按 session 取，不接收客户端传的 name/uuid。 */
(() => {
  'use strict';

  /* ── 工具 ─────────────────────────────────────────────────────────── */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
  const fmtInt = n => new Intl.NumberFormat('zh-CN').format(Math.round(Number(n) || 0));
  const fmt1 = n => (Number(n) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const pad2 = n => String(n).padStart(2, '0');
  const fmtDate = ms => { const d = new Date(Number(ms)); return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`; };
  const fmtDateLong = ms => { const d = new Date(Number(ms)); return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`; };
  const cssVar = (name, fb) => (getComputedStyle(document.documentElement).getPropertyValue(name) || '').trim() || fb;
  const displayFont = () => cssVar('--yq-font-display', 'serif');
  const view = () => $('[data-an-view]');

  const ICONS = {
    user: '<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 20v-1a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5v1"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5z"/>',
    rank: '<path d="M8 4h8v3a4 4 0 0 1-8 0z"/><path d="M8 5H5a3 3 0 0 0 3 4M16 5h3a3 3 0 0 1-3 4"/><path d="M12 11v4M9 20h6M10 15h4"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    route: '<path d="M4 19l4-8 4 4 4-8 4 6"/><circle cx="4" cy="19" r="1.4"/><circle cx="20" cy="13" r="1.4"/>',
    skull: '<path d="M12 3a7 7 0 0 0-7 7v3l2 2v3h10v-3l2-2v-3a7 7 0 0 0-7-7z"/><circle cx="9.5" cy="11" r="1.2"/><circle cx="14.5" cy="11" r="1.2"/>',
    skill: '<path d="M12 3l2.2 5.3L20 9.2l-4.2 3.9 1.2 5.9-5-3.1-5 3.1 1.2-5.9L4 9.2l5.8-.9z"/>',
    poster: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><circle cx="9" cy="9" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
    logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 8l-4 4 4 4M6 12h9"/>',
    shield: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
  };
  const icon = (name, cls) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (cls ? ' class="' + cls + '"' : '') + '>' + (ICONS[name] || '') + '</svg>';

  /* ── 默认主题（theme.json 加载失败时兜底） ─────────────────────────── */
  const DEFAULT_THEME = {
    title: '云栖 MC · 新春纪念册',
    subtitle: '这一年，你在云栖留下的足迹、战绩与修为，都收在这一卷里。',
    kicker: '云栖 MC · 年度纪念',
    server: '云栖 MC · 仙侠 MMO',
    span_label: '统计区间',
    colors: {},
    modules: { cover: true, origin: true, hours: true, footprint: true, deaths: true, skills: true, poster: true, rank: true },
    modules_order: ['cover', 'origin', 'hours', 'footprint', 'deaths', 'skills', 'poster'],
    skill_tiers: { master_percentile: 0.10, master_min_total: 80, hide_below_total: 20 },
    copy: {},
    poster: { width: 1080, height: 1920, watermark: '云栖 MC · 仙侠 MMO', filename: 'yunqi-annual-{name}.png' }
  };

  const state = { theme: DEFAULT_THEME, global: null, me: null, player: null };
  const copy = () => (state.theme && state.theme.copy) || {};
  const t = (key, fb) => (copy()[key] == null ? fb : copy()[key]);

  /* ── 接口 ─────────────────────────────────────────────────────────── */
  async function api(path, opts) {
    try {
      const res = await fetch(path, Object.assign({ headers: { 'Accept': 'application/json' }, credentials: 'same-origin' }, opts || {}));
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      return { status: res.status, ok: res.ok, data: data };
    } catch (e) {
      return { status: 0, ok: false, data: null };
    }
  }

  /* ── 皮肤绘制 ─────────────────────────────────────────────────────── */
  const skinCache = {};
  function loadSkin(uuid) {
    if (!uuid) return Promise.resolve(null);
    if (skinCache[uuid]) return skinCache[uuid];
    const p = new Promise(resolve => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = '/annual/data/skins/' + encodeURIComponent(uuid) + '.png';
    });
    skinCache[uuid] = p;
    return p;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  /* 用标准 64×64 / 64×32 皮肤模板拼出正面全身像（16×32 像素格） */
  function drawFigure(ctx, img, W, H) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const is64 = ih >= 64;
    const parts = [
      { sx: 8, sy: 8, sw: 8, sh: 8, dx: 4, dy: 0 },
      { sx: 20, sy: 20, sw: 8, sh: 12, dx: 4, dy: 8 },
      { sx: 44, sy: 20, sw: 4, sh: 12, dx: 12, dy: 8 },
      { sx: is64 ? 36 : 44, sy: is64 ? 52 : 20, sw: 4, sh: 12, dx: 0, dy: 8 },
      { sx: 4, sy: 20, sw: 4, sh: 12, dx: 8, dy: 20 },
      { sx: is64 ? 20 : 4, sy: is64 ? 52 : 20, sw: 4, sh: 12, dx: 4, dy: 20 }
    ];
    const overlays = is64 ? [
      { sx: 40, sy: 8, sw: 8, sh: 8, dx: 4, dy: 0 },
      { sx: 20, sy: 36, sw: 8, sh: 12, dx: 4, dy: 8 },
      { sx: 44, sy: 36, sw: 4, sh: 12, dx: 12, dy: 8 },
      { sx: 52, sy: 52, sw: 4, sh: 12, dx: 0, dy: 8 },
      { sx: 4, sy: 36, sw: 4, sh: 12, dx: 8, dy: 20 },
      { sx: 4, sy: 52, sw: 4, sh: 12, dx: 4, dy: 20 }
    ] : [{ sx: 40, sy: 8, sw: 8, sh: 8, dx: 4, dy: 0 }];
    const S = W / 16;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    parts.concat(overlays).forEach(pt => {
      ctx.drawImage(img, pt.sx, pt.sy, pt.sw, pt.sh, Math.round(pt.dx * S), Math.round(pt.dy * S), Math.ceil(pt.sw * S), Math.ceil(pt.sh * S));
    });
  }

  function drawBadge(ctx, W, H, name) {
    const side = Math.min(W, H) * 0.74;
    const x = (W - side) / 2, y = (H - side) / 2;
    ctx.clearRect(0, 0, W, H);
    roundRect(ctx, x, y, side, side, side * 0.18);
    ctx.fillStyle = cssVar('--yq-primary-soft', 'rgba(39,76,62,.12)');
    ctx.fill();
    ctx.lineWidth = Math.max(2, side * 0.012);
    ctx.strokeStyle = cssVar('--yq-accent', '#A98A52');
    ctx.stroke();
    ctx.fillStyle = cssVar('--yq-primary', '#274c3e');
    ctx.font = '400 ' + Math.round(side * 0.52) + 'px ' + displayFont();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initialOf(name), W / 2, H / 2 + side * 0.03);
  }

  function initialOf(name) {
    const s = String(name || '').trim();
    if (!s) return '云';
    const ch = s[0];
    return /[A-Za-z0-9]/.test(ch) ? ch.toUpperCase() : ch;
  }

  function peakTag(hour) {
    const h = Number(hour) || 0;
    const tags = copy().peak_tags || [];
    const hit = tags.find(x => h >= Number(x.min) && h < Number(x.max));
    return hit ? hit.label : '';
  }
  function peakLabel(hour) {
    const tag = peakTag(hour);
    return tag ? tag + ' · ' + pad2(Number(hour) || 0) + ':00 前后' : (pad2(Number(hour) || 0) + ':00 前后');
  }

  async function paintCover(container, player) {
    const canvas = $('canvas[data-skin-canvas]', container);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const img = player.skin ? await loadSkin(player.uuid) : null;
    if (img) drawFigure(ctx, img, W, H);
    else drawBadge(ctx, W, H, player.name);
  }

  /* ── 通用片段 ─────────────────────────────────────────────────────── */
  function spanText() {
    const g = state.global;
    if (g && g.span && g.span.first && g.span.last) return fmtDate(g.span.first) + ' — ' + fmtDate(g.span.last);
    return state.theme.span || '';
  }
  function spanBadge() {
    const s = spanText();
    if (!s) return '';
    return '<span class="badge badge-accent">' + icon('clock') + ' ' + esc(t('span_label', '统计区间')) + ' ' + esc(s) + '</span>';
  }
  function loadingHtml() { return '<div class="an-loading">正在展开这一卷</div>'; }
  function toast(msg) {
    let el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function reveal(root) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      $$('.an-reveal', root).forEach(el => el.classList.add('in'));
      $$('.an-bar > i', root).forEach(i => { i.style.transform = 'scaleX(' + (i.dataset.frac || 0) + ')'; });
    }));
  }

  /* ── 首页 ─────────────────────────────────────────────────────────── */
  function renderHome() {
    const v = view(), g = state.global;
    if (!g) { v.innerHTML = loadingHtml(); return; }
    const stats = [
      { label: t('stat_players', '玩家人数'), value: fmtInt(g.players), sub: '人在云栖留下足迹' },
      { label: t('stat_hours', '总在线时长'), value: fmt1(g.total_play_hours) + ' ' + t('unit_hour', '小时'), sub: '全服累计' },
      { label: t('stat_deaths', '总死亡'), value: fmtInt(g.total_deaths), sub: '次倒下' },
      { label: t('stat_mined', '总挖掘'), value: fmtInt(g.total_mined), sub: t('unit_block', '块') + '方块' },
      { label: t('stat_distance', '总里程'), value: fmt1(g.total_distance_km) + ' ' + t('unit_km', '公里'), sub: '在全服版图上' },
      { label: t('stat_skins', '留有皮肤'), value: fmtInt(g.with_skin), sub: '人' }
    ];
    const titles = Object.entries(g.titles || {}).sort((a, b) => b[1] - a[1]);
    v.innerHTML = `
      <section class="an-hero glass-surface an-reveal">
        <div class="an-kicker">${esc(t('kicker', '云栖 MC · 年度纪念'))}</div>
        <h1 class="an-title">${esc(t('title', '云栖 MC · 新春纪念册'))}</h1>
        <p class="an-subtitle">${esc(t('subtitle', ''))}</p>
        <div class="an-span">${spanBadge()}</div>
        <p class="an-hint">${esc(t('hero_hint', ''))}</p>
        <div class="an-entries">
          <a class="an-entry card-lite" href="#/me">
            <span class="an-entry-icon">${icon('book')}</span>
            <span><span class="an-entry-name">${esc(t('entry_me', '我的纪念册'))}</span><span class="an-entry-desc">${esc(t('entry_me_desc', ''))}</span></span>
          </a>
          <a class="an-entry card-lite" href="#/rank">
            <span class="an-entry-icon">${icon('rank')}</span>
            <span><span class="an-entry-name">${esc(t('entry_rank', '全服排行榜'))}</span><span class="an-entry-desc">${esc(t('entry_rank_desc', ''))}</span></span>
          </a>
        </div>
      </section>

      <section class="an-section an-reveal">
        <div class="an-section-head"><h2 class="an-section-title">${esc(t('overview_title', '全服总览'))}</h2></div>
        <div class="an-stats">
          ${stats.map(s => '<div class="an-stat card-lite"><div class="an-stat-label">' + esc(s.label) + '</div><div class="an-stat-value">' + esc(s.value) + '</div><div class="an-stat-sub">' + esc(s.sub) + '</div></div>').join('')}
        </div>
      </section>

      <section class="an-section an-reveal">
        <div class="an-section-head"><h2 class="an-section-title">${esc(t('titles_title', '称号分布'))}</h2></div>
        <div class="an-titles">
          ${titles.map(([name, n]) => '<span class="an-title-chip"><b>' + esc(name) + '</b><span>' + fmtInt(n) + '</span></span>').join('')}
        </div>
        <p class="an-foot-note">数据来自游戏日志与统计接口，仅此一卷，不做排名比较。</p>
      </section>`;
    reveal(v);
  }

  /* ── 顶栏 ─────────────────────────────────────────────────────────── */
  function renderTopbar() {
    const el = $('[data-an-topbar]');
    if (!el) return;
    if (!state.me) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<div class="an-topbar-inner">' +
      '<span class="an-user"><span class="an-user-seal">' + esc(initialOf(state.me.username)) + '</span><span class="an-user-name">' + esc(state.me.username) + '</span></span>' +
      '<button class="btn btn-outline an-btn-sm" type="button" data-act="logout">' + icon('logout') + ' ' + esc(t('logout', '退出登录')) + '</button>' +
      '</div>';
  }

  /* ── 未登录引导 ───────────────────────────────────────────────────── */
  function guestCard() {
    return `
      <section class="an-guest card an-reveal">
        <div class="an-guest-icon">${icon('lock')}</div>
        <h1 class="an-guest-title">${esc(t('guest_title', '这是玩家的专属纪念册'))}</h1>
        <p class="an-guest-desc">${esc(t('guest_desc', ''))}</p>
        <form class="an-form" data-form="login">
          <label class="field"><span>${esc(t('login_username', '游戏 ID / 用户名'))}</span><input class="input" name="username" autocomplete="username" required></label>
          <label class="field"><span>${esc(t('login_password', '密码'))}</span><input class="input" name="password" type="password" autocomplete="current-password" required></label>
          <div class="an-form-error" data-role="error" role="alert"></div>
          <button class="btn btn-primary an-form-submit" type="submit">${esc(t('login_submit', '登录并查看'))}</button>
          <p class="an-form-hint">${esc(t('login_hint', ''))}</p>
        </form>
      </section>`;
  }

  function deniedCard(reason) {
    const login = reason === 'login';
    return `
      <section class="empty-state an-denied an-reveal">
        <div class="es-icon">${icon(login ? 'lock' : 'shield')}</div>
        <div class="es-title">${esc(t('denied_title', '你只能查看自己的档案'))}</div>
        <p class="es-desc">${esc(t('denied_desc', ''))}</p>
        <div class="es-actions">
          <a class="btn btn-primary" href="#/">${esc(t('denied_action', '回到首页'))}</a>
          ${login ? '<a class="btn btn-outline" href="#/me">' + esc(t('entry_me', '我的纪念册')) + '</a>' : ''}
        </div>
      </section>`;
  }

  function noProfileCard() {
    return `
      <section class="empty-state an-denied an-reveal">
        <div class="es-icon">${icon('user')}</div>
        <div class="es-title">${esc(t('no_profile_title', '未找到你在云栖的档案'))}</div>
        <p class="es-desc">${esc(t('no_profile_desc', ''))}</p>
        <div class="es-actions"><a class="btn btn-primary" href="#/">${esc(t('no_profile_action', '回到首页'))}</a></div>
      </section>`;
  }

  /* ── 卡片流 ───────────────────────────────────────────────────────── */
  function mod(origin, p) {
    const fn = mod[origin];
    return fn ? fn(p) : '';
  }

  mod.cover = p => `
    <section class="an-card card an-cover an-reveal">
      <div class="an-cover-art"><canvas data-skin-canvas width="320" height="640" role="img" aria-label="${esc(p.name)} 的皮肤形象"></canvas></div>
      <div class="an-cover-body">
        <div class="an-cover-name">${esc(p.name)}</div>
        <div class="an-cover-title">${esc(p.title_name || '云栖旅人')}</div>
        <div class="an-cover-desc">${esc(p.title_desc || '')}</div>
        <div class="an-cover-span">${spanBadge()}</div>
      </div>
    </section>`;

  mod.origin = p => {
    const tag = peakTag(p.peak_hour);
    return `
    <section class="an-card card an-reveal">
      <div class="an-card-header">${icon('user')} ${esc(t('mod_origin', '初遇与陪伴'))}<span class="an-card-tag badge badge-outline">${esc(tag)}</span></div>
      <dl class="an-grid">
        <div class="an-kv"><dt>${esc(t('first_join', '首次加入'))}</dt><dd>${esc(fmtDateLong(p.registered))}</dd></div>
        <div class="an-kv"><dt>${esc(t('days', '入会天数'))}</dt><dd>${fmt1(p.days)} <small>天</small></dd></div>
        <div class="an-kv"><dt>${esc(t('sessions', '登录次数'))}</dt><dd>${fmtInt(p.sessions)} <small>次</small></dd></div>
        <div class="an-kv"><dt>${esc(t('peak', '活跃时段'))}</dt><dd>${esc(peakLabel(p.peak_hour))}</dd></div>
      </dl>
    </section>`;
  };

  mod.hours = p => {
    const h = Number(p.play_hours) || 0;
    const nighters = h >= 8 ? Math.round(h / 8) : 0;
    const low = h < 1;
    return `
    <section class="an-card card an-reveal">
      <div class="an-card-header">${icon('clock')} ${esc(t('mod_hours', '在线时长'))}</div>
      ${low
        ? '<p class="an-lead">来得早不如来得巧，你在云栖的时间才刚刚开始。</p>'
        : '<div class="an-big">' + fmt1(h) + ' <small>' + esc(t('unit_hour', '小时')) + '</small></div>' +
          (nighters ? '<p class="an-lead">约等于 <b>' + fmtInt(nighters) + '</b> ' + esc(t('all_nighters', '个通宵')) + '。</p>' : '')}
    </section>`;
  };

  mod.footprint = p => {
    const km = Number(p.dist_km) || 0;
    const marathons = km >= 42.195 ? Math.round(km / 42.195) : 0;
    return `
    <section class="an-card card an-reveal">
      <div class="an-card-header">${icon('route')} ${esc(t('mod_footprint', '足迹'))}</div>
      <dl class="an-grid">
        <div class="an-kv"><dt>${esc(t('moved', '移动里程'))}</dt><dd>${fmt1(km)} <small>${esc(t('unit_km', '公里'))}</small>${marathons ? ' <small>≈ ' + fmtInt(marathons) + ' ' + esc(t('marathons', '个马拉松')) + '</small>' : ''}</dd></div>
        <div class="an-kv"><dt>${esc(t('mined', '挖掘方块'))}</dt><dd>${fmtInt(p.mined_total)}</dd></div>
        <div class="an-kv"><dt>${esc(t('crafted', '合成物品'))}</dt><dd>${fmtInt(p.crafted_total)}</dd></div>
        <div class="an-kv"><dt>${esc(t('jump', '跳跃次数'))}</dt><dd>${fmtInt(p.jump)}</dd></div>
        <div class="an-kv"><dt>${esc(t('sleep', '睡觉次数'))}</dt><dd>${fmtInt(p.sleep)}</dd></div>
      </dl>
    </section>`;
  };

  mod.deaths = p => {
    const total = Number(p.deaths) || 0;
    if (total === 0) {
      return `
    <section class="an-card card an-reveal">
      <div class="an-card-header">${icon('skull')} ${esc(t('mod_deaths', '黑历史'))}</div>
      <div class="an-big">${esc(t('no_death_title', '一尘不染的生存大师'))}</div>
      <p class="an-lead">${esc(t('no_death_desc', ''))}</p>
    </section>`;
    }
    const entries = Object.entries(p.death_causes || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const max = entries.length ? entries[0][1] : 1;
    const bars = entries.slice(0, 6).map(([k, n]) => {
      const name = (copy().causes && copy().causes[k]) || k;
      return '<div class="an-cause"><span class="an-cause-name">' + esc(name) + '</span>' +
        '<span class="an-bar"><i data-frac="' + (max ? (n / max).toFixed(4) : 0) + '" style="transform:scaleX(0)"></i></span>' +
        '<span class="an-cause-num">' + fmtInt(n) + '</span></div>';
    }).join('');
    const detail = (p.death_detail || [])[0];
    const topKey = entries.length ? entries[0][0] : (p.top_cause || '');
    const topCount = entries.length ? entries[0][1] : 0;
    const quipKey = entries.map(e => e[0]).find(k => copy().quips && copy().quips[k]);
    const quip = quipKey ? (copy().quips[quipKey] + '，累计 ' + fmtInt(topCount) + ' 次') : '';
    return `
    <section class="an-card card an-reveal">
      <div class="an-card-header">${icon('skull')} ${esc(t('mod_deaths', '黑历史'))}</div>
      <div class="an-big">${fmtInt(total)} <small>${esc(t('deaths_total', '死亡总数'))}</small></div>
      <div class="an-causes">${bars}</div>
      <dl class="an-grid" style="margin-block-start:var(--yq-space-5)">
        <div class="an-kv"><dt>${esc(t('top_culprit', '头号凶手'))}</dt><dd>${detail ? esc(detail.source) + ' <small>' + fmtInt(detail.count) + ' 次</small>' : '—'}</dd></div>
        <div class="an-kv"><dt>${esc(t('top_cause', '头号死法'))}</dt><dd>${topKey ? esc((copy().causes && copy().causes[topKey]) || topKey) + ' <small>' + fmtInt(topCount) + ' 次</small>' : '—'}</dd></div>
      </dl>
      ${quip ? '<p class="an-quip">最离谱的一段经历：<b>' + esc(quip) + '</b>。</p>' : ''}
    </section>`;
  };

  mod.skills = p => {
    const cfg = state.theme.skill_tiers || {};
    const all = Object.entries(p.skills || {}).filter(([, lv]) => Number(lv) > 0).sort((a, b) => b[1] - a[1]);
    const total = Number(p.skill_total_level) || 0;
    const rank = Number(p.skill_rank) || 0;
    if (!all.length || total < (cfg.hide_below_total == null ? 20 : cfg.hide_below_total)) return '';
    const isMaster = rank <= (cfg.master_percentile == null ? 0.10 : cfg.master_percentile) && total >= (cfg.master_min_total == null ? 80 : cfg.master_min_total);
    const rows = (isMaster ? all : all.slice(0, 3)).map(([name, lv]) =>
      '<div class="an-skill-row"><span class="an-skill-name">' + esc(name) + '</span>' +
      (isMaster
        ? '<span class="an-skill-lv">Lv.' + fmtInt(lv) + '</span>'
        : '<span class="an-skill-mask" data-lv="' + fmtInt(lv) + '">尚未揭开</span>') +
      '</div>').join('');
    return `
    <section class="an-card card an-reveal" data-skill-box>
      <div class="an-card-header">${icon('skill')} ${esc(t('mod_skills', '修为'))}<span class="an-card-tag badge ${isMaster ? 'badge-accent' : 'badge-outline'}">${isMaster ? esc(t('skill_master_badge', '技能宗师')) : esc(t('skill_hide', '隐藏天赋'))}</span></div>
      <div class="an-skill-top">
        <div class="an-big">${fmtInt(total)} <small>${esc(t('skill_total', '技能总等级'))}</small></div>
        <div class="an-skill-mask">${esc(t('skill_percentile', '全服百分位'))} 前 ${(rank * 100).toFixed(1)}%</div>
      </div>
      <div class="an-skill-list">${rows}</div>
      ${isMaster ? '' : '<div class="an-skill-actions"><button class="btn btn-outline an-btn-sm" type="button" data-act="skill-reveal">' + esc(t('skill_reveal', '揭开修为')) + '</button></div>'}
    </section>`;
  };

  mod.poster = p => {
    const cfg = state.theme.poster || {};
    const fname = (cfg.filename || 'yunqi-annual-{name}.png').replace('{name}', p.name);
    return `
    <section class="an-card card an-reveal">
      <div class="an-card-header">${icon('poster')} ${esc(t('mod_poster', '纪念海报'))}</div>
      <p class="an-lead">${esc(t('poster_hint', ''))}</p>
      <div class="an-poster-stage" data-poster-stage>
        <canvas class="an-poster-canvas" data-poster-canvas width="${Number(cfg.width) || 1080}" height="${Number(cfg.height) || 1920}"></canvas>
      </div>
      <div class="an-poster-actions">
        <button class="btn btn-primary" type="button" data-act="poster" data-fname="${esc(fname)}">${icon('poster')} ${esc(t('poster_button', '生成并保存海报'))}</button>
      </div>
      <p class="an-poster-hint">${esc(t('watermark', '云栖 MC · 仙侠 MMO'))}</p>
    </section>`;
  };

  function streamHtml(p) {
    const order = state.theme.modules_order || ['cover', 'origin', 'hours', 'footprint', 'deaths', 'skills', 'poster'];
    const mods = state.theme.modules || {};
    return order.filter(k => mods[k] !== false).map(k => mod(k, p)).join('');
  }

  async function afterStream(root, p) {
    await paintCover(root, p);
    reveal(root);
  }

  function renderMe() {
    const v = view();
    if (!state.me) { v.innerHTML = guestCard(); reveal(v); return; }
    if (!state.player) { v.innerHTML = noProfileCard(); reveal(v); return; }
    v.innerHTML = streamHtml(state.player);
    afterStream(v, state.player);
  }

  function renderProfile(uuid) {
    const v = view();
    if (!state.me || !state.player) { v.innerHTML = deniedCard('login'); reveal(v); return; }
    if (state.player.uuid !== uuid) { v.innerHTML = deniedCard('mismatch'); reveal(v); return; }
    v.innerHTML = streamHtml(state.player);
    afterStream(v, state.player);
  }

  /* ── 排行榜 ───────────────────────────────────────────────────────── */
  function rankValue(board, value) {
    const u = t('rank_value', {})[board] || '';
    switch (board) {
      case 'hours': return fmt1(value);
      case 'distance': return fmt1(value);
      case 'skill': return fmtInt(value);
      default: return fmtInt(value);
    }
  }
  function rankTableHtml(board, rows) {
    const u = t('rank_value', {})[board] || '';
    return '<table class="an-rank-table"><thead><tr><th>名次</th><th>玩家</th><th style="text-align:end">数值</th></tr></thead><tbody>' +
      (rows || []).map((r, i) =>
        '<tr><td class="an-rank-no">' + pad2(i + 1) + '</td><td>' + esc(r.name) + '</td>' +
        '<td class="an-rank-val" style="text-align:end">' + esc(rankValue(board, r.value)) + ' <span class="an-rank-unit">' + esc(u) + '</span></td></tr>'
      ).join('') + '</tbody></table>';
  }
  function renderRank() {
    const v = view(), g = state.global;
    if (!g) { v.innerHTML = loadingHtml(); return; }
    const boards = g.boards || {};
    const keys = Object.keys(t('rank_tabs', {})).
      filter(k => Array.isArray(boards[k]) && boards[k].length);
    if (!keys.length) { v.innerHTML = '<div class="an-empty">暂无排行数据</div>'; return; }
    const tabs = keys.map((k, i) => '<button class="an-tab" type="button" role="tab" data-board="' + esc(k) + '" aria-selected="' + (i === 0) + '"><span class="n">' + pad2(i + 1) + '</span>' + esc(t('rank_tabs', {})[k]) + '</button>').join('');
    v.innerHTML = `
      <section class="an-reveal">
        <div class="an-section-head">
          <h1 class="an-section-title">${esc(t('rank_title', '全服排行榜'))}</h1>
          <p class="an-section-desc">${esc(t('rank_subtitle', ''))}</p>
        </div>
        <div class="an-rank-tabs" role="tablist" data-an-rank-tabs>${tabs}</div>
        <div data-an-rank-body>${rankTableHtml(keys[0], boards[keys[0]])}</div>
      </section>`;
    reveal(v);
  }

  /* ── 海报 ─────────────────────────────────────────────────────────── */
  function posterColors() {
    return {
      bg: cssVar('--yq-bg', '#f5f5ef'),
      surface: cssVar('--yq-surface', '#fafbf5'),
      text: cssVar('--yq-text', '#172923'),
      secondary: cssVar('--yq-text-secondary', '#465e54'),
      muted: cssVar('--yq-text-muted', '#50665b'),
      primary: cssVar('--yq-primary', '#274c3e'),
      accent: cssVar('--yq-accent', '#A98A52')
    };
  }

  async function buildPoster(canvas, p) {
    const cfg = state.theme.poster || {};
    const W = Number(cfg.width) || 1080, H = Number(cfg.height) || 1920;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const c = posterColors();
    const M = Math.round(W * 0.085);
    ctx.fillStyle = c.bg; ctx.fillRect(0, 0, W, H);

    /* 顶部 */
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = c.accent;
    ctx.font = '500 ' + Math.round(W * 0.026) + 'px ui-monospace, Menlo, monospace';
    ctx.fillText((state.theme.kicker || '云栖 MC · 年度纪念').toUpperCase(), M, M + Math.round(W * 0.026));

    ctx.fillStyle = c.text;
    ctx.font = '400 ' + Math.round(W * 0.082) + 'px ' + displayFont();
    ctx.fillText('云栖 MC', M, M + Math.round(W * 0.19));
    ctx.font = '400 ' + Math.round(W * 0.09) + 'px ' + displayFont();
    ctx.fillText('新春纪念册', M, M + Math.round(W * 0.31));

    ctx.fillStyle = c.secondary;
    ctx.font = '400 ' + Math.round(W * 0.032) + 'px ' + cssVar('--yq-font-body', 'sans-serif');
    ctx.fillText(state.theme.subtitle || '', M, M + Math.round(W * 0.38));

    /* 皮肤形象面板（离屏画布合成，保证像素风不被缩放） */
    const panelY = M + Math.round(H * 0.24);
    const panelH = Math.round(H * 0.42);
    roundRect(ctx, M, panelY, W - M * 2, panelH, Math.round(W * 0.03));
    ctx.fillStyle = c.surface; ctx.fill();
    ctx.lineWidth = Math.max(2, W * 0.002);
    ctx.strokeStyle = cssVar('--yq-border', 'rgba(0,0,0,.1)');
    ctx.stroke();
    const img = p.skin ? await loadSkin(p.uuid) : null;
    const off = document.createElement('canvas');
    const figH = Math.round(panelH * 0.86), figW = Math.round(figH / 2);
    off.width = figW; off.height = figH;
    const octx = off.getContext('2d');
    if (img) drawFigure(octx, img, figW, figH);
    else drawBadge(octx, figW, figH, p.name);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, Math.round((W - figW) / 2), Math.round(panelY + (panelH - figH) / 2), figW, figH);

    /* 数据 */
    const statsY = panelY + panelH + Math.round(H * 0.06);
    const colW = (W - M * 2) / 3;
    const statDefs = [
      { label: t('play_hours', '累计在线'), value: fmt1(p.play_hours) + ' ' + t('unit_hour', '小时') },
      { label: t('deaths_total', '死亡总数'), value: fmtInt(p.deaths) + ' 次' },
      { label: t('moved', '移动里程'), value: fmt1(p.dist_km) + ' ' + t('unit_km', '公里') }
    ];
    statDefs.forEach((s, i) => {
      const cx = M + colW * i + colW / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = c.text;
      ctx.font = '600 ' + Math.round(W * 0.052) + 'px ' + cssVar('--yq-font-body', 'sans-serif');
      ctx.fillText(s.value, cx, statsY + Math.round(W * 0.05));
      ctx.fillStyle = c.muted;
      ctx.font = '400 ' + Math.round(W * 0.026) + 'px ' + cssVar('--yq-font-body', 'sans-serif');
      ctx.fillText(s.label, cx, statsY + Math.round(W * 0.05) + Math.round(W * 0.038));
    });

    /* 底部 */
    ctx.textAlign = 'left';
    ctx.fillStyle = c.primary;
    ctx.font = '400 ' + Math.round(W * 0.045) + 'px ' + displayFont();
    ctx.fillText(p.name, M, H - M - Math.round(W * 0.06));
    ctx.fillStyle = c.secondary;
    ctx.font = '400 ' + Math.round(W * 0.026) + 'px ' + cssVar('--yq-font-body', 'sans-serif');
    ctx.fillText((p.title_name || '') + (p.title_desc ? ' · ' + p.title_desc : ''), M, H - M - Math.round(W * 0.02));

    ctx.textAlign = 'right';
    ctx.fillStyle = c.muted;
    ctx.font = '500 ' + Math.round(W * 0.022) + 'px ui-monospace, Menlo, monospace';
    ctx.fillText((state.theme.poster && state.theme.poster.watermark) || '云栖 MC', W - M, H - M - Math.round(W * 0.02));
    ctx.textAlign = 'left';
    ctx.fillText(spanText(), M, H - M);
  }

  function downloadCanvas(canvas, fname) {
    canvas.toBlob(blob => {
      if (!blob) { toast(t('poster_fail', '海报生成失败')); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fname;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(t('poster_done', '海报已生成，正在保存'));
    }, 'image/png');
  }

  /* ── 路由 ─────────────────────────────────────────────────────────── */
  function route() {
    const hash = location.hash || '#/';
    const v = view();
    if (hash.indexOf('#/p/') === 0) {
      renderProfile(decodeURIComponent(hash.slice(4)));
    } else if (hash === '#/me') {
      renderMe();
    } else if (hash === '#/rank') {
      renderRank();
    } else {
      renderHome();
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /* ── 启动 ─────────────────────────────────────────────────────────── */
  async function loadTheme() {
    const res = await api('theme.json?v=20261219a');
    if (res.data && res.data.id) return Object.assign({}, DEFAULT_THEME, res.data, {
      copy: Object.assign({}, DEFAULT_THEME.copy, res.data.copy || {}),
      modules: Object.assign({}, DEFAULT_THEME.modules, res.data.modules || {}),
      poster: Object.assign({}, DEFAULT_THEME.poster, res.data.poster || {})
    });
    return DEFAULT_THEME;
  }

  async function loadMine() {
    const res = await api('/api/annual/mine');
    state.player = (res.data && res.data.ok && res.data.player) ? res.data.player : null;
  }

  async function boot() {
    if (boot._done) return;
    boot._done = true;
    state.theme = await loadTheme();
    const [meRes, globalRes] = await Promise.all([api('/api/auth/me'), api('/api/annual/global')]);
    if (meRes.data && meRes.data.ok && meRes.data.username) state.me = { username: meRes.data.username };
    if (globalRes.data && globalRes.data.ok && globalRes.data.global) state.global = globalRes.data.global;
    if (state.me) await loadMine();
    renderTopbar();
    route();
  }

  /* ── 事件 ─────────────────────────────────────────────────────────── */
  document.addEventListener('submit', async e => {
    const form = e.target.closest('[data-form="login"]');
    if (!form) return;
    e.preventDefault();
    const errEl = form.querySelector('[data-role="error"]');
    const btn = form.querySelector('button[type="submit"]');
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    errEl.textContent = '';
    btn.disabled = true;
    const res = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username, password: password })
    });
    btn.disabled = false;
    if (res.data && res.data.ok) {
      state.me = { username: res.data.username || username };
      await loadMine();
      renderTopbar();
      location.hash = '#/me';
      route();
    } else {
      errEl.textContent = (res.data && res.data.error) || t('login_failed', '登录失败，请稍后再试');
    }
  });

  document.addEventListener('click', async e => {
    const tab = e.target.closest('.an-tab');
    if (tab) {
      const body = $('[data-an-rank-body]');
      const g = state.global;
      if (body && g && g.boards) {
        $$('.an-tab').forEach(b => b.setAttribute('aria-selected', b === tab ? 'true' : 'false'));
        body.innerHTML = rankTableHtml(tab.dataset.board, g.boards[tab.dataset.board] || []);
      }
      return;
    }
    const revealBtn = e.target.closest('[data-act="skill-reveal"]');
    if (revealBtn) {
      const box = revealBtn.closest('[data-skill-box]');
      if (box) $$('.an-skill-mask', box).forEach(m => { m.textContent = 'Lv.' + m.dataset.lv; m.classList.remove('an-skill-mask'); m.classList.add('an-skill-lv'); });
      revealBtn.remove();
      return;
    }
    const posterBtn = e.target.closest('[data-act="poster"]');
    if (posterBtn && state.player) {
      const card = posterBtn.closest('.an-card');
      const canvas = $('[data-poster-canvas]', card);
      const stage = $('[data-poster-stage]', card);
      posterBtn.disabled = true;
      posterBtn.textContent = t('poster_busy', '正在生成海报');
      try {
        await buildPoster(canvas, state.player);
        stage.classList.add('is-on');
        downloadCanvas(canvas, posterBtn.dataset.fname || 'yunqi-annual.png');
      } catch (err) {
        toast(t('poster_fail', '海报生成失败'));
      }
      posterBtn.disabled = false;
      posterBtn.textContent = t('poster_button', '生成并保存海报');
      return;
    }
    const logoutBtn = e.target.closest('[data-act="logout"]');
    if (logoutBtn) {
      await api('/api/auth/logout', { method: 'POST' });
      state.me = null; state.player = null;
      renderTopbar();
      if (location.hash === '#/me' || location.hash.indexOf('#/p/') === 0) location.hash = '#/';
      else route();
      return;
    }
  });

  window.addEventListener('hashchange', route);
  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') boot();
})();
