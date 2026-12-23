'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   云栖小站 · 静态资源交付层（只作用于 public/ 下的静态文件与 HTML 交付，不涉及任何 /api 路由）
   · 自动内容哈希：发送 HTML 时，自动将引用的本地静态资源（CSS/JS/字体）的 ?v= 改写为
     当前文件内容的 sha256 前 10 位。站长改了任何静态文件后，HTML 的 ?v= 与 ETag 自动更新，
     无需手动改版本号或重启服务，同时使静态资源的 immutable 一年长缓存真正生效。
   · 压缩：用 Node 内置 zlib 现场生成 br / gzip，并按内容哈希缓存在内存里，
     无需额外依赖、文件一改自动失效。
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
const HASHABLE_REF = /(\b(?:href|src)\s*=\s*["'])(\/(?:(?:public\/)?(?:css|js|annual)\/)[^"'#?]+\.(?:css|js|mjs))(\?[^"'#]*)?(#[^"']*)?(["'])/gi;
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

function setVersionQuery(qs, hash) {
  if (!qs) return '?v=' + hash;
  if (/[?&]v=[^&]*/.test(qs)) return qs.replace(/([?&])v=[^&]*/, '$1v=' + hash);
  return qs + '&v=' + hash;
}

module.exports = function createStaticDelivery(publicDir) {
  const root = path.resolve(publicDir);
  const files = new Map(); // abs -> { key, raw, hash, br, gz }
  const htmlCache = new Map(); // abs -> { sig, raw, hash, br, gz }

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
    try {
      const st = fs.statSync(abs);
      if (!st.isFile()) return null;
      return load(abs, st).hash;
    } catch { return null; }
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

  /* 将 HTML 字符串里的本地静态资源引用改写为 ?v=<当前文件内容哈希> */
  function rewriteHtmlString(html) {
    const deps = [];
    const out = html.replace(HASHABLE_REF, (match, pre, urlPath, qs, frag, quote) => {
      const abs = resolve(urlPath);
      const h = abs && hashFor(abs);
      if (!h) return match;
      deps.push(h);
      return pre + urlPath + setVersionQuery(qs || '', h) + (frag || '') + quote;
    });
    return { html: out, depsKey: deps.join(',') };
  }

  /* 加载并缓存经过哈希改写的 HTML 实体：只要 HTML 本身或任一引用的静态文件变更，自动刷新 */
  function loadHtml(abs, st) {
    const base = load(abs, st);
    const { html, depsKey } = rewriteHtmlString(base.raw.toString('utf8'));
    const sig = base.key + '|' + depsKey;
    let cached = htmlCache.get(abs);
    if (cached && cached.sig === sig) return cached;
    const raw = Buffer.from(html, 'utf8');
    cached = { sig, raw, hash: contentHash(raw), br: null, gz: null };
    htmlCache.set(abs, cached);
    if (htmlCache.size > 120) htmlCache.delete(htmlCache.keys().next().value);
    return cached;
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

  /* 发送一个 HTML 文件（始终注入最新资源 ?v=哈希，并按客户端支持进行 br/gzip 压缩） */
  function sendHtmlFile(req, res, abs, st) {
    const e = loadHtml(abs, st);
    const enc = e.raw.length >= 1024 ? pickEncoding(req) : null;
    const etag = 'W/"' + e.hash + (enc ? '-' + enc : '') + '"';
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', st.mtime.toUTCString());
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    const inm = req.headers['if-none-match'];
    if (res.statusCode < 400 && inm && inm.split(/\s*,\s*/).includes(etag)) { res.statusCode = 304; res.end(); return true; }
    const body = enc ? encoded(e, enc) : e.raw;
    if (enc) res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', body.length);
    if (req.method === 'HEAD') { res.end(); return true; }
    res.end(body);
    return true;
  }

  /* 发送一个压缩后的非 HTML 文本文件；返回 false 表示交还给 express.static / sendFile 处理 */
  function sendCompressed(req, res, abs, st) {
    if (/\.html?$/i.test(abs)) return sendHtmlFile(req, res, abs, st);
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
    if (res.statusCode < 400 && inm && inm.split(/\s*,\s*/).includes(etag)) { res.statusCode = 304; res.end(); return true; }
    const body = encoded(e, enc);
    res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', body.length);
    if (req.method === 'HEAD') { res.end(); return true; }
    res.end(body);
    return true;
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
    try { if (sendCompressed(req, res, abs, st)) return; } catch (err) { console.warn('[static] 静态交付失败，回退原样发送：', err.message); }
    const cc = policy(abs, req.query);
    if (cc) res.setHeader('Cache-Control', cc);
    next();
  }

  /* 让 res.sendFile 发送的 HTML（/community 等路由）与 res.send 发送的内联 HTML（后台管理模板）
     同样获得最新 ?v=内容哈希、压缩与 no-cache，不触及任何 /api 路由 */
  function sendFileCompression(req, res, next) {
    if (req.path.startsWith('/api/')) return next();
    const origSendFile = res.sendFile;
    res.sendFile = function (file, ...rest) {
      try {
        const abs = path.resolve(String(file));
        if (/\.html?$/i.test(abs) && (req.method === 'GET' || req.method === 'HEAD')) {
          const st = fs.statSync(abs);
          if (sendHtmlFile(req, res, abs, st)) return;
        }
      } catch { /* 交还原始实现处理（包括 404） */ }
      return origSendFile.call(this, file, ...rest);
    };
    const origSend = res.send;
    res.send = function (body, ...rest) {
      try {
        if (typeof body === 'string' && /^\s*<!doctype html>/i.test(body)) {
          body = rewriteHtmlString(body).html;
          if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-cache');
        }
      } catch {}
      return origSend.call(this, body, ...rest);
    };
    next();
  }

  /* 给 express.static 的 setHeaders：未经本层处理的文件（如图片、字体）也按同一策略 */
  function setHeaders(res, file) {
    const cc = policy(path.resolve(file), res.req && res.req.query);
    if (cc) res.setHeader('Cache-Control', cc);
  }

  return { middleware, sendFileCompression, setHeaders, hashFor, contentHash, rewriteHtmlString };
};
module.exports.contentHash = contentHash;
