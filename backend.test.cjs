'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const path = require('node:path'),
  fs = require('node:fs'),
  os = require('node:os'),
  http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const runtime = require('./station-runtime');
class Db extends DatabaseSync {
  constructor() {
    super(':memory:');
  }
  pragma() {}
  transaction(fn) {
    return (...args) => {
      this.exec('BEGIN');
      try {
        const result = fn(...args);
        this.exec('COMMIT');
        return result;
      } catch (e) {
        this.exec('ROLLBACK');
        throw e;
      }
    };
  }
}
function dir(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'station-unit-'));
  t.after(() => fs.rmSync(d, { force: true, recursive: true }));
  return d;
}
test('Beijing check-in, UTC legacy dates, midnight, yesterday streak and >30 days', () => {
  const db = new Db();
  db.exec('CREATE TABLE checkins(username TEXT,date TEXT,time INTEGER, PRIMARY KEY(username,date))');
  const run = runtime.checkins(db);
  const first = Date.parse('2026-01-01T16:00:00Z'),
    day = 86400000;
  db.prepare('INSERT INTO checkins VALUES (?,?,?)').run('test', '2026-01-01', first);
  assert.equal(run('test', true, first + 1).ok, false);
  for (let i = 1; i <= 40; i++) assert.equal(run('test', true, first + i * day).streak, i + 1);
  assert.equal(run('test', false, first + 41 * day).streak, 41);
  assert.equal(run('test', false, first + 42 * day).streak, 0);
  assert.equal(runtime.dayKey(first - 1), '2026-01-01');
  db.close();
});
test('always-open Sunday and configured same day / overnight windows', () => {
  const cfg = { openDays: [0], openHour: 0, closeHour: 23, closeMinute: 59, timezone: 'Asia/Shanghai' };
  const at = (s) => runtime.scheduleAt(cfg, Date.parse(s + '+08:00'));
  assert.equal(at('2026-12-20T23:58').status, 'online');
  cfg.openHour = 10;
  assert.equal(at('2026-12-20T09:00').nextOpen.toISOString(), '2026-12-20T02:00:00.000Z');
  cfg.closeHour = 1;
  assert.equal(at('2026-12-21T01:30').status, 'online');
  assert.equal(at('2026-12-21T02:00').nextOpen.toISOString(), '2026-12-27T02:00:00.000Z');
});
test('JSON missing vs unreadable and atomic replacement', (t) => {
  const d = dir(t),
    file = path.join(d, 'list.json');
  assert.deepEqual(runtime.readList(file), []);
  fs.writeFileSync(file, 'broken');
  assert.throws(() => runtime.readList(file));
  assert.equal(fs.readFileSync(file, 'utf8'), 'broken');
  runtime.atomicJSON(file, [{ title: '云栖' }]);
  assert.equal(runtime.readList(file)[0].title, '云栖');
  assert.equal(fs.readdirSync(d).length, 1);
});
test('real Sharp WebP conversion and cleanup on conversion / commit failure', async (t) => {
  const d = dir(t),
    sharp = require('sharp');
  const create = async (name) => {
    const f = path.join(d, name + '.webp');
    await sharp({ create: { width: 25, height: 30, channels: 3, background: 'blue' } })
      .webp()
      .toFile(f);
    return { path: f };
  };
  let saved;
  await runtime.saveImages([await create('in')], d, sharp, (n) => (saved = n));
  assert.equal((await sharp(fs.readFileSync(path.join(d, saved[0]))).metadata()).format, 'webp');
  const bad = { path: path.join(d, 'bad.png') };
  fs.writeFileSync(bad.path, 'incomplete');
  await assert.rejects(runtime.saveImages([await create('second'), bad], d, sharp, () => {}));
  await assert.rejects(
    runtime.saveImages([await create('third')], d, sharp, () => {
      throw Error('disk');
    }),
  );
  assert.deepEqual(fs.readdirSync(d), saved);
});
test('local HTTP partial body / timeout / split UTF-8', async (t) => {
  const srv = http.createServer((req, res) => {
    if (req.url === '/wait') return;
    if (req.url === '/cut') {
      res.write('a');
      setTimeout(() => res.destroy(), 5);
      return;
    }
    const b = Buffer.from('云栖');
    res.write(b.subarray(0, 2));
    setTimeout(() => res.end(b.subarray(2)), 5);
  });
  await new Promise((done) => srv.listen(0, '127.0.0.1', done));
  t.after(() => {
    srv.closeAllConnections();
    srv.close();
  });
  const read = (path) =>
    runtime.requestText(http, {
      hostname: '127.0.0.1',
      port: srv.address().port,
      path,
      timeout: path === '/wait' ? 100 : 2000,
    });
  assert.equal((await read('/')).body, '云栖');
  await assert.rejects(read('/cut'));
  await assert.rejects(read('/wait'), { code: 'ETIMEDOUT' });
});
test('survey concurrent retry requests share one delivery', async (t) => {
  const db = new Db();
  const { createRewardEngine } = require('./surveys/rewards');
  const engine = createRewardEngine(db);
  const survey = { slug: 'yunqi-season-roadmap', id: 's' };
  const srv = http.createServer((req, res) => {
    hits++;
    res.writeHead(hits === 1 ? 503 : 200);
    if (hits === 3) {
      res.end('unavailable');
      return;
    }
    res.end(JSON.stringify({ ok: hits > 1 }));
  });
  let hits = 0;
  await new Promise((done) => srv.listen(0, '127.0.0.1', done));
  const old = { ...process.env };
  t.after(() => {
    srv.close();
    db.close();
    for (const k of ['SURVEY_REWARD_URL', 'SURVEY_REWARD_TOKEN']) {
      if (old[k]) process.env[k] = old[k];
      else delete process.env[k];
    }
  });
  process.env.SURVEY_REWARD_URL = 'http://127.0.0.1:' + srv.address().port;
  process.env.SURVEY_REWARD_TOKEN = 'fixture';
  const grant = () => engine.grantForSubmission(survey, { id: 'abc' }, 'Demo', {});
  assert.equal((await grant()).status, 'failed');
  assert.equal((await grant()).alreadyGranted, false);
  const retry = () => engine.retryReward('s', 1);
  const rows = await Promise.all([retry(), retry(), retry()]);
  assert.equal(rows.filter((r) => r.busy).length, 2);
  assert.equal((await retry()).alreadyGranted, true);
  assert.equal(hits, 2);
  const unknown = await engine.grantForSubmission(survey, { id: 'other' }, 'Demo2', {});
  assert.equal(unknown.status, 'unknown');
  assert.equal((await engine.retryReward('s', 2)).ok, false);
  assert.equal(hits, 3);
});
function source(name) {
  return fs.readFileSync(path.join(__dirname, name), 'utf8');
}
test('relay concurrent responses and disconnection cleanup', async () => {
  const ctx = {
    require,
    console,
    process: { env: { ADMIN_PW: 'fixture' } },
    module: {},
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(source('admin-backend.js') + '\nthis.send=sendToRelay;', ctx);
  const ws = new EventEmitter(),
    sent = [];
  ws.readyState = 1;
  ws.send = (b) => sent.push(JSON.parse(b));
  const pending = Array.from({ length: 20 }, () => ctx.send(ws, 'lobby', 'status', {}));
  assert.equal(ws.listenerCount('message'), 1);
  for (const req of sent.reverse())
    ws.emit(
      'message',
      JSON.stringify({ type: 'response', id: req.id, data: JSON.stringify({ players: 4 }) }),
    );
  assert.equal((await Promise.all(pending)).length, 20);
  const p = ctx.send(ws, 'lobby', 'status', {});
  ws.emit('close');
  await assert.rejects(p, /断开/);
  assert.equal(ws.listenerCount('message'), 0);
});
test('isolated Express boot: chat forwarding, disconnect, community, stats and survey routes', async (t) => {
  const root = dir(t);
  let bridge, chat, db;
  const noop = () => {},
    pass = () => (req, res, next) => next();
  class WS extends EventEmitter {
    constructor() {
      super();
      bridge = this;
      this.readyState = 1;
      this.out = [];
    }
    send(msg) {
      this.out.push(JSON.parse(msg));
    }
    close() {
      this.readyState = 3;
      this.emit('close');
    }
  }
  WS.WebSocketServer = class extends EventEmitter {
    constructor() {
      super();
      chat = this;
    }
  };
  const stub = {
    dotenv: { config: noop },
    cors: pass,
    'express-rate-limit': pass,
    'better-sqlite3': class extends Db {
      constructor() {
        super();
        db = this;
      }
    },
    multer: Object.assign(() => ({ array: pass }), { diskStorage: noop }),
    'mcping-js': { MinecraftServer: class {} },
    './admin-backend': noop,
    './config': {
      server: { cacheTTL: 30000 },
      public: {},
      schedule: { timezone: 'Asia/Shanghai', openDays: [1], openHour: 0, closeHour: 23 },
      mcServers: [],
      integration: {},
    },
    'express-session': () => (req, res, next) => {
      req.session = { communityUser: { username: 'Demo' } };
      next();
    },
    './annual-api': (app, db) => require('./annual-api')(app, db, path.join(root, 'annual-data')),
    http: {
      createServer: () => ({ listen: noop }),
      request: () => {
        throw Error('unexpected HTTP call');
      },
    },
    ws: WS,
  };
  const ctx = {
    require: (k) => (Object.hasOwn(stub, k) ? stub[k] : require(k)),
    __dirname: root,
    process: { env: {} },
    console,
    setInterval: () => ({ unref: noop }),
    setTimeout: () => 0,
    clearTimeout: noop,
    fetch: async () => ({ ok: false }),
    AbortSignal,
    Buffer,
    URL,
    URLSearchParams,
  };
  vm.runInNewContext(source('server.js') + '\nthis.site=app', ctx);
  const client = new WS();
  chat.emit('connection', client, {});
  bridge.emit('open');
  client.emit('message', JSON.stringify({ type: 'send', message: '你好' }));
  assert.equal(bridge.out[0].message, '你好');
  client.close();
  assert.equal(bridge.readyState, 3);
  const srv = ctx.site.listen(0, '127.0.0.1');
  await new Promise((done) => srv.once('listening', done));
  t.after(() => {
    srv.close();
    db.close();
  });
  async function go(route, body) {
    const r = await fetch(
      'http://127.0.0.1:' + srv.address().port + '/api/' + route,
      body
        ? {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
          }
        : {},
    );
    assert.equal(r.status, 200, route);
    return r.json();
  }
  assert.equal((await go('checkin', {})).streak, 1);
  assert.equal((await go('checkin/status')).checked_in, true);
  const post = await go('community/post', { content: '云栖' });
  assert.equal((await go('community/posts')).list[0].id, post.post.id);
  db.prepare('INSERT INTO post_likes VALUES (?,?)').run(post.post.id, 'Demo');
  db.prepare('DELETE FROM posts WHERE id=?').run(post.post.id);
  assert.equal(db.prepare('SELECT count(*) n FROM post_likes').get().n, 0);
  assert.equal((await go('stats/history')).ok, true);
  await go('surveys');
});
