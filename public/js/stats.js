(() => {
  const metrics = [
    ['注册用户', 'total_users'],
    ['造成伤害', 'total_damage_dealt'],
    ['承受伤害', 'total_damage_taken'],
    ['放置方块', 'total_blocks_placed'],
    ['挖掘方块', 'total_blocks_mined']
  ];
  const status = document.getElementById('statsStatus');
  const number = new Intl.NumberFormat('zh-CN');

  function rows(id, values) {
    const body = document.getElementById(id);
    for (const [label, value] of values) {
      const row = body.insertRow();
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = label;
      row.append(heading);
      row.insertCell().textContent = Number.isFinite(value) ? number.format(value) : '—';
    }
  }

  fetch('/api/stats/history')
    .then(response => {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.json();
    })
    .then(result => {
      if (!result.ok) throw new Error('Stats unavailable');
      rows('statsTotals', metrics.map(([label, key]) => [label, result.latest[key]]));
      const registrations = [...result.registrations].reverse();
      rows('statsRegistrations', registrations.map(({ date, count }) => [date, count]));
      document.getElementById('registrationTable').hidden = !registrations.length;
      document.getElementById('noRegistrations').hidden = Boolean(registrations.length);
      document.getElementById('serverStats').hidden = false;
      status.hidden = true;
    })
    .catch(() => {
      status.classList.remove('yq-loading');
      status.textContent = '暂时无法获取统计数据，请刷新页面重试。';
    });
})();
