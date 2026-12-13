'use strict';

const { initSurveySchema } = require('./schema');
const { createSurveyStore } = require('./store');
const { registerSurveyRoutes } = require('./routes');

function mountSurveySystem(app, db) {
  initSurveySchema(db);
  const store = createSurveyStore(db);
  registerSurveyRoutes(app, store, db);
  console.log('[SurveySystem] 问卷与投票模块已挂载 → /surveys, /survey/:slug, /admin/surveys');
  return { store };
}

module.exports = mountSurveySystem;
