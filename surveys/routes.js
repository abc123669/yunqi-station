'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { compileSurveyPresentation } = require('./sanitizer');
const { validateSurveyPayload, validateSubmissionAnswers } = require('./validator');
const { createRewardEngine } = require('./rewards');
const { getSurveyLifecycle } = require('./store');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const HASH_SALT = process.env.SESSION_SECRET || 'yunqi-survey-default-salt';

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try { out[key] = decodeURIComponent(val); } catch { out[key] = val; }
  }
  return out;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || (req.socket && req.socket.remoteAddress) || '0.0.0.0';
}

function hashValue(val) {
  return crypto.createHmac('sha256', HASH_SALT).update(String(val)).digest('hex').slice(0, 32);
}

function getRespondentIdentity(req) {
  const ipHash = hashValue('ip:' + getClientIp(req));
  const communityUser = (req.session && req.session.communityUser && req.session.communityUser.username) || null;
  if (communityUser) {
    return {
      isAnonymous: false,
      username: communityUser,
      respondentKey: 'u:' + communityUser.toLowerCase(),
      ipHash,
      clientToken: null
    };
  }
  const cookies = parseCookies(req.headers.cookie);
  let cid = cookies.yq_sv_cid;
  let needSetCookie = false;
  if (!cid || !/^[a-zA-Z0-9_-]{12,64}$/.test(cid)) {
    cid = crypto.randomBytes(16).toString('hex');
    needSetCookie = true;
  }
  return {
    isAnonymous: true,
    username: null,
    respondentKey: 'a:' + hashValue('cid:' + cid),
    ipHash,
    clientToken: cid,
    needSetCookie
  };
}

function setClientTokenCookie(res, token) {
  const attrs = [
    `yq_sv_cid=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=31536000'
  ];
  res.append('Set-Cookie', attrs.join('; '));
}

function registerSurveyRoutes(app, store, db) {
  const rewardEngine = createRewardEngine(db || store.db);
  const isAdmin = req => Boolean(req.session && req.session.admin === true);

  function requireAdminApi(req, res, next) {
    if (isAdmin(req)) return next();
    return res.status(401).json({ ok: false, error: '需要管理员登录权限' });
  }

  function requireAdminPage(req, res, next) {
    if (isAdmin(req)) return next();
    return res.redirect('/admin/login');
  }

  const submitLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: '提交请求过于频繁，请稍后再试' }
  });

  // ═══════════════════════════════════════════════════════════
  // 1. Page Routes
  // ═══════════════════════════════════════════════════════════

  app.get('/surveys', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'surveys.html'));
  });

  app.get('/survey/:slug', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'survey.html'));
  });

  app.get('/survey/:slug/results', (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'survey.html'));
  });

  app.get('/admin/surveys', requireAdminPage, (req, res) => {
    res.sendFile(path.join(__dirname, 'views', 'survey-admin.html'));
  });

  // ═══════════════════════════════════════════════════════════
  // 2. Public Survey APIs
  // ═══════════════════════════════════════════════════════════

  // Check if current session has admin privileges (read-only status hint for UI links)
  app.get('/api/surveys/session', (req, res) => {
    res.json({
      ok: true,
      isAdmin: isAdmin(req),
      username: (req.session && req.session.communityUser && req.session.communityUser.username) || null
    });
  });

  // List public surveys & polls
  app.get('/api/surveys', (req, res) => {
    try {
      const identity = getRespondentIdentity(req);
      const now = Date.now();
      const rows = store.listPublicSurveys();
      const list = rows.map(s => {
        const count = s.response_count || 0;
        const lifecycle = getSurveyLifecycle(s, count, now);
        const alreadySubmitted = store.hasSubmitted(s.id, identity.respondentKey, identity.ipHash, identity.isAnonymous)
          || Boolean(req.session && req.session.submittedSurveys && req.session.submittedSurveys[s.id]);
        const answerableCount = s.questions.filter(q => q.type !== 'section' && q.type !== 'html').length;

        return {
          id: s.id,
          slug: s.slug,
          title: s.title,
          subtitle: s.subtitle,
          description: s.description,
          kind: s.kind,
          status: s.status,
          lifecycle,
          access_mode: s.access_mode,
          allow_duplicate: s.allow_duplicate,
          max_responses: s.max_responses,
          start_at: s.start_at,
          end_at: s.end_at,
          show_results: s.show_results,
          question_count: answerableCount,
          response_count: count,
          already_submitted: alreadySubmitted,
          published_at: s.published_at || s.updated_at,
          has_custom_theme: Boolean((s.custom_css && s.custom_css.trim()) || (s.header_html && s.header_html.trim()))
        };
      });
      res.json({ ok: true, surveys: list, isAdmin: isAdmin(req) });
    } catch (e) {
      console.error('[Surveys] list public error:', e);
      res.status(500).json({ ok: false, error: '加载问卷列表失败' });
    }
  });

  // Get single survey for filling (with server-compiled scoped CSS & sanitized HTML)
  app.get('/api/surveys/:slug', (req, res) => {
    try {
      const survey = store.getSurveyBySlug(req.params.slug);
      if (!survey) return res.status(404).json({ ok: false, error: '未找到该问卷' });

      const adminViewing = isAdmin(req);
      if (survey.status === 'draft' && !adminViewing) {
        return res.status(404).json({ ok: false, error: '该问卷尚未发布' });
      }

      const identity = getRespondentIdentity(req);
      const count = survey.response_count || 0;
      const lifecycle = getSurveyLifecycle(survey, count);
      const alreadySubmitted = store.hasSubmitted(survey.id, identity.respondentKey, identity.ipHash, identity.isAnonymous)
        || Boolean(req.session && req.session.submittedSurveys && req.session.submittedSurveys[survey.id]);

      const canViewResults = adminViewing
        || survey.show_results === 'always'
        || (survey.show_results === 'after_submit' && alreadySubmitted);

      let canSubmit = lifecycle.open;
      let blockReason = lifecycle.open ? '' : lifecycle.label;

      if (canSubmit && survey.access_mode === 'login_required' && !identity.username) {
        canSubmit = false;
        blockReason = 'need_login';
      } else if (canSubmit && !survey.allow_duplicate && alreadySubmitted) {
        canSubmit = false;
        blockReason = 'already_submitted';
      }

      const compiled = compileSurveyPresentation(survey, '#yqSurveyRoot');

      res.json({
        ok: true,
        survey: {
          id: survey.id,
          slug: survey.slug,
          title: survey.title,
          subtitle: survey.subtitle,
          description: survey.description,
          kind: survey.kind,
          status: survey.status,
          visibility: survey.visibility,
          access_mode: survey.access_mode,
          allow_duplicate: survey.allow_duplicate,
          max_responses: survey.max_responses,
          start_at: survey.start_at,
          end_at: survey.end_at,
          show_results: survey.show_results,
          submit_label: survey.submit_label,
          thank_you_title: survey.thank_you_title,
          thank_you_message: survey.thank_you_message,
          thank_you_html_safe: compiled.thank_you_html_safe,
          header_html_safe: compiled.header_html_safe,
          footer_html_safe: compiled.footer_html_safe,
          scoped_css: compiled.scoped_css,
          theme_preset: survey.theme_preset,
          questions: compiled.questions.map(q => ({
            id: q.id,
            type: q.type,
            title: q.title,
            description: q.description,
            required: q.required,
            custom_html_safe: q.custom_html_safe,
            config: q.config
          })),
          response_count: count,
          published_at: survey.published_at || survey.updated_at
        },
        state: {
          lifecycle,
          canSubmit,
          blockReason,
          alreadySubmitted,
          canViewResults,
          currentUser: identity.username,
          isAdmin: adminViewing
        }
      });
    } catch (e) {
      console.error('[Surveys] get public survey error:', e);
      res.status(500).json({ ok: false, error: '读取问卷失败' });
    }
  });

  // Submit survey response
  app.post('/api/surveys/:slug/submit', submitLimiter, async (req, res) => {
    try {
      const survey = store.getSurveyBySlug(req.params.slug);
      if (!survey) return res.status(404).json({ ok: false, error: '未找到该问卷' });

      const count = survey.response_count || 0;
      const lifecycle = getSurveyLifecycle(survey, count);
      if (!lifecycle.open) {
        return res.status(403).json({ ok: false, error: `当前问卷${lifecycle.label}，暂不可提交`, state: lifecycle.state });
      }

      const identity = getRespondentIdentity(req);
      if (survey.access_mode === 'login_required' && !identity.username) {
        return res.status(401).json({ ok: false, error: '该问卷要求登录后填写', needLogin: true });
      }

      if (!survey.allow_duplicate) {
        const dup = store.hasSubmitted(survey.id, identity.respondentKey, identity.ipHash, identity.isAnonymous)
          || Boolean(req.session && req.session.submittedSurveys && req.session.submittedSurveys[survey.id]);
        if (dup) {
          return res.status(409).json({ ok: false, error: '您已提交过此问卷，请勿重复提交', alreadySubmitted: true });
        }
      }

      const body = req.body || {};
      const validation = validateSubmissionAnswers(survey, body.answers);
      if (!validation.ok) {
        return res.status(400).json({ ok: false, error: validation.error, fieldErrors: validation.fieldErrors });
      }

      const record = store.insertResponse({
        surveyId: survey.id,
        respondentUser: identity.username,
        respondentKey: identity.respondentKey,
        ipHash: identity.ipHash,
        userAgent: req.headers['user-agent'] || '',
        answers: validation.answers,
        durationMs: body.durationMs || 0
      });

      if (identity.isAnonymous && identity.needSetCookie && identity.clientToken) {
        setClientTokenCookie(res, identity.clientToken);
      }

      if (req.session) {
        req.session.submittedSurveys = req.session.submittedSurveys || {};
        req.session.submittedSurveys[survey.id] = record.submitted_at;
      }

      const canViewResults = isAdmin(req)
        || survey.show_results === 'always'
        || survey.show_results === 'after_submit';

      const compiled = compileSurveyPresentation(survey, '#yqSurveyRoot');

      let reward;
      try {
        reward=await rewardEngine.grantForSubmission(survey,record,identity.username,validation.answers);
      }catch(err){
        console.error('[Surveys] reward status unavailable',record.id,err.code||err.name);
        reward={status:'unknown',message:'答卷已保存，奖励状态请联系管理员核对。'};
      }
      const thankYouMessage = (reward && reward.message)
        ? (reward.message + (canViewResults?' 点击下方按钮可直接查看大家目前的投票统计。':''))
        : survey.thank_you_message;

      res.status(201).json({
        ok: true,
        responseId: record.id,
        submittedAt: record.submitted_at,
        canViewResults,
        reward,
        thankYou: {
          title: survey.thank_you_title,
          message: thankYouMessage,
          html_safe: compiled.thank_you_html_safe
        }
      });
    } catch (e) {
      console.error('[Surveys] submit error:', e);
      res.status(500).json({ ok: false, error: '提交答卷失败，请稍后重试' });
    }
  });

  // Public aggregated results
  app.get('/api/surveys/:slug/results', (req, res) => {
    try {
      const survey = store.getSurveyBySlug(req.params.slug);
      if (!survey) return res.status(404).json({ ok: false, error: '未找到该问卷' });

      const adminViewing = isAdmin(req);
      if (survey.status === 'draft' && !adminViewing) {
        return res.status(404).json({ ok: false, error: '该问卷尚未发布' });
      }

      const identity = getRespondentIdentity(req);
      const alreadySubmitted = store.hasSubmitted(survey.id, identity.respondentKey, identity.ipHash, identity.isAnonymous)
        || Boolean(req.session && req.session.submittedSurveys && req.session.submittedSurveys[survey.id]);

      const allowed = adminViewing
        || survey.show_results === 'always'
        || (survey.show_results === 'after_submit' && alreadySubmitted);

      if (!allowed) {
        const msg = survey.show_results === 'after_submit'
          ? '请先完成提交后再查看统计结果'
          : '该问卷未公开统计结果';
        return res.status(403).json({ ok: false, error: msg });
      }

      const analytics = store.computeAnalytics(survey, { includeTextSamples: adminViewing });
      res.json({ ok: true, analytics });
    } catch (e) {
      console.error('[Surveys] public results error:', e);
      res.status(500).json({ ok: false, error: '加载统计结果失败' });
    }
  });

  // ═══════════════════════════════════════════════════════════
  // 3. Admin Survey APIs (Strictly require req.session.admin)
  // ═══════════════════════════════════════════════════════════

  const adminRouter = express.Router();
  adminRouter.use(requireAdminApi);

  // List all surveys (draft, published, closed, unlisted)
  adminRouter.get('/', (req, res) => {
    try {
      const now = Date.now();
      const surveys = store.listAllSurveys().map(s => ({
        ...s,
        lifecycle: getSurveyLifecycle(s, s.response_count || 0, now)
      }));
      res.json({ ok: true, surveys });
    } catch (e) {
      console.error('[SurveysAdmin] list error:', e);
      res.status(500).json({ ok: false, error: '读取问卷列表失败' });
    }
  });

  // Live preview compiler (exact same sanitizer + CSS scoper as live page)
  adminRouter.post('/preview-compile', (req, res) => {
    try {
      const body = req.body || {};
      const scope = (typeof body.scope === 'string' && /^#[a-zA-Z][a-zA-Z0-9_-]{1,40}$/.test(body.scope))
        ? body.scope
        : '#yqPreviewRoot';
      const compiled = compileSurveyPresentation({
        id: body.id || 'preview',
        custom_css: typeof body.custom_css === 'string' ? body.custom_css : '',
        header_html: typeof body.header_html === 'string' ? body.header_html : '',
        footer_html: typeof body.footer_html === 'string' ? body.footer_html : '',
        thank_you_html: typeof body.thank_you_html === 'string' ? body.thank_you_html : '',
        questions: Array.isArray(body.questions) ? body.questions : []
      }, scope);
      res.json({ ok: true, compiled });
    } catch (e) {
      res.status(400).json({ ok: false, error: '预览编译失败: ' + e.message });
    }
  });

  // Get single survey raw definition
  adminRouter.get('/:id', (req, res) => {
    const survey = store.getSurveyById(req.params.id);
    if (!survey) return res.status(404).json({ ok: false, error: '问卷不存在' });
    res.json({
      ok: true,
      survey: {
        ...survey,
        lifecycle: getSurveyLifecycle(survey, survey.response_count || 0)
      }
    });
  });

  // Create survey
  adminRouter.post('/', (req, res) => {
    const validated = validateSurveyPayload(req.body);
    if (!validated.ok) return res.status(400).json({ ok: false, error: validated.error });
    if (store.isSlugTaken(validated.data.slug)) {
      return res.status(409).json({ ok: false, error: `访问标识 "${validated.data.slug}" 已被其他问卷占用` });
    }
    try {
      const created = store.createSurvey(validated.data);
      res.status(201).json({ ok: true, survey: created });
    } catch (e) {
      console.error('[SurveysAdmin] create error:', e);
      res.status(500).json({ ok: false, error: '创建问卷失败' });
    }
  });

  // Update survey
  adminRouter.put('/:id', (req, res) => {
    const existing = store.getSurveyById(req.params.id);
    if (!existing) return res.status(404).json({ ok: false, error: '问卷不存在' });

    const validated = validateSurveyPayload(req.body, existing);
    if (!validated.ok) return res.status(400).json({ ok: false, error: validated.error });
    if (store.isSlugTaken(validated.data.slug, existing.id)) {
      return res.status(409).json({ ok: false, error: `访问标识 "${validated.data.slug}" 已被其他问卷占用` });
    }
    try {
      const updated = store.updateSurvey(existing.id, validated.data, existing);
      res.json({ ok: true, survey: updated });
    } catch (e) {
      console.error('[SurveysAdmin] update error:', e);
      res.status(500).json({ ok: false, error: '保存问卷失败' });
    }
  });

  // Change status (draft / published / closed)
  adminRouter.patch('/:id/status', (req, res) => {
    const existing = store.getSurveyById(req.params.id);
    if (!existing) return res.status(404).json({ ok: false, error: '问卷不存在' });
    const status = req.body && req.body.status;
    if (!['draft', 'published', 'closed'].includes(status)) {
      return res.status(400).json({ ok: false, error: '无效的状态值' });
    }
    if (status === 'published' && existing.questions.filter(q => q.type !== 'section' && q.type !== 'html').length === 0) {
      return res.status(400).json({ ok: false, error: '发布前请至少添加 1 道可作答题目' });
    }
    const updated = store.setSurveyStatus(existing.id, status);
    res.json({ ok: true, survey: updated });
  });

  // Duplicate survey
  adminRouter.post('/:id/duplicate', (req, res) => {
    const duplicated = store.duplicateSurvey(req.params.id);
    if (!duplicated) return res.status(404).json({ ok: false, error: '问卷不存在' });
    res.status(201).json({ ok: true, survey: duplicated });
  });

  // Delete survey
  adminRouter.delete('/:id', (req, res) => {
    const deleted = store.deleteSurvey(req.params.id);
    if (!deleted) return res.status(404).json({ ok: false, error: '问卷不存在' });
    res.json({ ok: true });
  });

  // Admin full analytics (includes free-text samples)
  adminRouter.get('/:id/analytics', (req, res) => {
    const survey = store.getSurveyById(req.params.id);
    if (!survey) return res.status(404).json({ ok: false, error: '问卷不存在' });
    const analytics = store.computeAnalytics(survey, { includeTextSamples: true });
    res.json({ ok: true, analytics });
  });

  // Paginated response details
  adminRouter.get('/:id/responses', (req, res) => {
    const survey = store.getSurveyById(req.params.id);
    if (!survey) return res.status(404).json({ ok: false, error: '问卷不存在' });
    const data = store.listResponses(survey.id, req.query.page, req.query.limit);
    res.json({ ok: true, ...data, questions: survey.questions });
  });

  // Delete single response
  adminRouter.delete('/:id/responses/:responseId', (req, res) => {
    const ok = store.deleteResponse(req.params.id, req.params.responseId);
    if (!ok) return res.status(404).json({ ok: false, error: '答卷不存在' });
    res.json({ ok: true });
  });

  // Export responses as CSV or JSON
  adminRouter.get('/:id/export', (req, res) => {
    const survey = store.getSurveyById(req.params.id);
    if (!survey) return res.status(404).json({ ok: false, error: '问卷不存在' });

    const format = String(req.query.format || 'csv').toLowerCase();
    const safeName = survey.slug.replace(/[^a-zA-Z0-9_-]/g, '_') || 'survey';
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === 'json') {
      const payload = store.exportResponsesJson(survey);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${stamp}.json"`);
      return res.send(JSON.stringify(payload, null, 2));
    }

    const csv = store.exportResponsesCsv(survey);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${stamp}.csv"`);
    return res.send(csv);
  });

  // Admin: list and retry VIP rewards
  adminRouter.get('/:id/rewards', (req, res) => {
    try {
      res.json({ ok: true, rewards: rewardEngine.listRewards(req.params.id) });
    } catch (e) {
      res.status(500).json({ ok: false, error: '读取发奖记录失败' });
    }
  });

  adminRouter.post('/:id/rewards/:rewardId/retry', async (req, res) => {
    try {
      const r = await rewardEngine.retryReward(req.params.id, parseInt(req.params.rewardId, 10));
      if (!r.ok) return res.status(r.busy?409:502).json(r);
      res.json(r);
    } catch (e) {
      res.status(500).json({ ok: false, error: '补发失败' });
    }
  });

  app.use('/api/admin/surveys', adminRouter);
}

module.exports = { registerSurveyRoutes };
