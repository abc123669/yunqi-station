#!/usr/bin/env node
/* 云栖小站 · 视觉回归截图（开发工具，不参与线上运行）
   依赖：本地 Chrome 以 --remote-debugging-port=9333 启动；仓库内 node_modules/ws。
   用法：
     node tools/visual/shot.cjs --base http://127.0.0.1:4999 --out /tmp/shots \
       --paths /,/community.html --views desktop-dark,mobile-light [--full] [--wait 2500] [--still]
   --still：隐藏 HUD 时钟、关闭过渡动画，便于像素对比。
   另：--eval "js" 在截图前执行一段脚本（例如滚动到某处）。 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const WebSocket = require(path.join(__dirname, '..', '..', 'node_modules', 'ws'));

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const BASE = opt('base', 'http://127.0.0.1:4999');
const OUT = opt('out', '/tmp/shots');
const PATHS = String(opt('paths', '/')).split(',');
const VIEWS = String(opt('views', 'desktop-dark,desktop-light,mobile-dark,mobile-light')).split(',');
const FULL = !!opt('full', false);
const WAIT = +opt('wait', 2500);
const STILL = !!opt('still', false);
const EVAL = opt('eval', '');
const PORT = +opt('port', 9333);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function newTarget() {
  return new Promise((res, rej) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/json/new?about:blank', method: 'PUT' }, r => {
      let b = ''; r.on('data', d => (b += d)); r.on('end', () => res(JSON.parse(b)));
    });
    req.on('error', rej); req.end();
  });
}
function closeTarget(id) {
  return new Promise(res => { http.get({ host: '127.0.0.1', port: PORT, path: '/json/close/' + id }, r => { r.resume(); r.on('end', res); }).on('error', res); });
}
async function session() {
  const t = await newTarget();
  const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 512 * 1024 * 1024 });
  await new Promise(r => ws.on('open', r));
  let id = 0; const pend = new Map(); const listeners = [];
  ws.on('message', m => { const d = JSON.parse(m); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else listeners.forEach(f => f(d)); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); })
    .then(d => { if (d.error) throw new Error(method + ': ' + d.error.message); return d.result; });
  return { send, on: f => listeners.push(f), close: async () => { ws.close(); await closeTarget(t.id); } };
}

async function shot(p, view) {
  const [kind, theme] = view.split('-');
  const mobile = kind === 'mobile';
  const s = await session();
  const errors = [];
  s.on(d => {
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text + ' ' + (d.params.entry.url || ''));
  });
  await s.send('Page.enable'); await s.send('Runtime.enable'); await s.send('Log.enable');
  await s.send('Emulation.setDeviceMetricsOverride', mobile
    ? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
    : { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  if (mobile) await s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await s.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    try { localStorage.setItem('yunqi-theme', '${theme}'); localStorage.setItem('qg-gpu-budget', 'hw');
          ${opt('opening', false) ? '' : "sessionStorage.setItem('yunqi-opening-seen', '1');"} } catch (e) {}
    ${STILL ? `addEventListener('DOMContentLoaded', () => { const st = document.createElement('style');
      st.textContent = '*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important;animation-duration:0s!important;animation-delay:0s!important;caret-color:transparent!important}.qg-hud [data-hud]{visibility:hidden!important}';
      document.head.appendChild(st); });` : ''}
  ` });
  await s.send('Page.navigate', { url: BASE + p });
  await sleep(WAIT);
  if (EVAL) { await s.send('Runtime.evaluate', { expression: EVAL, awaitPromise: true }); await sleep(800); }
  let clip;
  if (FULL) {
    const m = await s.send('Page.getLayoutMetrics');
    const h = Math.min(Math.ceil(m.cssContentSize.height), 16000);
    clip = { x: 0, y: 0, width: mobile ? 390 : 1440, height: h, scale: mobile ? 1 : 0.5 };
  }
  const { data } = await s.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: FULL, ...(clip ? { clip } : {}) });
  const name = (p === '/' ? 'home' : p.replace(/^\//, '').replace(/[/?.=&]/g, '_')) + '__' + view + (FULL ? '__full' : '') + '.png';
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(data, 'base64'));
  await s.close();
  return { name, errors };
}

(async () => {
  const report = [];
  for (const p of PATHS) for (const v of VIEWS) {
    try { report.push(await shot(p, v)); } catch (e) { report.push({ name: p + ' ' + v, errors: ['SHOT FAILED ' + e.message] }); }
  }
  for (const r of report) console.log(r.name + (r.errors.length ? '  ERR: ' + r.errors.slice(0, 4).join(' | ') : ''));
  process.exit(0);
})();
