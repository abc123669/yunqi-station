'use strict';

const crypto = require('crypto');

function initSurveySchema(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS survey_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS surveys (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'survey',
      status TEXT NOT NULL DEFAULT 'draft',
      visibility TEXT NOT NULL DEFAULT 'public',
      access_mode TEXT NOT NULL DEFAULT 'anonymous',
      allow_duplicate INTEGER NOT NULL DEFAULT 0,
      max_responses INTEGER NOT NULL DEFAULT 0,
      start_at INTEGER DEFAULT NULL,
      end_at INTEGER DEFAULT NULL,
      show_results TEXT NOT NULL DEFAULT 'after_submit',
      submit_label TEXT NOT NULL DEFAULT '提交答卷',
      thank_you_title TEXT NOT NULL DEFAULT '感谢参与',
      thank_you_message TEXT NOT NULL DEFAULT '您的答卷已妥善收录，感谢您对云栖小站的支持。',
      thank_you_html TEXT NOT NULL DEFAULT '',
      custom_css TEXT NOT NULL DEFAULT '',
      header_html TEXT NOT NULL DEFAULT '',
      footer_html TEXT NOT NULL DEFAULT '',
      theme_preset TEXT NOT NULL DEFAULT 'yunqi',
      questions_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      published_at INTEGER DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS survey_responses (
      id TEXT PRIMARY KEY,
      survey_id TEXT NOT NULL,
      respondent_user TEXT DEFAULT NULL,
      respondent_key TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      answers_json TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      submitted_at INTEGER NOT NULL,
      FOREIGN KEY (survey_id) REFERENCES surveys(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_surveys_status_vis
      ON surveys(status, visibility, updated_at DESC);

    CREATE INDEX IF NOT EXISTS idx_survey_responses_survey_time
      ON survey_responses(survey_id, submitted_at DESC);

    CREATE INDEX IF NOT EXISTS idx_survey_responses_dedup
      ON survey_responses(survey_id, respondent_key);
  `);

  seedStarterSurveyIfNeeded(db);
}

function seedStarterSurveyIfNeeded(db) {
  const seeded = db.prepare('SELECT value FROM survey_meta WHERE key = ?').get('starter_seeded');
  if (seeded) return;

  const existingCount = db.prepare('SELECT COUNT(*) as cnt FROM surveys').get().cnt;
  if (existingCount > 0) {
    db.prepare('INSERT OR REPLACE INTO survey_meta (key, value) VALUES (?, ?)').run('starter_seeded', '1');
    return;
  }

  const now = Date.now();
  const id = 'sv_' + now.toString(36) + '_' + crypto.randomBytes(3).toString('hex');
  const starterQuestions = [
    {
      id: 'q_playstyle',
      type: 'single',
      title: '你在云栖小站最常沉浸的玩法方向是？',
      description: '帮助我们优先倾斜下一季度的内容与服务器资源。',
      required: true,
      custom_html: '',
      custom_css: '',
      config: {
        allow_other: true,
        options: [
          { id: 'opt_build', label: '山水建筑与红石造景', description: '注重地形美学、古风/现代建筑与协作地标' },
          { id: 'opt_survive', label: '纯粹生存与探索冒险', description: '开荒探索、收集成就、挑战遗迹与 Boss' },
          { id: 'opt_social', label: '社区社交与小镇经营', description: '共建城镇、贸易市集、节日活动' },
          { id: 'opt_tech', label: '生电机械与自动化产线', description: '刷怪塔、全物品分类、效率农场' }
        ]
      }
    },
    {
      id: 'q_events',
      type: 'multiple',
      title: '下一季度你最期待举办哪些社区活动？',
      description: '可选择 1 至 3 项你最想参与的主题活动。',
      required: true,
      custom_html: '',
      custom_css: '',
      config: {
        min_select: 1,
        max_select: 3,
        allow_other: false,
        options: [
          { id: 'ev_build', label: '限时主题建筑大赛', description: '如「山居秋瞑」或「云上驿站」主题评选' },
          { id: 'ev_hunt', label: '全服藏宝与解谜游园', description: '线索解谜、地标打卡与限定纪念品' },
          { id: 'ev_boss', label: '周末协作讨伐挑战', description: '自定义机制团队副本，强调配合与默契' },
          { id: 'ev_photo', label: '云栖光影摄影征集', description: '入选作品登上官网首页精选与图库' },
          { id: 'ev_market', label: '月度浮云夜市交易会', description: '玩家摆摊拍卖与手工艺品交流' }
        ]
      }
    },
    {
      id: 'q_satisfaction',
      type: 'rating',
      title: '整体而言，你对当前服务器的流畅度与社区氛围评分是？',
      description: '1 分代表急需改进，5 分代表非常满意。',
      required: true,
      custom_html: '',
      custom_css: '',
      config: {
        min: 1,
        max: 5,
        step: 1,
        style: 'numeric',
        min_label: '亟待改进',
        max_label: '非常满意'
      }
    },
    {
      id: 'q_online_window',
      type: 'dropdown',
      title: '你通常在什么时间段上线游玩？',
      description: '用于合理安排维护窗口与活动开启时间。',
      required: false,
      custom_html: '',
      custom_css: '',
      config: {
        placeholder: '请选择常见上线时段',
        options: [
          { id: 'tm_weekday_night', label: '工作日晚上（19:00 – 23:30）' },
          { id: 'tm_weekend_day', label: '周末白天（09:00 – 18:00）' },
          { id: 'tm_weekend_night', label: '周末晚间（19:00 – 次日 01:00）' },
          { id: 'tm_late', label: '深夜游荡（00:00 – 05:00）' },
          { id: 'tm_flex', label: '时间弹性，随缘上线' }
        ]
      }
    },
    {
      id: 'q_advice',
      type: 'textarea',
      title: '还有哪些想对云栖小站提出的建议或灵感？',
      description: '无论是插件体验、经济平衡还是官网功能，我们都会逐条阅读。',
      required: false,
      custom_html: '',
      custom_css: '',
      config: {
        placeholder: '写下你的想法（选填，最多 800 字）',
        min_length: 0,
        max_length: 800,
        rows: 4
      }
    }
  ];

  const headerHtml = `<div class="yq-season-banner">
  <div class="yq-season-tag">YUNQI SEASON RESEARCH · 2026</div>
  <p class="yq-season-quote">每一处山野落脚地，都由同行的玩家共同勾勒。预计耗时 2 分钟，提交后可即时查看社区统计。</p>
</div>`;

  const customCss = `.yq-season-banner {
  position: relative;
  padding: 20px 24px;
  border: 1px solid var(--q-line);
  border-left: 2px solid var(--q-accent);
  background: linear-gradient(120deg, rgb(var(--q-accent-rgb) / .08), transparent 65%);
  margin-bottom: 24px;
}
.yq-season-tag {
  font-family: var(--q-mono);
  font-size: 11px;
  letter-spacing: .16em;
  color: var(--q-accent);
  margin-bottom: 8px;
}
.yq-season-quote {
  font-family: var(--q-zh);
  font-size: 14px;
  line-height: 1.9;
  color: var(--q-dim);
  margin: 0;
}`;

  db.prepare(`
    INSERT INTO surveys (
      id, slug, title, subtitle, description, kind, status, visibility,
      access_mode, allow_duplicate, max_responses, start_at, end_at,
      show_results, submit_label, thank_you_title, thank_you_message,
      thank_you_html, custom_css, header_html, footer_html, theme_preset,
      questions_json, created_at, updated_at, published_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `).run(
    id,
    'yunqi-season-roadmap',
    '云栖小站 · 社区体验与下季玩法意向调研',
    'Community Experience & Next Season Poll',
    '诚邀每一位云栖玩家参与季度调研，您的选择将直接影响下一阶段的玩法活动、维护节奏与社区共建方向。',
    'survey',
    'published',
    'public',
    'anonymous',
    0,
    0,
    null,
    null,
    'after_submit',
    '提交我的反馈',
    '感谢同行，反馈已收录',
    '我们已收到你的宝贵意见，点击下方按钮可查看当前社区的实时统计概览。',
    '',
    customCss,
    headerHtml,
    '',
    'yunqi',
    JSON.stringify(starterQuestions),
    now,
    now,
    now
  );

  db.prepare('INSERT OR REPLACE INTO survey_meta (key, value) VALUES (?, ?)').run('starter_seeded', '1');
}

module.exports = { initSurveySchema };
