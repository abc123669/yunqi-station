/* ═══════════════════════════════════════════════════════════════════════
   云栖小站 · 问卷渲染与统计可视化共享模块
   同时用于访客填写页 (/survey/:slug) 与管理后台实时预览 (/admin/surveys)
   ═══════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  function escHtml(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDuration(ms) {
    if (!ms || ms <= 0) return '—';
    const sec = Math.round(ms / 1000);
    if (sec < 60) return sec + 's';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  }

  function applyScopedStyle(styleId, cssText) {
    let el = document.getElementById(styleId);
    if (!cssText || !cssText.trim()) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('style');
      el.id = styleId;
      document.head.appendChild(el);
    }
    el.textContent = cssText;
  }

  const STAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

  function renderSurveyForm(container, survey, options = {}) {
    const {
      previewMode = false,
      disabled = false,
      noticeHtml = '',
      onSubmit = null,
      rootId = 'yqSurveyRoot',
      styleId = 'yqSurveyScopedStyle'
    } = options;

    applyScopedStyle(styleId, survey.scoped_css || '');

    const kindLabel = survey.kind === 'poll' ? '投票 · POLL' : '问卷 · SURVEY';
    const answerable = (survey.questions || []).filter(q => q.type !== 'section' && q.type !== 'html');
    const timeRange = (survey.start_at || survey.end_at)
      ? `<span>时间窗口 ${survey.start_at ? formatDateTime(survey.start_at) : '即刻'} — ${survey.end_at ? formatDateTime(survey.end_at) : '长期有效'}</span>`
      : '';

    let qNum = 0;
    const blocksHtml = (survey.questions || []).map(q => {
      const cfg = q.config || {};
      const blockCustomHtml = q.custom_html_safe
        ? `<div class="sv-q-custom-html">${q.custom_html_safe}</div>`
        : '';

      if (q.type === 'section') {
        const dividerClass = cfg.divider === false ? ' no-divider' : '';
        return `
          <section class="sv-block sv-block-section${dividerClass}" data-block-id="${escHtml(q.id)}" data-block-type="section">
            ${cfg.badge ? `<span class="q-mono q-accent">${escHtml(cfg.badge)}</span>` : ''}
            ${q.title ? `<h2 class="sv-q-title" style="margin-top:6px;font-size:1.22rem">${escHtml(q.title)}</h2>` : ''}
            ${q.description ? `<p class="sv-q-desc" style="margin-top:8px;margin-bottom:0">${escHtml(q.description)}</p>` : ''}
            ${blockCustomHtml}
          </section>
        `;
      }

      if (q.type === 'html') {
        const frameClass = cfg.framed === false ? ' is-unframed' : '';
        return `
          <section class="sv-block sv-block-html${frameClass}" data-block-id="${escHtml(q.id)}" data-block-type="html">
            ${q.title ? `<h3 class="sv-q-title" style="margin-bottom:10px">${escHtml(q.title)}</h3>` : ''}
            ${blockCustomHtml || '<p class="sv-q-desc" style="margin:0">（空白自定义 HTML 区块）</p>'}
          </section>
        `;
      }

      qNum++;
      const numStr = String(qNum).padStart(2, '0');
      const reqMark = q.required ? '<span class="sv-q-req" aria-label="必填">*</span>' : '';
      let bodyHtml = '';

      if (q.type === 'single' || q.type === 'multiple') {
        const inputType = q.type === 'single' ? 'radio' : 'checkbox';
        const gridClass = cfg.layout === 'grid' ? ' is-grid' : '';
        let hint = '';
        if (q.type === 'multiple') {
          const parts = [];
          if (cfg.min_select > 0) parts.push(`至少选 ${cfg.min_select} 项`);
          if (cfg.max_select > 0) parts.push(`最多选 ${cfg.max_select} 项`);
          if (parts.length) hint = `<span class="sv-q-hint">多选 · ${parts.join('，')}</span>`;
        }
        const optsHtml = (cfg.options || []).map(o => `
          <label class="sv-option">
            <input type="${inputType}" name="q_${escHtml(q.id)}" value="${escHtml(o.id)}"${disabled ? ' disabled' : ''}>
            <span class="sv-option-body">
              <span class="sv-option-label">${escHtml(o.label)}</span>
              ${o.description ? `<span class="sv-option-desc">${escHtml(o.description)}</span>` : ''}
            </span>
          </label>
        `).join('');

        const otherHtml = cfg.allow_other ? `
          <label class="sv-option sv-option-other">
            <input type="${inputType}" name="q_${escHtml(q.id)}" value="__other__"${disabled ? ' disabled' : ''}>
            <span class="sv-option-body">
              <span class="sv-option-label">其他（请补充说明）</span>
              <input class="input sv-other-input" type="text" data-other-for="${escHtml(q.id)}" placeholder="请输入具体内容…" maxlength="300" hidden${disabled ? ' disabled' : ''}>
            </span>
          </label>
        ` : '';

        bodyHtml = `${hint}<div class="sv-options${gridClass}">${optsHtml}${otherHtml}</div>`;
      } else if (q.type === 'dropdown') {
        const optsHtml = (cfg.options || []).map(o =>
          `<option value="${escHtml(o.id)}">${escHtml(o.label)}</option>`
        ).join('');
        bodyHtml = `
          <select class="select sv-select" name="q_${escHtml(q.id)}" aria-label="${escHtml(q.title)}"${disabled ? ' disabled' : ''}>
            <option value="">${escHtml(cfg.placeholder || '请选择一项')}</option>
            ${optsHtml}
          </select>
        `;
      } else if (q.type === 'text') {
        const maxLen = cfg.max_length || 200;
        bodyHtml = `
          <input class="input sv-text-input" type="text" name="q_${escHtml(q.id)}"
                 placeholder="${escHtml(cfg.placeholder || '请输入…')}"
                 maxlength="${maxLen}" autocomplete="off"${disabled ? ' disabled' : ''}>
          <div class="sv-char-counter" data-counter-for="${escHtml(q.id)}">0 / ${maxLen}</div>
        `;
      } else if (q.type === 'textarea') {
        const maxLen = cfg.max_length || 1000;
        const rows = cfg.rows || 4;
        bodyHtml = `
          <textarea class="textarea sv-textarea" name="q_${escHtml(q.id)}" rows="${rows}"
                    placeholder="${escHtml(cfg.placeholder || '请输入详细内容…')}"
                    maxlength="${maxLen}"${disabled ? ' disabled' : ''}></textarea>
          <div class="sv-char-counter" data-counter-for="${escHtml(q.id)}">0 / ${maxLen}</div>
        `;
      } else if (q.type === 'rating') {
        const min = Number.isFinite(cfg.min) ? cfg.min : 1;
        const max = Number.isFinite(cfg.max) ? cfg.max : 5;
        const isStars = cfg.style === 'stars';
        const btns = [];
        for (let v = min; v <= max; v++) {
          btns.push(`
            <button type="button" class="sv-rating-btn" data-rating-q="${escHtml(q.id)}" data-rating-val="${v}" aria-pressed="false"${disabled ? ' disabled' : ''}>
              ${isStars ? STAR_SVG : ''}<span>${v}</span>
            </button>
          `);
        }
        bodyHtml = `
          <div class="sv-rating-wrap" data-rating-group="${escHtml(q.id)}">
            <input type="hidden" name="q_${escHtml(q.id)}" value="">
            <div class="sv-rating-buttons">${btns.join('')}</div>
            ${(cfg.min_label || cfg.max_label) ? `<div class="sv-rating-labels"><span>${escHtml(cfg.min_label || '')}</span><span>${escHtml(cfg.max_label || '')}</span></div>` : ''}
          </div>
        `;
      }

      return `
        <div class="sv-block" data-block-id="${escHtml(q.id)}" data-block-type="${escHtml(q.type)}">
          <div class="sv-q-head">
            <span class="sv-q-num">${numStr}</span>
            <h3 class="sv-q-title">${escHtml(q.title)}${reqMark}</h3>
          </div>
          ${q.description ? `<p class="sv-q-desc">${escHtml(q.description)}</p>` : ''}
          ${blockCustomHtml}
          ${bodyHtml}
          <div class="sv-field-error" data-error-for="${escHtml(q.id)}" role="alert"></div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="sv-stage q-ticks" id="${escHtml(rootId)}" data-sv-theme="${escHtml(survey.theme_preset || 'yunqi')}">
        ${survey.header_html_safe ? `<div class="sv-header-custom">${survey.header_html_safe}</div>` : ''}
        <header class="sv-header">
          <div class="sv-header-kicker">
            <span class="sv-badge is-accent">${kindLabel}</span>
            <span class="sv-badge">${survey.access_mode === 'login_required' ? '需登录账号' : '开放参与'}</span>
            ${previewMode ? '<span class="sv-badge is-upcoming">实时预览模式</span>' : ''}
          </div>
          <h1 class="sv-title">${escHtml(survey.title || '未命名问卷')}</h1>
          ${survey.subtitle ? `<span class="sv-subtitle">${escHtml(survey.subtitle)}</span>` : ''}
          ${survey.description ? `<p class="sv-description">${escHtml(survey.description)}</p>` : ''}
          <div class="sv-meta-strip">
            <span>共 ${answerable.length} 题</span>
            ${survey.response_count !== undefined ? `<span>已有 ${survey.response_count} 份答卷</span>` : ''}
            ${survey.max_responses > 0 ? `<span>名额上限 ${survey.max_responses}</span>` : ''}
            ${timeRange}
          </div>
        </header>
        ${noticeHtml}
        <form class="sv-form" novalidate>
          <div class="sv-questions">${blocksHtml || '<div class="empty-state"><h3 class="es-title">暂无题目</h3><p class="es-desc">请在左侧编辑器中添加题目或自定义区块。</p></div>'}</div>
          <div class="sv-form-footer">
            <span class="sv-submit-note">${survey.allow_duplicate ? '允许重复提交' : '每位参与者限提交一次'}</span>
            <button class="button button-primary" type="submit" data-sv-submit${disabled ? ' disabled' : ''}>
              ${escHtml(survey.submit_label || '提交答卷')}
            </button>
          </div>
        </form>
        ${survey.footer_html_safe ? `<div class="sv-footer-custom" style="margin-top:28px">${survey.footer_html_safe}</div>` : ''}
      </div>
    `;

    const root = container.querySelector('#' + rootId);
    const form = root.querySelector('.sv-form');

    // Interactive "Other" toggle
    root.querySelectorAll('.sv-option-other input[type="radio"], .sv-option-other input[type="checkbox"]').forEach(inp => {
      const qId = inp.name.replace(/^q_/, '');
      const otherInput = root.querySelector(`[data-other-for="${CSS.escape(qId)}"]`);
      if (!otherInput) return;
      const syncOther = () => {
        const checked = inp.checked;
        otherInput.hidden = !checked;
        if (checked && !disabled) otherInput.focus();
      };
      root.querySelectorAll(`input[name="q_${CSS.escape(qId)}"]`).forEach(sib => {
        sib.addEventListener('change', syncOther);
      });
    });

    // Character counters
    root.querySelectorAll('.sv-text-input, .sv-textarea').forEach(inp => {
      const qId = inp.name.replace(/^q_/, '');
      const counter = root.querySelector(`[data-counter-for="${CSS.escape(qId)}"]`);
      if (!counter) return;
      const maxLen = inp.getAttribute('maxlength') || '';
      const update = () => { counter.textContent = `${inp.value.length} / ${maxLen}`; };
      inp.addEventListener('input', update);
      update();
    });

    // Rating button groups
    root.querySelectorAll('.sv-rating-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (disabled) return;
        const qId = btn.dataset.ratingQ;
        const val = btn.dataset.ratingVal;
        const group = root.querySelector(`[data-rating-group="${CSS.escape(qId)}"]`);
        const hidden = group.querySelector('input[type="hidden"]');
        hidden.value = val;
        group.querySelectorAll('.sv-rating-btn').forEach(b => {
          const active = b.dataset.ratingVal === val;
          b.classList.toggle('is-selected', active);
          b.setAttribute('aria-pressed', String(active));
        });
        const errEl = root.querySelector(`[data-error-for="${CSS.escape(qId)}"]`);
        if (errEl) errEl.textContent = '';
        btn.closest('.sv-block')?.classList.remove('has-error');
      });
    });

    // Clear error on input/change
    form.addEventListener('input', e => {
      const block = e.target.closest('.sv-block');
      if (!block) return;
      block.classList.remove('has-error');
      const err = block.querySelector('.sv-field-error');
      if (err) err.textContent = '';
    });
    form.addEventListener('change', e => {
      const block = e.target.closest('.sv-block');
      if (!block) return;
      block.classList.remove('has-error');
      const err = block.querySelector('.sv-field-error');
      if (err) err.textContent = '';
    });

    function collectAnswers() {
      const answers = {};
      for (const q of (survey.questions || [])) {
        if (q.type === 'section' || q.type === 'html') continue;
        const qName = `q_${CSS.escape(q.id)}`;
        if (q.type === 'single') {
          const checked = form.querySelector(`input[name="${qName}"]:checked`);
          if (checked) {
            if (checked.value === '__other__') {
              const otherInp = form.querySelector(`[data-other-for="${CSS.escape(q.id)}"]`);
              answers[q.id] = { value: '__other__', other: otherInp ? otherInp.value.trim() : '' };
            } else {
              answers[q.id] = checked.value;
            }
          }
        } else if (q.type === 'multiple') {
          const vals = [...form.querySelectorAll(`input[name="${qName}"]:checked`)].map(el => el.value);
          if (vals.length > 0) {
            if (vals.includes('__other__')) {
              const otherInp = form.querySelector(`[data-other-for="${CSS.escape(q.id)}"]`);
              answers[q.id] = { values: vals, other: otherInp ? otherInp.value.trim() : '' };
            } else {
              answers[q.id] = vals;
            }
          }
        } else if (q.type === 'dropdown') {
          const sel = form.querySelector(`select[name="${qName}"]`);
          if (sel && sel.value) answers[q.id] = sel.value;
        } else if (q.type === 'text' || q.type === 'textarea') {
          const inp = form.querySelector(`[name="${qName}"]`);
          if (inp && inp.value.trim()) answers[q.id] = inp.value.trim();
        } else if (q.type === 'rating') {
          const inp = form.querySelector(`input[name="${qName}"]`);
          if (inp && inp.value !== '') answers[q.id] = Number(inp.value);
        }
      }
      return answers;
    }

    function clearErrors() {
      root.querySelectorAll('.sv-block.has-error').forEach(el => el.classList.remove('has-error'));
      root.querySelectorAll('.sv-field-error').forEach(el => { el.textContent = ''; });
    }

    function showFieldErrors(fieldErrors) {
      clearErrors();
      if (!fieldErrors || typeof fieldErrors !== 'object') return;
      let firstBlock = null;
      for (const [qId, msg] of Object.entries(fieldErrors)) {
        const errEl = root.querySelector(`[data-error-for="${CSS.escape(qId)}"]`);
        const block = root.querySelector(`[data-block-id="${CSS.escape(qId)}"]`);
        if (errEl) errEl.textContent = msg;
        if (block) {
          block.classList.add('has-error');
          if (!firstBlock) firstBlock = block;
        }
      }
      if (firstBlock) {
        firstBlock.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    function setSubmitting(busy) {
      const btn = form.querySelector('[data-sv-submit]');
      if (!btn) return;
      btn.disabled = busy || disabled;
      btn.classList.toggle('is-loading', busy);
    }

    form.addEventListener('submit', e => {
      e.preventDefault();
      if (previewMode) {
        if (window.toast) window.toast('当前为编辑器实时预览模式，答卷不会被提交');
        return;
      }
      if (disabled) return;
      if (typeof onSubmit === 'function') {
        onSubmit(collectAnswers(), { showFieldErrors, clearErrors, setSubmitting });
      }
    });

    return { collectAnswers, showFieldErrors, clearErrors, setSubmitting };
  }

  function renderThankYou(container, survey, thankYou, options = {}) {
    const { canViewResults = false, onViewResults = null, rootId = 'yqSurveyRoot' } = options;
    container.innerHTML = `
      <div class="sv-stage q-ticks" id="${escHtml(rootId)}" data-sv-theme="${escHtml(survey.theme_preset || 'yunqi')}">
        <div class="sv-thankyou">
          <div class="sv-thankyou-mark" aria-hidden="true">${CHECK_SVG}</div>
          <h2>${escHtml(thankYou.title || '感谢参与')}</h2>
          <p>${escHtml(thankYou.message || '您的答卷已妥善收录。')}</p>
          ${thankYou.html_safe ? `<div class="sv-thankyou-custom">${thankYou.html_safe}</div>` : ''}
          <div class="sv-thankyou-actions">
            ${canViewResults ? '<button class="button button-primary" type="button" id="svGoResults">查看统计结果</button>' : ''}
            <a class="button button-outline" href="/surveys">返回问卷列表</a>
          </div>
        </div>
      </div>
    `;
    const btn = container.querySelector('#svGoResults');
    if (btn && typeof onViewResults === 'function') {
      btn.addEventListener('click', onViewResults);
    }
  }

  function renderTimelineSvg(timeline) {
    if (!timeline || timeline.length === 0) {
      return '<p class="sv-chart-meta">暂无提交趋势数据</p>';
    }
    const width = 640;
    const height = 150;
    const padX = 28;
    const padY = 20;
    const maxVal = Math.max(1, ...timeline.map(d => d.count));
    const innerW = width - padX * 2;
    const innerH = height - padY * 2 - 18;

    const pts = timeline.map((d, i) => {
      const x = timeline.length === 1 ? width / 2 : padX + (i / (timeline.length - 1)) * innerW;
      const y = padY + innerH - (d.count / maxVal) * innerH;
      return { x, y, ...d };
    });

    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = timeline.length > 1
      ? `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(padY + innerH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padY + innerH).toFixed(1)} Z`
      : '';

    const dots = pts.map(p =>
      `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="var(--q-accent)"><title>${escHtml(p.date)}: ${p.count} 份</title></circle>`
    ).join('');

    const labelIndices = timeline.length <= 5
      ? timeline.map((_, i) => i)
      : [0, Math.floor((timeline.length - 1) / 2), timeline.length - 1];
    const xLabels = labelIndices.map(idx => {
      const p = pts[idx];
      return `<text x="${p.x.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="var(--q-faint)" font-family="var(--q-mono)" font-size="10">${escHtml(p.date.slice(5))}</text>`;
    }).join('');

    return `
      <svg class="sv-timeline-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="每日答卷趋势图">
        <line x1="${padX}" y1="${padY + innerH}" x2="${width - padX}" y2="${padY + innerH}" stroke="var(--q-line)" stroke-width="1"/>
        ${areaPath ? `<path d="${areaPath}" fill="rgb(var(--q-accent-rgb) / .14)"/>` : ''}
        ${timeline.length > 1 ? `<path d="${linePath}" fill="none" stroke="var(--q-accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${dots}
        ${xLabels}
      </svg>
    `;
  }

  function renderAnalytics(container, analytics, options = {}) {
    const { isAdmin = false } = options;
    const total = analytics.totalResponses || 0;

    const kpiHtml = `
      <div class="sv-kpi-grid">
        <div class="sv-kpi">
          <span class="sv-kpi-val">${total}</span>
          <span class="sv-kpi-label">总答卷数 · RESPONSES</span>
        </div>
        <div class="sv-kpi">
          <span class="sv-kpi-val">${analytics.uniqueUsers || 0}</span>
          <span class="sv-kpi-label">登录用户 · USERS</span>
        </div>
        <div class="sv-kpi">
          <span class="sv-kpi-val">${analytics.anonymousCount || 0}</span>
          <span class="sv-kpi-label">匿名提交 · ANONYMOUS</span>
        </div>
        <div class="sv-kpi">
          <span class="sv-kpi-val">${formatDuration(analytics.avgDurationMs)}</span>
          <span class="sv-kpi-label">平均耗时 · AVG TIME</span>
        </div>
      </div>
    `;

    const timelineHtml = `
      <section class="sv-chart-card">
        <div class="sv-chart-head">
          <h3 class="sv-chart-title">提交趋势</h3>
          <span class="sv-chart-meta">最近更新：${formatDateTime(analytics.lastSubmittedAt)}</span>
        </div>
        ${renderTimelineSvg(analytics.timeline)}
      </section>
    `;

    const questionCards = (analytics.questions || []).map((q, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      let inner = '';

      if (q.type === 'single' || q.type === 'multiple' || q.type === 'dropdown') {
        const maxCount = Math.max(0, ...(q.options || []).map(o => o.count));
        const rows = (q.options || []).map(o => `
          <div class="sv-bar-row">
            <div class="sv-bar-top">
              <span>${escHtml(o.label)}</span>
              <span class="sv-bar-nums">${o.count} 票 · ${o.percent}%</span>
            </div>
            <div class="sv-bar-track">
              <div class="sv-bar-fill${o.count > 0 && o.count === maxCount ? ' is-top' : ''}" style="width:${o.percent}%"></div>
            </div>
          </div>
        `).join('');
        inner = `<div class="sv-bars">${rows || '<p class="sv-chart-meta">暂无选项数据</p>'}</div>`;
      } else if (q.type === 'rating') {
        const maxCount = Math.max(0, ...(q.distribution || []).map(d => d.count));
        const rows = (q.distribution || []).map(d => `
          <div class="sv-bar-row">
            <div class="sv-bar-top">
              <span>${d.score} 分</span>
              <span class="sv-bar-nums">${d.count} 人 · ${d.percent}%</span>
            </div>
            <div class="sv-bar-track">
              <div class="sv-bar-fill${d.count > 0 && d.count === maxCount ? ' is-top' : ''}" style="width:${d.percent}%"></div>
            </div>
          </div>
        `).join('');
        inner = `
          <div class="sv-rating-summary">
            <span class="sv-rating-avg">${q.average}<small>/ ${q.max}</small></span>
            <span class="sv-chart-meta">中位数 ${q.median} 分 · 区间 ${q.min}–${q.max}</span>
          </div>
          <div class="sv-bars">${rows}</div>
        `;
      } else if (q.type === 'text' || q.type === 'textarea') {
        if (q.textHiddenInPublic && !isAdmin) {
          inner = `<p class="sv-chart-meta">共收录 ${q.answered} 条文本回复（平均 ${q.avgLength} 字）。为保护参与者隐私，自由文本内容仅管理员可见。</p>`;
        } else if (!q.samples || q.samples.length === 0) {
          inner = '<p class="sv-chart-meta">暂无文本回复</p>';
        } else {
          inner = `
            <p class="sv-chart-meta" style="margin-bottom:12px">有效回复 ${q.answered} 条 · 平均 ${q.avgLength} 字</p>
            <div class="sv-text-samples">
              ${q.samples.map(s => `
                <div class="sv-text-sample">
                  <div class="sv-text-sample-meta">
                    <span>${escHtml(s.user)}</span>
                    <span>${formatDateTime(s.submitted_at)}</span>
                  </div>
                  <div class="sv-text-sample-body">${escHtml(s.text)}</div>
                </div>
              `).join('')}
            </div>
          `;
        }
      }

      return `
        <section class="sv-chart-card">
          <div class="sv-chart-head">
            <h3 class="sv-chart-title"><span class="q-mono q-accent" style="margin-right:8px">${num}</span>${escHtml(q.title)}</h3>
            <span class="sv-chart-meta">有效作答 ${q.answered} / ${total}</span>
          </div>
          ${inner}
        </section>
      `;
    }).join('');

    container.innerHTML = `
      <div class="sv-analytics">
        ${kpiHtml}
        ${timelineHtml}
        ${questionCards}
      </div>
    `;
  }

  window.YqSurveyRenderer = {
    escHtml,
    formatDateTime,
    formatDuration,
    applyScopedStyle,
    renderSurveyForm,
    renderThankYou,
    renderAnalytics
  };
})();
