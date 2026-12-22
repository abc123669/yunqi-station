#!/usr/bin/env node
/* 云栖小站 · 空闲开销探针（开发工具）：页面加载后静置，统计主线程占用、样式重算、画布绘制次数、
   以及加载期间 /api/status 的请求次数。不跑 Lighthouse，只是一次轻量复核。
   用法：node tools/visual/idle-probe.cjs [--base http://127.0.0.1:4999]  （Chrome 调试端口 9333） */
'use strict';
const path = require('path');
const http = require('http');
const WebSocket = require(path.join(__dirname, '..', '..', 'node_modules', 'ws'));
const argv = process.argv.slice(2);
const BASE = (argv[argv.indexOf('--base') + 1] && argv.includes('--base')) ? argv[argv.indexOf('--base') + 1] : 'http://127.0.0.1:4999';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function session() {
  const t = await new Promise((res, rej) => { const req = http.request({ host: '127.0.0.1', port: 9333, path: '/json/new?about:blank', method: 'PUT' }, r => { let b = ''; r.on('data', d => (b += d)); r.on('end', () => res(JSON.parse(b))); }); req.on('error', rej); req.end(); });
  const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise(r => ws.on('open', r));
  let id = 0; const pend = new Map(); const listeners = [];
  ws.on('message', m => { const d = JSON.parse(m); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else listeners.forEach(f => f(d)); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }).then(d => { if (d.error) throw new Error(method + ': ' + d.error.message); return d.result; });
  return { send, on: f => listeners.push(f), close: () => { ws.close(); http.get({ host: '127.0.0.1', port: 9333, path: '/json/close/' + t.id }).on('error', () => {}); } };
}

async function probe(p, { mobile }) {
  const s = await session();
  let statusReqs = 0, reqs = 0;
  s.on(d => { if (d.method === 'Network.requestWillBeSent') { reqs++; if (/\/api\/status/.test(d.params.request.url)) statusReqs++; } });
  await s.send('Page.enable'); await s.send('Network.enable'); await s.send('Performance.enable');
  await s.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (mobile) { await s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await s.send('Emulation.setTouchEmulationEnabled', { enabled: true }); }
  await s.send('Page.navigate', { url: BASE + p });
  await sleep(4000);
  const m0 = Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  const d0 = (await s.send('Runtime.evaluate', { expression: '(window.QG&&QG.stats.draws)||0', returnByValue: true })).result.value;
  await sleep(5000);
  const m1 = Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  const info = (await s.send('Runtime.evaluate', { expression: 'JSON.stringify({draws:(window.QG&&QG.stats.draws)||0, gl:document.documentElement.classList.contains("qg-gl"), hero:(()=>{const a=document.querySelector(".hero-artwork");const i=a&&a.querySelector("img");return a?{display:getComputedStyle(a).display,src:i.currentSrc,complete:i.complete}:null})()})', returnByValue: true })).result.value;
  s.close();
  const i = JSON.parse(info);
  return {
    path: p, mobile,
    idleTaskMsPerSec: +(((m1.TaskDuration - m0.TaskDuration) / 5) * 1000).toFixed(1),
    idleRecalcStyle5s: m1.RecalcStyleCount - m0.RecalcStyleCount,
    idleLayout5s: m1.LayoutCount - m0.LayoutCount,
    canvasDrawsLoad: d0, canvasDrawsIdle: i.draws - d0,
    statusRequests: statusReqs, requests: reqs, hero: i.hero, gl: i.gl,
  };
}
(async () => {
  const out = [];
  out.push(await probe('/', { mobile: true }));
  out.push(await probe('/', { mobile: false }));
  out.push(await probe('/community.html', { mobile: true }));
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
