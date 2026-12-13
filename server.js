require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const rateLimit = require('express-rate-limit');
const crypto = require("crypto");
const http = require("http");
const { MinecraftServer } = require("mcping-js");

// ─── 管理后台模块 ───
const adminBackend = require("./admin-backend");
const mountSurveySystem = require("./surveys");

// ─── Session（管理后台登录） ───
const session = require('express-session');

// ─── SQLite 数据库 ───
const Database = require('better-sqlite3');
// 确保 data 目录存在（首次部署自动创建）
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'yunqi.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
db.pragma('cache_size = -2000');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY, password TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY, nickname TEXT NOT NULL, content TEXT NOT NULL,
    time INTEGER NOT NULL, likes INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT NOT NULL, username TEXT NOT NULL, PRIMARY KEY (post_id, username)
  );
  CREATE TABLE IF NOT EXISTS showcases (
    id INTEGER PRIMARY KEY AUTOINCREMENT, src TEXT NOT NULL, time INTEGER NOT NULL,
    featured INTEGER DEFAULT 0
  );
    CREATE TABLE IF NOT EXISTS stats_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER NOT NULL,
    total_users INTEGER DEFAULT 0,
    total_damage_dealt INTEGER DEFAULT 0,
    total_damage_taken INTEGER DEFAULT 0,
    total_blocks_placed INTEGER DEFAULT 0,
    total_blocks_mined INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS checkins (
    username TEXT NOT NULL, date TEXT NOT NULL, time INTEGER NOT NULL,
    PRIMARY KEY (username, date)
  );
  CREATE TABLE IF NOT EXISTS pending_auth_sync (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT 0,
    synced INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS device_requests (
    token TEXT PRIMARY KEY, username TEXT NOT NULL, ip TEXT NOT NULL,
    time INTEGER NOT NULL, approved INTEGER DEFAULT 0, approved_at INTEGER
  );
`);
// ─── 人机验证临时存储（内存） ───
const verifyStore = new Map();
const VERIFY_TTL = 10 * 60 * 1000; // 10分钟过期
// 定时清理过期
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of verifyStore) {
    if (now - v.ts > VERIFY_TTL) verifyStore.delete(k);
  }

  // 清理过期设备验证请求（超过30分钟）
  db.prepare('DELETE FROM device_requests WHERE approved=0 AND time < ?').run(now - 30 * 60 * 1000);
}, 60000);

const S = {
  getUser:    db.prepare('SELECT * FROM users WHERE username = ?'),
  insertUser: db.prepare('INSERT INTO users (username, password, created_at) VALUES (?, ?, ?)'),
  listPosts:  db.prepare('SELECT id,nickname,content,time,likes FROM posts ORDER BY time DESC LIMIT ? OFFSET ?'),
  countPosts: db.prepare('SELECT COUNT(*) as total FROM posts'),
  getPost:    db.prepare('SELECT * FROM posts WHERE id = ?'),
  insertPost: db.prepare('INSERT INTO posts (id,nickname,content,time,likes) VALUES (?,?,?,?,0)'),
  trimPosts:  db.prepare('DELETE FROM posts WHERE id NOT IN (SELECT id FROM posts ORDER BY time DESC LIMIT ?)'),
  incrLike:   db.prepare('UPDATE posts SET likes = likes + 1 WHERE id = ?'),
  hasLike:    db.prepare('SELECT 1 FROM post_likes WHERE post_id=? AND username=?'),
  addLike:    db.prepare('INSERT OR IGNORE INTO post_likes (post_id,username) VALUES (?,?)'),
  topPosts:   db.prepare('SELECT id,nickname,content,time,likes FROM posts ORDER BY likes DESC LIMIT 5'),
  deletePost: db.prepare('DELETE FROM posts WHERE id = ?'),
  updatePost: db.prepare('UPDATE posts SET content = ? WHERE id = ?'),
  listAllPosts: db.prepare('SELECT id,nickname,content,time,likes FROM posts ORDER BY time DESC LIMIT 200'),
  listSC:     db.prepare('SELECT * FROM showcases ORDER BY featured DESC, time DESC'),
  insertSC:   db.prepare('INSERT INTO showcases (src,time) VALUES (?,?)'),
  delSC:      db.prepare('DELETE FROM showcases WHERE id=?'),
  featuredSC: db.prepare('SELECT * FROM showcases WHERE featured=1 ORDER BY time DESC LIMIT 3'),
  setFeatured: db.prepare('UPDATE showcases SET featured=0'),
  setFeaturedSC: db.prepare('UPDATE showcases SET featured=1 WHERE id=?'),
  getCheckin: db.prepare('SELECT * FROM checkins WHERE username=? AND date=?'),
  addCheckin: db.prepare('INSERT OR IGNORE INTO checkins (username,date,time) VALUES (?,?,?)'),
  countCheckins: db.prepare('SELECT COUNT(*) as cnt FROM checkins WHERE username=?'),
  recentCheckins: db.prepare('SELECT date FROM checkins WHERE username=? ORDER BY date DESC LIMIT 30'),
  insertDeviceRequest: db.prepare('INSERT INTO device_requests (token,username,ip,time) VALUES (?,?,?,?)'),
  getDeviceRequest: db.prepare('SELECT * FROM device_requests WHERE token = ?'),
  rejectOldDeviceRequests: db.prepare("DELETE FROM device_requests WHERE username = ? AND approved = 0"),
  getPendingRequests: db.prepare("SELECT * FROM device_requests WHERE username = ? AND approved = 0 ORDER BY time DESC"),
  insertPendingAuthSync: db.prepare('INSERT OR IGNORE INTO pending_auth_sync (username, password, created_at) VALUES (?, ?, ?)'),
  getPendingAuthSyncs: db.prepare('SELECT username, password FROM pending_auth_sync WHERE synced=0 ORDER BY id ASC LIMIT 20'),
  markPendingAuthSync: db.prepare('UPDATE pending_auth_sync SET synced=1 WHERE username=?'),
  approveDeviceRequest: db.prepare('UPDATE device_requests SET approved = 1, approved_at = ? WHERE token = ?'),
  rejectDeviceRequest: db.prepare('DELETE FROM device_requests WHERE token = ?'),
};

// ─── Multer（文件上传） ───
const multer = require('multer');
const sharp = require('sharp');
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 8) + path.extname(file.originalname))
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^\.(?:jpg|jpeg|png|webp)$/i.test(path.extname(file.originalname))) return cb(new Error('仅支持 jpg/png/webp'));
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimes.includes(file.mimetype)) return cb(new Error('文件类型不合法'));
    cb(null, true);
  }
});

// 管理员密码（可改）
const ADMIN_PW = process.env.ADMIN_PW;

// ─── MC Ping ───
let mcPing;
try {
  mcPing = require('mcping-js');
} catch {
  mcPing = null;
}

const app = express();
app.use(cors());

// ─── Session 中间件 ───
app.set('trust proxy', 1);
const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || require('crypto').randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000, secure: false, sameSite: "lax" }
});
app.use(sessionMiddleware);
app.use(express.urlencoded({ extended: true, limit: '512kb' }));
app.use(express.json({ limit: '512kb' }));

// ─── 安全头 ───
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (!res.getHeader('Content-Security-Policy')) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: https://api.mineatar.io; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; connect-src 'self' ws: wss:; font-src 'self' data:; frame-src 'self' https://challenges.cloudflare.com");
  }
  next();
});

// 登录检查中间件
function requireLogin(req, res, next) {
  if (req.session && req.session.admin) return next();
  res.redirect('/admin/login');
}

// ─── 缓存 ───
let statusCache = { data: null, time: 0 };
let announceCache = { data: null, time: 0 };

// ─── 监控数据上游（内网探测机）───
// 本站对外入口在海外，Minecraft 节点与 Stats API / 在线地图都在国内内网，
// 本机直连不到。因此状态与监控数据优先取「内网探测机」的结果，本机逻辑仅作降级兜底。
const PROBE_UPSTREAM = process.env.PROBE_UPSTREAM || '';

// 上游响应缓存：监控页 60 秒才刷一次，没必要每次都跨洋现探
const upstreamCache = new Map(); // path -> { data, time }
const UPSTREAM_TTL = { '/api/status': 10000, '/api/monitor': 20000 };

async function proxyUpstream(path, res, fallback) {
  const ttl = UPSTREAM_TTL[path] || 0;
  const hit = upstreamCache.get(path);
  if (ttl && hit && Date.now() - hit.time < ttl) return res.json(hit.data);
  try {
    const r = await fetch(PROBE_UPSTREAM + path, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('upstream HTTP ' + r.status);
    const json = await r.json();
    if (ttl) upstreamCache.set(path, { data: json, time: Date.now() });
    res.json(json);
  } catch (e) {
    console.log(`[监控代理] ${path} 上游不可用（${e.message}），回退本机探测`);
    if (hit) return res.json(hit.data); // 上游抖动时先给上一次的数据
    fallback(res);
  }
}

// 后台定时预热上游数据，避免访客撞上冷缓存（首屏就要等 5 秒很难看）
for (const p of Object.keys(UPSTREAM_TTL)) {
  const warm = async () => {
    try {
      const r = await fetch(PROBE_UPSTREAM + p, { signal: AbortSignal.timeout(20000) });
      if (r.ok) upstreamCache.set(p, { data: await r.json(), time: Date.now() });
    } catch { /* 预热失败不影响服务 */ }
  };
  warm();
  setInterval(warm, Math.min(UPSTREAM_TTL[p], 15000)).unref();
}

// ─── 开服时间计算 ───
function getLocalNow() {
  const now = new Date();
  const offset = config.schedule.timezone === 'Asia/Shanghai' ? 8 * 60 : 0;
  return new Date(now.getTime() + now.getTimezoneOffset() * 60000 + offset * 60000);
}

function isInSchedule(now) {
  const day = now.getDay(); // 0=Sun, 1=Mon...
  const hour = now.getHours();
  const minute = now.getMinutes();
  return (
    config.schedule.openDays.includes(day) &&
    (hour > config.schedule.openHour || (hour === config.schedule.openHour && minute >= 0)) &&
    (hour < config.schedule.closeHour || (hour === config.schedule.closeHour && minute <= config.schedule.closeMinute))
  );
}

function getNextOpenTime(now) {
  const today = now.getDay();
  const daysUntilFriday = (5 - today + 7) % 7;
  const daysUntilNext = daysUntilFriday === 0 && !isInSchedule(now) ? 7 : daysUntilFriday === 0 ? 7 : daysUntilFriday;
  const next = new Date(now);
  next.setDate(next.getDate() + daysUntilNext);
  next.setHours(config.schedule.openHour, 0, 0, 0);
  return next;
}

function getRemaining(now) {
  if (isInSchedule(now)) {
    const end = new Date(now);
    end.setHours(config.schedule.closeHour, config.schedule.closeMinute, 59, 999);
    // If Sunday and past close hour, next is Friday
    if (now.getDay() === 0 && now.getHours() >= config.schedule.closeHour) {
      return { status: 'offline', nextOpen: getNextOpenTime(now) };
    }
    return { status: 'online' };
  }
  return { status: 'offline', nextOpen: getNextOpenTime(now) };
}

function formatTimeDiff(target) {
  const now = getLocalNow();
  const diff = target.getTime() - now.getTime();
  if (diff <= 0) return '即将开服';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return `${days}天${hours}小时${mins}分`;
}

// ─── MC Ping 封装 ───

// ─── 玩家列表清洗 ───
// MC 状态 sample 里可能混入服务端文案（如 "§7Players online: §f5§f100"），
// 必须去除格式控制符并剔除非玩家条目，否则会被当成玩家名展示。
const MC_COLOR_RE = /[§&][0-9a-fk-orA-FK-OR]/g;

function stripMcCodes(str) {
  if (typeof str !== 'string') return '';
  // 先去掉 §x / &x 格式码；再清掉残留的孤立 § / & 控制字符
  return str.replace(MC_COLOR_RE, '').replace(/[§&]/g, '').trim();
}

// 判定是否为服务端生成的状态文案（而非真实玩家名）
function isServerStatusText(name) {
  if (!name) return true;
  // 清洗后仍含冒号且形似统计（如 "Players online: 5/100" / "在线人数: 5"）
  if (/[:：]/.test(name)) return true;
  // 常见描述性语句
  if (/players?\s*online/i.test(name)) return true;
  if (/在线/.test(name)) return true;
  return false;
}

function parsePlayerSample(sample) {
  if (!Array.isArray(sample)) return [];
  const players = [];
  for (const p of sample) {
    if (!p || typeof p !== 'object') continue;
    const rawName = typeof p.name === 'string' ? p.name : '';
    const name = stripMcCodes(rawName);
    const id = typeof p.id === 'string' ? p.id.trim() : '';
    // 过滤：空名 / 含残留格式码 / 服务端状态文案
    if (!name) continue;
    if (/[§&]/.test(name)) continue;          // 仍有未清理的控制符
    if (isServerStatusText(name)) continue;
    // 过滤：缺失或全零 UUID
    if (!id) continue;
    if (/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id)) continue;
    players.push({ name, id });
  }
  return players;
}

async function doPing(host, port) {
  function extractMOTD(desc) {
  if (typeof desc === "string") return desc;
  if (!desc || typeof desc !== "object") return "";
  var parts = [];
  if (desc.text) parts.push(desc.text);
  if (desc.extra && Array.isArray(desc.extra)) {
    desc.extra.forEach(function(e) { parts.push(extractMOTD(e)); });
  }
  return parts.join("");
  }

  // Try mcping first, then TCP fallback
  if (mcPing) {
    const result = await new Promise((resolve) => {
      try {
        const server = new mcPing.MinecraftServer(host, port);
        server.ping(5000, null, (err, res) => {
          if (err) { resolve(null); return; }
          resolve({
          online: true,
          host: host, port: port,

          players: res.players ? res.players.online : 0,
          maxPlayers: res.players ? res.players.max : 0,
          playerList: res.players && Array.isArray(res.players.sample)
            ? parsePlayerSample(res.players.sample)
            : [],
          favicon: res.favicon ? res.favicon : null,
          motd: res.description ? (typeof res.description === "string" ? res.description : extractMOTD(res.description)) : "",
          version: res.version ? res.version.name : config.mcVersion,
        });
      });
    } catch { resolve(null); }
  });
  if (result) return result;
  }
  // TCP fallback
  return new Promise((resolve) => {
    const net = require('net');
    const s = new net.Socket();
    s.setTimeout(4000);
    s.connect(port, host, () => {
      s.destroy();
      resolve({ online: true, players: 0, maxPlayers: 50, playerList: [], motd: '', host: host, port: port, version: config.mcVersion, tcpFallback: true });
    });
    s.on('error', () => { s.destroy(); resolve(null); });
    s.on('timeout', () => { s.destroy(); resolve(null); });
  });
}

// ─── 公开配置 API（只读，免鉴权）───
// 仅下发玩家公开地址相关字段；绝不返回密钥、内部 IP/端口、密码或 integration.*。
app.get('/api/config', (req, res) => {
  res.json({
    publicAddress: config.public.address,
    copyText: config.public.copyText,
    mcVersion: config.public.mcVersion,
  });
});

// ─── Status API ───
app.get('/api/status', (req, res) => {
  // 优先取内网探测机结果；上游不可用时回退本机缓存/兜底数据
  proxyUpstream('/api/status', res, (rs) => {
    rs.json(statusCache.data || {
      online: false,
      players: 0,
      maxPlayers: 0,
      motd: '',
      version: config.mcVersion,
      scheduleStatus: 'offline',
      nextOpen: null,
      nextOpenText: '',
    });
  });
});

// ─── 并发检测所有 MC 服务器，取延迟最低的 ───
async function pingAllServers() {
  const results = await Promise.allSettled(
    config.mcServers.map(s => doPing(s.host, s.port))
  );
  const good = results
    .map((r, i) => r.status === "fulfilled" ? r.value : null)
    .filter(Boolean);
  if (!good.length) return { online: false };
  return { online: true, ...good[0], allAddrs: good };
}
// 带重试版本：首次失败后等2秒再ping一次
async function pingWithRetry() {
  let result = await pingAllServers();
  if (!result.online) {
    await new Promise(r => setTimeout(r, 2000));
    result = await pingAllServers();
  }
  return result;
}


// ─── 后端定期检测服务器状态 ───
async function refreshStatus() {
  const result = await pingWithRetry();
  const localNow = getLocalNow();
  const schedule = getRemaining(localNow);

  let data;
  if (result.online) {
    // prefer mcping results over TCP fallback
    let best;
    if (result.allAddrs) {
      const real = result.allAddrs.filter(a => !a.tcpFallback);
      best = real.length ? real[0] : result.allAddrs[0];
    } else {
      best = result;
    }
    const cfgSrv = config.mcServers.find(s => s.host === best.host && s.port === best.port);
    // 对外只下发公开域名（publicHost），避免泄露内网探测地址
    const showHost = (cfgSrv && cfgSrv.publicHost) || best.host;
    const displayAddr = best.port === 25565 ? showHost : showHost + ":" + best.port;
    data = {
      online: true,
      players: best.players,
      maxPlayers: best.maxPlayers,
      playerList: best.playerList,
      favicon: best.favicon,
      motd: best.motd,
      version: best.version,
      bestAddr: displayAddr,

      scheduleStatus: schedule.status,
    };
  } else {
    data = {
      online: false,
      players: 0,
      maxPlayers: 0,
      motd: "",
      version: config.mcVersion,
      bestAddr: "",
      scheduleStatus: schedule.status,
      nextOpen: schedule.nextOpen ? schedule.nextOpen.toISOString() : null,
      nextOpenText: schedule.nextOpen ? formatTimeDiff(schedule.nextOpen) : "",
    };
  }
  statusCache = { data, time: Date.now() };
}
// 立即执行一次，之后每 30 秒刷新
refreshStatus();
setInterval(refreshStatus, config.server.cacheTTL);

// ─── Announcements API ───
app.get('/api/announcements', (req, res) => {
  const now = Date.now();
  if (announceCache.data && now - announceCache.time < config.server.announceTTL) {
    return res.json(announceCache.data);
  }
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'data', 'announcements.json'), 'utf-8');
    const list = JSON.parse(raw);
    const sorted = list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    announceCache = { data: sorted, time: now };
    res.json(sorted);
  } catch (e) {
    res.status(500).json({ error: 'Failed to read announcements' });
  }
});

// ─── 管理员首页（重定向到 upload/login） ───
app.get('/admin', (req, res) => {
  if (req.session && req.session.admin) return res.redirect('/admin/upload');
  res.redirect('/admin/login');
});

// ─── 管理员登录页 ───
app.get('/admin/login', (req, res) => {
  if (req.session && req.session.admin) return res.redirect('/admin/upload');
  // 统一使用 public/admin/login.html（Yunqi Design System 2.0 登录页）
  res.sendFile(path.join(__dirname, 'public', 'admin', 'login.html'));
});

// ─── 管理员登录限流 ───
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: '<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="3;url=/admin/login"></head><body><p>登录尝试过于频繁，请15分钟后再试</p></body></html>'
});

// ─── 管理员登录验证 ───
app.post('/admin/login', loginLimiter, (req, res) => {
  if (req.body.pw === ADMIN_PW) {
    req.session.admin = true;
    return res.send('<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/admin/upload"></head><body><p>登录成功，正在跳转...</p><script>location.href="/admin/upload"</script></body></html>');
  }
  return res.send('<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/admin/login?err=1"></head><body><p>密码错误，正在跳转...</p><script>location.href="/admin/login?err=1"</script></body></html>');
});

// ─── 管理员退出 ───
app.get('/admin/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/admin/login'));
});

// ─── 上传管理页 ───
app.get('/admin/upload', requireLogin, (req, res) => {
  const list = S.listSC.all();
  const featuredIds = list.filter(x => x.featured).map(x => x.id);
  res.send(`<!DOCTYPE html><html lang="zh-CN" data-theme-default="dark"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>图片管理 - 云栖小站</title><script src="/js/theme.js?v=20261201s"></script><link rel="stylesheet" href="/css/style.css?v=20261201s"><link rel="stylesheet" href="/css/site.css?v=20261201s"><link rel="stylesheet" href="/css/admin-legacy.css?v=20261201s"><style>.drop-zone{border:1px dashed var(--q-line-2);border-radius:0;padding:40px 20px;text-align:center;cursor:pointer;transition:border-color .3s,background .3s;color:var(--yq-text-muted);font-size:14px}.drop-zone:hover,.drop-zone.dragover{border-color:var(--accent);background:var(--yq-primary-soft)}.drop-zone input{display:none}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,140px),1fr));gap:12px;margin-top:16px}.grid-item{position:relative;aspect-ratio:16/9;border-radius:0;overflow:hidden;background:var(--yq-surface);border:1px solid var(--q-line)}.grid-item img{width:100%;height:100%;object-fit:cover}.grid-item .del{position:absolute;top:6px;right:6px;width:26px;height:26px;border-radius:50%;border:none;background:rgba(0,0,0,0.55);color:#fff;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .25s;z-index:2}.grid-item .del:hover{background:rgba(255,69,58,0.85)}.grid-item .star-btn{position:absolute;top:6px;left:6px;width:26px;height:26px;border-radius:50%;border:none;background:rgba(0,0,0,0.55);color:#fff;font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background var(--yq-motion-base);z-index:2}.grid-item .star-btn.active{background:rgba(255,149,0,0.85)}.grid-item.featured{border-color:var(--yq-accent);box-shadow:0 0 0 1px var(--yq-accent)}.progress-wrap{padding:20px 0 4px}.progress-track{width:100%;height:8px;border-radius:0;background:var(--glass-border);overflow:hidden}.progress-bar{height:100%;width:0;border-radius:0;background:linear-gradient(90deg,var(--accent),var(--yq-primary-hover));transition:width .2s ease}.progress-label{text-align:center;font-size:12px;color:var(--text-secondary);margin-top:8px}@media(max-width:500px){.grid{grid-template-columns:repeat(2,1fr)}}@media(prefers-reduced-motion:reduce){.drop-zone,.progress-bar,.grid-item .del,.grid-item .star-btn{transition:none}}</style><link rel="stylesheet" href="/css/qiguang.css?v=20261201s"><script defer src="/js/qiguang.js?v=20261201s"></script></head><body class="legacy-admin" data-page="admin-upload"><header class="legacy-header"><h1>图片管理</h1><nav class="nav-links" aria-label="管理导航"><a href="/manage">运维面板</a><a href="/admin/community">圈子</a><a href="/admin/announce">公告</a><a href="/admin/surveys">问卷</a><a href="/admin/logout">退出</a></nav></header><div class="card"><div class="drop-zone" id="dropZone" role="button" tabindex="0">拖拽图片到这里，或点击选择<br><span style="font-size:12px;opacity:.7">支持 JPG / PNG / WebP，单张最大 10MB，自动压缩为 WebP</span></div>
  <div class="progress-wrap" id="progressWrap" style="display:none">
    <div class="progress-track"><div class="progress-bar" id="progressBar"></div></div>
    <div class="progress-label"><span id="progressPct">0%</span> · 正在压缩并上传...</div>
  </div>
</div>
<div class="card"><div style="font-size:13px;font-weight:600;color:var(--yq-text-muted);margin-bottom:8px">⭐ 首页精选（点击星星切换，最多3张）</div><div id="featuredCount" role="status" style="font-size:var(--yq-text-sm);color:var(--yq-text-muted);margin-bottom:var(--yq-space-3)">当前已选 ${featuredIds.length}/3 张</div><div class="grid" id="featuredGrid">${list.map(img => `<div class="grid-item${img.featured ? ' featured' : ''}" id="fg-${img.id}"><img src="${img.src}" alt=""><button class="star-btn${img.featured ? ' active' : ''}" aria-label="首页精选" aria-pressed="${Boolean(img.featured)}" onclick="toggleFeatured(${img.id}, this)">${img.featured ? '★' : '☆'}</button></div>`).join('')}</div><div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px;align-items:center"><span id="featuredMsg" style="font-size:13px;color:var(--yq-text-muted)"></span><button class="btn btn-primary" type="button" onclick="saveFeatured()">💾 保存精选</button></div></div><div class="card"><div style="font-size:13px;font-weight:600;color:var(--yq-text-muted);margin-bottom:8px">全部图片 (${list.length})</div><div class="grid" id="grid">${list.map((img, i) => `<div class="grid-item"><img src="${img.src}" alt=""><button class="del" data-idx="${i}" onclick="delImg(${i})">✕</button></div>`).join('')}</div></div><div class="toast" role="status" id="toast"></div><script>
let featuredState = ${JSON.stringify(featuredIds)};
function showtoast(m){const t=document.getElementById('toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2000)}
const dz=document.getElementById('dropZone'),fi=document.createElement('input');fi.type='file';fi.accept='image/jpeg,image/png,image/webp';fi.multiple=true;
dz.onclick = () => fi.click();
dz.onkeydown = event => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  fi.click();
};
fi.onchange = () => upload(fi.files);
dz.ondragover=e=>{e.preventDefault();dz.classList.add('dragover')};
dz.ondragleave=()=>dz.classList.remove('dragover');
dz.ondrop=e=>{e.preventDefault();dz.classList.remove('dragover');upload(e.dataTransfer.files)};
function upload(files){
  const maxSize=10*1024*1024;
  for(const f of files)if(f.size>maxSize)return showtoast('⚠️ 文件太大，单张不能超过10MB');
  const fd=new FormData();for(const f of files)fd.append('images',f);
  const dz=document.querySelector('.drop-zone');
  const progress = document.getElementById('progressWrap');
  const bar=document.getElementById('progressBar');
  const pct=document.getElementById('progressPct');
  dz.hidden = true;
  progress.style.display = '';
  bar.style.width = '0%';
  pct.textContent = '0%';
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/api/upload',true);
  xhr.upload.onprogress=function(e){
    if(e.lengthComputable){const p=Math.round(e.loaded/e.total*100);pct.textContent=p+'%';bar.style.width=p+'%'}
  };
  xhr.onload=function(){
    if(xhr.status===200){
      const d=JSON.parse(xhr.responseText);
      if(d.ok){showtoast('✅ 上传成功');setTimeout(()=>location.reload(),600)}
      else showtoast(d.error||'上传失败');
    }else showtoast('网络错误');
  };
  xhr.onerror=function(){showtoast('网络错误')};
  xhr.onloadend = () => {
    dz.hidden = false;
    progress.style.display = 'none';
    fi.value = '';
  };
  xhr.send(fd);
}
function delImg(i){if(!confirm('确定删除这张图片？'))return;fetch('/api/upload',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({index:i})}).then(r=>r.json()).then(d=>{if(d.ok)location.reload();else showtoast(d.error||'删除失败')})}
function toggleFeatured(id, button) {
  const index = featuredState.indexOf(id);
  const selecting = index === -1;
  if (selecting && featuredState.length >= 3) {
    showtoast('最多选择 3 张图片');
    return;
  }
  if (selecting) featuredState.push(id);
  else featuredState.splice(index, 1);
  button.classList.toggle('active', selecting);
  button.closest('.grid-item').classList.toggle('featured', selecting);
  button.setAttribute('aria-pressed', String(selecting));
  document.getElementById('featuredCount').textContent = '当前已选 ' + featuredState.length + '/3 张';
}
async function saveFeatured() {
  document.getElementById('featuredMsg').textContent = '⏳ 保存中...';
  const r = await fetch('/api/admin/featured', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ ids: featuredState })});
  const d = await r.json();
  if (d.ok) { document.getElementById('featuredMsg').textContent = '✅ 已保存'; setTimeout(() => document.getElementById('featuredMsg').textContent = '', 2000); }
  else { document.getElementById('featuredMsg').textContent = '❌ ' + (d.error || '失败'); }
}
</script></body></html>`);
});


// ─── 公告管理页 ───
app.get('/admin/announce', requireLogin, (req, res) => {
  const list = readAnnounces();
  const itemsHtml = list.map(a => `
    <div class="announce-row" data-id="${a.id}">
      <div class="announce-head">
        <span class="announce-title-text">${a.pinned ? '📌 ' : ''}${a.title}</span>
        <span class="announce-date">${a.date}</span>
      </div>
      <div class="announce-body">${a.content || ''}</div>
      <div class="announce-actions">
        <button class="btn btn-sm" onclick="editAnn(${a.id})">编辑</button>
        <button class="btn btn-sm ${a.pinned ? 'btn-warn' : 'btn-outline'}" onclick="pinAnn(${a.id})">${a.pinned ? '取消置顶' : '置顶'}</button>
        <button class="btn btn-sm btn-danger" onclick="delAnn(${a.id})">删除</button>
      </div>
    </div>
  `).join('');

  res.send(`<!DOCTYPE html><html lang="zh-CN" data-theme-default="dark"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>公告管理 - 云栖小站</title><script src="/js/theme.js?v=20261201s"></script><link rel="stylesheet" href="/css/style.css?v=20261201s"><link rel="stylesheet" href="/css/site.css?v=20261201s"><link rel="stylesheet" href="/css/admin-legacy.css?v=20261201s"><style>.announce-row{padding:14px 0;border-bottom:1px solid var(--yq-divider)}.announce-row:last-child{border-bottom:none}.announce-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px}.announce-title-text{font-size:14px;font-weight:600}.announce-date{font-size:11px;color:var(--text-secondary)}.announce-body{font-size:13px;color:var(--text-secondary);margin-bottom:8px;line-height:1.5;white-space:pre-wrap}.announce-actions{display:flex;gap:6px}</style><link rel="stylesheet" href="/css/qiguang.css?v=20261201s"><script defer src="/js/qiguang.js?v=20261201s"></script></head><body class="legacy-admin" data-page="admin-announce"><header class="legacy-header"><h1>公告管理</h1><nav class="nav-links" aria-label="管理导航"><a href="/manage">运维面板</a><a href="/admin/upload">图片</a><a href="/admin/community">圈子</a><a href="/admin/surveys">问卷</a><a href="/admin/logout">退出</a></nav></header><div class="card"><h2>添加公告</h2><input id="newTitle" placeholder="公告标题" /><textarea id="newContent" placeholder="公告内容（可选）"></textarea><button class="btn btn-primary" onclick="addAnn()">添加</button></div><div class="card"><h2>已有公告 (${list.length})</h2><div id="annList">${list.length ? itemsHtml : '<div style="padding:12px;text-align:center;color:var(--text-secondary);font-size:13px">暂无公告</div>'}</div></div><div class="toast" role="status" id="toast"></div><div class="modal-overlay" id="modal"><div class="modal"><h3>编辑公告</h3><input id="editId" type="hidden" /><input id="editTitle" placeholder="公告标题" /><textarea id="editContent" placeholder="公告内容（可选）"></textarea><div class="modal-actions"><button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveEdit()">保存</button></div></div></div><script>function toast(msg){const t=document.getElementById('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2000)}async function api(method,url,body){const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return r.json()}async function addAnn(){const t=document.getElementById('newTitle').value.trim();const c=document.getElementById('newContent').value.trim();if(!t)return toast('标题不能为空');const d=await api('POST','/api/admin/announcements',{title:t,content:c});if(d.ok){toast('✅ 添加成功');location.reload()}else toast(d.error||'添加失败')}function editAnn(id){const row=document.querySelector(\`.announce-row[data-id="\${id}"]\`);if(!row)return;const title=row.querySelector('.announce-title-text').textContent.replace(/^📌 /,'');const content=row.querySelector('.announce-body').textContent;document.getElementById('editId').value=id;document.getElementById('editTitle').value=title;document.getElementById('editContent').value=content;document.getElementById('modal').classList.add('open')}function closeModal(){document.getElementById('modal').classList.remove('open')}async function saveEdit(){const id=parseInt(document.getElementById('editId').value);const t=document.getElementById('editTitle').value.trim();const c=document.getElementById('editContent').value.trim();if(!t)return toast('标题不能为空');const d=await api('PUT',\`/api/admin/announcements/\${id}\`,{title:t,content:c});if(d.ok){toast('✅ 修改成功');closeModal();location.reload()}else toast(d.error||'修改失败')}async function pinAnn(id){const d=await api('POST',\`/api/admin/announcements/\${id}/pin\`);if(d.ok){toast(d.pinned?'✅ 已置顶':'✅ 已取消置顶');location.reload()}else toast(d.error||'操作失败')}async function delAnn(id){if(!confirm('确定删除这条公告？'))return;const d=await api('DELETE',\`/api/admin/announcements/\${id}\`);if(d.ok){toast('✅ 已删除');location.reload()}else toast(d.error||'删除失败')}</script></body></html>`);
});

// ─── 图片上传 API ───
app.post('/api/upload', requireLogin, upload.array('images', 20), async (req, res) => {
  if (!req.files || req.files.length === 0) return res.json({ ok: false, error: '未选择文件' });
  try {
    for (const f of req.files) {
      const inPath = f.path;
      const outName = f.filename.replace(/\.[^.]+$/, '.webp');
      const outPath = path.join(uploadDir, outName);
      // Compress to WebP, max 1920px, 80% quality
      await sharp(inPath)
        .resize(1920, 1080, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(outPath);
      // Remove original
      if (inPath !== outPath) fs.unlinkSync(inPath);
      S.insertSC.run('/uploads/' + outName, Date.now());
    }
    res.json({ ok: true, count: req.files.length });
  } catch (e) {
    console.error('Upload error:', e);
    res.json({ ok: false, error: '处理图片失败' });
  }
});

// ─── 图片删除 API ───
app.delete('/api/upload', requireLogin, (req, res) => {
  const idx = req.body.index;
  const list = S.listSC.all();
  if (idx < 0 || idx >= list.length) return res.json({ ok: false, error: '索引无效' });
  const img = list[idx];
  const filePath = path.join(__dirname, 'public', img.src);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  S.delSC.run(img.id);
  res.json({ ok: true });
});


// ─── 公告文件读写 ───
const ANNOUNCE_PATH = path.join(__dirname, 'data', 'announcements.json');
function readAnnounces() {
  try { return JSON.parse(fs.readFileSync(ANNOUNCE_PATH, 'utf-8')); }
  catch { return []; }
}
function writeAnnounces(list) {
  fs.writeFileSync(ANNOUNCE_PATH, JSON.stringify(list, null, 2), 'utf-8');
  announceCache = { data: null, time: 0 }; // 清除缓存
}

// ─── 公告管理 API ───

// 添加公告
app.post('/api/admin/announcements', requireLogin, (req, res) => {
  const { title, content } = req.body;
  if (!title || !title.trim()) return res.json({ ok: false, error: '标题不能为空' });
  const list = readAnnounces();
  const maxId = list.reduce((m, a) => Math.max(m, a.id || 0), 0);
  const today = new Date().toISOString().slice(0, 10);
  list.push({ id: maxId + 1, title: title.trim(), content: (content || '').trim(), date: today, pinned: false });
  writeAnnounces(list);
  res.json({ ok: true });
});

// 修改公告
app.put('/api/admin/announcements/:id', requireLogin, (req, res) => {
  const id = parseInt(req.params.id);
  const { title, content } = req.body;
  const list = readAnnounces();
  const idx = list.findIndex(a => a.id === id);
  if (idx === -1) return res.json({ ok: false, error: '公告不存在' });
  if (title !== undefined) list[idx].title = title.trim();
  if (content !== undefined) list[idx].content = (content || '').trim();
  writeAnnounces(list);
  res.json({ ok: true });
});

// 删除公告
app.delete('/api/admin/announcements/:id', requireLogin, (req, res) => {
  const id = parseInt(req.params.id);
  const list = readAnnounces();
  const idx = list.findIndex(a => a.id === id);
  if (idx === -1) return res.json({ ok: false, error: '公告不存在' });
  list.splice(idx, 1);
  writeAnnounces(list);
  res.json({ ok: true });
});

// 置顶 / 取消置顶
app.post('/api/admin/announcements/:id/pin', requireLogin, (req, res) => {
  const id = parseInt(req.params.id);
  const list = readAnnounces();
  const idx = list.findIndex(a => a.id === id);
  if (idx === -1) return res.json({ ok: false, error: '公告不存在' });
  list[idx].pinned = !list[idx].pinned;
  writeAnnounces(list);
  res.json({ ok: true, pinned: list[idx].pinned });
});


// ─── 管理：圈子帖子列表 ───
app.get('/admin/community', requireLogin, (req, res) => {
  const list = S.listAllPosts.all();
  const esc = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/'/g,"&#39;").replace(/"/g,"&quot;");
  const itemsHtml = list.map(p => `
    <div class="post-row" data-id="${p.id}">
      <div class="post-head">
        <span class="post-nick">${esc(p.nickname)}</span>
        <span class="post-time">${new Date(p.time).toLocaleString('zh-CN')}</span>
        <span class="post-likes">♥ ${p.likes}</span>
      </div>
      <div class="post-body">${esc(p.content)}</div>
      <div class="post-actions">
        <button class="btn btn-sm btn-outline" onclick="editPost('${p.id}')">编辑</button>
        <button class="btn btn-sm btn-danger" onclick="delPost('${p.id}')">删除</button>
      </div>
    </div>
  `).join('');
  res.send(`<!DOCTYPE html><html lang="zh-CN" data-theme-default="dark"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>圈子管理 - 云栖小站</title><script src="/js/theme.js?v=20261201s"></script><link rel="stylesheet" href="/css/style.css?v=20261201s"><link rel="stylesheet" href="/css/site.css?v=20261201s"><link rel="stylesheet" href="/css/admin-legacy.css?v=20261201s"><style>.post-row{padding:12px 0;border-bottom:1px solid var(--yq-divider)}.post-row:last-child{border-bottom:none}.post-head{display:flex;align-items:center;gap:8px;margin-bottom:4px}.post-nick{font-size:13px;font-weight:600}.post-time{font-size:11px;color:var(--text-secondary)}.post-likes{font-size:11px;color:var(--yq-danger);margin-left:auto}.post-body{font-size:13px;color:var(--text-secondary);margin-bottom:8px;line-height:1.5;white-space:pre-wrap}.post-actions{display:flex;gap:6px}.empty{text-align:center;padding:20px;color:var(--text-secondary);font-size:13px}</style><link rel="stylesheet" href="/css/qiguang.css?v=20261201s"><script defer src="/js/qiguang.js?v=20261201s"></script></head><body class="legacy-admin" data-page="admin-community"><header class="legacy-header"><h1>圈子管理</h1><nav class="nav-links" aria-label="管理导航"><a href="/manage">运维面板</a><a href="/admin/upload">图片</a><a href="/admin/announce">公告</a><a href="/admin/surveys">问卷</a><a href="/admin/logout">退出</a></nav></header><div class="card"><h2>圈子帖子 (${list.length})</h2><div id="postList">${list.length ? itemsHtml : '<div class="empty">暂无帖子</div>'}</div></div><div class="toast" role="status" id="toast"></div><div class="modal-overlay" id="modal"><div class="modal"><h3>编辑帖子</h3><input id="editId" type="hidden" /><textarea id="editContent" placeholder="帖子内容" maxlength="500"></textarea><div class="modal-actions"><button class="btn btn-outline" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="saveEdit()" >保存</button></div></div></div><script>function toast(msg){const t=document.getElementById('toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2000)}async function api(method,url,body){const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return r.json()}async function delPost(id){if(!confirm('确定删除这条帖子？'))return;const d=await api('DELETE','/api/admin/community/'+id);if(d.ok){toast('✅ 已删除');document.querySelector('[data-id="'+id+'"]').remove()}else toast(d.error||'删除失败')}function editPost(id){const row=document.querySelector('[data-id="'+id+'"]');if(!row)return;const body=row.querySelector('.post-body').textContent;document.getElementById('editId').value=id;document.getElementById('editContent').value=body;document.getElementById('modal').classList.add('open')}function closeModal(){document.getElementById('modal').classList.remove('open')}async function saveEdit(){const id=document.getElementById('editId').value;const c=document.getElementById('editContent').value.trim();if(!c)return toast('内容不能为空');const d=await api('PUT','/api/admin/community/'+id,{content:c});if(d.ok){toast('✅ 修改成功');closeModal();window.location.reload()}else toast(d.error||'修改失败')}</script></body></html>`);
});

// ─── 管理：删除圈子帖子 ───
app.delete('/api/admin/community/:id', requireLogin, (req, res) => {
  const id = req.params.id;
  const post = S.getPost.get(id);
  if (!post) return res.json({ ok: false, error: '帖子不存在' });
  S.deletePost.run(id);
  res.json({ ok: true });
});

// ─── 管理：编辑圈子帖子 ───
app.put('/api/admin/community/:id', requireLogin, (req, res) => {
  const id = req.params.id;
  const { content } = req.body;
  if (!content || !content.trim()) return res.json({ ok: false, error: '内容不能为空' });
  if (content.length > 500) return res.json({ ok: false, error: '内容过长' });
  const post = S.getPost.get(id);
  if (!post) return res.json({ ok: false, error: '帖子不存在' });
  S.updatePost.run(content.trim(), id);
  res.json({ ok: true });
});

// ─── 社区数据（已迁移至 SQLite） ───
// 所有数据操作使用 S 对象中的预编译语句

// ─── 密码加密 ───
// 弱密码检查：与游戏内 LimboAuth 的 unsafe_passwords.txt 保持一致，
// 避免玩家在官网注册后同步到游戏时被拒。
let _weakSet = null;
function isWeakPassword(pw) {
  if (!_weakSet) {
    try {
      const fs2 = require('fs');
      _weakSet = new Set(fs2.readFileSync(path.join(__dirname, 'data', 'unsafe_passwords.txt'), 'utf8')
        .split('\n').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean));
    } catch (e) { _weakSet = new Set(); }
  }
  return _weakSet.has(String(pw).trim().toLowerCase());
}

function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(pw, salt, 10000, 64, 'sha512').toString('hex');
  return salt + ':' + hash;
}
function verifyPw(pw, stored) {
  const [salt, hash] = stored.split(':');
  const check = crypto.pbkdf2Sync(pw, salt, 10000, 64, 'sha512').toString('hex');
  return hash === check;
}

// ─── 登录验证中间件 ───
function requireCommunityLogin(req, res, next) {
  if (req.session && req.session.communityUser) return next();
  res.status(401).json({ ok: false, error: '请先登录', needLogin: true });
}

// ─── 点赞限流 ───
const likeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { ok: false, error: '操作太频繁，请稍后再试' }
});

// ─── User-Agent 检查 ───
function uaCheck(req, res, next) {
  const ua = req.headers['user-agent'];
  if (!ua || ua.length < 10) return res.json({ ok: false, error: '请求异常' });
  next();
}

// ═══════════════════════════════════════════
// Auth API
// ═══════════════════════════════════════════

// ─── 注册 ───

// ─── 待同步注册（MC 服 stats-api 拉取，需 token） ───
app.get('/api/auth/pending-sync', (req, res) => {
  if (!process.env.SYNC_TOKEN || req.headers['x-sync-token'] !== process.env.SYNC_TOKEN)
    return res.json({ ok: false, error: 'invalid token' });
  res.json({ ok: true, users: S.getPendingAuthSyncs.all() });
});

app.post('/api/auth/pending-sync/mark', (req, res) => {
  if (!process.env.SYNC_TOKEN || req.headers['x-sync-token'] !== process.env.SYNC_TOKEN)
    return res.json({ ok: false, error: 'invalid token' });
  const { username } = req.body || {};
  if (username) S.markPendingAuthSync.run(username);
  res.json({ ok: true });
});

// 游戏账号 → 官网社区：由 mc99 的 stats-api 每 10 秒推送新注册的游戏账号。
// 本地不设密码（密码由游戏侧 LimboAuth 保管），官网登录时走游戏密码验证。
app.post('/api/auth/sync-mc-user', (req, res) => {
  const name = ((req.body && req.body.username) ? String(req.body.username).trim() : '');
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name))
    return res.json({ ok: false, error: '无效用户名' });
  if (S.getUser.get(name)) return res.json({ ok: false, error: '用户名已存在' });
  S.insertUser.run(name, '', Date.now());
  res.json({ ok: true, username: name });
});

app.post('/api/auth/register', (req, res) => {
  const { username, password } = req.body;
  const name = username ? username.trim() : '';
  if (!name || !/^[A-Za-z0-9_]{3,16}$/.test(name))
    return res.json({ ok: false, error: '用户名需 3-16 位字母、数字或下划线' });
  if (!password || password.length < 6)
    return res.json({ ok: false, error: '密码至少 6 位' });
  if (isWeakPassword(password))
    return res.json({ ok: false, error: '密码强度太弱，请换一个' });
  if (S.getUser.get(name)) return res.json({ ok: false, error: '用户名已存在' });
  S.insertUser.run(name, hashPw(password), Date.now());
  S.insertPendingAuthSync.run(name, password, Date.now());
  console.log('[AuthSync] Pending MC sync queued:', name);
  req.session.communityUser = { username: name };
  res.json({ ok: true, username: name });
});

// ─── 登录（支持游戏密码 + 社区密码） ───
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  const name = username ? username.trim() : '';
  if (!name || !password) return res.json({ ok: false, error: '请输入用户名和密码' });

  // 0. 社区账号密码优先本地校验：命中直接放行（毫秒级），不必跨洋问 AuthMe。
  //    纯游戏账号在库里的 password 为空，自然落到下面的 AuthMe 分支。
  const localUser = S.getUser.get(name);
  if (localUser && localUser.password && verifyPw(password, localUser.password)) {
    req.session.communityUser = { username: name };
    return res.json({ ok: true, username: name, from_game: false });
  }

  // 1. 尝试通过 AuthMe 验证游戏密码
  const httpMod = require('http');
  const verifyOpts = {
    hostname: config.integration.authmeHost,
    port: config.integration.authmePort,
    path: '/api/auth/verify?user=' + encodeURIComponent(name) + '&password=' + encodeURIComponent(password),
    method: 'GET',
    timeout: 15000,
  };
  const vReq = httpMod.request(verifyOpts, function(vRes) {
    let body = '';
    vRes.on('data', function(chunk) { body += chunk; });
    vRes.on('end', function() {
      try {
        const v = JSON.parse(body);
        if (v.ok === true) {
          // 游戏密码正确 → 自动创建社区账号（如不存在）
          const existing = S.getUser.get(name);
          if (!existing) {
            S.insertUser.run(name, '', Date.now());  // 空密码，因为用游戏密码登录
          }
          req.session.communityUser = { username: name };
          return res.json({ ok: true, username: name, from_game: true });
        }
      } catch(e) {}

      // 2. 游戏密码验证失败 → 尝试社区账号
      const user = S.getUser.get(name);
      if (user && user.password && verifyPw(password, user.password)) {
        req.session.communityUser = { username: name };
        return res.json({ ok: true, username: name, from_game: false });
      }

      // 3. 都不行
      res.json({ ok: false, error: '用户名或密码错误' });
    });
  });
  vReq.on('timeout', function() {
    // http.request 的 timeout 只是发事件，不会自动中断；必须自己 destroy，
    // 否则请求永久挂起，前端按钮会一直禁用。
    vReq.destroy();
    return res.json({ ok: false, error: '验证服务超时' });
  });
  vReq.on('error', function() {
    // MC 服不可达时，仅使用社区账号
    const user = S.getUser.get(name);
    if (user && user.password && verifyPw(password, user.password)) {
      req.session.communityUser = { username: name };
      return res.json({ ok: true, username: name, from_game: false });
    }
    res.json({ ok: false, error: '用户名或密码错误' });
  });
  vReq.end();
});

// ─── 退出 ───
app.post('/api/auth/logout', (req, res) => {
  req.session.communityUser = null;
  res.json({ ok: true });
});

// ─── 签到 ───
app.post('/api/checkin', (req, res) => {
  if (!req.session || !req.session.communityUser)
    return res.json({ ok: false, error: '未登录' });
  const name = req.session.communityUser.username;
  const today = new Date().toISOString().slice(0, 10);
  const existing = S.getCheckin.get(name, today);
  if (existing) return res.json({ ok: false, error: '今日已签到' });
  S.addCheckin.run(name, today, Date.now());
  const cnt = S.countCheckins.get(name).cnt;
  // 计算连续签到
  const rows = S.recentCheckins.all(name);
  let streak = 0;
  const d = new Date();
  for (let i = 0; i < rows.length; i++) {
    const expected = new Date(d);
    expected.setDate(expected.getDate() - i);
    const y = expected.getFullYear();
    const m = String(expected.getMonth() + 1).padStart(2, '0');
    const day = String(expected.getDate()).padStart(2, '0');
    if (rows[i].date === y + '-' + m + '-' + day) streak++;
    else break;
  }
  res.json({ ok: true, total: cnt, streak: streak });
});

// ─── 签到状态 ───
app.get('/api/checkin/status', (req, res) => {
  if (!req.session || !req.session.communityUser)
    return res.json({ ok: false, error: '未登录' });
  const name = req.session.communityUser.username;
  const today = new Date().toISOString().slice(0, 10);
  const done = !!S.getCheckin.get(name, today);
  const cnt = S.countCheckins.get(name).cnt;
  // 连续签到
  const rows = S.recentCheckins.all(name);
  let streak = 0;
  const d = new Date();
  for (let i = 0; i < rows.length; i++) {
    const expected = new Date(d);
    expected.setDate(expected.getDate() - i);
    const y = expected.getFullYear();
    const m = String(expected.getMonth() + 1).padStart(2, '0');
    const day = String(expected.getDate()).padStart(2, '0');
    if (rows[i].date === y + '-' + m + '-' + day) streak++;
    else break;
  }
  res.json({ ok: true, checked_in: done, total: cnt, streak: streak });
});

// ─── 当前登录状态 ───
app.get('/api/auth/me', (req, res) => {
  if (req.session && req.session.communityUser) {
    return res.json({ ok: true, username: req.session.communityUser.username });
  }
  res.json({ ok: false, username: null });
});


// ─── 用户个人信息 ───
// ─── 数据看板 API ───
app.get('/api/stats/history', (req, res) => {
  try {
    // Daily registrations from users table
    const regs = db.prepare(`
      SELECT date(created_at / 1000, 'unixepoch', 'localtime') as date,
             COUNT(*) as count
      FROM users GROUP BY date ORDER BY date
    `).all();

    // Global stats snapshots
    const snaps = db.prepare('SELECT * FROM stats_history ORDER BY time ASC').all();
    const snapshots = snaps.map(s => ({
      label: new Date(s.time * 1000).toLocaleDateString('zh-CN', {month:'short',day:'numeric',hour:'2-digit'}),
      damage_dealt: s.total_damage_dealt,
      damage_taken: s.total_damage_taken,
      blocks_placed: s.total_blocks_placed,
      blocks_mined: s.total_blocks_mined,
    }));

    // Latest snapshot (or zeros)
    const latest = snaps.length > 0 ? snaps[snaps.length - 1] : {
      total_users: regs.reduce((s, r) => s + r.count, 0),
      total_damage_dealt: 0, total_damage_taken: 0,
      total_blocks_placed: 0, total_blocks_mined: 0
    };
    // Use game account count from snapshot (AuthMe), fallback to community sum
    if (!latest.total_users || latest.total_users < regs.reduce((s, r) => s + r.count, 0)) {
      latest.total_users = regs.reduce((s, r) => s + r.count, 0);
    }

    res.json({ ok: true, registrations: regs, snapshots, latest });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/user/profile', (req, res) => {
  if (!req.session || !req.session.communityUser) {
    return res.json({ ok: false, error: '未登录' });
  }
  const username = req.session.communityUser.username;
  const user = S.getUser.get(username);
  if (!user) return res.json({ ok: false, error: '用户不存在' });

  const regDate = user.created_at;
  const daysSince = Math.floor((Date.now() - regDate) / 86400000);

  const httpMod = require('http');
  const options = {
    hostname: config.integration.authmeHost,
    port: config.integration.authmePort,
    path: '/api/stats?user=' + encodeURIComponent(username),
    method: 'GET',
    timeout: 15000,
  };
  const mcReq = httpMod.request(options, function(mcRes) {
    let body = '';
    mcRes.on('data', function(chunk) { body += chunk; });
    mcRes.on('end', function() {
      let mcData = null;
      try { mcData = JSON.parse(body); } catch(e) {}
      if (mcRes.statusCode !== 200 || !mcData || mcData.error) {
        return res.json({
          ok: true,
          username: username,
          reg_date: regDate,
          days_since_register: daysSince,
          mc: null,
        });
      }
      const playTicks = mcData.play_time || 0;
      const playHours = Math.floor(playTicks / 72000);
      const playMinutes = Math.floor((playTicks % 72000) / 1200);
      const walkKm = Math.floor((mcData.walk_cm || 0) / 100000);

      res.json({
        ok: true,
        username: username,
        reg_date: regDate,
        days_since_register: daysSince,
        mc: {
          play_time: playTicks,
          play_time_str: playHours + 'h' + (playMinutes > 0 ? playMinutes + 'm' : ''),
          deaths: mcData.deaths || 0,
          player_kills: mcData.player_kills || 0,
          mob_kills: mcData.mob_kills || 0,
          damage_dealt: mcData.damage_dealt || 0,
          damage_taken: mcData.damage_taken || 0,
          walk_km: walkKm,
          jumps: mcData.jumps || 0,
          advancements_done: mcData.advancements_done || 0,
        },
      });
    });
  });
  mcReq.on('error', function() {
    res.json({
      ok: true,
      username: username,
      reg_date: regDate,
      days_since_register: daysSince,
      mc: null,
    });
  });
  mcReq.end();
});

// ═══════════════════════════════════════════
// Community API

// ═══════════════════════════════════════════

// ─── 社区：发布留言 ───
app.post('/api/community/post', requireCommunityLogin, (req, res) => {
  const { content } = req.body;
  const username = req.session.communityUser.username;
  if (!content || !content.trim()) return res.json({ ok: false, error: '内容不能为空' });
  if (content.length > 500) return res.json({ ok: false, error: '内容过长' });
  const postId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  S.insertPost.run(postId, username, content.trim(), Date.now());
  const total = S.countPosts.get().total;
  if (total > 200) S.trimPosts.run(200);
  res.json({ ok: true, post: { id: postId, nickname: username, content: content.trim(), time: Date.now(), likes: 0 } });
});

// ─── 社区：获取留言列表 ───
app.get('/api/community/posts', (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 20;
    const total = S.countPosts.get().total;
    const currentUser = req.session?.communityUser?.username || null;
    const list = S.listPosts.all(limit, (page - 1) * limit).map(p => ({
      id: p.id, nickname: p.nickname, content: p.content,
      time: p.time, likes: p.likes,
      liked: currentUser ? !!S.hasLike.get(p.id, currentUser) : false
    }));
    res.json({ ok: true, list, total, page, hasMore: page * limit < total });
  } catch { res.json({ ok: false, list: [] }); }
});

// ─── 社区：读取单条留言 ───
app.get('/api/community/posts/:id', (req, res) => {
  const post = S.getPost.get(req.params.id);
  if (!post) return res.status(404).json({ ok: false, error: '留言不存在' });
  const username = req.session?.communityUser?.username;
  const { id, nickname, content, time, likes } = post;
  res.json({ ok: true, post: { id, nickname, content, time, likes, liked: !!(username && S.hasLike.get(id, username)) } });
});

// ─── 社区：点赞 ───
app.post('/api/community/like/:id', requireCommunityLogin, likeLimiter, uaCheck, (req, res) => {
  const username = req.session.communityUser.username;
  const post = S.getPost.get(req.params.id);
  if (!post) return res.json({ ok: false, error: '留言不存在' });
  if (S.hasLike.get(req.params.id, username)) return res.json({ ok: false, error: '已点过赞' });
  db.transaction(() => { S.addLike.run(req.params.id, username); S.incrLike.run(req.params.id); })();
  const updated = S.getPost.get(req.params.id);
  res.json({ ok: true, likes: updated.likes });
});

// ─── 社区：热门排行 ───
app.get('/api/community/top', (req, res) => {
  try { res.json({ ok: true, list: S.topPosts.all() }); }
  catch { res.json({ ok: true, list: [] }); }
});

// ─── 精选图片 API（公开，最多 3 张）───
app.get('/api/showcase/featured', (req, res) => {
  try { res.json({ images: S.featuredSC.all() }); }
  catch { res.json({ images: [] }); }
});

// ─── 全部图片 API（公开，用于图库页）───
app.get('/api/showcase/all', (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 12));
    const offset = (page - 1) * limit;
    const total = db.prepare('SELECT COUNT(*) as c FROM showcases').get();
    const rows = db.prepare('SELECT * FROM showcases ORDER BY featured DESC, time DESC LIMIT ? OFFSET ?').all(limit, offset);
    res.json({ images: rows, total: total.c, page: page, hasMore: offset + limit < total.c });
  } catch { res.json({ images: [] }); }
});

// ─── 管理员设置精选图片 ───
app.post('/api/admin/featured', requireLogin, (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length > 3) return res.status(400).json({ error: '最多选3张' });
  const tx = db.transaction(() => {
    S.setFeatured.run();
    ids.forEach(id => S.setFeaturedSC.run(id));
  });
  tx();
  res.json({ ok: true });
});

// ─── 展示图片列表 API（公开） ───
app.get('/api/showcase', (req, res) => {
  try { res.json({ images: S.listSC.all() }); }
  catch { res.json({ images: [] }); }
});

// ─── 全局统计 API ───
app.get('/api/stats/global', (req, res) => {
  const opts = {
    hostname: config.integration.authmeHost,
    port: config.integration.authmePort,
    path: '/api/stats/global',
    method: 'GET',
    timeout: 10000,
  };
  const proxyReq = http.request(opts, (proxyRes) => {
    let body = '';
    proxyRes.on('data', (c) => body += c);
    proxyRes.on('end', () => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json');
      res.statusCode = proxyRes.statusCode;
      res.end(body);
    });
  });
  proxyReq.on('error', () => {
    try { res.json({ ok: false, error: 'global stats unavailable' }); } catch {}
  });
  proxyReq.end();
});

// ─── 图库页 ───
app.get('/gallery', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'gallery.html'));
});

// ─── 静态托管：根路径返回 index.html ───
const publicFiles = express.static(path.join(__dirname, 'public'), {
  setHeaders(res, file) {
    if (/(?:hero-ink-(?:wide|portrait)\.webp|profile-cloudsea\.webp|hero-mc-wide\.webp|yunqi-wenkai\.woff2)$/.test(file)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }
  }
});
app.use('/public', publicFiles);
app.use(publicFiles);

// 标准路由 — 根路径
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 社区页
app.get('/community', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'community.html'));
});
app.get('/collection', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'collection.html'));
});

app.get('/stats', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'stats.html'));
});

app.get('/profile', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'profile.html'));
});


// ─── 排行榜缓存 ───
let leaderboardCache = { by_play_time: [], by_kills: [], by_damage: [] };

app.post("/api/leaderboard/sync", (req, res) => {
  const token = (req.body && req.body.token) || req.headers["x-sync-token"];
  if (!process.env.SYNC_TOKEN || token !== process.env.SYNC_TOKEN) {
    return res.json({ ok: false, error: "invalid token" });
  }
  const body = req.body || {};
  // 支持两种格式：{data:{...}} 或直接 {by_play_time:..., by_kills:..., by_damage:...}
  if (body.data) {
    leaderboardCache = body.data;
  } else if (body.by_play_time) {
    leaderboardCache = {
      by_play_time: body.by_play_time || [],
      by_kills: body.by_kills || [],
      by_damage: body.by_damage || [],
      by_skill_level: body.by_skill_level || []
    };
  }
  console.log("[Leaderboard] Synced from MC server at", new Date().toISOString());
  res.json({ ok: true });
});

app.get("/api/leaderboard", (req, res) => {
  res.json({ ok: true, ...leaderboardCache });
});

app.get('/leaderboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'leaderboard.html'));
});

// 玩家命令页
app.get("/vip-commands", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "commands-vip.html"));
});

app.get('/commands', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'commands-player.html'));
});

// 管理命令页
app.get('/admin-cmds', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'commands-admin.html'));
});

// ─── 监控页面（服务端渲染，避免 CSP 拦截） ───
// 用于存储在线人数趋势数据（内存中，重启后清空）
const playerTrendCache = [];
const MAX_TREND_POINTS = 30;

app.get("/monitor", async (req, res) => {
  try {
    // 监控数据优先取内网探测机，本机仅作降级
    let data;
    try {
      const r = await fetch(PROBE_UPSTREAM + '/api/monitor', { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      data = await r.json();
    } catch (upErr) {
      console.log(`[监控页] 上游不可用（${upErr.message}），回退本机探测`);
      data = await getMonitorData();
    }
    
    // 读取 HTML 模板
    let html = fs.readFileSync(path.join(__dirname, 'public', 'monitor.html'), 'utf-8');
    
    // 注入数据到 HTML
    const payload = JSON.stringify(data).replaceAll('<', '\\u003c');
    html = html.replace('<!-- monitor-data -->', () =>
      `<script type="application/json" id="monitorData">${payload}</script>`);
    
    res.send(html);
  } catch (e) {
    res.status(500).send('监控数据加载失败');
  }
});

// ─── 获取监控数据 ───
async function getMonitorData() {
  // 1. MC 服务器状态
  const mcServers = [];
  for (const srv of config.mcServers) {
    const result = await doPing(srv.host, srv.port);
    if (result && result.online) {
      // 获取 TPS (通过 RCON)
      let tps = null;
      try {
        if (process.env.RCON_HOST && process.env.RCON_PASSWORD) {
          tps = await getRconTps(process.env.RCON_HOST, parseInt(process.env.RCON_PORT || '25575', 10), process.env.RCON_PASSWORD, 'tps');
        }
        console.log(`[监控] ${srv.label} TPS: ${tps}`);
      } catch (rconErr) {
        console.log(`[监控] ${srv.label} RCON 失败: ${rconErr.message}`);
      }
      mcServers.push({
        name: srv.label || srv.host,
        host: srv.host,
        port: srv.port,
        online: true,
        players: result.players,
        maxPlayers: result.maxPlayers,
        tps: tps,
        version: result.version,
        motd: result.motd
      });
    } else {
      mcServers.push({
        name: srv.label || srv.host,
        host: srv.host,
        port: srv.port,
        online: false,
        players: 0,
        maxPlayers: 100,
        tps: null
      });
    }
  }

  // 2. 服务可用性
  const services = await checkServices();

  // 3. 在线人数趋势
  const playerCount = mcServers.length > 0 ? (mcServers[0].players || 0) : 0;
  playerTrendCache.push({
    time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    players: playerCount
  });
  if (playerTrendCache.length > MAX_TREND_POINTS) playerTrendCache.shift();

  // 4. 计算总体可用性
  const allServices = [...mcServers.map(s => ({ name: s.name, status: s.online ? 'up' : 'down' })), ...services];
  const totalServices = allServices.length;
  const healthyServices = allServices.filter(s => s.status === 'up').length;
  const overallPercent = totalServices > 0 ? Math.round((healthyServices / totalServices) * 100) : 0;

  // 对外只保留展示所需字段，剥离内部探测地址（host / port / url）
  const safeMc = mcServers.map(s => ({
    name: s.name, online: s.online, players: s.players, maxPlayers: s.maxPlayers,
    tps: s.tps, version: s.version, motd: s.motd
  }));
  const safeServices = services.map(s => ({
    name: s.name, status: s.status, uptime: s.uptime, latency: s.latency
  }));

  return {
    overallPercent,
    healthyServices,
    totalServices,
    mcServers: safeMc,
    services: safeServices,
    playerTrend: [...playerTrendCache],
    timestamp: Date.now()
  };
}

// ─── 监控 API（保留用于其他用途） ───
app.get("/api/monitor", (req, res) => {
  proxyUpstream('/api/monitor', res, async (rs) => {
    try {
      rs.json(await getMonitorData());
    } catch (e) {
      rs.json({ error: e.message });
    }
  });
});

// ─── RCON TPS 获取（使用 rcon-client 模块） ───
async function getRconTps(host, port, password, command) {
  const { Rcon } = require(path.join(__dirname, 'node_modules', 'rcon-client'));
  const r = new Rcon({ host, port, password });
  await r.connect();
  const result = await r.send(command);
  r.end();
  
  // 解析 TPS（去掉颜色码）
  const cleanText = result.replace(/§[0-9a-fk-or]/g, '');
  const match = cleanText.match(/(\d+\.?\d*),\s*(\d+\.?\d*),\s*(\d+\.?\d*)(?:,\s*(\d+\.?\d*))?/);
  if (match) {
    return parseFloat(match[1]);
  }
  return null;
}

// ─── 服务可用性检测 ───
async function checkServices() {
  // 只列「本站链路 + 实际在跑」的服务；停用的旧服务（PVP 25567 / MCSM 23333 /
  // 排行榜 8092 / 聊天记录 8085 / 聊天桥 3001）已移除，避免拉低可用率分母。
  const services = [
    { name: '官网', url: 'http://127.0.0.1:4999', type: 'http' },
    { name: 'Stats API', url: process.env.STATS_API_URL || 'http://your-server.example.com:8321/api/stats/global', type: 'http' },
    { name: '在线地图', url: process.env.MAP_INTERNAL_URL || 'http://your-server.example.com:8804', type: 'http' },
  ];

  const results = await Promise.allSettled(services.map(async (s) => {
    const start = Date.now();
    try {
      if (s.type === 'mc') {
        // MC 服务器用 TCP 连接检测
        const online = await checkTcp(s.host, s.port);
        const latency = Date.now() - start;
        return { ...s, status: online ? 'up' : 'down', latency, uptime: online ? 100 : 0 };
      } else {
        // HTTP 服务用 fetch 检测
        const r = await fetch(s.url, { method: 'GET', signal: AbortSignal.timeout(5000) });
        const latency = Date.now() - start;
        const status = r.ok ? 'up' : 'degraded';
        return { ...s, status, latency, uptime: r.ok ? 100 : 0 };
      }
    } catch (e) {
      return { ...s, status: 'down', latency: 0, uptime: 0 };
    }
  }));

  return results.map(r => r.status === 'fulfilled' ? r.value : { name: '未知', status: 'down' });
}

// ─── TCP 连接检测 ───
function checkTcp(host, port) {
  return new Promise((resolve) => {
    const net = require('net');
    const socket = new net.Socket();
    const timeout = setTimeout(() => {
      socket.destroy();
      resolve(false);
    }, 3000);
    socket.connect(port, host, () => {
      clearTimeout(timeout);
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => {
      clearTimeout(timeout);
      socket.destroy();
      resolve(false);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

// ─── 404 兜底（标准中间件，无通配符） ───
// ─── squaremap 在线地图跳转 ───
app.get("/map", (req, res) => {
  res.redirect(process.env.MAP_PUBLIC_URL || "https://map.example.com");
});

// ─── Dynmap 资源代理（支持多级路径） ───
function createProxy(host, port) {
  return (req, res) => {
    const path = req.originalUrl;
    const options = {
      hostname: host,
      port: port,
      path: path,
      method: req.method,
      headers: { ...req.headers, host: host + ':' + port }
    };
    const proxyReq = http.request(options, (proxyRes) => {
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });
    proxyReq.on("error", () => { try { res.status(502).send("Proxy error for " + path); } catch(e) {} });
    proxyReq.end();
  };
}
const proxySM = createProxy(config.integration.dynmapHost, config.integration.dynmapPort);
app.use('/tiles', proxySM);
app.use('/assets', proxySM);
app.use('/images', proxySM);

// Dynmap资源代理（本地有就用本地）
app.use("/js", (req, res, next) => {
  const lp = path.join(__dirname, "public", "js", req.path);
  if (fs.existsSync(lp)) return next();
  proxySM(req, res);
});
app.use("/css", (req, res, next) => {
  const lp = path.join(__dirname, "public", "css", req.path);
  if (fs.existsSync(lp)) return next();
  proxySM(req, res);
});
app.use("/standalone", (req, res) => proxySM(req, res));
app.use("/up", (req, res) => proxySM(req, res));
app.use("/world", (req, res) => proxySM(req, res));
app.use("/version.js", (req, res) => proxySM(req, res));
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(__dirname, 'public', 'cloud-icon.png')));

// ─── 聊天桥 WebSocket 中继 ───
const { WebSocketServer } = require('ws');

// 聊天桥页面
app.get('/chat', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'chat.html'));
});

// 赞助 / 商店
app.get('/sponsor', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'sponsor.html'));
});
app.get('/shop', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'shop.html'));
});

// 人机验证页面
app.get('/verify', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'verify.html'));
});
app.get('/rules', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'rules.html'));
});
app.get('/download', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'download.html'));
});

// 人机验证回调（验证 CF Turnstile -> 记录结果，MC 服插件轮询 /api/verify-consume）
app.post('/api/verify-turnstile', express.json(), async (req, res) => {
  const { token, cfToken } = req.body;
  if (!token || !cfToken) {
    return res.json({ ok: false, error: '\u7f3a\u5c11\u53c2\u6570' });
  }

  // 验证 Cloudflare Turnstile
  try {
    const cfResp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: process.env.TURNSTILE_SECRET,
        response: cfToken
      })
    });
    const cfData = await cfResp.json();
    console.log('[Verify] CF response:', JSON.stringify(cfData));
    if (!cfData.success) {
      return res.json({ ok: false, error: '\u4eba\u673a\u9a8c\u8bc1\u672a\u901a\u8fc7\uff0c\u8bf7\u91cd\u8bd5' });
    }
  } catch (e) {
    return res.json({ ok: false, error: '\u9a8c\u8bc1\u670d\u52a1\u5f02\u5e38' });
  }

  // 记录验证结果（MC 服插件通过 /api/verify-consume 轮询消费）
  verifyStore.set(token, { ok: true, ts: Date.now() });
  res.json({ ok: true });
});


// 人机验证状态查询（MC 服插件调用）
app.get('/api/verify-consume', (req, res) => {
  const token = req.query.token;
  const key = req.query.key;
  if (!token || key !== (process.env.VERIFY_KEY)) {
    return res.json({ ok: false, error: '参数错误' });
  }
  const entry = verifyStore.get(token);
  if (entry && entry.ok) {
    verifyStore.delete(token); // 一次性消费
    res.json({ ok: true });
  } else {
    res.json({ ok: false });
  }
});

// ─── 设备登录审批 API ───
app.post('/api/device-request', express.json(), (req, res) => {
  const { username, ip, token } = req.body;
  if (!username || !ip || !token) return res.json({ ok: false, error: '缺少参数' });
  const user = S.getUser.get(username);
  if (!user) {
    S.insertUser.run(username, '', Date.now());
  }
  try {
    S.rejectOldDeviceRequests.run(username);
    S.insertDeviceRequest.run(token, username, ip, Date.now());
  } catch(e) {
    return res.json({ ok: false, error: '请求已存在' });
  }
  res.json({ ok: true });
});

app.get('/api/device-requests', (req, res) => {
  if (!req.session?.communityUser) return res.json({ ok: false, error: '未登录' });
  const username = req.session.communityUser.username;
  const requests = S.getPendingRequests.all(username);
  res.json({ ok: true, requests: requests.map(function(r) {
    return { token: r.token, ip: r.ip, time: r.time };
  }) });
});

app.post('/api/device-approve', express.json(), async (req, res) => {
  if (!req.session?.communityUser) return res.json({ ok: false, error: '未登录' });
  const { token, cfToken } = req.body;
  if (!token) return res.json({ ok: false, error: '缺少token' });
  if (!cfToken) return res.json({ ok: false, error: '缺少人机验证' });
  const reqEntry = S.getDeviceRequest.get(token);
  if (!reqEntry) return res.json({ ok: false, error: '请求不存在' });
  if (reqEntry.username !== req.session.communityUser.username)
    return res.json({ ok: false, error: '无权操作' });
  // 验证 Cloudflare Turnstile
  try {
    const cfResp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: process.env.TURNSTILE_SECRET, response: cfToken })
    });
    const cfData = await cfResp.json();
    if (!cfData.success) {
      return res.json({ ok: false, error: '人机验证未通过，请重试' });
    }
  } catch (e) {
    return res.json({ ok: false, error: '验证服务异常' });
  }
  S.approveDeviceRequest.run(Date.now(), token);
  res.json({ ok: true });
});

app.post('/api/device-reject', express.json(), (req, res) => {
  if (!req.session?.communityUser) return res.json({ ok: false, error: '未登录' });
  const { token } = req.body;
  if (!token) return res.json({ ok: false, error: '缺少token' });
  const reqEntry = S.getDeviceRequest.get(token);
  if (!reqEntry) return res.json({ ok: false, error: '请求不存在' });
  if (reqEntry.username !== req.session.communityUser.username)
    return res.json({ ok: false, error: '无权操作' });
  S.rejectDeviceRequest.run(token);
  res.json({ ok: true });
});

app.get('/api/device-check', (req, res) => {
  const token = req.query.token;
  if (!token) return res.json({ ok: false, error: '缺少token' });
  const entry = S.getDeviceRequest.get(token);
  if (!entry) return res.json({ ok: false, status: 'not_found' });
  if (entry.approved) {
    S.rejectDeviceRequest.run(token); // consume
    return res.json({ ok: true, status: 'approved', username: entry.username });
  }
  if (Date.now() - entry.time > 600000) {
    S.rejectDeviceRequest.run(token);
    return res.json({ ok: false, status: 'expired' });
  }
  res.json({ ok: false, status: 'pending' });
});
app.get('/api/device-request', (req, res) => {
  const token = req.query.token;
  if (!token) return res.json({ ok: false, error: '缺少token' });
  const entry = S.getDeviceRequest.get(token);
  if (!entry) return res.json({ ok: false, status: 'not_found' });
  if (entry.approved) {
    S.rejectDeviceRequest.run(token);
    return res.json({ ok: true, status: 'approved', username: entry.username });
  }
  if (Date.now() - entry.time > 600000) {
    S.rejectDeviceRequest.run(token);
    return res.json({ ok: false, status: 'expired' });
  }
  res.json({ ok: false, status: 'pending' });
});



// ─── 启动（HTTP + WebSocket） ───

// ─── 服务器收录 API ───
const COLLECTION_FILE = path.join(__dirname, 'data', 'collection.json');

let collectionCache = null;
let collectionLastProbe = 0;
let collectionStatusCache = {};

function loadCollection() {
  try {
    const raw = fs.readFileSync(COLLECTION_FILE, 'utf-8');
    collectionCache = JSON.parse(raw);
  } catch {
    collectionCache = { servers: [] };
  }
  return collectionCache;
}

function saveCollection(data) {
  collectionCache = data;
  fs.writeFileSync(COLLECTION_FILE, JSON.stringify(data, null, 2));
}

// 探测单个服务器
async function probeServer(srv) {
  const result = await doPing(srv.host, srv.port);
  if (result) {
    return { ...result, id: srv.id };
  }
  return { id: srv.id, online: false, host: srv.host, port: srv.port, players: 0, maxPlayers: 0, motd: '', version: '' };
}

// 探测全部
async function probeAll() {
  const data = loadCollection();
  const results = await Promise.all(data.servers.map(s => probeServer(s)));
  const statusMap = {};
  results.forEach(r => { statusMap[r.id] = r; });
  collectionLastProbe = Date.now();
  collectionStatusCache = statusMap;
  return { statusMap, time: collectionLastProbe };
}

// GET /api/collection/servers
app.get('/api/collection/servers', async (req, res) => {
  const data = loadCollection();
  // Re-probe if cache is stale (>30s)
  if (Date.now() - collectionLastProbe > 30000) {
    const { statusMap } = await probeAll();
  }
  data.servers = data.servers.map(s => ({
    ...s,
    status: collectionStatusCache[s.id] || null
  }));
  res.json(data);
});

// POST /api/collection/probe
app.post('/api/collection/probe', async (req, res) => {
  const { statusMap } = await probeAll();
  res.json({ ok: true, statusMap, time: collectionLastProbe });
});

// POST /api/collection/servers (admin: add)
app.post('/api/collection/servers', requireLogin, express.json(), (req, res) => {
  const { name, address, host, port, desc, tags, icon } = req.body;
  if (!name || !address) return res.json({ ok: false, error: '缺少必填字段' });
  const data = loadCollection();
  const id = address.replace(/[^a-z0-9]/gi, '-').toLowerCase();
  if (data.servers.find(s => s.id === id)) return res.json({ ok: false, error: '该服务器已存在' });
  data.servers.push({ id, name, address, host: host || address, port: port || 25565, desc: desc || '', tags: tags || [], icon: icon || '🌍' });
  saveCollection(data);
  res.json({ ok: true, id });
});

// DELETE /api/collection/servers/:id (admin: remove)
app.delete('/api/collection/servers/:id', requireLogin, (req, res) => {
  const data = loadCollection();
  data.servers = data.servers.filter(s => s.id !== req.params.id);
  saveCollection(data);
  res.json({ ok: true });
});
const server = http.createServer(app);

// ─── 管理后台初始化（WebSocket 中继 + 管理 API） ───
adminBackend(app, server, sessionMiddleware);

// ─── 问卷与投票系统模块 ───
mountSurveySystem(app, db);

const wss = new WebSocketServer({ server, path: '/ws/chat' });

wss.on('connection', (clientWs, req) => {
  console.log('[ChatBridge] Browser connected');
  let winWs = null;
  let connected = false;
  let wsUsername = null;
  // Extract session username from WebSocket upgrade request
  try {
    const fakeRes = { end: ()=>{}, on: ()=>{}, once: ()=>{}, emit: ()=>{}, writeHead: ()=>{}, setHeader: ()=>{}, getHeader: ()=>{} };
    sessionMiddleware(req, fakeRes, () => {
      wsUsername = (req.session && req.session.communityUser && req.session.communityUser.username) || null;
    });
  } catch(e) {
    console.error('[ChatBridge] Session parse error:', e.message);
  }

  function connectToWin() {
    try {
      const cbHost = (config.integration && config.integration.chatBridgeHost) || '127.0.0.1';
      const cbPort = (config.integration && config.integration.chatBridgePort) || 3001;
      winWs = new (require('ws'))('ws://' + cbHost + ':' + cbPort);
      winWs.on('open', () => {
        console.log('[ChatBridge] Connected to Windows bridge');
        connected = true;
        clientWs.send(JSON.stringify({ type: 'info', message: '已连接聊天服务器' }));
      });
      winWs.on('message', (data) => {
        if (clientWs.readyState === 1) clientWs.send(data.toString());
      });
      winWs.on('close', () => {
        connected = false; winWs = null;
        if (clientWs.readyState === 1)
          clientWs.send(JSON.stringify({ type: 'info', message: '聊天服务器断开，正在重连...' }));
        setTimeout(connectToWin, 3000);
      });
      winWs.on('error', (err) => {
        console.error('[ChatBridge] Windows WS error:', err.message);
        connected = false;
      });
    } catch (e) {
      console.error('[ChatBridge] Connection error:', e.message);
      setTimeout(connectToWin, 3000);
    }
  }
  connectToWin();

  clientWs.on('message', (data) => {
    try {
      const parsed = JSON.parse(data.toString());
      // Block commands from web chat
      if (parsed.type === 'send' && parsed.message && parsed.message.startsWith('/')) {
        clientWs.send(JSON.stringify({ type: 'system', message: '\u26a0\ufe0f \u4e0d\u5141\u8bb8\u5728\u7f51\u9875\u804a\u5929\u4e2d\u4f7f\u7528\u547d\u4ee4' }));
        return;
      }
      // Enforce session user - ignore whatever user the client sends
      if (parsed.type === 'send' && wsUsername) {
        parsed.user = wsUsername;
      }
    } catch(e) {}
    if (winWs && connected && winWs.readyState === 1) winWs.send(JSON.stringify(parsed));
  });
  clientWs.on('close', () => {
    console.log('[ChatBridge] Browser disconnected');
    if (winWs) winWs.close();
  });
});

// Browser page requests get the shared error page. API and asset responses keep their existing behavior.
app.use((req, res, next) => {
  const accept = req.get('accept') || '';
  if (req.method !== 'GET' || !accept.includes('text/html') || /^\/(api|ws)(?:\/|$)/.test(req.path)) return next();
  res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

const listenPort = parseInt(process.env.PORT, 10) || config.server.port;
server.listen(listenPort, "0.0.0.0", () => {
  console.log(`🌤 云栖小站后端已启动 → http://localhost:${listenPort}`);
  console.log(`💬 聊天桥 WebSocket → ws://localhost:${listenPort}/ws/chat`);
});