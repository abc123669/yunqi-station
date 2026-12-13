(() => {
  'use strict';

  const { escHtml, formatDateTime } = window.YqSurveyRenderer;
  const gridEl = document.getElementById('surveysGrid');
  const loadingEl = document.getElementById('surveysLoading');
  const emptyEl = document.getElementById('surveysEmpty');
  const errorEl = document.getElementById('surveysError');
  const searchEl = document.getElementById('surveySearch');
  const statOpenEl = document.getElementById('statOpen');
  const statTotalEl = document.getElementById('statTotalResponses');
  const adminRowEl = document.getElementById('adminEntryRow');

  let allSurveys = [];
  let activeFilter = 'all';

  function renderList() {
    const keyword = (searchEl.value || '').trim().toLowerCase();
    const filtered = allSurveys.filter(s => {
      if (activeFilter === 'open' && !s.lifecycle.open) return false;
      if (activeFilter === 'survey' && s.kind !== 'survey') return false;
      if (activeFilter === 'poll' && s.kind !== 'poll') return false;
      if (keyword) {
        const hay = `${s.title} ${s.subtitle} ${s.description}`.toLowerCase();
        if (!hay.includes(keyword)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      gridEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    emptyEl.hidden = true;
    gridEl.hidden = false;
    gridEl.innerHTML = filtered.map(s => {
      const lc = s.lifecycle || { open: false, state: 'closed', label: '已结束' };
      const kindLabel = s.kind === 'poll' ? '投票' : '问卷';
      const canSeeResults = s.show_results === 'always' || (s.show_results === 'after_submit' && s.already_submitted);
      const deadlineText = s.end_at ? `截止 ${formatDateTime(s.end_at)}` : '长期开放';
      const primaryText = s.already_submitted && !s.allow_duplicate
        ? (canSeeResults ? '查看结果' : '已参与')
        : (lc.open ? (s.kind === 'poll' ? '参与投票' : '开始填写') : '查看详情');
      const primaryHref = (s.already_submitted && !s.allow_duplicate && canSeeResults)
        ? `/survey/${encodeURIComponent(s.slug)}/results`
        : `/survey/${encodeURIComponent(s.slug)}`;

      return `
        <article class="sv-dir-card q-ticks">
          <div class="sv-dir-card-top">
            <div class="sv-badges">
              <span class="sv-badge is-${escHtml(lc.state)}"><span class="sv-badge-dot" aria-hidden="true"></span>${escHtml(lc.label)}</span>
              <span class="sv-badge">${kindLabel}</span>
              ${s.already_submitted ? '<span class="sv-badge is-accent">已提交</span>' : ''}
            </div>
            <span class="q-mono q-faint">${s.question_count} 题</span>
          </div>
          <div>
            <h2 class="sv-dir-title"><a class="q-link" href="/survey/${encodeURIComponent(s.slug)}">${escHtml(s.title)}</a></h2>
            ${s.subtitle ? `<div class="sv-dir-sub">${escHtml(s.subtitle)}</div>` : ''}
          </div>
          <p class="sv-dir-desc">${escHtml(s.description || '点击进入查看详情并提交你的反馈。')}</p>
          <div class="sv-dir-meta">
            <span>${s.response_count} 份答卷</span>
            <span>${s.access_mode === 'login_required' ? '需登录' : '匿名可填'}</span>
            <span>${deadlineText}</span>
          </div>
          <div class="sv-dir-actions">
            <a class="button ${lc.open && !s.already_submitted ? 'button-primary' : 'button-outline'} button-sm" href="${primaryHref}">${primaryText}</a>
            ${canSeeResults ? `<a class="q-link q-mono" href="/survey/${encodeURIComponent(s.slug)}/results">实时统计 ↗</a>` : ''}
          </div>
        </article>
      `;
    }).join('');
  }

  async function loadSurveys() {
    loadingEl.hidden = false;
    gridEl.hidden = true;
    emptyEl.hidden = true;
    errorEl.hidden = true;

    try {
      const res = await fetch('/api/surveys', { headers: { Accept: 'application/json' }, cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || '加载失败');

      allSurveys = Array.isArray(data.surveys) ? data.surveys : [];
      const openCount = allSurveys.filter(s => s.lifecycle && s.lifecycle.open).length;
      const totalResp = allSurveys.reduce((sum, s) => sum + (s.response_count || 0), 0);
      statOpenEl.textContent = `${openCount} 份进行中`;
      statTotalEl.textContent = `${totalResp} 份答卷`;
      if (data.isAdmin && adminRowEl) adminRowEl.hidden = false;

      loadingEl.hidden = true;
      renderList();
    } catch {
      loadingEl.hidden = true;
      errorEl.hidden = false;
    }
  }

  document.querySelectorAll('.sv-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      document.querySelectorAll('.sv-filter-btn').forEach(b => b.classList.toggle('is-active', b === btn));
      renderList();
    });
  });

  searchEl.addEventListener('input', renderList);
  document.getElementById('retryLoadBtn')?.addEventListener('click', loadSurveys);

  loadSurveys();
})();
