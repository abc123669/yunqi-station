'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const id = (s) =>
  typeof s === 'string' && /^[a-f0-9]{8}(-?[a-f0-9]{4}){3}-?[a-f0-9]{12}$/i.test(s)
    ? s.toLowerCase().replaceAll('-', '')
    : null;
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function index({ players, global, skins = {} }) {
  if (
    !players?.length ||
    players.length !== global.players ||
    !Number.isSafeInteger(global.generated_at) ||
    !global.boards
  )
    throw Error('incomplete snapshot');
  const byId = new Map(),
    byName = new Map();
  for (const p of players) {
    if (p.title_name === '温情兜底') p.title_name = '云栖故人';
    const key = id(p.uuid),
      name = p.name.toLowerCase();
    if (!key || !name || byId.has(key)) throw Error('invalid player');
    if (p.calendar != null) {
      if (Array.isArray(p.calendar) || typeof p.calendar !== 'object') throw Error('invalid calendar');
      for (const [day, row] of Object.entries(p.calendar)) {
        if (
          !/^\d{4}-\d\d-\d\d$/.test(day) ||
          new Date(day).toISOString().slice(0, 10) !== day ||
          !Array.isArray(row) ||
          row.length < 2 ||
          !row.slice(0, 2).every((v) => Number.isSafeInteger(v) && v >= 0)
        )
          throw Error('invalid day');
      }
    }
    byId.set(key, p);
    byName.set(name, byName.has(name) ? null : p);
  }
  const boards = Object.fromEntries(
    Object.entries(global.boards).map(([k, v]) => [k, v.map(({ name, value }) => ({ name, value }))]),
  );
  const images = new Map();
  for (const [key, b64] of Object.entries(skins)) {
    if (!id(key) || !byId.has(id(key)) || typeof b64 !== 'string') throw Error('invalid skin owner');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 262144 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
      throw Error('invalid skin');
    images.set(id(key), buf);
  }
  return { byId, byName, images, global: { ...global, boards } };
}
module.exports = function mount(app, db, dir = path.join(__dirname, 'annual-data')) {
  fs.mkdirSync(dir, { recursive: true });
  const snapshot = path.join(dir, 'current.json');
  let data,
    requested = 0,
    lastPoll = 0;
  const collecting = () => Date.now() - lastPoll < 90000;
  for (const load of [
    () => read(snapshot),
    () => ({
      players: read(path.join(dir, 'players.json')),
      global: read(path.join(dir, 'global.json')),
    }),
  ]) {
    try {
      data = index(load());
      break;
    } catch {}
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS annual_shares (owner TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL)',
  );
  const find = db.prepare('SELECT token FROM annual_shares WHERE owner=?');
  const lookup = db.prepare('SELECT owner FROM annual_shares WHERE token=?');
  const save = db.prepare('INSERT OR REPLACE INTO annual_shares(owner,token) VALUES (?,?)');
  const revoke = db.prepare('DELETE FROM annual_shares WHERE owner=?');
  app.get('/login', (_, res) => res.sendFile(path.join(__dirname, 'public/login.html')));
  // Publish the skins and report as a single revision. Fall back to the original static assets.
  app.get('/annual/data/skins/:key.png', (req, res, next) => {
    const image = data?.images.get(id(req.params.key));
    if (!image) return next();
    res.set('Cache-Control', 'no-cache').type('png').send(image);
  });
  const api = express.Router();
  app.use('/api/annual', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.removeHeader('Access-Control-Allow-Origin');
    next();
  });
  const fail = (res, status, error) => res.status(status).json({ ok: false, error });
  function collector(req, res, next) {
    const key = process.env.ANNUAL_PUSH_KEY;
    if (!key || key.length < 32 || req.get('Authorization') !== 'Bearer ' + key)
      return res.sendStatus(403);
    next();
  }
  api.get('/demand', collector, (_, res) => {
    lastPoll = Date.now();
    res.json({ requested });
  });
  api.post(
    '/snapshot',
    collector,
    express.raw({ type: 'application/octet-stream', limit: '32mb' }),
    (req, res) => {
      try {
        const body = JSON.parse(req.body.toString('utf8'));
        const fresh = index(body);
        if (data && fresh.global.generated_at <= data.global.generated_at)
          return fail(res, 409, '非更新版本');
        fs.writeFileSync(snapshot + '.new', JSON.stringify(body), { mode: 0o600 });
        fs.renameSync(snapshot + '.new', snapshot);
        data = fresh;
        res.json({ ok: true });
      } catch (err) {
        if (err.syscall) console.error('Snapshot publication failed', err.code);
        fail(res, err.syscall ? 500 : 400, '更新未完成，已保留上次数据');
      }
    },
  );
  api.use((req, res, next) => {
    if (!data) return fail(res, 503, '纪念册正在整理中，请稍后再来');
    next();
  });
  api.get('/global', (_, res) => res.json({ ok: true, global: data.global }));
  api.get('/shared/:token', (req, res) => {
    const key = lookup.get(req.params.token)?.owner;
    if (!key) return fail(res, 404, '此分享已取消或链接已更换');
    const p = data.byId.get(key);
    if (!p) return fail(res, 503, '这份纪念册暂时不可用');
    if (!req.query.check) requested = Date.now();
    const player = {};
    for (const field of 'name days sessions play_hours deaths death_causes mob_kills pvp_kills pvp_deaths favorite_weapon dist_km jump mined_total mined_top crafted_total sleep skills skill_total_level skill_rank hours_rank title_name title_desc travel'.split(
      ' ',
    ))
      player[field] = p[field];
    player.registered = p.registered ? Math.floor((p.registered + 28800000) / 86400000) * 86400000 : 0;
    if (p.calendar)
      player.calendar = Object.fromEntries(
        Object.entries(p.calendar).map(([day, v]) => [day, v.slice(0, 2)]),
      );
    if (p.skin) player.skinURL = '/annual/data/skins/' + p.uuid + '.png';
    res.json({ ok: true, player, collecting: collecting(), updated: data.global.generated_at });
  });
  api.use((req, res, next) => {
    const user = req.session?.communityUser;
    if (!user?.username) return fail(res, 401, '请先登录');
    if (!user.gameVerified) return fail(res, 403, '请用游戏密码确认身份，再查看纪念册');
    const name = user.username.toLowerCase();
    const p = user.uuid ? data.byId.get(id(user.uuid)) : data.byName.get(name);
    if (p === null) return fail(res, 409, '同名档案需要游戏端确认 UUID，暂不展示');
    if (!p) return fail(res, 404, '还没有找到游戏记录。进入云栖游玩后，再来翻开这一卷。');
    if (!req.query.check && req.path === '/mine') requested = Date.now();
    req.player = p;
    req.owner = id(p.uuid);
    if (
      req.method !== 'GET' &&
      (req.get('X-Yunqi') !== 'annual' ||
        req.get('Sec-Fetch-Site') === 'cross-site' ||
        (req.get('Origin') &&
          !['http', 'https'].some((proto) => req.get('Origin') === proto + '://' + req.get('host'))))
    )
      return res.sendStatus(403);
    next();
  });
  const status = (req, res) => res.json({ ok: true, token: find.get(req.owner)?.token || null });
  api.get('/mine', (req, res) =>
    res.json({
      ok: true,
      player: req.player,
      collecting: collecting(),
      updated: data.global.generated_at,
      token: find.get(req.owner)?.token || null,
    }),
  );
  api.get('/share', status);
  api.post('/share', (req, res) => {
    if (!find.get(req.owner)) save.run(req.owner, crypto.randomBytes(24).toString('base64url'));
    status(req, res);
  });
  api.post('/share/regenerate', (req, res) => {
    save.run(req.owner, crypto.randomBytes(24).toString('base64url'));
    status(req, res);
  });
  api.delete('/share', (req, res) => {
    revoke.run(req.owner);
    status(req, res);
  });
};
