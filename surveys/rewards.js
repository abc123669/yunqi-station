'use strict';

const http = require('http');
const https = require('https');

const REWARD_SURVEY_SLUGS = new Set(['yunqi-season-roadmap']);
const EXTRA_FIELD_ID = 'q_extra';
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

function countEffectiveChars(raw) {
  const cleaned = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF\r\n\t\s]+/g, '')
    .trim();
  const chars = Array.from(cleaned);
  const uniqueCount = new Set(chars).size;
  return { length: chars.length, uniqueCount };
}

function decideVipDays(answers) {
  const extraVal = answers && typeof answers[EXTRA_FIELD_ID] === 'string' ? answers[EXTRA_FIELD_ID] : '';
  const stats = countEffectiveChars(extraVal);
  // 最后一个开放题有效字数大于 10 个字（且至少 4 种不同字符防纯刷字）给 5 天，否则给 3 天
  const qualifiedForFive = stats.length > 10 && stats.uniqueCount >= 4;
  return {
    days: qualifiedForFive ? 5 : 3,
    extraLength: stats.length,
    qualifiedForFive
  };
}

function callRewardBridge(username, days) {
  return new Promise((resolve, reject) => {
    const endpoint = (process.env.SURVEY_REWARD_URL || '').trim();
    const token = (process.env.SURVEY_REWARD_TOKEN || '').trim();
    if (!endpoint || !token) {
      return reject(new Error('SURVEY_REWARD_URL or SURVEY_REWARD_TOKEN not configured'));
    }
    const urlObj = new URL(endpoint);
    const payload = JSON.stringify({ username, days });
    const lib = urlObj.protocol === 'https:' ? https : http;
    const uncertain = error => reject(Object.assign(error,{deliveryUnknown:true}));
    const req = lib.request({
      hostname: urlObj.hostname,
      port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: 'POST',
      timeout: 8000,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'Authorization': 'Bearer ' + token
      }
    }, res => {
      res.setEncoding('utf8');
      res.once('aborted',()=>uncertain(new Error('发奖响应中断，请核对游戏服记录')));
      res.once('error',uncertain);
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (_) {}
        if (res.statusCode >= 200 && res.statusCode < 300 && parsed && parsed.ok) {
          resolve(parsed);
        } else if(!parsed || typeof parsed.ok!=='boolean') {
          uncertain(new Error('发奖响应不完整，请核对游戏服记录'));
        } else {
          reject(new Error((parsed && parsed.error) || ('HTTP ' + res.statusCode)));
        }
      });
    });
    const timer=setTimeout(()=>req.destroy(new Error('发奖响应超时，请核对游戏服记录')),8000);
    req.once('close',()=>clearTimeout(timer));
    req.once('error', e=>req.socket?.bytesWritten ? uncertain(e) : reject(e));
    req.write(payload);
    req.end();
  });
}

function createRewardEngine(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS survey_rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      survey_id TEXT NOT NULL,
      response_id TEXT NOT NULL,
      username TEXT NOT NULL,
      reward_type TEXT NOT NULL DEFAULT 'vip',
      reward_days INTEGER NOT NULL,
      extra_chars INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      detail TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(survey_id, username)
    );
    CREATE INDEX IF NOT EXISTS idx_survey_rewards_survey ON survey_rewards(survey_id, created_at DESC);
  `);

  const stmts = {
    getBySurveyUser: db.prepare('SELECT * FROM survey_rewards WHERE survey_id = ? AND username = ?'),
    getById: db.prepare('SELECT * FROM survey_rewards WHERE id = ? AND survey_id = ?'),
    insert: db.prepare(`
      INSERT INTO survey_rewards (survey_id, response_id, username, reward_type, reward_days, extra_chars, status, detail, created_at, updated_at)
      VALUES (?, ?, ?, 'vip', ?, ?, ?, ?, ?, ?)
    `),
    claim: db.prepare("UPDATE survey_rewards SET status='pending', updated_at=? WHERE id=? AND status='failed'"),
    updateStatus: db.prepare('UPDATE survey_rewards SET status = ?, detail = ?, updated_at = ? WHERE id = ?'),
    listBySurvey: db.prepare('SELECT * FROM survey_rewards WHERE survey_id = ? ORDER BY created_at DESC LIMIT 200')
  };

  async function grantForSubmission(survey, record, username, answers) {
    if (!survey || !REWARD_SURVEY_SLUGS.has(survey.slug)) return null;
    const cleanUser = String(username || '').trim();
    if (!cleanUser || !USERNAME_RE.test(cleanUser)) {
      return {
        eligible: false,
        status: 'skipped',
        days: 0,
        message: '当前账号格式不满足游戏内发放条件，未自动发放 VIP。'
      };
    }

    const existing = stmts.getBySurveyUser.get(survey.id, cleanUser);
    if (existing && existing.status!=='granted') {
      return {eligible:false, alreadyGranted:false, status:existing.status,days:existing.reward_days,
        username:cleanUser,message:existing.status==='pending'?'你的问卷奖励正在处理中。':'你的问卷奖励已登记，发放结果待管理员核对。'};
    }
    if (existing) {
      return {
        eligible: false,
        alreadyGranted: true,
        status: existing.status,
        days: existing.reward_days,
        username: cleanUser,
        message: '你的游戏账号 ' + cleanUser + ' 已经领取过本次问卷的 ' + existing.reward_days + ' 天 VIP 奖励啦。'
      };
    }

    const decision = decideVipDays(answers);
    const now = Date.now();
    let rewardId;
    try {
      const info = stmts.insert.run(
        survey.id,
        record.id,
        cleanUser,
        decision.days,
        decision.extraLength,
        'pending',
        '',
        now,
        now
      );
      rewardId = info.lastInsertRowid;
    } catch (e) {
      const row=stmts.getBySurveyUser.get(survey.id,cleanUser);
      if(!row)throw e;
      return {eligible:false,alreadyGranted:row.status==='granted',status:row.status,
        days:row.reward_days,username:cleanUser,message:'该账号已登记，请查看奖励状态。'};
    }

    let delivered=false;
    try {
      const bridgeRes = await callRewardBridge(cleanUser, decision.days);
      delivered=true;
      stmts.updateStatus.run('granted', JSON.stringify(bridgeRes).slice(0, 500), Date.now(), rewardId);
      const tierHint = decision.qualifiedForFive
        ? '你认真写了超过 10 个字的建议，已触发满额 5 天 VIP 奖励！如果写得特别走心，腐竹看后台时还会额外给你发奖励。'
        : '你已完成问卷填写，已自动发放 3 天 VIP 奖励！';
      return {
        eligible: true,
        status: 'granted',
        days: decision.days,
        username: cleanUser,
        message: '已自动为游戏账号 ' + cleanUser + ' 发放 ' + decision.days + ' 天 VIP（若原有临时 VIP 会自动叠加）。' + tierHint
      };
    } catch (e) {
      if(delivered)throw e;
      const status=e.deliveryUnknown?'unknown':'failed';
      stmts.updateStatus.run(status, String(e.message || e).slice(0, 500), Date.now(), rewardId);
      console.error('[Surveys] VIP reward grant failed for ' + cleanUser + ':', e.message);
      return {
        eligible: true,
        status,
        days: decision.days,
        username: cleanUser,
        message: '答卷已保存成功！你的 ' + decision.days + ' 天 VIP 奖励已登记到账号 ' + cleanUser + '，发放结果请联系管理员核对。'
      };
    }
  }

  async function retryReward(surveyId, rewardId) {
    const row = stmts.getById.get(rewardId, surveyId);
    if (!row) return { ok: false, error: '未找到该发奖记录' };
    if (row.status === 'granted') return { ok: true, alreadyGranted: true, row };
    if(!stmts.claim.run(Date.now(),row.id).changes)
      return {ok:false,busy:true,error:'正在处理或结果尚待核对，请勿重复发放'};
    let delivered=false;
    try {
      const bridgeRes = await callRewardBridge(row.username, row.reward_days);
      delivered=true;
      stmts.updateStatus.run('granted', JSON.stringify(bridgeRes).slice(0, 500), Date.now(), row.id);
      return { ok: true, row: stmts.getById.get(row.id, surveyId) };
    } catch (e) {
      if(delivered)throw e;
      stmts.updateStatus.run(e.deliveryUnknown?'unknown':'failed', String(e.message || e).slice(0, 500), Date.now(), row.id);
      return { ok: false, error: e.message };
    }
  }

  return {
    grantForSubmission,
    retryReward,
    listRewards: surveyId => stmts.listBySurvey.all(surveyId),
    decideVipDays
  };
}

module.exports = { createRewardEngine, decideVipDays, countEffectiveChars };
