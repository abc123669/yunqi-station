'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const DAY = 86400000;
function dayKey(ms = Date.now()) {
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
}
function scheduleAt(cfg, now = Date.now()) {
  const zone = cfg.timezone === 'Asia/Shanghai' ? 28800000 : 0;
  const wall = new Date(now + zone);
  const weekday = wall.getUTCDay();
  const minute = wall.getUTCHours() * 60 + wall.getUTCMinutes();
  const first = cfg.openHour * 60 + (cfg.openMinute || 0);
  const last = cfg.closeHour * 60 + (cfg.closeMinute || 0);
  const open = (delta) => cfg.openDays.includes((weekday + delta + 7) % 7);
  const active =
    last >= first
      ? open(0) && minute >= first && minute <= last
      : (open(0) && minute >= first) || (open(-1) && minute <= last);
  if (active) return { status: 'online' };
  wall.setUTCHours(0, first, 0, 0);
  for (let delta = 0; delta <= 7; delta++) {
    const ms = wall.getTime() + delta * DAY - zone;
    if (open(delta) && ms > now) return { status: 'offline', nextOpen: new Date(ms) };
  }
  return { status: 'offline', nextOpen: null };
}
function checkins(db) {
  // Rebuild the display dates from timestamps so old UTC rows need no migration.
  const dates = db.prepare(
    "SELECT DISTINCT date(time/1000,'unixepoch','+8 hours') AS d FROM checkins WHERE username=? ORDER BY d DESC",
  );
  const insert = db.prepare('INSERT OR IGNORE INTO checkins (username,date,time) VALUES (?,?,?)');
  return db.transaction((user, write, now = Date.now()) => {
    const day = dayKey(now);
    const list = dates.all(user).map((r) => r.d);
    if (write) {
      if (list.includes(day) || !insert.run(user, day, now).changes)
        return { ok: false, error: '今日已签到' };
      list.unshift(day);
    }
    const done = list.includes(day);
    let streak = 0;
    while (streak < list.length && list[streak] === dayKey(now - (streak + (done ? 0 : 1)) * DAY))
      streak++;
    return { ok: true, checked_in: done, total: list.length, streak };
  });
}
function readList(file, key) {
  try {
    const result = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(key ? result?.[key] : result)) throw Error('Invalid stored list');
    return result;
  } catch (e) {
    if (e.code === 'ENOENT') return key ? { [key]: [] } : [];
    throw e;
  }
}
function atomicJSON(file, value) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
async function saveImages(files, dir, sharp, save) {
  const results = [];
  try {
    for (const f of files) {
      const name = randomUUID() + '.webp';
      results.push(name);
      await sharp(await fs.promises.readFile(f.path))
        .rotate()
        .resize(1920, 1080, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(path.join(dir, name));
    }
    save(results);
  } catch (e) {
    for (const name of results) remove(path.join(dir, name));
    throw e;
  } finally {
    for (const f of files) remove(f.path);
  }
}
function remove(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch (e) {
    console.warn('Upload cleanup failed:', e.code);
  }
}
// Resolve once, including when an upstream disconnects after sending headers.
function requestText(http, options) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.once('error', reject);
      res.once('aborted', () => reject(Error('upstream aborted')));
      res.once('end', () => resolve({ status: res.statusCode, body }));
    });
    const timer = setTimeout(
      () => req.destroy(Object.assign(Error('timeout'), { code: 'ETIMEDOUT' })),
      options.timeout,
    );
    req.once('error', reject);
    req.once('close', () => clearTimeout(timer));
    req.end();
  });
}
module.exports = { dayKey, scheduleAt, checkins, readList, atomicJSON, saveImages, requestText };
