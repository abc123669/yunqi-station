// 轻量 CDP 探针：CSS/JS 覆盖率 + 空闲主线程占用（不跑 Lighthouse）
// 用法：node cdp-probe.js > out.json   （需本地 server.js 在 4999、Chrome 在 9333 调试端口）
const WebSocket = require('/workspace/yunqi-station-redesign/node_modules/ws');
const http = require('http');
const BASE = 'http://127.0.0.1:4999';
const getJSON = u => new Promise((res, rej) => http.get(u, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res(JSON.parse(b))); }).on('error', rej));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function session() {
  const t = await new Promise((res, rej) => { const req = http.request({ host: '127.0.0.1', port: 9333, path: '/json/new?about:blank', method: 'PUT' }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res(JSON.parse(b))); }); req.on('error', rej); req.end(); });
  const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise(r => ws.on('open', r));
  let id = 0; const pend = new Map(); const listeners = [];
  ws.on('message', m => { const d = JSON.parse(m); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else listeners.forEach(f => f(d)); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }).then(d => { if (d.error) throw new Error(method + ': ' + d.error.message); return d.result; });
  return { send, on: f => listeners.push(f), close: () => ws.close() };
}

async function probe(path, { mobile, reduced }) {
  const s = await session();
  const sheets = {};
  s.on(d => { if (d.method === 'CSS.styleSheetAdded') sheets[d.params.header.styleSheetId] = d.params.header; });
  await s.send('Page.enable'); await s.send('DOM.enable'); await s.send('CSS.enable'); await s.send('Performance.enable');
  await s.send('Debugger.enable'); await s.send('Profiler.enable'); await s.send('Profiler.startPreciseCoverage', { callCount: false, detailed: true });
  if (mobile) await s.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await s.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  await s.send('CSS.startRuleUsageTracking');
  await s.send('Page.navigate', { url: BASE + path });
  await sleep(6000); // 等首页开场（≤ 2.6s + 字体）与数据请求结束
  // 空闲 5 秒：不做任何交互，看主线程忙多久
  const m0 = Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  await sleep(5000);
  const m1 = Object.fromEntries((await s.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  const idle = {
    taskMsPerSec: +(((m1.TaskDuration - m0.TaskDuration) / 5) * 1000).toFixed(1),
    scriptMsPerSec: +(((m1.ScriptDuration - m0.ScriptDuration) / 5) * 1000).toFixed(1),
    layoutCount5s: m1.LayoutCount - m0.LayoutCount,
    recalcStyleCount5s: m1.RecalcStyleCount - m0.RecalcStyleCount,
    nodes: m1.Nodes, jsHeapMB: +(m1.JSHeapUsedSize / 1048576).toFixed(1),
  };
  const { ruleUsage } = await s.send('CSS.stopRuleUsageTracking');
  const css = {};
  for (const id of Object.keys(sheets)) {
    const h = sheets[id]; const url = (h.sourceURL || '(inline)').replace(BASE, '');
    const { text } = await s.send('CSS.getStyleSheetText', { styleSheetId: id });
    const used = new Set();
    ruleUsage.filter(r => r.styleSheetId === id && r.used).forEach(r => { for (let i = Math.floor(r.startOffset); i < r.endOffset; i++) used.add(i); });
    const k = url + (css[url] ? '#2' : '');
    css[k] = { bytes: text.length, usedBytes: used.size, usedPct: +(100 * used.size / Math.max(1, text.length)).toFixed(1) };
  }
  const { result } = await s.send('Profiler.takePreciseCoverage');
  const js = {};
  for (const sc of result) {
    if (!sc.url || !sc.url.startsWith(BASE)) continue;
    const url = sc.url.replace(BASE, '');
    const src = (await s.send('Debugger.getScriptSource', { scriptId: sc.scriptId }).catch(() => null));
    if (!src) continue;
    const len = src.scriptSource.length; const used = new Uint8Array(len);
    for (const fn of sc.functions) for (const r of fn.ranges) used.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(len, r.endOffset));
    // 顶层范围先填 1 再被内层 count=0 覆盖：按 V8 规则顺序即可
    let u = 0; for (let i = 0; i < len; i++) u += used[i];
    js[url] = { bytes: len, usedPct: +(100 * u / Math.max(1, len)).toFixed(1) };
  }
  const glInfo = await s.send('Runtime.evaluate', { expression: 'JSON.stringify({gl:document.documentElement.classList.contains("qg-gl"), stats:(window.QG&&window.QG.stats)||null, heroVisible: (()=>{const a=document.querySelector(".hero-artwork");return a?getComputedStyle(a).display:null})(), heroImgComplete:(()=>{const i=document.querySelector(".hero-artwork img");return i?{src:i.currentSrc,complete:i.complete,w:i.naturalWidth}:null})(), fontsLoaded:[...document.fonts].filter(f=>f.status==="loaded").map(f=>f.family+" "+f.style) })', returnByValue: true });
  s.close();
  return { path, mobile, reduced, idle, css, js, page: JSON.parse(glInfo.result.value) };
}

(async () => {
  await s0();
  async function s0() {}
  const out = [];
  for (const p of ['/', '/community.html']) {
    out.push(await probe(p, { mobile: true, reduced: false }));
    out.push(await probe(p, { mobile: true, reduced: true }));
  }
  out.push(await probe('/', { mobile: false, reduced: false }));
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
