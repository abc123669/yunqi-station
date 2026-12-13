'use strict';

const { genId, sanitizeSlug } = require('./validator');

function hydrateSurveyRow(row) {
  if (!row) return null;
  let questions = [];
  try {
    questions = JSON.parse(row.questions_json || '[]');
    if (!Array.isArray(questions)) questions = [];
  } catch {
    questions = [];
  }
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    kind: row.kind,
    status: row.status,
    visibility: row.visibility,
    access_mode: row.access_mode,
    allow_duplicate: Boolean(row.allow_duplicate),
    max_responses: row.max_responses,
    start_at: row.start_at,
    end_at: row.end_at,
    show_results: row.show_results,
    submit_label: row.submit_label,
    thank_you_title: row.thank_you_title,
    thank_you_message: row.thank_you_message,
    thank_you_html: row.thank_you_html,
    custom_css: row.custom_css,
    header_html: row.header_html,
    footer_html: row.footer_html,
    theme_preset: row.theme_preset,
    questions,
    created_at: row.created_at,
    updated_at: row.updated_at,
    published_at: row.published_at,
    response_count: row.response_count !== undefined ? row.response_count : undefined
  };
}

function getSurveyLifecycle(survey, responseCount, now = Date.now()) {
  if (survey.status === 'draft') return { open: false, state: 'draft', label: '草稿' };
  if (survey.status === 'closed') return { open: false, state: 'closed', label: '已关闭' };
  if (survey.start_at && now < survey.start_at) return { open: false, state: 'upcoming', label: '尚未开始' };
  if (survey.end_at && now > survey.end_at) return { open: false, state: 'ended', label: '已截止' };
  if (survey.max_responses > 0 && responseCount >= survey.max_responses) {
    return { open: false, state: 'full', label: '名额已满' };
  }
  return { open: true, state: 'open', label: '进行中' };
}

function createSurveyStore(db) {
  const stmts = {
    listPublic: db.prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM survey_responses r WHERE r.survey_id = s.id) AS response_count
      FROM surveys s
      WHERE s.status IN ('published', 'closed') AND s.visibility = 'public'
      ORDER BY CASE WHEN s.status = 'published' THEN 0 ELSE 1 END, COALESCE(s.published_at, s.updated_at) DESC
    `),
    listAll: db.prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM survey_responses r WHERE r.survey_id = s.id) AS response_count
      FROM surveys s
      ORDER BY s.updated_at DESC
    `),
    getById: db.prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM survey_responses r WHERE r.survey_id = s.id) AS response_count
      FROM surveys s WHERE s.id = ?
    `),
    getBySlug: db.prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM survey_responses r WHERE r.survey_id = s.id) AS response_count
      FROM surveys s WHERE s.slug = ?
    `),
    slugExists: db.prepare('SELECT id FROM surveys WHERE slug = ?'),
    insertSurvey: db.prepare(`
      INSERT INTO surveys (
        id, slug, title, subtitle, description, kind, status, visibility,
        access_mode, allow_duplicate, max_responses, start_at, end_at,
        show_results, submit_label, thank_you_title, thank_you_message,
        thank_you_html, custom_css, header_html, footer_html, theme_preset,
        questions_json, created_at, updated_at, published_at
      ) VALUES (
        @id, @slug, @title, @subtitle, @description, @kind, @status, @visibility,
        @access_mode, @allow_duplicate, @max_responses, @start_at, @end_at,
        @show_results, @submit_label, @thank_you_title, @thank_you_message,
        @thank_you_html, @custom_css, @header_html, @footer_html, @theme_preset,
        @questions_json, @created_at, @updated_at, @published_at
      )
    `),
    updateSurvey: db.prepare(`
      UPDATE surveys SET
        slug = @slug,
        title = @title,
        subtitle = @subtitle,
        description = @description,
        kind = @kind,
        status = @status,
        visibility = @visibility,
        access_mode = @access_mode,
        allow_duplicate = @allow_duplicate,
        max_responses = @max_responses,
        start_at = @start_at,
        end_at = @end_at,
        show_results = @show_results,
        submit_label = @submit_label,
        thank_you_title = @thank_you_title,
        thank_you_message = @thank_you_message,
        thank_you_html = @thank_you_html,
        custom_css = @custom_css,
        header_html = @header_html,
        footer_html = @footer_html,
        theme_preset = @theme_preset,
        questions_json = @questions_json,
        updated_at = @updated_at,
        published_at = @published_at
      WHERE id = @id
    `),
    updateStatus: db.prepare(`
      UPDATE surveys SET status = ?, updated_at = ?, published_at = COALESCE(published_at, ?) WHERE id = ?
    `),
    deleteSurvey: db.prepare('DELETE FROM surveys WHERE id = ?'),
    countResponses: db.prepare('SELECT COUNT(*) as cnt FROM survey_responses WHERE survey_id = ?'),
    hasSubmittedByKey: db.prepare('SELECT id, submitted_at FROM survey_responses WHERE survey_id = ? AND respondent_key = ? LIMIT 1'),
    hasSubmittedByIp: db.prepare('SELECT id, submitted_at FROM survey_responses WHERE survey_id = ? AND respondent_user IS NULL AND ip_hash = ? LIMIT 1'),
    insertResponse: db.prepare(`
      INSERT INTO survey_responses (
        id, survey_id, respondent_user, respondent_key, ip_hash, user_agent,
        answers_json, duration_ms, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    listResponsesPage: db.prepare(`
      SELECT id, survey_id, respondent_user, answers_json, duration_ms, submitted_at
      FROM survey_responses
      WHERE survey_id = ?
      ORDER BY submitted_at DESC
      LIMIT ? OFFSET ?
    `),
    listAllResponses: db.prepare(`
      SELECT id, survey_id, respondent_user, answers_json, duration_ms, submitted_at
      FROM survey_responses
      WHERE survey_id = ?
      ORDER BY submitted_at ASC
    `),
    deleteResponse: db.prepare('DELETE FROM survey_responses WHERE survey_id = ? AND id = ?'),
    clearResponses: db.prepare('DELETE FROM survey_responses WHERE survey_id = ?')
  };

  function ensureUniqueSlug(baseSlug, excludeId = null) {
    let candidate = sanitizeSlug(baseSlug) || 'survey-' + Date.now().toString(36);
    let suffix = 1;
    while (true) {
      const found = stmts.slugExists.get(candidate);
      if (!found || (excludeId && found.id === excludeId)) return candidate;
      suffix++;
      candidate = `${sanitizeSlug(baseSlug).slice(0, 56)}-${suffix}`;
    }
  }

  return {
    listPublicSurveys() {
      return stmts.listPublic.all().map(hydrateSurveyRow);
    },

    listAllSurveys() {
      return stmts.listAll.all().map(hydrateSurveyRow);
    },

    getSurveyById(id) {
      return hydrateSurveyRow(stmts.getById.get(id));
    },

    getSurveyBySlug(slug) {
      return hydrateSurveyRow(stmts.getBySlug.get(slug));
    },

    isSlugTaken(slug, excludeId = null) {
      const row = stmts.slugExists.get(slug);
      return Boolean(row && row.id !== excludeId);
    },

    createSurvey(data) {
      const now = Date.now();
      const id = genId('sv');
      const publishedAt = data.status === 'published' ? now : null;
      stmts.insertSurvey.run({
        id,
        slug: data.slug,
        title: data.title,
        subtitle: data.subtitle,
        description: data.description,
        kind: data.kind,
        status: data.status,
        visibility: data.visibility,
        access_mode: data.access_mode,
        allow_duplicate: data.allow_duplicate ? 1 : 0,
        max_responses: data.max_responses || 0,
        start_at: data.start_at,
        end_at: data.end_at,
        show_results: data.show_results,
        submit_label: data.submit_label,
        thank_you_title: data.thank_you_title,
        thank_you_message: data.thank_you_message,
        thank_you_html: data.thank_you_html,
        custom_css: data.custom_css,
        header_html: data.header_html,
        footer_html: data.footer_html,
        theme_preset: data.theme_preset,
        questions_json: JSON.stringify(data.questions),
        created_at: now,
        updated_at: now,
        published_at: publishedAt
      });
      return this.getSurveyById(id);
    },

    updateSurvey(id, data, existing) {
      const now = Date.now();
      const publishedAt = existing.published_at || (data.status === 'published' ? now : null);
      stmts.updateSurvey.run({
        id,
        slug: data.slug,
        title: data.title,
        subtitle: data.subtitle,
        description: data.description,
        kind: data.kind,
        status: data.status,
        visibility: data.visibility,
        access_mode: data.access_mode,
        allow_duplicate: data.allow_duplicate ? 1 : 0,
        max_responses: data.max_responses || 0,
        start_at: data.start_at,
        end_at: data.end_at,
        show_results: data.show_results,
        submit_label: data.submit_label,
        thank_you_title: data.thank_you_title,
        thank_you_message: data.thank_you_message,
        thank_you_html: data.thank_you_html,
        custom_css: data.custom_css,
        header_html: data.header_html,
        footer_html: data.footer_html,
        theme_preset: data.theme_preset,
        questions_json: JSON.stringify(data.questions),
        updated_at: now,
        published_at: publishedAt
      });
      return this.getSurveyById(id);
    },

    setSurveyStatus(id, status) {
      const now = Date.now();
      stmts.updateStatus.run(status, now, status === 'published' ? now : null, id);
      return this.getSurveyById(id);
    },

    duplicateSurvey(id) {
      const src = this.getSurveyById(id);
      if (!src) return null;
      const newSlug = ensureUniqueSlug(`${src.slug}-copy`);
      return this.createSurvey({
        ...src,
        slug: newSlug,
        title: `${src.title}（副本）`,
        status: 'draft',
        allow_duplicate: src.allow_duplicate ? 1 : 0
      });
    },

    deleteSurvey(id) {
      const info = stmts.deleteSurvey.run(id);
      return info.changes > 0;
    },

    countResponses(surveyId) {
      return stmts.countResponses.get(surveyId).cnt;
    },

    hasSubmitted(surveyId, respondentKey, ipHash, isAnonymous) {
      if (stmts.hasSubmittedByKey.get(surveyId, respondentKey)) return true;
      if (isAnonymous && ipHash && stmts.hasSubmittedByIp.get(surveyId, ipHash)) return true;
      return false;
    },

    insertResponse({ surveyId, respondentUser, respondentKey, ipHash, userAgent, answers, durationMs }) {
      const id = genId('rsp');
      const now = Date.now();
      stmts.insertResponse.run(
        id,
        surveyId,
        respondentUser || null,
        respondentKey,
        ipHash,
        String(userAgent || '').slice(0, 300),
        JSON.stringify(answers),
        Math.max(0, Math.min(86400000, parseInt(durationMs, 10) || 0)),
        now
      );
      return { id, submitted_at: now };
    },

    listResponses(surveyId, page = 1, limit = 25) {
      const safeLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
      const safePage = Math.max(1, parseInt(page, 10) || 1);
      const offset = (safePage - 1) * safeLimit;
      const total = stmts.countResponses.get(surveyId).cnt;
      const rows = stmts.listResponsesPage.all(surveyId, safeLimit, offset).map(r => ({
        id: r.id,
        respondent_user: r.respondent_user,
        answers: safeJsonParse(r.answers_json, {}),
        duration_ms: r.duration_ms,
        submitted_at: r.submitted_at
      }));
      return { total, page: safePage, limit: safeLimit, totalPages: Math.max(1, Math.ceil(total / safeLimit)), rows };
    },

    getAllResponses(surveyId) {
      return stmts.listAllResponses.all(surveyId).map(r => ({
        id: r.id,
        respondent_user: r.respondent_user,
        answers: safeJsonParse(r.answers_json, {}),
        duration_ms: r.duration_ms,
        submitted_at: r.submitted_at
      }));
    },

    deleteResponse(surveyId, responseId) {
      return stmts.deleteResponse.run(surveyId, responseId).changes > 0;
    },

    clearResponses(surveyId) {
      return stmts.clearResponses.run(surveyId).changes;
    },

    computeAnalytics(survey, { includeTextSamples = false } = {}) {
      const responses = this.getAllResponses(survey.id);
      const total = responses.length;
      const userSet = new Set();
      let anonymousCount = 0;
      let durationSum = 0;
      let durationCount = 0;
      const dailyMap = new Map();

      for (const r of responses) {
        if (r.respondent_user) userSet.add(r.respondent_user);
        else anonymousCount++;
        if (r.duration_ms > 0) {
          durationSum += r.duration_ms;
          durationCount++;
        }
        const day = formatLocalDate(r.submitted_at);
        dailyMap.set(day, (dailyMap.get(day) || 0) + 1);
      }

      const timeline = [...dailyMap.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, count]) => ({ date, count }));

      const questionStats = [];
      for (const q of survey.questions) {
        if (q.type === 'section' || q.type === 'html') continue;
        const cfg = q.config || {};
        let answered = 0;

        if (q.type === 'single' || q.type === 'dropdown') {
          const counts = new Map((cfg.options || []).map(o => [o.id, 0]));
          let otherCount = 0;
          const otherSamples = [];

          for (const r of responses) {
            const val = r.answers[q.id];
            if (!val) continue;
            answered++;
            if (typeof val === 'string') {
              if (counts.has(val)) counts.set(val, counts.get(val) + 1);
            } else if (val && typeof val === 'object' && val.value === '__other__') {
              otherCount++;
              if (includeTextSamples && val.other) otherSamples.push(val.other);
            }
          }

          const options = (cfg.options || []).map(o => {
            const count = counts.get(o.id) || 0;
            return {
              id: o.id,
              label: o.label,
              count,
              percent: answered > 0 ? round1((count / answered) * 100) : 0
            };
          });
          if (cfg.allow_other) {
            options.push({
              id: '__other__',
              label: '其他',
              count: otherCount,
              percent: answered > 0 ? round1((otherCount / answered) * 100) : 0,
              samples: includeTextSamples ? otherSamples.slice(0, 30) : []
            });
          }

          questionStats.push({ id: q.id, type: q.type, title: q.title, answered, options });
        } else if (q.type === 'multiple') {
          const counts = new Map((cfg.options || []).map(o => [o.id, 0]));
          let otherCount = 0;
          const otherSamples = [];
          let totalSelections = 0;

          for (const r of responses) {
            const raw = r.answers[q.id];
            const vals = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.values) ? raw.values : []);
            if (vals.length === 0) continue;
            answered++;
            for (const v of vals) {
              totalSelections++;
              if (v === '__other__') {
                otherCount++;
              } else if (counts.has(v)) {
                counts.set(v, counts.get(v) + 1);
              }
            }
            if (includeTextSamples && raw && typeof raw === 'object' && raw.other) {
              otherSamples.push(raw.other);
            }
          }

          const options = (cfg.options || []).map(o => {
            const count = counts.get(o.id) || 0;
            return {
              id: o.id,
              label: o.label,
              count,
              percent: answered > 0 ? round1((count / answered) * 100) : 0
            };
          });
          if (cfg.allow_other) {
            options.push({
              id: '__other__',
              label: '其他',
              count: otherCount,
              percent: answered > 0 ? round1((otherCount / answered) * 100) : 0,
              samples: includeTextSamples ? otherSamples.slice(0, 30) : []
            });
          }

          questionStats.push({ id: q.id, type: q.type, title: q.title, answered, totalSelections, options });
        } else if (q.type === 'rating') {
          const min = Number.isFinite(cfg.min) ? cfg.min : 1;
          const max = Number.isFinite(cfg.max) ? cfg.max : 5;
          const distMap = new Map();
          for (let score = min; score <= max; score++) distMap.set(score, 0);
          const scores = [];

          for (const r of responses) {
            const val = r.answers[q.id];
            if (typeof val !== 'number' || !Number.isFinite(val)) continue;
            answered++;
            scores.push(val);
            if (distMap.has(val)) distMap.set(val, distMap.get(val) + 1);
          }

          scores.sort((a, b) => a - b);
          const average = scores.length ? round2(scores.reduce((s, x) => s + x, 0) / scores.length) : 0;
          const median = scores.length
            ? (scores.length % 2 === 1
                ? scores[(scores.length - 1) / 2]
                : round2((scores[scores.length / 2 - 1] + scores[scores.length / 2]) / 2))
            : 0;

          const distribution = [];
          for (let score = min; score <= max; score++) {
            const count = distMap.get(score) || 0;
            distribution.push({
              score,
              count,
              percent: answered > 0 ? round1((count / answered) * 100) : 0
            });
          }

          questionStats.push({
            id: q.id,
            type: q.type,
            title: q.title,
            answered,
            min,
            max,
            min_label: cfg.min_label || '',
            max_label: cfg.max_label || '',
            average,
            median,
            distribution
          });
        } else if (q.type === 'text' || q.type === 'textarea') {
          let totalChars = 0;
          const samples = [];
          for (const r of responses) {
            const val = r.answers[q.id];
            if (typeof val !== 'string' || !val.trim()) continue;
            answered++;
            totalChars += val.length;
            if (includeTextSamples) {
              samples.push({
                response_id: r.id,
                user: r.respondent_user || '匿名访客',
                text: val,
                submitted_at: r.submitted_at
              });
            }
          }
          questionStats.push({
            id: q.id,
            type: q.type,
            title: q.title,
            answered,
            avgLength: answered > 0 ? Math.round(totalChars / answered) : 0,
            samples: includeTextSamples ? samples.reverse().slice(0, 50) : [],
            textHiddenInPublic: !includeTextSamples
          });
        }
      }

      return {
        surveyId: survey.id,
        slug: survey.slug,
        title: survey.title,
        kind: survey.kind,
        totalResponses: total,
        uniqueUsers: userSet.size,
        anonymousCount,
        avgDurationMs: durationCount > 0 ? Math.round(durationSum / durationCount) : 0,
        firstSubmittedAt: total > 0 ? responses[0].submitted_at : null,
        lastSubmittedAt: total > 0 ? responses[total - 1].submitted_at : null,
        timeline,
        questions: questionStats
      };
    },

    exportResponsesCsv(survey) {
      const responses = this.getAllResponses(survey.id);
      const answerable = survey.questions.filter(q => q.type !== 'section' && q.type !== 'html');
      const optionLabelMap = new Map();
      for (const q of answerable) {
        const map = new Map();
        for (const o of (q.config && q.config.options) || []) {
          map.set(o.id, o.label);
        }
        optionLabelMap.set(q.id, map);
      }

      const headers = ['答卷ID', '提交时间', '提交者', '耗时(秒)', ...answerable.map((q, idx) => `Q${idx + 1}. ${q.title}`)];
      const lines = [headers.map(csvCell).join(',')];

      for (const r of responses) {
        const cells = [
          r.id,
          formatLocalDateTime(r.submitted_at),
          r.respondent_user || '匿名访客',
          r.duration_ms ? (r.duration_ms / 1000).toFixed(1) : '0'
        ];
        for (const q of answerable) {
          cells.push(formatAnswerForExport(q, r.answers[q.id], optionLabelMap.get(q.id)));
        }
        lines.push(cells.map(csvCell).join(','));
      }

      // UTF-8 BOM for seamless Excel display of Chinese text
      return '\uFEFF' + lines.join('\r\n');
    },

    exportResponsesJson(survey) {
      const responses = this.getAllResponses(survey.id);
      const analytics = this.computeAnalytics(survey, { includeTextSamples: true });
      return {
        exported_at: new Date().toISOString(),
        survey: {
          id: survey.id,
          slug: survey.slug,
          title: survey.title,
          subtitle: survey.subtitle,
          kind: survey.kind,
          status: survey.status,
          questions: survey.questions
        },
        analytics,
        responses
      };
    }
  };
}

function safeJsonParse(str, fallback) {
  try { return JSON.parse(str); } catch { return fallback; }
}

function round1(n) { return Math.round(n * 10) / 10; }
function round2(n) { return Math.round(n * 100) / 100; }

function formatLocalDate(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatLocalDateTime(ts) {
  const d = new Date(ts);
  const h = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${formatLocalDate(ts)} ${h}:${mi}:${s}`;
}

function formatAnswerForExport(q, val, optMap) {
  if (val === undefined || val === null || val === '') return '';
  if (q.type === 'single' || q.type === 'dropdown') {
    if (typeof val === 'string') return optMap.get(val) || val;
    if (typeof val === 'object' && val.value === '__other__') return `其他：${val.other || ''}`;
  }
  if (q.type === 'multiple') {
    const vals = Array.isArray(val) ? val : (val && Array.isArray(val.values) ? val.values : []);
    const other = val && typeof val === 'object' ? val.other : '';
    return vals.map(v => v === '__other__' ? `其他：${other || ''}` : (optMap.get(v) || v)).join(' ; ');
  }
  return String(val);
}

function csvCell(value) {
  let s = String(value === null || value === undefined ? '' : value);
  // Protect spreadsheets from CSV formula injection
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

module.exports = {
  createSurveyStore,
  getSurveyLifecycle
};
