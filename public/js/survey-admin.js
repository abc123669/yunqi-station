/* ═══════════════════════════════════════════════════════════════════════
   云栖小站 · 问卷与投票管理工作台控制器
   ═══════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const { escHtml, formatDateTime, formatDuration, renderSurveyForm, renderThankYou, renderAnalytics, applyScopedStyle } = window.YqSurveyRenderer;

  const BLOCK_LABELS = {
    single: '单选',
    multiple: '多选',
    dropdown: '下拉',
    text: '单行文本',
    textarea: '多行文本',
    rating: '评分量表',
    section: '分隔说明',
    html: '自定义 HTML'
  };

  const SNIPPETS = {
    'vermilion-banner': {
      headerHtml: `<div class="yq-editorial-hero">
  <span class="yq-hero-seal">云栖 · 征集</span>
  <div class="yq-hero-content">
    <strong>山水之间，听见你的回响</strong>
    <p>自定义横幅支持响应式栅格、伪元素印纹与微光呼吸动画，并完全限定在问卷容器内部生效。</p>
  </div>
</div>`,
      css: `:root {
  --sv-ink-accent: var(--q-accent);
  --sv-glow: rgb(var(--q-accent-rgb) / .16);
}
@keyframes svPulseBorder {
  0%, 100% { border-color: var(--q-line-2); }
  50% { border-color: var(--sv-ink-accent); }
}
.yq-editorial-hero {
  position: relative;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 18px;
  align-items: center;
  padding: 20px 24px;
  margin-bottom: 24px;
  border: 1px solid var(--q-line-2);
  background: linear-gradient(135deg, var(--sv-glow), transparent 68%);
  animation: svPulseBorder 5s ease-in-out infinite;
}
.yq-editorial-hero::after {
  content: '';
  position: absolute;
  right: 14px;
  top: 14px;
  width: 28px;
  height: 28px;
  border-top: 1px solid var(--sv-ink-accent);
  border-right: 1px solid var(--sv-ink-accent);
  opacity: .7;
}
.yq-hero-seal {
  display: inline-flex;
  align-items: center;
  padding: 8px 12px;
  background: var(--sv-ink-accent);
  color: var(--q-on-accent);
  font-family: var(--q-zh);
  font-size: 13px;
  letter-spacing: .2em;
}
.yq-hero-content strong {
  display: block;
  font-family: var(--q-zh);
  font-size: 1.05rem;
  font-weight: 400;
  color: var(--q-fg);
  margin-bottom: 4px;
}
.yq-hero-content p {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--q-dim);
}
@media (max-width: 600px) {
  .yq-editorial-hero { grid-template-columns: 1fr; padding: 16px; }
}`
    },
    'glass-cards': {
      css: `/* 双栏精致卡片 + 选项悬停抬升 */
.sv-questions {
  gap: 20px;
}
.sv-block {
  border-left: 2px solid var(--q-line-2);
  transition: border-color .3s ease, transform .3s ease;
}
.sv-block:hover {
  border-left-color: var(--q-accent);
}
.sv-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.sv-option {
  transition: transform .25s ease, border-color .25s ease;
}
.sv-option:hover {
  transform: translateY(-2px);
}
@media (max-width: 640px) {
  .sv-options { grid-template-columns: 1fr; }
}`
    },
    'seal-thankyou': {
      thankHtml: `<div class="yq-thanks-card">
  <div class="yq-thanks-kicker">RECORD ARCHIVED</div>
  <p>你的答卷已写入云栖小站社区档案库。每一条建议都会在赛季复盘会上被认真审阅。</p>
</div>`,
      css: `.yq-thanks-card {
  padding: 18px 22px;
  border: 1px solid var(--q-line-2);
  border-left: 3px solid var(--q-jade);
  background: rgb(143 199 173 / .08);
}
.yq-thanks-kicker {
  font-family: var(--q-mono);
  font-size: 11px;
  letter-spacing: .14em;
  color: var(--q-jade);
  margin-bottom: 6px;
}
.yq-thanks-card p {
  margin: 0;
  font-size: 13.5px;
  color: var(--q-dim);
}`
    }
  };

  // State
  let allSurveys = [];
  let listFilter = 'all';
  let draft = null; // Currently edited survey object
  let isDirty = false;
  let previewViewMode = 'form'; // 'form' | 'thanks'
  let previewMobile = false;
  let previewTimer = null;
  let collapsedBlocks = new Set();
  let dragIndex = null;
  let currentAnalyticsSurvey = null;
  let currentRespPage = 1;

  // Views
  const viewList = document.getElementById('viewList');
  const viewEditor = document.getElementById('viewEditor');
  const viewAnalytics = document.getElementById('viewAnalytics');

  function showView(name) {
    viewList.hidden = name !== 'list';
    viewEditor.hidden = name !== 'editor';
    viewAnalytics.hidden = name !== 'analytics';
    if (name !== 'editor') {
      applyScopedStyle('yqPreviewScopedStyle', '');
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  async function apiJson(url, opts = {}) {
    const res = await fetch(url, {
      ...opts,
      headers: {
        Accept: 'application/json',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {})
      }
    });
    if (res.status === 401) {
      window.toast('登录已失效，正在跳转登录页…');
      setTimeout(() => { location.href = '/admin/login'; }, 800);
      throw new Error('未登录');
    }
    const data = await res.json();
    return { res, data };
  }

  function confirmAction(title, body) {
    return new Promise(resolve => {
      const dialog = document.getElementById('confirmDialog');
      document.getElementById('confirmTitle').textContent = title;
      document.getElementById('confirmBody').textContent = body;
      const okBtn = document.getElementById('confirmOk');
      const cancelBtn = document.getElementById('confirmCancel');
      const cleanup = result => {
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        dialog.removeEventListener('cancel', onCancel);
        if (dialog.open) dialog.close();
        resolve(result);
      };
      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);
      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      dialog.addEventListener('cancel', onCancel);
      dialog.showModal();
    });
  }

  function setDirty(flag) {
    isDirty = flag;
    document.getElementById('dirtyIndicator').hidden = !flag;
  }

  // ═══════════════════════════════════════════════════════════
  // 1. Survey List Dashboard
  // ═══════════════════════════════════════════════════════════

  async function loadSurveyList() {
    const loading = document.getElementById('listLoading');
    const wrap = document.getElementById('surveyListWrap');
    const empty = document.getElementById('listEmpty');
    loading.hidden = false;
    wrap.hidden = true;
    empty.hidden = true;

    try {
      const { res, data } = await apiJson('/api/admin/surveys');
      if (!res.ok || !data.ok) throw new Error(data.error || '加载失败');
      allSurveys = data.surveys || [];
      updateSummaryStats();
      loading.hidden = true;
      renderSurveyList();
    } catch (e) {
      loading.hidden = true;
      window.toast(e.message || '加载失败');
    }
  }

  function updateSummaryStats() {
    document.getElementById('sumTotal').textContent = allSurveys.length;
    document.getElementById('sumPublished').textContent = allSurveys.filter(s => s.status === 'published').length;
    document.getElementById('sumDraft').textContent = allSurveys.filter(s => s.status === 'draft').length;
    document.getElementById('sumResponses').textContent = allSurveys.reduce((acc, s) => acc + (s.response_count || 0), 0);
  }

  function renderSurveyList() {
    const wrap = document.getElementById('surveyListWrap');
    const empty = document.getElementById('listEmpty');
    const q = (document.getElementById('adminSearch').value || '').trim().toLowerCase();

    const filtered = allSurveys.filter(s => {
      if (listFilter !== 'all' && s.status !== listFilter) return false;
      if (q && !(`${s.title} ${s.slug} ${s.subtitle}`).toLowerCase().includes(q)) return false;
      return true;
    });

    if (filtered.length === 0) {
      wrap.hidden = true;
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    wrap.hidden = false;
    wrap.innerHTML = filtered.map(s => {
      const lc = s.lifecycle || { state: s.status, label: s.status };
      const kindText = s.kind === 'poll' ? '投票' : '问卷';
      const customFlag = (s.custom_css || s.header_html || s.footer_html || (s.questions || []).some(b => b.custom_css || b.custom_html))
        ? '<span class="sv-badge is-accent">自定义样式/HTML</span>' : '';
      const toggleStatusTarget = s.status === 'published' ? 'closed' : 'published';
      const toggleStatusLabel = s.status === 'published' ? '关闭' : '发布';

      return `
        <div class="sva-survey-row" data-survey-id="${escHtml(s.id)}">
          <div>
            <div class="sva-row-title">${escHtml(s.title)}</div>
            <div class="sva-row-meta">
              <span>/survey/${escHtml(s.slug)}</span>
              <span>${kindText}</span>
              <span>${s.access_mode === 'login_required' ? '需登录' : '匿名可填'}</span>
              <span>更新于 ${formatDateTime(s.updated_at)}</span>
            </div>
          </div>
          <div class="sv-badges">
            <span class="sv-badge is-${escHtml(lc.state)}"><span class="sv-badge-dot"></span>${escHtml(lc.label)}</span>
            ${s.visibility === 'unlisted' ? '<span class="sv-badge">仅直链</span>' : ''}
            ${customFlag}
          </div>
          <div class="sva-row-count">
            <strong>${s.response_count || 0}</strong>
            <span>份答卷</span>
          </div>
          <div class="sva-row-actions">
            <button class="button button-primary button-sm" type="button" data-act="edit">编辑</button>
            <button class="button button-outline button-sm" type="button" data-act="analytics">统计</button>
            <button class="button button-outline button-sm" type="button" data-act="status" data-next="${toggleStatusTarget}">${toggleStatusLabel}</button>
            <button class="button button-ghost button-sm" type="button" data-act="copy">复制链接</button>
            <button class="button button-ghost button-sm" type="button" data-act="duplicate">副本</button>
            <button class="button button-danger button-sm" type="button" data-act="delete">删除</button>
          </div>
        </div>
      `;
    }).join('');
  }

  document.getElementById('surveyListWrap').addEventListener('click', async e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const row = btn.closest('.sva-survey-row');
    const id = row.dataset.surveyId;
    const survey = allSurveys.find(s => s.id === id);
    if (!survey) return;
    const act = btn.dataset.act;

    if (act === 'edit') {
      openEditor(id);
    } else if (act === 'analytics') {
      openAnalytics(id);
    } else if (act === 'copy') {
      const url = `${location.origin}/survey/${encodeURIComponent(survey.slug)}`;
      try {
        await navigator.clipboard.writeText(url);
        window.toast('已复制问卷链接：' + url);
      } catch {
        window.toast(url, 3200);
      }
    } else if (act === 'status') {
      const nextStatus = btn.dataset.next;
      try {
        const { res, data } = await apiJson(`/api/admin/surveys/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus })
        });
        if (!res.ok || !data.ok) return window.toast(data.error || '操作失败', 2600);
        window.toast(nextStatus === 'published' ? '问卷已发布' : '问卷已关闭');
        loadSurveyList();
      } catch (err) {
        window.toast(err.message || '操作失败');
      }
    } else if (act === 'duplicate') {
      try {
        const { res, data } = await apiJson(`/api/admin/surveys/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
        if (!res.ok || !data.ok) return window.toast(data.error || '复制失败');
        window.toast('已生成草稿副本');
        loadSurveyList();
      } catch (err) {
        window.toast(err.message || '复制失败');
      }
    } else if (act === 'delete') {
      const ok = await confirmAction('删除问卷', `确定永久删除「${survey.title}」及其全部 ${survey.response_count || 0} 份答卷？此操作不可撤销。`);
      if (!ok) return;
      try {
        const { res, data } = await apiJson(`/api/admin/surveys/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok || !data.ok) return window.toast(data.error || '删除失败');
        window.toast('问卷已删除');
        loadSurveyList();
      } catch (err) {
        window.toast(err.message || '删除失败');
      }
    }
  });

  // ═══════════════════════════════════════════════════════════
  // 2. Visual Builder + Custom CSS/HTML Studio + Live Preview
  // ═══════════════════════════════════════════════════════════

  function makeNewSurveyDraft() {
    const slug = 'survey-' + Date.now().toString(36).slice(-5);
    return {
      id: null,
      slug,
      title: '未命名问卷',
      subtitle: '',
      description: '',
      kind: 'survey',
      status: 'draft',
      visibility: 'public',
      access_mode: 'anonymous',
      allow_duplicate: false,
      max_responses: 0,
      start_at: null,
      end_at: null,
      show_results: 'after_submit',
      submit_label: '提交答卷',
      thank_you_title: '感谢参与',
      thank_you_message: '您的答卷已妥善收录，感谢您对云栖小站的支持。',
      thank_you_html: '',
      custom_css: '',
      header_html: '',
      footer_html: '',
      theme_preset: 'yunqi',
      questions: [createDefaultBlock('single')]
    };
  }

  function createDefaultBlock(type) {
    const uid = 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const base = {
      id: uid,
      type,
      title: '',
      description: '',
      required: type !== 'section' && type !== 'html',
      custom_html: '',
      custom_css: '',
      config: {}
    };
    if (type === 'single' || type === 'multiple') {
      base.title = type === 'single' ? '新的单选题' : '新的多选题';
      base.config = {
        options: [
          { id: 'opt_1', label: '选项一', description: '' },
          { id: 'opt_2', label: '选项二', description: '' }
        ],
        allow_other: false,
        layout: 'list',
        ...(type === 'multiple' ? { min_select: 0, max_select: 0 } : {})
      };
    } else if (type === 'dropdown') {
      base.title = '新的下拉选择题';
      base.config = {
        placeholder: '请选择一项',
        options: [
          { id: 'opt_1', label: '选项一', description: '' },
          { id: 'opt_2', label: '选项二', description: '' }
        ]
      };
    } else if (type === 'text') {
      base.title = '新的单行填空题';
      base.config = { placeholder: '请输入内容…', min_length: 0, max_length: 200, pattern: 'none', custom_regex: '' };
    } else if (type === 'textarea') {
      base.title = '新的多行文本题';
      base.config = { placeholder: '请输入详细想法…', min_length: 0, max_length: 1000, rows: 4 };
    } else if (type === 'rating') {
      base.title = '新的评分量表题';
      base.config = { min: 1, max: 5, step: 1, style: 'numeric', min_label: '非常不满意', max_label: '非常满意' };
    } else if (type === 'section') {
      base.title = '章节分隔标题';
      base.description = '在这里补充下一组题目的背景说明。';
      base.config = { divider: true, badge: 'SECTION' };
    } else if (type === 'html') {
      base.title = '';
      base.custom_html = '<div class="custom-callout">\n  <strong>自定义展示区块</strong>\n  <p>可编写任意语义 HTML、表格或 SVG 图形，并配合区块级独立 CSS 定制视觉。</p>\n</div>';
      base.custom_css = '.custom-callout {\n  padding: 16px 20px;\n  border-left: 2px solid var(--q-accent);\n  background: rgb(var(--q-accent-rgb) / .08);\n}';
      base.config = { framed: false };
    }
    return base;
  }

  function toDateTimeLocalValue(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function populateEditorFields() {
    document.getElementById('editorModeLabel').textContent = draft.id ? `编辑 · ${draft.slug}` : '新建问卷';
    document.getElementById('openLiveBtn').hidden = !draft.id;
    document.getElementById('edTitle').value = draft.title || '';
    document.getElementById('edSlug').value = draft.slug || '';
    document.getElementById('slugPreview').textContent = `/survey/${draft.slug || '...'}`;
    document.getElementById('edSubtitle').value = draft.subtitle || '';
    document.getElementById('edDesc').value = draft.description || '';
    document.getElementById('edKind').value = draft.kind || 'survey';
    document.getElementById('edStatus').value = draft.status || 'draft';
    document.getElementById('edVisibility').value = draft.visibility || 'public';
    document.getElementById('edAccess').value = draft.access_mode || 'anonymous';
    document.getElementById('edShowResults').value = draft.show_results || 'after_submit';
    document.getElementById('edMaxResp').value = draft.max_responses || 0;
    document.getElementById('edStartAt').value = toDateTimeLocalValue(draft.start_at);
    document.getElementById('edEndAt').value = toDateTimeLocalValue(draft.end_at);
    document.getElementById('edAllowDup').checked = Boolean(draft.allow_duplicate);
    document.getElementById('edSubmitLabel').value = draft.submit_label || '提交答卷';
    document.getElementById('edThankTitle').value = draft.thank_you_title || '感谢参与';
    document.getElementById('edThankMsg').value = draft.thank_you_message || '';
    document.getElementById('edThemePreset').value = draft.theme_preset || 'yunqi';
    document.getElementById('edCustomCss').value = draft.custom_css || '';
    document.getElementById('edHeaderHtml').value = draft.header_html || '';
    document.getElementById('edFooterHtml').value = draft.footer_html || '';
    document.getElementById('edThankHtml').value = draft.thank_you_html || '';
    renderBlocksEditor();
    schedulePreview();
  }

  async function openEditor(surveyId = null) {
    collapsedBlocks.clear();
    if (!surveyId) {
      draft = makeNewSurveyDraft();
      setDirty(false);
      showView('editor');
      populateEditorFields();
      return;
    }
    try {
      const { res, data } = await apiJson(`/api/admin/surveys/${encodeURIComponent(surveyId)}`);
      if (!res.ok || !data.ok) return window.toast(data.error || '读取问卷失败');
      draft = JSON.parse(JSON.stringify(data.survey));
      setDirty(false);
      showView('editor');
      populateEditorFields();
    } catch (e) {
      window.toast(e.message || '读取问卷失败');
    }
  }

  function renderBlocksEditor() {
    const listEl = document.getElementById('blocksEditorList');
    if (!draft.questions || draft.questions.length === 0) {
      listEl.innerHTML = '<div class="empty-state" style="padding:28px"><p class="es-desc">点击上方按钮添加题目或自定义区块。</p></div>';
      return;
    }

    listEl.innerHTML = draft.questions.map((q, idx) => {
      const cfg = q.config || {};
      const collapsed = collapsedBlocks.has(q.id);
      const isDisplay = q.type === 'section' || q.type === 'html';
      let configHtml = '';

      if (q.type === 'single' || q.type === 'multiple' || q.type === 'dropdown') {
        const opts = (cfg.options || []).map((o, oIdx) => `
          <div class="sva-opt-row" data-opt-idx="${oIdx}">
            <input class="input" data-opt-field="label" value="${escHtml(o.label)}" placeholder="选项文案">
            ${q.type !== 'dropdown' ? `<input class="input" data-opt-field="description" value="${escHtml(o.description || '')}" placeholder="补充说明（选填）">` : '<span></span>'}
            <button class="sva-icon-btn is-danger" type="button" data-opt-del="${oIdx}" title="删除选项" aria-label="删除选项">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>
        `).join('');

        configHtml = `
          <div class="sva-field">
            <label>选项列表 (${(cfg.options || []).length})</label>
            <div class="sva-opt-list">${opts}</div>
            <div><button class="button button-outline button-sm" type="button" data-opt-add style="margin-top:8px">+ 添加选项</button></div>
          </div>
          ${q.type === 'dropdown' ? `
            <div class="sva-field">
              <label>占位提示文案</label>
              <input class="input" data-cfg="placeholder" value="${escHtml(cfg.placeholder || '')}">
            </div>
          ` : `
            <div class="sva-grid-3">
              <div class="sva-field">
                <label>选项布局</label>
                <select class="select" data-cfg="layout">
                  <option value="list"${cfg.layout !== 'grid' ? ' selected' : ''}>单列列表</option>
                  <option value="grid"${cfg.layout === 'grid' ? ' selected' : ''}>多列网格</option>
                </select>
              </div>
              ${q.type === 'multiple' ? `
                <div class="sva-field"><label>最少选几项</label><input class="input mono" type="number" min="0" max="60" data-cfg="min_select" value="${cfg.min_select || 0}"></div>
                <div class="sva-field"><label>最多选几项（0=不限）</label><input class="input mono" type="number" min="0" max="60" data-cfg="max_select" value="${cfg.max_select || 0}"></div>
              ` : ''}
            </div>
            <label class="sva-check"><input type="checkbox" data-cfg="allow_other"${cfg.allow_other ? ' checked' : ''}><span>允许参与者勾选「其他」并自由填写</span></label>
          `}
        `;
      } else if (q.type === 'text') {
        configHtml = `
          <div class="sva-grid-2">
            <div class="sva-field"><label>占位提示</label><input class="input" data-cfg="placeholder" value="${escHtml(cfg.placeholder || '')}"></div>
            <div class="sva-field">
              <label>格式校验规则</label>
              <select class="select" data-cfg="pattern">
                <option value="none"${cfg.pattern === 'none' ? ' selected' : ''}>无限制</option>
                <option value="mc_username"${cfg.pattern === 'mc_username' ? ' selected' : ''}>Minecraft 用户名</option>
                <option value="email"${cfg.pattern === 'email' ? ' selected' : ''}>电子邮箱</option>
                <option value="url"${cfg.pattern === 'url' ? ' selected' : ''}>网址 URL</option>
                <option value="number"${cfg.pattern === 'number' ? ' selected' : ''}>纯数字</option>
                <option value="regex"${cfg.pattern === 'regex' ? ' selected' : ''}>自定义正则</option>
              </select>
            </div>
          </div>
          ${cfg.pattern === 'regex' ? `<div class="sva-field"><label>自定义正则表达式</label><input class="input mono" data-cfg="custom_regex" value="${escHtml(cfg.custom_regex || '')}" placeholder="^[A-Z0-9-]+$"></div>` : ''}
          <div class="sva-grid-2">
            <div class="sva-field"><label>最小字数</label><input class="input mono" type="number" min="0" max="500" data-cfg="min_length" value="${cfg.min_length || 0}"></div>
            <div class="sva-field"><label>最大字数</label><input class="input mono" type="number" min="1" max="500" data-cfg="max_length" value="${cfg.max_length || 200}"></div>
          </div>
        `;
      } else if (q.type === 'textarea') {
        configHtml = `
          <div class="sva-field"><label>占位提示</label><input class="input" data-cfg="placeholder" value="${escHtml(cfg.placeholder || '')}"></div>
          <div class="sva-grid-3">
            <div class="sva-field"><label>最小字数</label><input class="input mono" type="number" min="0" max="5000" data-cfg="min_length" value="${cfg.min_length || 0}"></div>
            <div class="sva-field"><label>最大字数</label><input class="input mono" type="number" min="1" max="5000" data-cfg="max_length" value="${cfg.max_length || 1000}"></div>
            <div class="sva-field"><label>输入行数</label><input class="input mono" type="number" min="2" max="12" data-cfg="rows" value="${cfg.rows || 4}"></div>
          </div>
        `;
      } else if (q.type === 'rating') {
        configHtml = `
          <div class="sva-grid-3">
            <div class="sva-field"><label>最低分</label><input class="input mono" type="number" min="0" max="5" data-cfg="min" value="${cfg.min ?? 1}"></div>
            <div class="sva-field"><label>最高分</label><input class="input mono" type="number" min="2" max="10" data-cfg="max" value="${cfg.max ?? 5}"></div>
            <div class="sva-field">
              <label>外观样式</label>
              <select class="select" data-cfg="style">
                <option value="numeric"${cfg.style !== 'stars' ? ' selected' : ''}>数字刻度</option>
                <option value="stars"${cfg.style === 'stars' ? ' selected' : ''}>星标评分</option>
              </select>
            </div>
          </div>
          <div class="sva-grid-2">
            <div class="sva-field"><label>最低分端标签</label><input class="input" data-cfg="min_label" value="${escHtml(cfg.min_label || '')}" placeholder="例如：非常不满意"></div>
            <div class="sva-field"><label>最高分端标签</label><input class="input" data-cfg="max_label" value="${escHtml(cfg.max_label || '')}" placeholder="例如：非常满意"></div>
          </div>
        `;
      } else if (q.type === 'section') {
        configHtml = `
          <div class="sva-grid-2">
            <div class="sva-field"><label>章节小标（可选）</label><input class="input mono" data-cfg="badge" value="${escHtml(cfg.badge || '')}" placeholder="PART 02"></div>
            <div class="sva-field" style="justify-content:flex-end">
              <label class="sva-check"><input type="checkbox" data-cfg="divider"${cfg.divider !== false ? ' checked' : ''}><span>显示顶部分隔发丝线</span></label>
            </div>
          </div>
        `;
      } else if (q.type === 'html') {
        configHtml = `
          <label class="sva-check"><input type="checkbox" data-cfg="framed"${cfg.framed !== false ? ' checked' : ''}><span>保留外层卡片边框与内边距</span></label>
        `;
      }

      const customDrawerOpen = (q.type === 'html' || (q.custom_html && q.custom_html.trim()) || (q.custom_css && q.custom_css.trim())) ? ' open' : '';

      return `
        <article class="sva-block-card${collapsed ? ' is-collapsed' : ''}" data-b-idx="${idx}" draggable="true">
          <div class="sva-block-head">
            <span class="sva-drag-handle" title="拖拽排序" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/></svg>
            </span>
            <span class="sva-block-type-tag">${String(idx + 1).padStart(2, '0')} · ${BLOCK_LABELS[q.type] || q.type}</span>
            <span class="sva-block-summary">${escHtml(q.title || (q.type === 'html' ? '自定义 HTML 区块' : '未命名'))}</span>
            <div class="sva-block-tools">
              <button class="sva-icon-btn" type="button" data-b-act="up" title="上移" aria-label="上移"${idx === 0 ? ' disabled' : ''}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m18 15-6-6-6 6"/></svg>
              </button>
              <button class="sva-icon-btn" type="button" data-b-act="down" title="下移" aria-label="下移"${idx === draft.questions.length - 1 ? ' disabled' : ''}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>
              </button>
              <button class="sva-icon-btn" type="button" data-b-act="clone" title="复制题块" aria-label="复制题块">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="9" y="9" width="13" height="13" rx="1"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>
              </button>
              <button class="sva-icon-btn" type="button" data-b-act="collapse" title="折叠/展开" aria-label="折叠或展开">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="${collapsed ? 'M6 9l6 6 6-6' : 'M18 15l-6-6-6 6'}"/></svg>
              </button>
              <button class="sva-icon-btn is-danger" type="button" data-b-act="delete" title="删除题块" aria-label="删除题块">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
              </button>
            </div>
          </div>
          <div class="sva-block-body">
            <div class="sva-field">
              <label>${q.type === 'html' ? '区块标题（留空则仅显示自定义 HTML）' : '题目标题'}</label>
              <input class="input" data-b-field="title" value="${escHtml(q.title || '')}" placeholder="请输入标题…">
            </div>
            ${q.type !== 'html' ? `
              <div class="sva-field">
                <label>题目说明 / 备注（选填）</label>
                <textarea class="textarea" rows="2" data-b-field="description" placeholder="向作答者补充背景或填写提示…">${escHtml(q.description || '')}</textarea>
              </div>
            ` : ''}
            ${!isDisplay ? `
              <div class="sva-check-row">
                <label class="sva-check"><input type="checkbox" data-b-field="required"${q.required ? ' checked' : ''}><span>设为必答题</span></label>
                <span class="q-mono" style="color:var(--q-faint)">ID: ${escHtml(q.id)}</span>
              </div>
            ` : ''}
            ${configHtml}
            <details class="sva-details"${customDrawerOpen}>
              <summary>题块级自定义 HTML &amp; 独立作用域 CSS</summary>
              <div style="display:flex;flex-direction:column;gap:10px">
                <div class="sva-field">
                  <label>题块自定义 HTML</label>
                  <textarea class="textarea sva-code" rows="4" data-b-field="custom_html" spellcheck="false" placeholder="<div class=&quot;note&quot;>...</div>">${escHtml(q.custom_html || '')}</textarea>
                </div>
                <div class="sva-field">
                  <label>题块独立 CSS（自动隔离至 [data-block-id="${escHtml(q.id)}"]）</label>
                  <textarea class="textarea sva-code" rows="4" data-b-field="custom_css" spellcheck="false" placeholder=".note { color: var(--q-accent); }">${escHtml(q.custom_css || '')}</textarea>
                </div>
              </div>
            </details>
          </div>
        </article>
      `;
    }).join('');
  }

  // Block editor delegation (input, click, drag-and-drop)
  const blocksListEl = document.getElementById('blocksEditorList');

  blocksListEl.addEventListener('input', e => {
    const card = e.target.closest('.sva-block-card');
    if (!card) return;
    const idx = Number(card.dataset.bIdx);
    const q = draft.questions[idx];
    if (!q) return;

    if (e.target.dataset.bField) {
      const f = e.target.dataset.bField;
      q[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (f === 'title') {
        card.querySelector('.sva-block-summary').textContent = q.title || (q.type === 'html' ? '自定义 HTML 区块' : '未命名');
      }
    } else if (e.target.dataset.cfg) {
      const k = e.target.dataset.cfg;
      q.config = q.config || {};
      if (e.target.type === 'checkbox') q.config[k] = e.target.checked;
      else if (e.target.type === 'number') q.config[k] = Number(e.target.value);
      else q.config[k] = e.target.value;
      if (k === 'pattern') renderBlocksEditor();
    } else if (e.target.dataset.optField) {
      const optRow = e.target.closest('.sva-opt-row');
      const oIdx = Number(optRow.dataset.optIdx);
      if (q.config && q.config.options && q.config.options[oIdx]) {
        q.config.options[oIdx][e.target.dataset.optField] = e.target.value;
      }
    }
    setDirty(true);
    schedulePreview();
  });

  blocksListEl.addEventListener('change', e => {
    if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') {
      blocksListEl.dispatchEvent(new Event('input', { bubbles: false }));
    }
  });

  blocksListEl.addEventListener('click', e => {
    const card = e.target.closest('.sva-block-card');
    if (!card) return;
    const idx = Number(card.dataset.bIdx);
    const q = draft.questions[idx];
    if (!q) return;

    const actBtn = e.target.closest('[data-b-act]');
    if (actBtn) {
      const act = actBtn.dataset.bAct;
      if (act === 'up' && idx > 0) {
        [draft.questions[idx - 1], draft.questions[idx]] = [draft.questions[idx], draft.questions[idx - 1]];
      } else if (act === 'down' && idx < draft.questions.length - 1) {
        [draft.questions[idx], draft.questions[idx + 1]] = [draft.questions[idx + 1], draft.questions[idx]];
      } else if (act === 'clone') {
        const copy = JSON.parse(JSON.stringify(q));
        copy.id = 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        draft.questions.splice(idx + 1, 0, copy);
      } else if (act === 'collapse') {
        if (collapsedBlocks.has(q.id)) collapsedBlocks.delete(q.id);
        else collapsedBlocks.add(q.id);
      } else if (act === 'delete') {
        draft.questions.splice(idx, 1);
      }
      setDirty(true);
      renderBlocksEditor();
      schedulePreview();
      return;
    }

    if (e.target.closest('[data-opt-add]')) {
      q.config.options = q.config.options || [];
      const n = q.config.options.length + 1;
      q.config.options.push({ id: 'opt_' + Date.now().toString(36).slice(-4) + n, label: `选项 ${n}`, description: '' });
      setDirty(true);
      renderBlocksEditor();
      schedulePreview();
      return;
    }

    const delOptBtn = e.target.closest('[data-opt-del]');
    if (delOptBtn) {
      const oIdx = Number(delOptBtn.dataset.optDel);
      if (q.config.options.length <= 1) {
        window.toast('选择题至少保留 1 个选项');
        return;
      }
      q.config.options.splice(oIdx, 1);
      setDirty(true);
      renderBlocksEditor();
      schedulePreview();
    }
  });

  // Drag & Drop Reordering
  blocksListEl.addEventListener('dragstart', e => {
    const card = e.target.closest('.sva-block-card');
    if (!card || e.target.matches('input, textarea, select')) {
      e.preventDefault();
      return;
    }
    dragIndex = Number(card.dataset.bIdx);
    card.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
  });

  blocksListEl.addEventListener('dragover', e => {
    const card = e.target.closest('.sva-block-card');
    if (!card || dragIndex === null) return;
    e.preventDefault();
    blocksListEl.querySelectorAll('.is-drop-target').forEach(el => el.classList.remove('is-drop-target'));
    card.classList.add('is-drop-target');
  });

  blocksListEl.addEventListener('drop', e => {
    const card = e.target.closest('.sva-block-card');
    if (!card || dragIndex === null) return;
    e.preventDefault();
    const targetIdx = Number(card.dataset.bIdx);
    if (targetIdx !== dragIndex) {
      const [moved] = draft.questions.splice(dragIndex, 1);
      draft.questions.splice(targetIdx, 0, moved);
      setDirty(true);
      renderBlocksEditor();
      schedulePreview();
    }
    dragIndex = null;
  });

  blocksListEl.addEventListener('dragend', () => {
    dragIndex = null;
    blocksListEl.querySelectorAll('.is-dragging, .is-drop-target').forEach(el => {
      el.classList.remove('is-dragging', 'is-drop-target');
    });
  });

  // Add block palette buttons
  document.querySelectorAll('[data-add-block]').forEach(btn => {
    btn.addEventListener('click', () => {
      draft.questions.push(createDefaultBlock(btn.dataset.addBlock));
      setDirty(true);
      renderBlocksEditor();
      schedulePreview();
    });
  });

  // Sync top-level survey fields
  function bindField(id, prop, transform = v => v) {
    const el = document.getElementById(id);
    if (!el) return;
    const handler = () => {
      if (!draft) return;
      const raw = el.type === 'checkbox' ? el.checked : el.value;
      draft[prop] = transform(raw);
      if (prop === 'slug') {
        document.getElementById('slugPreview').textContent = `/survey/${draft.slug || '...'}`;
      }
      setDirty(true);
      schedulePreview();
    };
    el.addEventListener('input', handler);
    el.addEventListener('change', handler);
  }

  bindField('edTitle', 'title');
  bindField('edSlug', 'slug', v => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-'));
  bindField('edSubtitle', 'subtitle');
  bindField('edDesc', 'description');
  bindField('edKind', 'kind');
  bindField('edStatus', 'status');
  bindField('edVisibility', 'visibility');
  bindField('edAccess', 'access_mode');
  bindField('edShowResults', 'show_results');
  bindField('edMaxResp', 'max_responses', v => Math.max(0, parseInt(v, 10) || 0));
  bindField('edStartAt', 'start_at', v => v ? Date.parse(v) : null);
  bindField('edEndAt', 'end_at', v => v ? Date.parse(v) : null);
  bindField('edAllowDup', 'allow_duplicate', Boolean);
  bindField('edSubmitLabel', 'submit_label');
  bindField('edThankTitle', 'thank_you_title');
  bindField('edThankMsg', 'thank_you_message');
  bindField('edThemePreset', 'theme_preset');
  bindField('edCustomCss', 'custom_css');
  bindField('edHeaderHtml', 'header_html');
  bindField('edFooterHtml', 'footer_html');
  bindField('edThankHtml', 'thank_you_html');

  // Support Tab indentation inside code textareas
  document.addEventListener('keydown', e => {
    if (e.key === 'Tab' && e.target.classList && e.target.classList.contains('sva-code')) {
      e.preventDefault();
      const el = e.target;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      el.value = el.value.slice(0, start) + '  ' + el.value.slice(end);
      el.selectionStart = el.selectionEnd = start + 2;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  // Design snippets injection
  document.querySelectorAll('[data-snippet]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sn = SNIPPETS[btn.dataset.snippet];
      if (!sn || !draft) return;
      if (sn.css) {
        const cur = document.getElementById('edCustomCss').value.trim();
        const next = cur ? cur + '\n\n' + sn.css : sn.css;
        document.getElementById('edCustomCss').value = next;
        draft.custom_css = next;
      }
      if (sn.headerHtml) {
        document.getElementById('edHeaderHtml').value = sn.headerHtml;
        draft.header_html = sn.headerHtml;
      }
      if (sn.thankHtml) {
        document.getElementById('edThankHtml').value = sn.thankHtml;
        draft.thank_you_html = sn.thankHtml;
      }
      setDirty(true);
      window.toast('已注入范例代码，右侧预览已刷新');
      schedulePreview();
    });
  });

  // Editor tabs
  document.querySelectorAll('[data-ed-tab]').forEach(tab => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.edTab;
      document.querySelectorAll('[data-ed-tab]').forEach(t => t.classList.toggle('is-active', t === tab));
      document.getElementById('edTabBlocks').hidden = target !== 'blocks';
      document.getElementById('edTabSettings').hidden = target !== 'settings';
      document.getElementById('edTabCode').hidden = target !== 'code';
    });
  });

  // Real-Time Isolated Live Preview
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(runLivePreview, 200);
  }

  async function runLivePreview() {
    if (!draft || viewEditor.hidden) return;
    const statusEl = document.getElementById('previewStatus');
    const mount = document.getElementById('previewMount');
    statusEl.textContent = '编译隔离样式中…';
    try {
      const { res, data } = await apiJson('/api/admin/surveys/preview-compile', {
        method: 'POST',
        body: JSON.stringify({
          id: draft.id || 'preview',
          scope: '#yqPreviewRoot',
          custom_css: draft.custom_css || '',
          header_html: draft.header_html || '',
          footer_html: draft.footer_html || '',
          thank_you_html: draft.thank_you_html || '',
          questions: draft.questions || []
        })
      });
      if (!res.ok || !data.ok) throw new Error(data.error || '编译失败');
      const compiled = data.compiled;
      const previewSurvey = {
        ...draft,
        scoped_css: compiled.scoped_css,
        header_html_safe: compiled.header_html_safe,
        footer_html_safe: compiled.footer_html_safe,
        thank_you_html_safe: compiled.thank_you_html_safe,
        questions: compiled.questions
      };

      applyScopedStyle('yqPreviewScopedStyle', previewSurvey.scoped_css);

      if (previewViewMode === 'thanks') {
        renderThankYou(mount, previewSurvey, {
          title: previewSurvey.thank_you_title,
          message: previewSurvey.thank_you_message,
          html_safe: previewSurvey.thank_you_html_safe
        }, { rootId: 'yqPreviewRoot', canViewResults: previewSurvey.show_results !== 'never' });
      } else {
        renderSurveyForm(mount, previewSurvey, {
          previewMode: true,
          rootId: 'yqPreviewRoot',
          styleId: 'yqPreviewScopedStyle'
        });
      }
      statusEl.textContent = '实时隔离预览 · SCOPED';
    } catch {
      statusEl.textContent = '预览编译异常';
    }
  }

  document.getElementById('pvModeForm').addEventListener('click', () => {
    previewViewMode = 'form';
    runLivePreview();
  });
  document.getElementById('pvModeThanks').addEventListener('click', () => {
    previewViewMode = 'thanks';
    runLivePreview();
  });
  document.getElementById('pvViewportBtn').addEventListener('click', e => {
    previewMobile = !previewMobile;
    document.getElementById('previewFrame').classList.toggle('is-mobile', previewMobile);
    e.target.textContent = previewMobile ? '切换桌面宽' : '切换移动宽';
  });
  document.getElementById('togglePreviewBtn').addEventListener('click', e => {
    const ws = document.getElementById('editorWorkspace');
    const hidden = ws.classList.toggle('preview-hidden');
    e.target.textContent = hidden ? '显示预览' : '隐藏预览';
  });

  // Save Survey
  async function saveSurvey(forceStatus = null) {
    if (!draft) return;
    const payload = { ...draft };
    if (forceStatus) payload.status = forceStatus;

    const url = draft.id ? `/api/admin/surveys/${encodeURIComponent(draft.id)}` : '/api/admin/surveys';
    const method = draft.id ? 'PUT' : 'POST';

    try {
      const { res, data } = await apiJson(url, { method, body: JSON.stringify(payload) });
      if (!res.ok || !data.ok) {
        window.toast(data.error || '保存失败', 3000);
        return;
      }
      draft = JSON.parse(JSON.stringify(data.survey));
      setDirty(false);
      populateEditorFields();
      window.toast(forceStatus === 'published' ? '保存并发布成功' : '问卷已保存');
    } catch (e) {
      window.toast(e.message || '保存失败');
    }
  }

  document.getElementById('saveDraftBtn').addEventListener('click', () => saveSurvey());
  document.getElementById('savePublishBtn').addEventListener('click', () => saveSurvey('published'));
  document.getElementById('openLiveBtn').addEventListener('click', () => {
    if (draft && draft.slug) window.open(`/survey/${encodeURIComponent(draft.slug)}`, '_blank', 'noopener');
  });

  document.getElementById('backToListBtn').addEventListener('click', async () => {
    if (isDirty) {
      const ok = await confirmAction('放弃未保存更改？', '当前编辑器内有尚未保存的修改，确定返回列表吗？');
      if (!ok) return;
    }
    showView('list');
    loadSurveyList();
  });

  // ═══════════════════════════════════════════════════════════
  // 3. Analytics & Response Inspector
  // ═══════════════════════════════════════════════════════════

  async function openAnalytics(surveyId) {
    showView('analytics');
    currentRespPage = 1;
    const chartsMount = document.getElementById('analyticsChartsMount');
    chartsMount.innerHTML = '<p class="loading yq-loading" role="status">正在统计答卷数据</p>';

    document.getElementById('exportCsvLink').href = `/api/admin/surveys/${encodeURIComponent(surveyId)}/export?format=csv`;
    document.getElementById('exportJsonLink').href = `/api/admin/surveys/${encodeURIComponent(surveyId)}/export?format=json`;

    try {
      const [anRes, svRes] = await Promise.all([
        apiJson(`/api/admin/surveys/${encodeURIComponent(surveyId)}/analytics`),
        apiJson(`/api/admin/surveys/${encodeURIComponent(surveyId)}`)
      ]);
      if (!anRes.res.ok || !anRes.data.ok) throw new Error(anRes.data.error || '加载统计失败');
      currentAnalyticsSurvey = svRes.data.survey;

      document.getElementById('analyticsTitle').textContent = currentAnalyticsSurvey.title;
      document.getElementById('analyticsSub').textContent = `/survey/${currentAnalyticsSurvey.slug} · 共 ${anRes.data.analytics.totalResponses} 份答卷`;
      renderAnalytics(chartsMount, anRes.data.analytics, { isAdmin: true });
      loadResponsesPage(1);
    } catch (e) {
      chartsMount.innerHTML = `<div class="sv-notice"><span>${escHtml(e.message || '统计加载失败')}</span></div>`;
    }
  }

  function formatAnswerPreview(q, val) {
    if (val === undefined || val === null || val === '') return '—';
    const optMap = new Map(((q.config && q.config.options) || []).map(o => [o.id, o.label]));
    if (q.type === 'single' || q.type === 'dropdown') {
      if (typeof val === 'string') return optMap.get(val) || val;
      if (typeof val === 'object' && val.value === '__other__') return `其他：${val.other || ''}`;
    }
    if (q.type === 'multiple') {
      const vals = Array.isArray(val) ? val : (val.values || []);
      return vals.map(v => v === '__other__' ? `其他：${val.other || ''}` : (optMap.get(v) || v)).join('、');
    }
    return String(val);
  }

  async function loadResponsesPage(page) {
    if (!currentAnalyticsSurvey) return;
    currentRespPage = page;
    const tbody = document.getElementById('responsesTbody');
    const pager = document.getElementById('responsesPager');
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--q-faint)">加载中…</td></tr>';

    try {
      const { res, data } = await apiJson(`/api/admin/surveys/${encodeURIComponent(currentAnalyticsSurvey.id)}/responses?page=${page}&limit=20`);
      if (!res.ok || !data.ok) throw new Error(data.error || '加载失败');

      const answerable = (data.questions || []).filter(q => q.type !== 'section' && q.type !== 'html');
      if (!data.rows || data.rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--q-faint)">暂无答卷记录</td></tr>';
        pager.innerHTML = '';
        return;
      }

      tbody.innerHTML = data.rows.map(r => {
        const preview = answerable.slice(0, 2).map(q => `${q.title.slice(0, 12)}: ${formatAnswerPreview(q, r.answers[q.id])}`).join(' | ');
        return `
          <tr data-resp-id="${escHtml(r.id)}">
            <td class="mono">${escHtml(r.id.slice(-10))}</td>
            <td>${escHtml(r.respondent_user || '匿名访客')}</td>
            <td class="mono">${formatDateTime(r.submitted_at)}</td>
            <td class="mono">${formatDuration(r.duration_ms)}</td>
            <td style="max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--q-dim)">${escHtml(preview || '—')}</td>
            <td style="text-align:right;white-space:nowrap">
              <button class="button button-outline button-sm" type="button" data-resp-view>查看</button>
              <button class="button button-danger button-sm" type="button" data-resp-del>删除</button>
            </td>
          </tr>
        `;
      }).join('');

      tbody._rowsCache = data.rows;
      tbody._questionsCache = answerable;

      pager.innerHTML = `
        <span>第 ${data.page} / ${data.totalPages} 页 · 共 ${data.total} 条</span>
        <div style="display:flex;gap:8px">
          <button class="button button-outline button-sm" type="button" id="pgPrev"${data.page <= 1 ? ' disabled' : ''}>上一页</button>
          <button class="button button-outline button-sm" type="button" id="pgNext"${data.page >= data.totalPages ? ' disabled' : ''}>下一页</button>
        </div>
      `;
      document.getElementById('pgPrev')?.addEventListener('click', () => loadResponsesPage(page - 1));
      document.getElementById('pgNext')?.addEventListener('click', () => loadResponsesPage(page + 1));
    } catch (e) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--yq-danger)">${escHtml(e.message || '加载失败')}</td></tr>`;
    }
  }

  document.getElementById('responsesTbody').addEventListener('click', async e => {
    const tr = e.target.closest('tr[data-resp-id]');
    if (!tr) return;
    const respId = tr.dataset.respId;
    const tbody = document.getElementById('responsesTbody');

    if (e.target.closest('[data-resp-view]')) {
      const row = (tbody._rowsCache || []).find(r => r.id === respId);
      const qs = tbody._questionsCache || [];
      if (!row) return;
      document.getElementById('respDetailTitle').textContent = `答卷详情 · ${row.respondent_user || '匿名访客'}`;
      document.getElementById('respDetailMeta').textContent = `ID: ${row.id} · 提交于 ${formatDateTime(row.submitted_at)} · 耗时 ${formatDuration(row.duration_ms)}`;
      document.getElementById('respDetailList').innerHTML = qs.map((q, i) => `
        <div class="sva-resp-item">
          <div class="sva-resp-q">${String(i + 1).padStart(2, '0')} · ${escHtml(q.title)}</div>
          <div class="sva-resp-a">${escHtml(formatAnswerPreview(q, row.answers[q.id]))}</div>
        </div>
      `).join('');
      document.getElementById('respDetailDialog').showModal();
    } else if (e.target.closest('[data-resp-del]')) {
      const ok = await confirmAction('删除答卷', '确定删除此条答卷记录？删除后统计数据将即时重新计算。');
      if (!ok) return;
      const { res, data } = await apiJson(`/api/admin/surveys/${encodeURIComponent(currentAnalyticsSurvey.id)}/responses/${encodeURIComponent(respId)}`, { method: 'DELETE' });
      if (res.ok && data.ok) {
        window.toast('已删除该条答卷');
        openAnalytics(currentAnalyticsSurvey.id);
      } else {
        window.toast(data.error || '删除失败');
      }
    }
  });

  document.getElementById('respDetailClose').addEventListener('click', () => {
    document.getElementById('respDetailDialog').close();
  });

  document.querySelectorAll('[data-an-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.anTab;
      document.querySelectorAll('[data-an-tab]').forEach(b => b.classList.toggle('is-active', b === btn));
      document.getElementById('analyticsChartsMount').hidden = target !== 'charts';
      document.getElementById('analyticsResponsesMount').hidden = target !== 'responses';
    });
  });

  document.getElementById('analyticsBackBtn').addEventListener('click', () => {
    showView('list');
    loadSurveyList();
  });

  document.getElementById('analyticsEditBtn').addEventListener('click', () => {
    if (currentAnalyticsSurvey) openEditor(currentAnalyticsSurvey.id);
  });

  // List filter & search bindings
  document.getElementById('adminFilterGroup').addEventListener('click', e => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    listFilter = btn.dataset.status;
    document.querySelectorAll('#adminFilterGroup [data-status]').forEach(b => b.classList.toggle('is-active', b === btn));
    renderSurveyList();
  });
  document.getElementById('adminSearch').addEventListener('input', renderSurveyList);
  document.getElementById('refreshListBtn').addEventListener('click', loadSurveyList);
  document.getElementById('newSurveyBtn').addEventListener('click', () => openEditor(null));

  // Initial load
  loadSurveyList();
})();
