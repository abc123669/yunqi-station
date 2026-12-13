(() => {
  'use strict';

  const { escHtml, renderSurveyForm, renderThankYou, renderAnalytics } = window.YqSurveyRenderer;

  const loadingEl = document.getElementById('surveyLoading');
  const errorEl = document.getElementById('surveyError');
  const errorMsgEl = document.getElementById('surveyErrorMsg');
  const mountEl = document.getElementById('surveyMount');
  const resultsEl = document.getElementById('resultsMount');
  const viewTabsEl = document.getElementById('viewTabs');

  const pathParts = location.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  const slug = pathParts[1] ? decodeURIComponent(pathParts[1]) : '';
  const initialResultsView = pathParts[2] === 'results';

  let currentSurvey = null;
  let currentState = null;
  let startedAt = Date.now();
  let authDialog = null;

  function initAuthDialog() {
    const dialog = document.getElementById('authModal');
    if (!dialog || typeof window.yqAuthDialog !== 'function') return;
    authDialog = window.yqAuthDialog(dialog);

    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');
    const loginErr = document.getElementById('loginErr');
    const registerErr = document.getElementById('registerErr');

    loginForm.addEventListener('submit', async e => {
      e.preventDefault();
      loginErr.textContent = '';
      const username = document.getElementById('loginUser').value.trim();
      const password = document.getElementById('loginPass').value;
      if (!username || !password) { loginErr.textContent = '请输入用户名和密码'; return; }
      try {
        const r = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const d = await r.json();
        if (d.ok) {
          authDialog.close();
          window.toast('登录成功');
          loadSurvey();
        } else {
          loginErr.textContent = d.error || '登录失败';
        }
      } catch {
        loginErr.textContent = '网络错误，请稍后重试';
      }
    });

    registerForm.addEventListener('submit', async e => {
      e.preventDefault();
      registerErr.textContent = '';
      const username = document.getElementById('regUser').value.trim();
      const password = document.getElementById('regPass').value;
      try {
        const r = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const d = await r.json();
        if (d.ok) {
          authDialog.close();
          window.toast('注册并登录成功');
          loadSurvey();
        } else {
          registerErr.textContent = d.error || '注册失败';
        }
      } catch {
        registerErr.textContent = '网络错误，请稍后重试';
      }
    });
  }

  function buildNoticeHtml(state) {
    if (state.isAdmin && currentSurvey.status === 'draft') {
      return '<div class="sv-notice"><span>当前正在预览未发布草稿（仅管理员可见）。</span><a class="button button-outline button-sm" href="/admin/surveys">返回工作台</a></div>';
    }
    if (!state.lifecycle.open) {
      return `<div class="sv-notice"><span>此问卷当前状态为「${escHtml(state.lifecycle.label)}」，暂不接受新的提交。</span></div>`;
    }
    if (state.blockReason === 'need_login') {
      return '<div class="sv-notice"><span>此问卷要求登录云栖小站社区账号后方可作答。</span><button class="button button-primary button-sm" type="button" id="svPromptLogin">立即登录</button></div>';
    }
    if (state.blockReason === 'already_submitted') {
      const btn = state.canViewResults
        ? '<button class="button button-primary button-sm" type="button" id="svNoticeResults">查看统计结果</button>'
        : '';
      return `<div class="sv-notice is-success"><span>您已提交过此问卷，感谢您的参与。</span>${btn}</div>`;
    }
    if (state.currentUser) {
      return `<div class="sv-notice is-success"><span>当前以社区账号 <strong>${escHtml(state.currentUser)}</strong> 身份参与填写。</span></div>`;
    }
    return '';
  }

  function switchView(view) {
    document.querySelectorAll('.sv-view-tab').forEach(b => {
      b.classList.toggle('is-active', b.dataset.view === view);
    });
    if (view === 'results') {
      mountEl.hidden = true;
      resultsEl.hidden = false;
      loadResults();
    } else {
      resultsEl.hidden = true;
      mountEl.hidden = false;
    }
  }

  async function loadResults() {
    resultsEl.innerHTML = '<p class="loading yq-loading" role="status">正在汇总统计数据</p>';
    try {
      const r = await fetch(`/api/surveys/${encodeURIComponent(slug)}/results`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        resultsEl.innerHTML = `<div class="sv-notice"><span>${escHtml(d.error || '暂无法查看统计结果')}</span></div>`;
        return;
      }
      renderAnalytics(resultsEl, d.analytics, { isAdmin: Boolean(currentState && currentState.isAdmin) });
    } catch {
      resultsEl.innerHTML = '<div class="sv-notice"><span>统计数据加载失败，请稍后重试。</span></div>';
    }
  }

  async function handleSubmit(answers, ctrl) {
    ctrl.clearErrors();
    ctrl.setSubmitting(true);
    try {
      const durationMs = Math.max(0, Date.now() - startedAt);
      const r = await fetch(`/api/surveys/${encodeURIComponent(slug)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ answers, durationMs })
      });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        if (d.fieldErrors) ctrl.showFieldErrors(d.fieldErrors);
        if (d.needLogin && authDialog) authDialog.show();
        window.toast(d.error || '提交失败，请检查填写内容', 2800);
        return;
      }

      window.toast('答卷提交成功');
      currentState.alreadySubmitted = true;
      currentState.canViewResults = Boolean(d.canViewResults);
      viewTabsEl.hidden = !currentState.canViewResults;

      renderThankYou(mountEl, currentSurvey, d.thankYou || {}, {
        canViewResults: currentState.canViewResults,
        onViewResults: () => switchView('results')
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.toast('网络异常，提交失败', 2600);
    } finally {
      ctrl.setSubmitting(false);
    }
  }

  async function loadSurvey() {
    if (!slug) {
      loadingEl.hidden = true;
      errorEl.hidden = false;
      return;
    }
    loadingEl.hidden = false;
    errorEl.hidden = true;
    mountEl.hidden = true;
    resultsEl.hidden = true;

    try {
      const r = await fetch(`/api/surveys/${encodeURIComponent(slug)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      const d = await r.json();
      if (!r.ok || !d.ok) {
        loadingEl.hidden = true;
        errorMsgEl.textContent = d.error || '未找到该问卷';
        errorEl.hidden = false;
        return;
      }

      currentSurvey = d.survey;
      currentState = d.state;
      startedAt = Date.now();
      document.title = `${currentSurvey.title} - 云栖小站`;

      loadingEl.hidden = true;
      viewTabsEl.hidden = !currentState.canViewResults;

      renderSurveyForm(mountEl, currentSurvey, {
        previewMode: false,
        disabled: !currentState.canSubmit,
        noticeHtml: buildNoticeHtml(currentState),
        onSubmit: handleSubmit
      });

      mountEl.querySelector('#svPromptLogin')?.addEventListener('click', () => authDialog && authDialog.show());
      mountEl.querySelector('#svNoticeResults')?.addEventListener('click', () => switchView('results'));

      if (initialResultsView && currentState.canViewResults) {
        switchView('results');
      } else {
        mountEl.hidden = false;
      }
    } catch {
      loadingEl.hidden = true;
      errorMsgEl.textContent = '加载问卷失败，请刷新重试';
      errorEl.hidden = false;
    }
  }

  document.querySelectorAll('.sv-view-tab').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  initAuthDialog();
  loadSurvey();
})();
