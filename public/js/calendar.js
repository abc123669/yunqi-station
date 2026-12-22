window.YunqiCalendar = function (root, player, updated) {
  const entries = player.calendar,
    dayMs = 86400000,
    iso = (t) => new Date(t).toISOString().slice(0, 10);
  const end = iso(updated * 1000 + 28800000),
    today = iso(Date.now() + 28800000);
  const keys = Object.keys(entries || {})
    .filter((k) => /^\d{4}-\d\d-\d\d$/.test(k))
    .sort();
  if (!keys.length) {
    root.textContent = entries
      ? '暂时没有可显示的登录日。'
      : '当前档案只有累计值，逐日记录同步后会在这里点亮。';
    return;
  }
  const first = keys[0];
  let longest = 0,
    run = 0,
    prev = -1,
    peak = first;
  for (const k of keys) {
    const t = Date.parse(k);
    run = t - prev === dayMs ? run + 1 : 1;
    prev = t;
    longest = Math.max(run, longest);
    if (entries[k][0] > entries[peak][0]) peak = k;
  }
  const duration = (s) =>
    s > 0 && s < 60
      ? '不足 1 分钟'
      : (s >= 3600 ? Math.floor(s / 3600) + ' 小时 ' : '') + Math.floor((s % 3600) / 60) + ' 分钟';
  const years = [];
  for (let i = Number(end.slice(0, 4)); i >= Number(first.slice(0, 4)); i--) years.push(i);
  root.innerHTML = `<div class="heatTools"><span>共 <b>${keys.length}</b> 天　最长连续 <b>${longest}</b> 天</span><div><select aria-label="统计维度"><option value="0">在线时长</option><option value="1">登录次数</option></select> <select aria-label="年份">${years.map((y) => '<option>' + y + '</option>').join('')}</select></div></div>
 <div class="heatWrap"><div class="week"><span>一</span><span>三</span><span>五</span><span>日</span></div><div class="heatScroll"><div class="heat"></div></div></div>
 <div class="heatFoot"><output aria-live="polite"></output><span>少 ${[0, 1, 2, 3, 4].map((n) => '<i data-level="' + n + '"></i>').join(' ')} 多</span></div>
 <small>最活跃的一天 · ${peak}，${duration(entries[peak][0])}<br>北京时间 · 有记录的日期从 ${first} 起，截至 ${end}。跨日挂机时长按比例分摊。</small>`;
  const [mode, year] = root.querySelectorAll('select'),
    grid = root.querySelector('.heat'),
    out = root.querySelector('output');
  function paint() {
    const y = +year.value,
      start = Date.UTC(y, 0, 1),
      offset = (new Date(start).getUTCDay() + 6) % 7,
      times = mode.value === '1';
    grid.replaceChildren();
    let recent;
    for (let t = start; t < Date.UTC(y + 1, 0, 1); t += dayMs) {
      const k = iso(t),
        data = entries[k],
        v = data?.[+mode.value] || 0,
        n = offset + (t - start) / dayMs,
        col = Math.floor(n / 7) + 1;
      if (k.endsWith('-01') && col <= 51) {
        const m = document.createElement('span');
        m.textContent = Number(k.slice(5, 7)) + '月';
        m.style.gridArea = '1 / ' + col;
        grid.append(m);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.style.gridArea = (n % 7) + 2 + ' / ' + col;
      const unavailable = k < first || k > end;
      b.disabled = unavailable;
      b.tabIndex = -1;
      b.onkeydown = (e) => {
        const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = grid.querySelectorAll('button')[(t - start) / dayMs + step];
        if (next && !next.disabled) {
          b.tabIndex = -1;
          next.tabIndex = 0;
          next.focus();
        }
      };
      b.dataset.level = unavailable
        ? 'x'
        : !v
          ? 0
          : v < (times ? 2 : 1800)
            ? 1
            : v < (times ? 3 : 5400)
              ? 2
              : v < (times ? 5 : 10800)
                ? 3
                : 4;
      if (k === today) b.setAttribute('aria-current', 'date');
      const msg =
        k +
        '　' +
        (unavailable
          ? '无统计'
          : !data
            ? '无会话记录'
            : duration(data[0]) +
              ' · 登录 ' +
              data[1] +
              ' 次' +
              (data[2] ? ' · ' + data[2] + ' – ' + data[3] : ''));
      b.setAttribute('aria-label', msg);
      b.onfocus =
        b.onmouseenter =
        b.onclick =
          () => {
            out.textContent = msg;
            grid.querySelector('.marked')?.classList.remove('marked');
            b.classList.add('marked');
          };
      if (data || (!recent && !unavailable)) recent = b;
      grid.append(b);
    }
    out.textContent = '选择日期查看记录';
    if (recent) {
      recent.tabIndex = 0;
      recent.onclick();
      grid.parentNode.scrollLeft = recent.offsetLeft - grid.parentNode.clientWidth + 40;
    }
  }
  mode.onchange = year.onchange = paint;
  paint();
};
