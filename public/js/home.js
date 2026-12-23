/* 云栖小站 · 首页脚本（动效准备 + 地址复制 + 状态/公告/动态/作品/排行数据加载）
   序幕视差、宣言逐字点亮、风景视差由 CSS animation-timeline 驱动，不占主线程；
   /api/status 共用 site-shell.js 的 window.yqStatus 单例轮询，页面加载只请求 1 次。 */
(() => {
  'use strict';
  const qs = (s, c = document) => c.querySelector(s);
  const qsa = (s, c = document) => Array.from(c.querySelectorAll(s));
  const byId = id => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ST = 3e4;
  const DEFAULT_ADDR = 'mc.yunqimc.cn';
  const KNOWN_ADDRS = ['mc.yunqimc.cn', 'mc.yqmc.top'];

  const esc = s =>
    String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ── 宣言：按字切分，供 CSS 逐字点亮（中文按字、强调词保留朱砂） ── */
  const man = qs('#hmManifesto');
  if (man) {
    const nodes = Array.from(man.childNodes);
    man.setAttribute('aria-label', man.textContent);
    const frag = document.createDocumentFragment();
    nodes.forEach(n => {
      const em = n.nodeType === 1;
      Array.from(n.textContent).forEach(c => {
        const s = document.createElement('span');
        s.className = 'mw' + (em ? ' em' : '');
        s.textContent = c;
        s.setAttribute('aria-hidden', 'true');
        frag.appendChild(s);
      });
    });
    man.textContent = '';
    man.appendChild(frag);
  }

  /* ── 竖排「云开见栖」：进入视口时依次显影 ── */
  const poem = qs('#hmPoem');
  if (poem) {
    qsa('span', poem).forEach((s, i) => { s.style.transitionDelay = (i * .22) + 's'; });
    if (reduced || !window.IntersectionObserver) poem.classList.add('in');
    else new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { poem.classList.add('in'); o.disconnect(); } }), { threshold: .4 }).observe(poem);
  }

  /* ── 风景：揭幕（视差由 CSS view-timeline 驱动） ── */
  const view = qs('.hm-view');
  if (view) {
    if (reduced || !window.IntersectionObserver) view.classList.add('in');
    else new IntersectionObserver((es, o) => es.forEach(e => { if (e.isIntersecting) { view.classList.add('in'); o.disconnect(); } }), { threshold: .25 }).observe(view);
  }

  /* ── 行列表悬停：背景画布轻染天光色调（仅桌面可交互画布响应，按需重画） ── */
  let lastRow = null;
  document.addEventListener('mouseover', e => {
    const QG = window.QG;
    if (!QG) return;
    const row = e.target.closest('.q-row');
    if (row === lastRow) return;
    lastRow = row;
    QG.hoverTint = row ? [.9, .45, .3] : null;
    if (QG.kick) QG.kick();
  });

  /* ── 公开地址：优先 /api/config（window.YQ_CONFIG），兜底常量 ── */
  function pubCfg() {
    const c = window.YQ_CONFIG || {};
    let addr = String(c.publicAddress || '').trim().replace(/:\d+$/, '');
    let copy = String(c.copyText || '').trim().replace(/:\d+$/, '');
    if (!addr) addr = DEFAULT_ADDR;
    if (!copy) copy = addr;
    return { addr, copy };
  }

  function renderAddress() {
    const cfg = pubCfg();
    const sel = byId('serverSelect');
    if (!sel) return;
    const list = [cfg.addr];
    KNOWN_ADDRS.forEach(a => { if (list.indexOf(a) < 0) list.push(a); });
    sel.innerHTML = list.map(a => '<option value="' + esc(a) + '">' + esc(a) + '</option>').join('');
    sel.value = cfg.addr;
    if (byId('joinAddr')) byId('joinAddr').textContent = sel.value;
    if (byId('footAddr')) byId('footAddr').textContent = sel.value;
  }
  renderAddress();

  const selEl = byId('serverSelect');
  if (selEl) {
    selEl.addEventListener('change', function () {
      if (byId('joinAddr')) byId('joinAddr').textContent = this.value;
      if (byId('footAddr')) byId('footAddr').textContent = this.value;
    });
  }

  /* ── 复制当前显示地址 ── */
  const copyBtn = byId('copyBtn');
  if (copyBtn && selEl) {
    copyBtn.addEventListener('click', () => {
      const txt = selEl.value;
      const done = ok => {
        const old = '复制地址';
        copyBtn.textContent = ok ? '已复制' : '复制失败';
        setTimeout(() => { copyBtn.textContent = old; }, 1600);
        if (window.toast) window.toast(ok ? ('已复制 ' + txt) : '复制失败，请手动复制');
      };
      const fallback = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = txt;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.top = '-9999px';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          ta.setSelectionRange(0, ta.value.length);
          const ok = document.execCommand && document.execCommand('copy');
          document.body.removeChild(ta);
          done(!!ok);
        } catch { done(false); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
        navigator.clipboard.writeText(txt).then(() => done(true), fallback);
      } else fallback();
    });
    if (byId('joinAddr')) byId('joinAddr').addEventListener('click', () => copyBtn.click());
  }

  /* ── 状态：单一状态机（pending / online / offline） ── */
  function cleanName(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[§&]\s*[0-9a-fk-orA-FK-OR]/g, '')
      .replace(/\\u00a7/gi, '')
      .replace(/[<>]/g, '')
      .trim();
  }
  function isValidPlayer(s) {
    if (!s || s.length > 32) return false;
    if (/players?\s*online/i.test(s)) return false;
    if (/^\d+\s*\/\s*\d+$/.test(s)) return false;
    if (/^[\s\d\/.\-:]+$/.test(s)) return false;
    return /^[A-Za-z0-9_\u00C0-\u024F\u4e00-\u9fff\u3400-\u4dbf.\-]{2,32}$/.test(s);
  }
  function playerChips(list) {
    const clean = [];
    (Array.isArray(list) ? list : []).forEach(p => {
      const n = cleanName(p && p.name);
      if (isValidPlayer(n) && clean.indexOf(n) < 0) clean.push(n);
    });
    if (!clean.length) return '<div class="empty-mini">暂无玩家在线</div>';
    return clean.slice(0, 12).map(n =>
      '<span class="pc-chip"><img src="https://api.mineatar.io/face/' + encodeURIComponent(n) + '" alt="" loading="lazy" onerror="this.remove()"><span>' + esc(n) + '</span></span>'
    ).join('');
  }
  function setNum(id, v) {
    const el = byId(id);
    if (!el) return;
    if (typeof v === 'number' && isFinite(v) && window.qgCount) { window.qgCount(el, v, 0, 1600); return; }
    el.textContent = v;
  }

  function applyStatus(state, d) {
    const pill = byId('statusPill'), ptext = byId('statusText');
    const hdot = byId('statusDot'), hlabel = byId('statusLabel'), pc = byId('playerCount'), vs = byId('versionStat');
    if (pill) pill.classList.remove('is-online', 'is-offline', 'is-pending');
    if (hdot) hdot.classList.remove('is-online', 'is-offline', 'is-pending');

    if (state === 'pending') {
      if (pill) pill.classList.add('is-pending');
      if (ptext) ptext.textContent = '连接中';
      if (hdot) hdot.classList.add('is-pending');
      if (hlabel) hlabel.textContent = '正在连接服务器…';
      if (pc && pc.textContent === '') pc.textContent = '—';
      return;
    }

    if (state === 'online') {
      if (pill) pill.classList.add('is-online');
      if (ptext) ptext.textContent = '在线';
      if (hdot) hdot.classList.add('is-online');
      if (hlabel) hlabel.textContent = '服务器运行中';
      if (pc) pc.textContent = d.players;
      if (vs) vs.textContent = d.version || '—';
      setNum('stPlayers', Number(d.players) || 0);
      setNum('stMax', d.maxPlayers == null ? '—' : Number(d.maxPlayers));
      if (byId('statusVersion')) byId('statusVersion').textContent = d.version || '—';
      const motd = String(d.motd || '').split('\n')[0].trim();
      if (byId('statusMotd')) byId('statusMotd').textContent = motd || '欢迎回到云栖小站';
      if (byId('playerListDisplay')) byId('playerListDisplay').innerHTML = playerChips(d.playerList);
      return;
    }

    if (pill) pill.classList.add('is-offline');
    if (ptext) ptext.textContent = '离线';
    if (hdot) hdot.classList.add('is-offline');
    if (hlabel) hlabel.textContent = '服务器暂时无法连接，请稍后再试';
    if (pc) pc.textContent = '—';
    if (vs) vs.textContent = '—';
    if (byId('stPlayers')) byId('stPlayers').textContent = '—';
    if (byId('stMax')) byId('stMax').textContent = '—';
    if (byId('statusVersion')) byId('statusVersion').textContent = '—';
    if (byId('statusMotd')) byId('statusMotd').textContent = '状态服务暂不可用，请稍后再试。';
    if (byId('playerListDisplay')) byId('playerListDisplay').innerHTML = '<div class="empty-mini">—</div>';
  }

  function renderStatus(d) {
    if (!d) { applyStatus('offline'); return; }
    applyStatus(d.online ? 'online' : 'offline', d);
  }

  applyStatus('pending');
  function loadStatus() {
    fetch('/api/status', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw 0; return r.json(); })
      .then(renderStatus)
      .catch(() => applyStatus('offline'));
  }
  if (window.yqStatus) {
    window.yqStatus.subscribe(d => renderStatus(d));
  } else {
    loadStatus();
    setInterval(() => { if (!document.hidden) loadStatus(); }, ST);
  }

  /* ── 公告：可展开行列表 ── */
  const PIN = '<svg class="ann-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4"/><path d="M6 5h11l-2.5 3.5L17 12H6"/></svg>';
  const annEl = byId('announceDisplay');
  if (annEl) {
    fetch('/api/announcements', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw 0; return r.json(); })
      .then(list => {
        if (!Array.isArray(list) || !list.length) { annEl.innerHTML = '<li class="empty-mini">暂无公告</li>'; return; }
        annEl.innerHTML = list.slice(0, 5).map((a, i) => {
          const no = String(i + 1).padStart(2, '0'), id = 'annDetail' + i, has = !!a.content;
          return '<li class="q-row ann-item' + (a.pinned ? ' pinned' : '') + '">' +
            '<button class="q-row-head" type="button"' + (has ? ' aria-expanded="false" aria-controls="' + id + '"' : ' disabled') + ' data-cursor="' + (has ? '展开' : '') + '">' +
              '<span class="q-row-no">( ' + no + ' )</span>' +
              '<span class="q-row-title ann-title">' + (a.pinned ? PIN : '') + esc(a.title) + '</span>' +
              '<span class="q-row-meta">' + (a.pinned ? '置顶公告' : '服务器公告') + '</span>' +
              '<span class="q-row-tag ann-meta">' + esc(a.date || '') + '</span>' +
              (has ? '<span class="q-plus" aria-hidden="true"></span>' : '<span></span>') +
            '</button>' +
            (has ? '<div class="q-row-detail" id="' + id + '"><div><div class="inner"><p class="ann-body">' + esc(a.content) + '</p></div></div></div>' : '') +
          '</li>';
        }).join('');
        if (window.qgReveal) window.qgReveal(annEl.children);
      })
      .catch(() => { annEl.innerHTML = '<li class="empty-mini">暂无公告</li>'; });

    annEl.addEventListener('click', function (e) {
      const head = e.target.closest('.q-row-head');
      if (!head || head.disabled) return;
      const row = head.parentElement, open = !row.classList.contains('open');
      Array.prototype.forEach.call(this.querySelectorAll('.q-row.open'), r => {
        r.classList.remove('open');
        r.firstChild.setAttribute('aria-expanded', 'false');
        r.firstChild.dataset.cursor = '展开';
      });
      if (open) { row.classList.add('open'); head.setAttribute('aria-expanded', 'true'); head.dataset.cursor = '收起'; }
    });
  }

  /* ── 社区动态 ── */
  function rel(t) {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    const d = new Date(t);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  const feedEl = byId('communityFeed');
  if (feedEl) {
    fetch('/api/community/posts?page=1&limit=20', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw 0; return r.json(); })
      .then(d => {
        const list = (d && Array.isArray(d.list)) ? d.list : [];
        if (!list.length) { feedEl.innerHTML = '<li class="empty-mini">暂无动态</li>'; return; }
        feedEl.innerHTML = list.slice(0, 4).map((p, i) =>
          '<li class="feed-item"><span class="feed-no">' + String(i + 1).padStart(2, '0') + '</span><div class="feed-head"><span class="feed-name">' + esc(p.nickname) + '</span>' +
          '<span class="feed-time">' + esc(rel(p.time)) + '</span>' +
          '<span class="feed-likes">♥ ' + esc(p.likes || 0) + '</span></div>' +
          '<a class="feed-text" href="/community?post=' + encodeURIComponent(p.id) + '">' + esc(p.content) + '</a></li>'
        ).join('');
      })
      .catch(() => { feedEl.innerHTML = '<li class="empty-mini">暂无动态</li>'; });
  }

  /* ── 玩家作品 ── */
  const worksEl = byId('worksDisplay');
  if (worksEl) {
    const allWorks = () =>
      fetch('/api/showcase/all?page=1&limit=3', { cache: 'no-store' })
        .then(r => { if (!r.ok) throw 0; return r.json(); })
        .then(d => (d && d.images) || []);
    fetch('/api/showcase/featured', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw 0; return r.json(); })
      .then(d => { const imgs = (d && d.images) || []; return imgs.length ? imgs : allWorks(); })
      .catch(allWorks)
      .then(imgs => {
        if (!imgs.length) { worksEl.innerHTML = '<div class="empty-mini">暂无精选作品</div>'; return; }
        worksEl.innerHTML = imgs.slice(0, 3).map(im =>
          '<a class="work-thumb" href="/gallery" title="查看图库" data-cursor="图库"><img src="' + esc(im.src) + '" alt="玩家作品" loading="lazy" onerror="this.parentNode.remove()"></a>'
        ).join('');
      })
      .catch(() => { worksEl.innerHTML = '<div class="empty-mini">暂无精选作品</div>'; });
  }

  /* ── 排行榜 ── */
  const rankEl = byId('rankList');
  if (rankEl) {
    fetch('/api/leaderboard', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw 0; return r.json(); })
      .then(d => {
        const boards = [d.by_play_time, d.by_kills, d.by_damage].filter(b => Array.isArray(b) && b.length);
        if (!boards.length) { rankEl.innerHTML = '<li class="empty-mini">暂无排行数据</li>'; return; }
        rankEl.innerHTML = boards[0].slice(0, 3).map((e, i) => {
          const name = e.name || e.nickname || e.player || '—';
          const val = e.play_time_str || e.value || e.score || e.kills || '';
          return '<li class="rank-row"><span class="rank-no">' + String(i + 1).padStart(2, '0') + '</span>' +
            '<span class="rank-name">' + esc(name) + '</span>' +
            (val ? '<span class="rank-val">' + esc(val) + '</span>' : '') + '</li>';
        }).join('');
      })
      .catch(() => { rankEl.innerHTML = '<li class="empty-mini">暂无排行数据</li>'; });
  }

  if (window.yqLoadConfig) window.yqLoadConfig(renderAddress);
})();
