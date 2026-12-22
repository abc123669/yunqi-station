'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite'),
  express = require('express');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yunqi-test-'));
const { gzipSync } = require('node:zlib');
const key = require('node:crypto').randomBytes(32).toString('hex');
const id = 'a'.repeat(32);
const p = {
  name: 'A_User',
  uuid: id,
  calendar: { '2026-10-01': [3600, 1, '10:20', '11:20'] },
  peak_hour: 10,
  play_hours: 1,
};
const data = {
  players: [p, { name: 'a_user', uuid: 'b'.repeat(32) }],
  global: { players: 2, generated_at: 1, boards: { hours: [{ ...p, value: 1 }] } },
};
const users = {
  known: { username: p.name, gameVerified: true, uuid: id },
  local: { username: p.name },
  collision: { username: p.name, gameVerified: true },
};
process.env.ANNUAL_PUSH_KEY = key;
async function start() {
  const app = express(),
    db = new DatabaseSync(path.join(tmp, 'temp.db'));
  app.use(express.json({ limit: '512kb' }));
  app.use((req, res, next) => {
    req.session = { communityUser: users[req.get('fixture')] };
    next();
  });
  require('./annual-api')(app, db, tmp);
  const s = await new Promise((resolve) => {
    const t = app.listen(0, '127.0.0.1', () => resolve(t));
  });
  const base = 'http://127.0.0.1:' + s.address().port + '/api/annual/';
  return {
    skin: () =>
      fetch(new URL('/annual/data/skins/' + id + '.png', base))
        .then((r) => r.arrayBuffer())
        .then((b) => Buffer.from(b)),
    stop: () => {
      s.close();
      db.close();
    },
    req: async (route, user = 'known', method = 'GET', expect = 200, body) => {
      const headers = { fixture: user, 'X-Yunqi': 'annual' };
      if (body) {
        headers.authorization = 'Bearer ' + key;
        headers['Content-Type'] = 'application/octet-stream';
        headers['Content-Encoding'] = 'gzip';
      }
      const res = await fetch(base + route, {
        headers,
        method,
        body: body ? gzipSync(JSON.stringify(body)) : undefined,
      });
      assert.equal(res.status, expect, route);
      return res.json();
    },
  };
}
test('identity, snapshots, calendar privacy, persistent links and revocation', async () => {
  let server = await start();
  try {
    let { req } = server;
    const skin = await require('sharp')({
      create: { width: 64, height: 64, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    data.skins = { [id]: skin.toString('base64') };
    await req('snapshot', 'collector', 'POST', 200, data);
    await req('mine', 'guest', 'GET', 401);
    await req('mine', 'local', 'GET', 403);
    await req('mine', 'collision', 'GET', 409);
    assert.equal((await req('mine')).player.uuid, id);
    assert.equal((await req('mine')).token, null);
    assert.deepEqual((await req('global')).global.boards.hours[0], { name: p.name, value: 1 });
    const { token } = await req('share', 'known', 'POST');
    assert.equal((await req('share', 'known', 'POST')).token, token);
    server.stop();
    server = await start();
    req = server.req;
    assert.deepEqual(await server.skin(), skin);
    const invalid = structuredClone(data);
    invalid.global.generated_at++;
    invalid.players[0].calendar['2026-02-31'] = [60, 1];
    await req('snapshot', 'collector', 'POST', 400, invalid);
    assert.deepEqual(await server.skin(), skin);
    assert.equal((await req('mine')).updated, 1);
    const r = 'shared/' + token;
    let shared = (await req(r, 'guest')).player;
    assert.equal(shared.uuid, undefined);
    assert.equal(shared.peak_hour, undefined);
    assert.deepEqual(shared.calendar['2026-10-01'], [3600, 1]);
    await req('snapshot', 'collector', 'POST', 409, data);
    await req('snapshot', 'collector', 'POST', 400, {});
    data.global.generated_at++;
    data.players[0].play_hours = 2;
    await req('snapshot', 'collector', 'POST', 200, data);
    assert.equal((await req(r, 'guest')).player.play_hours, 2);
    const second = (await req('share/regenerate', 'known', 'POST')).token;
    await req(r, 'guest', 'GET', 404);
    await req('share', 'known', 'DELETE');
    await req('shared/' + second, 'guest', 'GET', 404);
  } finally {
    server.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
