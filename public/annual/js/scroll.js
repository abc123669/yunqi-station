(() => {
  'use strict';
  const book = document.querySelector('#book');
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (ch) => '&#' + ch.charCodeAt(0) + ';');
  const num = (x) => Number(x || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  const date = (t) => new Date(t).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai' });
  const $ = (s) => book.querySelector(s);
  let player, token, shared, updated, observer, timer, skin;
  async function api(path, method = 'GET') {
    const response = await fetch('/api/annual/' + path, {
      method,
      cache: 'no-store',
      headers: { 'X-Yunqi': 'annual' },
    });
    const obj = await response.json();
    if (!obj.ok)
      throw Object.assign(new Error(obj.error || '暂时无法读取纪念册'), { status: response.status });
    return obj;
  }
  const skinSrc = (p) =>
    p.skinURL || (p.skin ? '/annual/data/skins/' + encodeURIComponent(p.uuid) + '.png' : '');
  function figure(c, img, x, y, s) {
    if (!img || img.width < 64 || ![1, 2].includes(img.width / img.height)) return;
    const scale = img.width / 64,
      modern = img.height === img.width;
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.imageSmoothingEnabled = false;
    function part(u, v, w, h, dx, dy) {
      c.drawImage(img, u * scale, v * scale, w * scale, h * scale, dx, dy, w, h);
    }
    part(8, 8, 8, 8, 4, 0);
    part(40, 8, 8, 8, 4, 0);
    part(20, 20, 8, 12, 4, 8);
    part(44, 20, 4, 12, 0, 8);
    part(modern ? 36 : 44, modern ? 52 : 20, 4, 12, 12, 8);
    part(4, 20, 4, 12, 4, 20);
    part(modern ? 20 : 4, modern ? 52 : 20, 4, 12, 8, 20);
    if (modern) {
      part(20, 36, 8, 12, 4, 8);
      part(44, 36, 4, 12, 0, 8);
      part(52, 52, 4, 12, 12, 8);
      part(4, 36, 4, 12, 4, 20);
      part(4, 52, 4, 12, 8, 20);
    }
    c.restore();
  }
  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  function face(c, p, img, x, y, w) {
    c.save();
    c.imageSmoothingEnabled = false;
    if (img) {
      const scale = img.width / 64;
      for (const dx of [8, 40])
        c.drawImage(img, dx * scale, 8 * scale, 8 * scale, 8 * scale, x, y, w, w);
    } else {
      c.fillStyle = '#b5402a';
      c.fillRect(x, y, w, w);
      c.strokeStyle = '#f9ebd9';
      c.lineWidth = w / 55;
      c.strokeRect(x + w * 0.07, y + w * 0.07, w * 0.86, w * 0.86);
      c.font = '600 ' + w * 0.62 + 'px "Yunqi Serif",serif';
      c.fillStyle = '#fff4df';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(p.name[0].toUpperCase(), x + w / 2, y + w * 0.52);
    }
    c.restore();
  }
  const causes = {
    other_mob: '遭遇生物',
    pvp: '玩家交锋',
    shot: '箭矢',
    fall: '失足坠落',
    lava: '熔岩',
    fire: '烈火',
    drown: '溺水',
    explode: '爆炸',
    suffocate: '窒息',
    wither: '凋零',
    lightning: '雷击',
    starve: '饥饿',
    impale: '穿刺',
    killmagic: '魔法',
    void: '虚空',
    kinetic: '撞击',
    squash: '挤压',
    berry: '浆果丛',
    other: '其他',
  };
  const blocks = {
    stone: '石头',
    dirt: '泥土',
    grass_block: '草方块',
    deepslate: '深层岩石',
    sand: '沙子',
    oak_log: '橡木原木',
    netherrack: '下界岩',
    cobblestone: '圆石',
    gravel: '沙砾',
    spruce_log: '云杉原木',
  };
  const metrics = (rows) =>
    '<dl class="facts">' +
    rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') +
    '</dl>';
  const big = (v, unit) => `<p class="inkNumber">${esc(v)} <small>${esc(unit)}</small></p>`;
  const line = (no, title, detail = '') =>
    `<div class="q-sec in"><span class="n">${no}</span><span class="zh">${esc(title)}</span><span class="rule"></span><span class="end">${esc(detail)}</span></div>`;
  const stamp = () =>
    new Date(updated * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
  function contents(p) {
    let i = 0;
    const panels = [];
    function add(title, desc, body, wide = false) {
      i++;
      panels.push(
        `<section class="leaf ${wide ? 'wide' : ''}" id="leaf${i}">${line(String(i).padStart(2, '0'), title)}<div class="poem"><h2>${esc(desc)}</h2><div>${body}</div></div></section>`,
      );
    }
    add(
      '初见',
      '从哪一天起，云栖多了一个你？',
      p.registered
        ? big(date(p.registered), '') +
            `<p>最早的足迹留在这一天。到这次落笔，已有 ${num(Math.floor(p.days))} 天。</p>`
        : '初来乍到，也值得留念。',
    );
    if (p.sessions || Object.keys(p.calendar || {}).length)
      add('朝夕', '在云栖的日子，一点一点亮起来。', '<div id="calendar"></div>', true);
    const monthly = {};
    for (const [k, v] of Object.entries(p.calendar || {}))
      monthly[k.slice(0, 7)] = (monthly[k.slice(0, 7)] || 0) + v[0];
    const months = Object.keys(monthly).sort().slice(-12);
    const max = Math.max(1, ...Object.values(monthly));
    add(
      '时光',
      p.sessions ? '每一次回来，都算数。' : '来日方长。',
      big(num(p.play_hours), '小时') +
        `<p>共登录 ${num(p.sessions)} 次，时长已扣除记录中的挂机时间。</p>` +
        (months.length > 1
          ? '<div class="months">' +
            months
              .map(
                (k) =>
                  `<div title="${esc(k)} · ${num(monthly[k] / 3600)} 小时"><i style="height:${(100 * monthly[k]) / max}%"></i>${k.slice(5)}月</div>`,
              )
              .join('') +
            '</div><small>最近有记录的月份 · 在线时长</small>'
          : ''),
    );
    if (p.peak_hour >= 0)
      add(
        '星夜',
        p.peak_hour >= 21 || p.peak_hour < 5 ? '灯火渐稀，你常在此时上线。' : '你常在这个时辰回来。',
        big(
          String(p.peak_hour).padStart(2, '0') + ':00',
          '至 ' + String((p.peak_hour + 1) % 24).padStart(2, '0') + ':00',
        ) + '<p>按登录次数最多的小时计算。</p>',
      );
    if (p.dist_km || p.jump)
      add(
        '山河',
        '从脚下的第一格，到山的那一边。',
        big(num(p.dist_km), '公里') +
          metrics([
            ['跳跃', num(p.jump) + ' 次'],
            ...Object.entries(p.travel || {})
              .filter(([, v]) => v > 0)
              .map(([k, v]) => [k, num(v) + ' 公里']),
          ]),
      );
    if (p.mined_total || p.crafted_total) {
      const top = p.mined_top?.[0];
      add(
        '万物',
        '一砖一瓦，留下手作的痕迹。',
        big(num(p.mined_total), '块方块') +
          metrics([
            ['合成物品', num(p.crafted_total)],
            ['入睡次数', num(p.sleep)],
            ...(top ? [['最常挖掘', (blocks[top.block] || top.block) + ' × ' + num(top.n)]] : []),
          ]),
      );
    }
    if (p.mob_kills || p.pvp_kills || p.pvp_deaths)
      add(
        '江湖',
        '那些拔剑的时刻。',
        metrics([
          ['击败生物', num(p.mob_kills)],
          ['击败玩家', num(p.pvp_kills)],
          ['对战倒下', num(p.pvp_deaths)],
          ...(p.favorite_weapon ? [['常用武器', p.favorite_weapon]] : []),
        ]),
      );
    if (p.deaths || p.play_hours >= 1)
      add(
        '往事',
        p.deaths ? '回过出生点，也总能再出发。' : '一路平安，未曾倒下。',
        big(num(p.deaths), '次死亡') +
          metrics(
            Object.entries(p.death_causes || {})
              .slice(0, 5)
              .map(([k, v]) => [causes[k] || k, num(v) + ' 次']),
          ) +
          (p.death_detail?.[0] ? '<p>记录最多的来源 · ' + esc(p.death_detail[0].source) + '</p>' : ''),
      );
    const skills = Object.entries(p.skills || {}).sort((a, b) => b[1] - a[1]);
    if (skills.length)
      add(
        '修行',
        '最拿手的，是' + skills[0][0] + '。',
        big(num(p.skill_total_level), '总等级') +
          `<details ${p.skill_total_level >= 80 && p.skill_rank <= 0.1 ? 'open' : ''}><summary>查看各门修为</summary>${metrics(skills.map(([k, v]) => [k, 'Lv. ' + num(v)]))}</details>`,
      );
    const ranks = [
      ['游玩时长', p.hours_rank, p.play_hours],
      ['修为', p.skill_rank, p.skill_total_level],
    ].filter(([, v, s]) => v && s > 0 && v <= 0.5);
    add(
      '人海',
      '与许多人，共赴一片山河。',
      metrics(ranks.map(([k, v]) => [k, '全服前 ' + num(v * 100) + '%'])) +
        '<a class="q-link" href="/annual/#/rank" target="_blank" rel="noopener">看全服足迹与排行 ↗</a>',
    );
    add(
      '留名',
      '把这个称号，赠给你。',
      big(p.title_name || '云栖旅人', '') + '<p>' + esc(p.title_desc) + '</p>',
    );
    return panels.join('');
  }
  function render(p) {
    observer?.disconnect();
    const cover = `<section class="front landscape">${line('序', '云栖小站 · 丁未新春', 'Spring Festival  /  2027')}<div class="frontText"><h1>新春<br><i>Yunqi</i>纪念册</h1><span class="dedicate"><canvas width="96" height="96"></canvas>写给 ${esc(p.name)}</span></div><div class="vertical">山河有迹　岁岁相逢<span class="seal">云栖</span></div><div class="booknav"><a href="#leaf1">向下展卷　↓</a><a href="#end">${shared ? '新春寄语' : '海报与分享'}　↘</a></div></section>`;
    book.innerHTML =
      cover +
      `<p class="note">${shared ? '好友分享 · ' : ''}有记录以来累计　·　数据生成于 ${stamp()}（北京时间）<br>各项记录起始日可能不同，尚未写入游戏存档的变化会稍后显示。 <button id="renew">刷新</button></p>` +
      contents(p) +
      `<section class="leaf finale" id="end">${line('终', '岁岁相逢')}<canvas id="sparks" aria-hidden="true"></canvas><h2>新春快乐，${esc(p.name)}。</h2><p>谢谢你把一段时光留在云栖。<br>愿你新岁常有归处，也有新的远方。</p>${shared ? '<a class="button button-primary" href="/annual/">翻开我的纪念册</a>' : '<div id="sharing"></div><p role="status" id="msg"></p><div id="print"></div>'}<a href="#book" class="again">回到卷首 ↑</a></section>`;
    for (const a of book.querySelectorAll('.booknav a,.again'))
      a.onclick = (e) => {
        e.preventDefault();
        document.querySelector(a.hash)?.scrollIntoView({
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      };
    $('#renew').onclick = () => location.reload();
    const ctx = $('.dedicate canvas').getContext('2d');
    skin = loadImage(skinSrc(p));
    skin.then((img) => face(ctx, p, img, 0, 0, 96));
    if ($('#calendar')) YunqiCalendar($('#calendar'), p, updated);
    if (!shared) controls();
    observer = new IntersectionObserver(
      (items) => {
        for (const item of items)
          if (item.isIntersecting) {
            item.target.classList.add('unfold');
            const metric = item.target.querySelector('.inkNumber');
            if (metric && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
              const node = metric.firstChild,
                raw = node.textContent.trim();
              if (/^\d[\d,]*(\.\d{1,2})?$/.test(raw)) {
                const end = Number(raw.replaceAll(',', '')),
                  start = performance.now();
                const frame = (t) => {
                  const progress = Math.min(1, Math.max(0, (t - start) / 760));
                  node.textContent =
                    (progress === 1 ? raw : num(Math.floor(end * (1 - (1 - progress) ** 3)))) + ' ';
                  if (progress < 1 && node.isConnected) requestAnimationFrame(frame);
                };
                requestAnimationFrame(frame);
              }
            }
            if (item.target.id === 'end') fireworks();
            observer.unobserve(item.target);
          }
      },
      { threshold: 0.06 },
    );
    book.querySelectorAll('.leaf').forEach((x) => observer.observe(x));
  }
  function fireworks() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const el = $('#sparks'),
      c = el.getContext('2d');
    el.width = el.clientWidth;
    el.height = 360;
    const start = performance.now();
    function frame(now) {
      if (!el.isConnected) return;
      c.clearRect(0, 0, el.width, 360);
      for (let j = 0; j < 3; j++) {
        const t = (now - start - 450 * j) / 1800;
        if (t < 0 || t > 1) continue;
        c.fillStyle = j === 1 ? '#c74c32' : '#daa34f';
        c.globalAlpha = 1 - t;
        for (let i = 0; i < 80; i++) {
          const a = (i * Math.PI) / 40,
            r = (1 - (1 - t) ** 3) * ((i % 3) * 23 + 58);
          c.fillRect(
            el.width * [0.18, 0.8, 0.55][j] + Math.cos(a) * r,
            130 + Math.sin(a) * r + t * t * 80,
            2,
            3,
          );
        }
      }
      if (now - start < 2800) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  function url() {
    return location.origin + '/annual/#/share/' + token;
  }
  function controls() {
    const el = $('#sharing');
    el.innerHTML = `<div class="shareButtons"><button class="button button-primary" id="poster">生成纪念海报</button><button class="button button-outline" id="enable">${token ? '复制分享链接' : '开启分享'}</button></div>${token ? '<input class="input" id="shareURL" readonly aria-label="永久分享链接"><div class="shareButtons"><button id="rotate">更换链接</button><button id="cancel">取消分享</button></div>' : ''}<small>${token ? '持链接者可查看最新纪念册，海报将包含分享二维码。更换或取消后，旧链接和二维码失效。' : '目前仅自己可见。开启后，持链接者可长期查看更新后的纪念册，包括每日活跃汇总，不含具体上线时刻。'}</small>`;
    if (token) $('#shareURL').value = url();
    $('#poster').onclick = poster;
    $('#enable').onclick = async () => {
      if (!token)
        return change(
          'POST',
          '',
          '开启后，任何持链接的人都能查看你的纪念册，直到你取消分享。确认开启？',
        );
      try {
        await navigator.clipboard.writeText(url());
        $('#msg').textContent = '链接已复制';
      } catch {
        $('#shareURL').select();
        $('#msg').textContent = '已选中链接，请手动复制';
      }
    };
    if (token) {
      $('#rotate').onclick = () =>
        change('POST', '/regenerate', '旧链接和旧海报的二维码将失效，确认更换？');
      $('#cancel').onclick = () => change('DELETE', '', '确认停止分享？已经保存的图片不会删除。');
    }
  }
  async function change(method, path, question) {
    if (!confirm(question)) return;
    const el = $('#sharing');
    el.inert = true;
    try {
      const d = await api('share' + path, method);
      if (!el.isConnected) return;
      token = d.token;
      $('#print').replaceChildren();
      controls();
      $('#msg').textContent = token ? '已生成永久链接，可复制或生成带二维码的海报。' : '已取消分享';
    } catch (e) {
      $('#msg').textContent = e.message;
    } finally {
      el.inert = false;
    }
  }
  async function poster() {
    const section = $('#sharing'),
      p = player;
    section.inert = true;
    try {
      const [avatar, art] = await Promise.all([
        skin,
        loadImage('/images/hero-ink-portrait.webp'),
        document.fonts.ready,
      ]);
      if (!section.isConnected) return;
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const c = canvas.getContext('2d');
      c.fillStyle = '#efe9de';
      c.fillRect(0, 0, 1080, 1920);
      if (art) {
        c.save();
        c.globalCompositeOperation = 'multiply';
        c.globalAlpha = 0.66;
        c.drawImage(art, 0, 130, 1080, 1400);
        c.restore();
        const g = c.createLinearGradient(0, 130, 0, 1530);
        for (const [t, a] of [
          [0, 1],
          [0.4, 0.25],
          [0.64, 0],
          [0.94, 1],
          [1, 1],
        ])
          g.addColorStop(t, 'rgba(239,233,222,' + a + ')');
        c.fillStyle = g;
        c.fillRect(0, 130, 1080, 1400);
      }
      const red = '#b5402a',
        ink = '#1b1e22';
      function text(s, x, y, size, color = ink, max = 900) {
        c.fillStyle = color;
        c.font = size + 'px "Yunqi Serif",serif';
        c.fillText(s, x, y, max);
      }
      c.strokeStyle = '#97887b';
      c.lineWidth = 2;
      c.strokeRect(42, 42, 996, 1836);
      text('云 栖 小 站     /     丁 未 新 春', 95, 153, 32, red);
      text('新春', 90, 370, 161);
      text('纪念册', 235, 556, 161);
      c.fillStyle = red;
      c.beginPath();
      c.arc(823, 306, 76, 0, 2 * Math.PI);
      c.fill();
      text('春', 785, 334, 76, '#fff4df');
      figure(c, avatar, 672, 748, 15);
      face(c, p, avatar, 98, 1090, 132);
      text(p.name, 262, 1152, 63, ink, 685);
      text(p.title_name || '云栖旅人', 263, 1218, 43, red);
      text(p.title_desc || '山河有迹，岁岁相逢。', 98, 1312, 34);
      [
        [p.play_hours, '小时相伴'],
        [p.dist_km, '公里足迹'],
        [p.mined_total, '挖掘方块'],
      ].forEach(([v, k], i) => {
        text(num(v), 98 + i * 304, 1470, 65, ink, 278);
        text(k, 98 + i * 304, 1535, 34);
      });
      text('新岁常有归处', 98, 1700, 56, red);
      text('云栖 MC   ·   ' + date(updated * 1000), 98, 1790, 31);
      if (token) {
        const qr = qrcode(0, 'M');
        qr.addData(url());
        qr.make();
        const n = qr.getModuleCount(),
          s = Math.floor(248 / (n + 8)),
          w = (n + 8) * s;
        c.fillStyle = '#fff';
        c.fillRect(980 - w, 1820 - w, w, w);
        c.fillStyle = '#111';
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++)
            if (qr.isDark(y, x)) c.fillRect(980 - w + (4 + x) * s, 1820 - w + (4 + y) * s, s, s);
      }
      const src = canvas.toDataURL('image/png');
      $('#print').innerHTML =
        '<img alt="纪念海报，长按可保存"><a class="button button-primary">下载高清 PNG</a>';
      $('#print img').src = $('#print a').href = src;
      $('#print a').download = '云栖新春-' + p.name + '.png';
      $('#msg').textContent = '长按图片保存，或点击下方下载。';
      $('#print').scrollIntoView({ block: 'nearest' });
    } catch {
      $('#msg').textContent = '绘制未完成，请重试';
    } finally {
      section.inert = false;
    }
  }
  async function rank() {
    const { global: g } = await api('global');
    const names = {
      hours: '在线时长 · 小时',
      mined: '挖掘方块',
      distance: '移动距离 · 公里',
      skill: '技能等级',
      deaths: '死亡次数',
    };
    book.innerHTML =
      line('榜', '全服足迹') +
      '<h1>云栖群像</h1>' +
      metrics([
        ['旅人', num(g.players)],
        ['相伴时长', num(g.total_play_hours) + ' h'],
        ['挖掘', num(g.total_mined)],
        ['旅途', num(g.total_distance_km) + ' km'],
        ['死亡次数', num(g.total_deaths)],
      ]) +
      Object.entries(names)
        .map(
          ([k, label]) =>
            '<section class="board"><h2>' +
            label +
            '</h2>' +
            metrics(
              (g.boards[k] || []).map(({ name, value }, i) => [i + 1 + '　' + name, num(value)]),
            ) +
            '</section>',
        )
        .join('') +
      '<h2>称号分布</h2>' +
      metrics(Object.entries(g.titles || {})) +
      '<a class="button button-primary" href="/annual/">翻开我的纪念册</a>';
  }
  async function start() {
    const hash = location.hash;
    if (hash === '#/rank') return rank();
    shared = hash.startsWith('#/share/');
    const key = hash.slice(8);
    if (shared && !/^[\w-]{32}$/.test(key)) throw Error('分享链接不完整');
    const endpoint = shared ? 'shared/' + key : 'mine';
    const d = await api(endpoint);
    player = d.player;
    token = d.token;
    updated = d.updated;
    render(player);
    // The collector coalesces opens; offer a fresh snapshot without moving the reader.
    if (d.collecting) {
      let attempts = 0;
      const check = async () => {
        attempts++;
        try {
          const fresh = await api(endpoint + '?check=1');
          if (fresh.updated > updated) {
            if (scrollY < 80 && !$('#print img')) {
              updated = fresh.updated;
              player = fresh.player;
              token = fresh.token;
              render(player);
            } else $('#renew').textContent = '有新记录，点击更新';
          } else if (attempts < 3) timer = setTimeout(check, 12000);
        } catch (e) {
          if (e.status === 404 || e.status === 401) location.reload();
        }
      };
      timer = setTimeout(check, 8000);
      window.addEventListener('pagehide', () => clearTimeout(timer), { once: true });
    }
  }
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#/') || !location.hash) location.reload();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  start().catch((e) => {
    if (!shared && (e.status === 401 || e.status === 403))
      return location.replace('/login?next=/annual/&verify=1');
    book.innerHTML =
      line('云栖', '新春纪念册') +
      '<h2>' +
      esc(e.message) +
      '</h2><div class="shareButtons"><a class="button button-primary" href="' +
      (shared ? '/annual/' : '/profile') +
      '">' +
      (shared ? '翻开我的纪念册' : '回个人中心') +
      '</a><a href="/annual/#/rank">全服足迹</a></div>';
  });
})();
