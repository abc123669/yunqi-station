'use strict';

const crypto = require('crypto');

const RESERVED_SLUGS = new Set([
  'new', 'create', 'edit', 'admin', 'api', 'results', 'export', 'preview', 'manage', 'login'
]);

const VALID_KINDS = new Set(['survey', 'poll']);
const VALID_STATUSES = new Set(['draft', 'published', 'closed']);
const VALID_VISIBILITIES = new Set(['public', 'unlisted']);
const VALID_ACCESS_MODES = new Set(['anonymous', 'login_required']);
const VALID_SHOW_RESULTS = new Set(['never', 'after_submit', 'always']);
const VALID_THEMES = new Set(['yunqi', 'paper', 'editorial', 'minimal', 'custom']);
const VALID_BLOCK_TYPES = new Set([
  'single', 'multiple', 'dropdown', 'text', 'textarea', 'rating', 'section', 'html'
]);

const TEXT_PATTERNS = {
  email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  url: /^https?:\/\/[^\s/$.?#].[^\s]*$/i,
  number: /^-?\d+(?:\.\d+)?$/,
  mc_username: /^[A-Za-z0-9_]{3,16}$/
};

function sanitizeSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

function genId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function parseTimestamp(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeOptions(rawOptions, fallbackPrefix) {
  if (!Array.isArray(rawOptions)) return [];
  const seenIds = new Set();
  const list = [];
  for (let i = 0; i < Math.min(rawOptions.length, 60); i++) {
    const item = rawOptions[i];
    const rawLabel = typeof item === 'string' ? item : (item && typeof item.label === 'string' ? item.label : '');
    const label = rawLabel.trim().slice(0, 200);
    if (!label) continue;
    let id = (item && typeof item.id === 'string' ? item.id : '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (!id || seenIds.has(id)) id = `${fallbackPrefix}_${i + 1}`;
    seenIds.add(id);
    const desc = (item && typeof item.description === 'string') ? item.description.trim().slice(0, 400) : '';
    list.push({ id, label, description: desc });
  }
  return list;
}

function normalizeQuestion(raw, index, seenIds) {
  if (!raw || typeof raw !== 'object') return null;
  const type = VALID_BLOCK_TYPES.has(raw.type) ? raw.type : 'single';
  let id = typeof raw.id === 'string' ? raw.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
  if (!id || seenIds.has(id)) id = `q_${index + 1}_${crypto.randomBytes(2).toString('hex')}`;
  seenIds.add(id);

  const isDisplayOnly = type === 'section' || type === 'html';
  const title = String(raw.title || '').trim().slice(0, 240);
  const description = String(raw.description || '').trim().slice(0, 2000);
  const required = isDisplayOnly ? false : Boolean(raw.required);
  const custom_html = typeof raw.custom_html === 'string' ? raw.custom_html.slice(0, 80000) : '';
  const custom_css = typeof raw.custom_css === 'string' ? raw.custom_css.slice(0, 80000) : '';
  const cfg = (raw.config && typeof raw.config === 'object') ? raw.config : {};

  let normalizedConfig = {};
  if (type === 'single') {
    const options = normalizeOptions(cfg.options, 'opt');
    normalizedConfig = {
      options,
      allow_other: Boolean(cfg.allow_other),
      layout: cfg.layout === 'grid' ? 'grid' : 'list'
    };
  } else if (type === 'multiple') {
    const options = normalizeOptions(cfg.options, 'opt');
    const minSelect = clampInt(cfg.min_select, 0, Math.max(options.length + (cfg.allow_other ? 1 : 0), 60), 0);
    const maxSelect = clampInt(cfg.max_select, 0, 60, 0);
    normalizedConfig = {
      options,
      allow_other: Boolean(cfg.allow_other),
      min_select: minSelect,
      max_select: maxSelect > 0 && maxSelect < minSelect ? minSelect : maxSelect,
      layout: cfg.layout === 'grid' ? 'grid' : 'list'
    };
  } else if (type === 'dropdown') {
    const options = normalizeOptions(cfg.options, 'opt');
    normalizedConfig = {
      options,
      placeholder: String(cfg.placeholder || '请选择一项').trim().slice(0, 120)
    };
  } else if (type === 'text') {
    const pattern = ['none', 'email', 'url', 'number', 'mc_username', 'regex'].includes(cfg.pattern)
      ? cfg.pattern : 'none';
    const minLen = clampInt(cfg.min_length, 0, 500, 0);
    const maxLen = clampInt(cfg.max_length, 1, 500, 200);
    normalizedConfig = {
      placeholder: String(cfg.placeholder || '').trim().slice(0, 160),
      min_length: Math.min(minLen, maxLen),
      max_length: maxLen,
      pattern,
      custom_regex: pattern === 'regex' ? String(cfg.custom_regex || '').slice(0, 200) : ''
    };
  } else if (type === 'textarea') {
    const minLen = clampInt(cfg.min_length, 0, 5000, 0);
    const maxLen = clampInt(cfg.max_length, 1, 5000, 1000);
    normalizedConfig = {
      placeholder: String(cfg.placeholder || '').trim().slice(0, 160),
      min_length: Math.min(minLen, maxLen),
      max_length: maxLen,
      rows: clampInt(cfg.rows, 2, 12, 4)
    };
  } else if (type === 'rating') {
    const minVal = clampInt(cfg.min, 0, 5, 1);
    const maxVal = clampInt(cfg.max, minVal + 1, 10, 5);
    const style = ['numeric', 'stars', 'likert'].includes(cfg.style) ? cfg.style : 'numeric';
    normalizedConfig = {
      min: minVal,
      max: maxVal,
      step: 1,
      style,
      min_label: String(cfg.min_label || '').trim().slice(0, 40),
      max_label: String(cfg.max_label || '').trim().slice(0, 40)
    };
  } else if (type === 'section') {
    normalizedConfig = {
      divider: cfg.divider !== false,
      badge: String(cfg.badge || '').trim().slice(0, 40)
    };
  } else if (type === 'html') {
    normalizedConfig = {
      framed: cfg.framed !== false
    };
  }

  return {
    id,
    type,
    title: title || (type === 'html' ? '' : `未命名题目 ${index + 1}`),
    description,
    required,
    custom_html,
    custom_css,
    config: normalizedConfig
  };
}

function validateSurveyPayload(body, existing = null) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: '请求体格式错误' };
  }

  const title = String(body.title !== undefined ? body.title : (existing ? existing.title : '')).trim();
  if (!title || title.length > 160) {
    return { ok: false, error: '问卷标题必填，且不超过 160 字' };
  }

  let slug = body.slug !== undefined ? sanitizeSlug(body.slug) : (existing ? existing.slug : '');
  if (!slug) {
    slug = 'survey-' + Date.now().toString(36);
  }
  if (slug.length < 2 || slug.length > 64) {
    return { ok: false, error: '访问标识（slug）需为 2–64 位小写字母、数字或短横线' };
  }
  if (RESERVED_SLUGS.has(slug)) {
    return { ok: false, error: `访问标识 "${slug}" 为保留字，请更换` };
  }

  const kind = VALID_KINDS.has(body.kind) ? body.kind : (existing ? existing.kind : 'survey');
  const status = VALID_STATUSES.has(body.status) ? body.status : (existing ? existing.status : 'draft');
  const visibility = VALID_VISIBILITIES.has(body.visibility) ? body.visibility : (existing ? existing.visibility : 'public');
  const access_mode = VALID_ACCESS_MODES.has(body.access_mode) ? body.access_mode : (existing ? existing.access_mode : 'anonymous');
  const allow_duplicate = body.allow_duplicate !== undefined ? (body.allow_duplicate ? 1 : 0) : (existing ? existing.allow_duplicate : 0);
  const max_responses = clampInt(body.max_responses !== undefined ? body.max_responses : (existing ? existing.max_responses : 0), 0, 1000000, 0);
  const start_at = body.start_at !== undefined ? parseTimestamp(body.start_at) : (existing ? existing.start_at : null);
  const end_at = body.end_at !== undefined ? parseTimestamp(body.end_at) : (existing ? existing.end_at : null);

  if (start_at && end_at && end_at <= start_at) {
    return { ok: false, error: '截止时间必须晚于开始时间' };
  }

  const show_results = VALID_SHOW_RESULTS.has(body.show_results) ? body.show_results : (existing ? existing.show_results : 'after_submit');
  const theme_preset = VALID_THEMES.has(body.theme_preset) ? body.theme_preset : (existing ? existing.theme_preset : 'yunqi');

  const rawQuestions = body.questions !== undefined ? body.questions : (existing ? existing.questions : []);
  if (!Array.isArray(rawQuestions)) {
    return { ok: false, error: '题目列表必须是数组' };
  }
  if (rawQuestions.length > 100) {
    return { ok: false, error: '单份问卷最多包含 100 个区块/题目' };
  }

  const seenIds = new Set();
  const questions = [];
  for (let i = 0; i < rawQuestions.length; i++) {
    const q = normalizeQuestion(rawQuestions[i], i, seenIds);
    if (!q) continue;
    if ((q.type === 'single' || q.type === 'multiple' || q.type === 'dropdown') && q.config.options.length < 1) {
      return { ok: false, error: `题目「${q.title}」至少需要 1 个选项` };
    }
    if (q.type === 'text' && q.config.pattern === 'regex' && q.config.custom_regex) {
      try {
        new RegExp(q.config.custom_regex);
      } catch {
        return { ok: false, error: `题目「${q.title}」的自定义正则表达式语法无效` };
      }
    }
    questions.push(q);
  }

  if (status === 'published' && questions.filter(q => q.type !== 'section' && q.type !== 'html').length === 0) {
    return { ok: false, error: '发布问卷前请至少添加 1 道可作答题目' };
  }

  return {
    ok: true,
    data: {
      slug,
      title,
      subtitle: String(body.subtitle !== undefined ? body.subtitle : (existing ? existing.subtitle : '')).trim().slice(0, 200),
      description: String(body.description !== undefined ? body.description : (existing ? existing.description : '')).trim().slice(0, 4000),
      kind,
      status,
      visibility,
      access_mode,
      allow_duplicate,
      max_responses,
      start_at,
      end_at,
      show_results,
      submit_label: String(body.submit_label !== undefined ? body.submit_label : (existing ? existing.submit_label : '提交答卷')).trim().slice(0, 40) || '提交答卷',
      thank_you_title: String(body.thank_you_title !== undefined ? body.thank_you_title : (existing ? existing.thank_you_title : '感谢参与')).trim().slice(0, 120) || '感谢参与',
      thank_you_message: String(body.thank_you_message !== undefined ? body.thank_you_message : (existing ? existing.thank_you_message : '您的答卷已妥善收录。')).trim().slice(0, 2000),
      thank_you_html: typeof (body.thank_you_html !== undefined ? body.thank_you_html : (existing ? existing.thank_you_html : '')) === 'string'
        ? (body.thank_you_html !== undefined ? body.thank_you_html : existing.thank_you_html).slice(0, 80000) : '',
      custom_css: typeof (body.custom_css !== undefined ? body.custom_css : (existing ? existing.custom_css : '')) === 'string'
        ? (body.custom_css !== undefined ? body.custom_css : existing.custom_css).slice(0, 120000) : '',
      header_html: typeof (body.header_html !== undefined ? body.header_html : (existing ? existing.header_html : '')) === 'string'
        ? (body.header_html !== undefined ? body.header_html : existing.header_html).slice(0, 120000) : '',
      footer_html: typeof (body.footer_html !== undefined ? body.footer_html : (existing ? existing.footer_html : '')) === 'string'
        ? (body.footer_html !== undefined ? body.footer_html : existing.footer_html).slice(0, 120000) : '',
      theme_preset,
      questions
    }
  };
}

function validateSubmissionAnswers(survey, rawAnswers) {
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) {
    return { ok: false, error: '答卷格式无效', fieldErrors: {} };
  }

  const normalized = {};
  const fieldErrors = {};

  for (const q of survey.questions) {
    if (q.type === 'section' || q.type === 'html') continue;
    const raw = rawAnswers[q.id];
    const cfg = q.config || {};

    if (q.type === 'single' || q.type === 'dropdown') {
      const optionIds = new Set((cfg.options || []).map(o => o.id));
      let selected = '';
      let otherText = '';

      if (typeof raw === 'string') {
        selected = raw.trim();
      } else if (raw && typeof raw === 'object') {
        selected = String(raw.value || '').trim();
        otherText = String(raw.other || '').trim().slice(0, 300);
      }

      if (!selected) {
        if (q.required) fieldErrors[q.id] = '此题为必选题，请选择一项';
        continue;
      }

      if (selected === '__other__' && q.type === 'single' && cfg.allow_other) {
        if (!otherText) {
          fieldErrors[q.id] = '选择「其他」时请填写补充说明';
          continue;
        }
        normalized[q.id] = { value: '__other__', other: otherText };
      } else if (!optionIds.has(selected)) {
        fieldErrors[q.id] = '所选选项不存在';
      } else {
        normalized[q.id] = selected;
      }
    } else if (q.type === 'multiple') {
      const optionIds = new Set((cfg.options || []).map(o => o.id));
      let values = [];
      let otherText = '';

      if (Array.isArray(raw)) {
        values = raw.map(v => String(v || '').trim()).filter(Boolean);
      } else if (raw && typeof raw === 'object' && Array.isArray(raw.values)) {
        values = raw.values.map(v => String(v || '').trim()).filter(Boolean);
        otherText = String(raw.other || '').trim().slice(0, 300);
      }

      values = [...new Set(values)];

      if (values.length === 0) {
        if (q.required) fieldErrors[q.id] = '此题为必选题，请至少选择一项';
        continue;
      }

      let invalid = false;
      for (const v of values) {
        if (v === '__other__' && cfg.allow_other) continue;
        if (!optionIds.has(v)) {
          invalid = true;
          break;
        }
      }
      if (invalid) {
        fieldErrors[q.id] = '包含无效选项';
        continue;
      }
      if (values.includes('__other__') && !otherText) {
        fieldErrors[q.id] = '勾选「其他」时请填写补充说明';
        continue;
      }
      if (cfg.min_select > 0 && values.length < cfg.min_select) {
        fieldErrors[q.id] = `请至少选择 ${cfg.min_select} 项`;
        continue;
      }
      if (cfg.max_select > 0 && values.length > cfg.max_select) {
        fieldErrors[q.id] = `最多只能选择 ${cfg.max_select} 项`;
        continue;
      }

      normalized[q.id] = otherText ? { values, other: otherText } : values;
    } else if (q.type === 'text' || q.type === 'textarea') {
      const text = typeof raw === 'string' ? raw.trim() : (raw === null || raw === undefined ? '' : String(raw).trim());
      if (!text) {
        if (q.required) fieldErrors[q.id] = '此题为必填项';
        continue;
      }
      if (cfg.min_length > 0 && text.length < cfg.min_length) {
        fieldErrors[q.id] = `内容至少需要 ${cfg.min_length} 个字符`;
        continue;
      }
      if (cfg.max_length > 0 && text.length > cfg.max_length) {
        fieldErrors[q.id] = `内容不能超过 ${cfg.max_length} 个字符`;
        continue;
      }
      if (q.type === 'text' && cfg.pattern && cfg.pattern !== 'none') {
        if (cfg.pattern === 'regex' && cfg.custom_regex) {
          try {
            if (!new RegExp(cfg.custom_regex).test(text)) {
              fieldErrors[q.id] = '输入格式不符合要求';
              continue;
            }
          } catch {}
        } else if (TEXT_PATTERNS[cfg.pattern] && !TEXT_PATTERNS[cfg.pattern].test(text)) {
          const hints = {
            email: '请输入有效的电子邮箱地址',
            url: '请输入以 http:// 或 https:// 开头的有效链接',
            number: '请输入有效的数字',
            mc_username: '请输入有效的 Minecraft 用户名（3–16 位字母、数字或下划线）'
          };
          fieldErrors[q.id] = hints[cfg.pattern] || '输入格式不正确';
          continue;
        }
      }
      normalized[q.id] = text;
    } else if (q.type === 'rating') {
      if (raw === null || raw === undefined || raw === '') {
        if (q.required) fieldErrors[q.id] = '请为此题打分';
        continue;
      }
      const num = Number(raw);
      const min = Number.isFinite(cfg.min) ? cfg.min : 1;
      const max = Number.isFinite(cfg.max) ? cfg.max : 5;
      if (!Number.isInteger(num) || num < min || num > max) {
        fieldErrors[q.id] = `评分必须在 ${min} 至 ${max} 之间的整数`;
        continue;
      }
      normalized[q.id] = num;
    }
  }

  const errorKeys = Object.keys(fieldErrors);
  if (errorKeys.length > 0) {
    return {
      ok: false,
      error: fieldErrors[errorKeys[0]] || '请检查未完成或格式有误的题目',
      fieldErrors
    };
  }

  return { ok: true, answers: normalized };
}

module.exports = {
  genId,
  sanitizeSlug,
  validateSurveyPayload,
  validateSubmissionAnswers
};
