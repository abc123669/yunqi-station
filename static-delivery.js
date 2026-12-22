'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   云栖小站 · 静态资源交付层（只作用于 public/ 下的静态文件，不涉及任何 /api 路由）
   · 压缩：用 Node 内置 zlib 现场生成 br / gzip，并按「文件路径 + mtime + 大小」缓存在内存里，
     无需额外依赖、无需构建产物，文件一改自动失效。
   · 缓存头：
       HTML、hero.json                     → no-cache（每次协商，ETag 命中返回 304）
       带 ?v=<内容哈希> 且与当前文件一致    → public, max-age=31536000, immutable
       其他 CSS / JS                        → no-cache
       字体                                 → 7 天 + stale-while-revalidate
       图片                                 → 1 天 + stale-while-revalidate
   · 内容哈希与 tools/build.mjs 写进 HTML 的 ?v= 使用同一算法（sha256 前 10 位）。
   ═══════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const COMPRESSIBLE = /\.(?:css|js|mjs|html?|json|svg|txt|xml|map|webmanifest)$/i;
const TYPES = {
  '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const YEAR = 'public, max-age=31536000, immutable';

function contentHash(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
}

module.exports = function createStaticDelivery(publicDir) {
  const root = path.resolve(publicDir);
  const files = new Map(); // abs -> { key, raw, hash, br, gz }

  function load(abs, st) {
    const key = st.mtimeMs + ':' + st.size;
    let e = files.get(abs);
    if (e && e.key === key) return e;
    const raw = fs.readFileSync(abs);
    e = { key, raw, hash: contentHash(raw), br: null, gz: null };
    files.set(abs, e);
    if (files.size > 600) files.delete(files.keys().next().value);
    return e;
  }
  function encoded(e, enc) {
    if (enc === 'br') return e.br || (e.br = zlib.brotliCompressSync(e.raw, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: e.raw.length },
    }));
    return e.gz || (e.gz = zlib.gzipSync(e.raw, { level: 9 }));
  }
  function hashFor(abs) {
    try { return load(abs, fs.statSync(abs)).hash; } catch { return null; }
  }

  function policy(abs, query) {
    const ext = path.extname(abs).toLowerCase();
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (ext === '.html' || ext === '.htm' || rel === 'config/hero.json') return 'no-cache';
    const v = query && typeof query.v === 'string' ? query.v : '';
    if (v && /^[0-9a-f]{10}$/.test(v) && hashFor(abs) === v) return YEAR;
    if (ext === '.css' || ext === '.js' || ext === '.mjs' || ext === '.json') return 'no-cache';
    if (ext === '.woff2' || ext === '.woff' || ext === '.ttf') return 'public, max-age=604800, stale-while-revalidate=2592000';
    if (/^\.(?:webp|png|jpe?g|gif|svg|avif|ico)$/.test(ext)) return 'public, max-age=86400, stale-while-revalidate=604800';
    return null;
  }

  function pickEncoding(req) {
    const ae = String(req.headers['accept-encoding'] || '');
    if (/\bbr\b/.test(ae)) return 'br';
    if (/\bgzip\b/.test(ae)) return 'gzip';
    return null;
  }

  /* 发送一个压缩后的文本文件；返回 false 表示交还给 express.static / sendFile 处理 */
  function sendCompressed(req, res, abs, st) {
    if (!COMPRESSIBLE.test(abs) || st.size < 1024) return false;
    const enc = pickEncoding(req);
    if (!enc) return false;
    const e = load(abs, st);
    const etag = 'W/"' + e.hash + '-' + enc + '"';
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', st.mtime.toUTCString());
    res.setHeader('Content-Type', TYPES[path.extname(abs).toLowerCase()] || 'application/octet-stream');
    const cc = policy(abs, req.query);
    if (cc) res.setHeader('Cache-Control', cc);
    const inm = req.headers['if-none-match'];
    if (inm && inm.split(/\s*,\s*/).includes(etag)) { res.statusCode = 304; res.end(); return true; }
    const body = encoded(e, enc);
    res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', body.length);
    if (req.method === 'HEAD') { res.end(); return true; }
    res.end(body);
    return true;
  }

  function resolve(reqPath) {
    let p;
    try { p = decodeURIComponent(reqPath); } catch { return null; }
    if (p.includes('\0')) return null;
    p = p.replace(/^\/public(?=\/)/, '');
    if (p.endsWith('/')) p += 'index.html';
    const abs = path.resolve(root, '.' + p);
    if (abs !== root && !abs.startsWith(root + path.sep)) return null;
    return abs;
  }

  /* 中间件：放在 express.static 之前 */
  function middleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.startsWith('/api/')) return next();
    const abs = resolve(req.path);
    if (!abs) return next();
    let st;
    try { st = fs.statSync(abs); } catch { return next(); }
    if (!st.isFile()) return next();
    try { if (sendCompressed(req, res, abs, st)) return; } catch (err) { console.warn('[static] 压缩失败，回退原样发送：', err.message); }
    const cc = policy(abs, req.query);
    if (cc) res.setHeader('Cache-Control', cc);
    next();
  }

  /* 让 res.sendFile 发送的 HTML（/community 等路由）同样获得压缩与 no-cache */
  function sendFileCompression(req, res, next) {
    const orig = res.sendFile;
    res.sendFile = function (file, ...rest) {
      try {
        const abs = path.resolve(String(file));
        if (/\.html?$/i.test(abs) && (req.method === 'GET' || req.method === 'HEAD')) {
          const st = fs.statSync(abs);
          if (sendCompressed(req, res, abs, st)) return;
          res.setHeader('Cache-Control', 'no-cache');
        }
      } catch { /* 交还原始实现处理（包括 404） */ }
      return orig.call(this, file, ...rest);
    };
    next();
  }

  /* 给 express.static 的 setHeaders：未经本层处理的文件（如图片、字体）也按同一策略 */
  function setHeaders(res, file) {
    const cc = policy(path.resolve(file), res.req && res.req.query);
    if (cc) res.setHeader('Cache-Control', cc);
  }

  return { middleware, sendFileCompression, setHeaders, hashFor, contentHash };
};
module.exports.contentHash = contentHash;
