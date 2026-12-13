/* ═══════════════════════════════════════════════════════════════════════
   云栖小站 · 云栖山水 —— 全站交互层
   · 实时水墨山水：天光 / 月（夜）或朱日（昼）· 四重远山（空气透视、墨分五色）
     · 层间云海缓缓流动；光标经过处云气被轻轻拨开（拨云见栖）
   · 性能：1D 山脊噪声 + 低阶云噪声；按像素预算渲染、双线性放大（内容本身柔和，
     不会出现块状像素）；帧耗时过高时只降分辨率 / 云的细节，永远逐帧渲染、不跳帧
   · 光标、角落 HUD（XYZ / 北京时间 / 进度）、章节索引、滚动显现、标题逐字显影、
     磁吸、跑马灯、导航隐现、跨页幕布、复制 —— 每个模块各自 try/catch
   ═══════════════════════════════════════════════════════════════════════ */
(() => {
  'use strict';
  const root = document.documentElement;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const narrow = matchMedia('(max-width: 52rem)');
  const page = document.body.dataset.page || '';
  const safe = (name, fn) => { try { fn(); } catch (err) { console.warn('[qiguang] ' + name + ' 已降级：', err && err.message); } };

  const S = {
    mx: innerWidth * .5, my: innerHeight * .42, rx: innerWidth * .5, ry: innerHeight * .42,
    pmx: innerWidth * .5, pmy: innerHeight * .42, moved: false, vel: 0,
    lastSy: scrollY, scrollV: 0, flow: 0,
    tint: [.86, .42, .3], secTint: [.86, .42, .3], hoverTint: null,
    focus: 1, secFocus: .62, hoverFocus: null,
    light: root.dataset.theme === 'light' ? 1 : 0,
    stats: { scale: 0, quality: 4, ema: 16, w: 0, h: 0 },
  };
  window.QG = S;
  const frameHooks = [];
  window.qgOnFrame = fn => frameHooks.push(fn);

  /* 页面氛围：天光色调（朱 / 青 / 金 / 紫，只轻染月晕与云缘）与「专注度」（内容越密，山越淡） */
  const ZHU = [.86, .42, .3], QING = [.42, .66, .7], JIN = [.88, .66, .38], ZI = [.62, .52, .8];
  const PAGE_MOOD = {
    index: [ZHU, 1], community: [JIN, .5], chat: [QING, .4], gallery: [JIN, .62], monitor: [QING, .5],
    leaderboard: [ZHU, .6], collection: [ZI, .52], shop: [JIN, .6], sponsor: [ZHU, .62], rules: [ZHU, .42],
    'commands-player': [QING, .4], 'commands-vip': [JIN, .4], 'commands-admin': [ZI, .4], download: [QING, .55],
    profile: [JIN, .5], verify: [ZHU, .6], stats: [QING, .5], 'not-found': [ZHU, .75],
  };
  const mood = PAGE_MOOD[page] || [ZHU, .5];
  S.secTint = mood[0].slice(); S.tint = mood[0].slice(); S.secFocus = mood[1]; S.focus = mood[1];

  /* 玻璃档位（app.js 在 DOMContentLoaded 才写 data-glass，比本脚本晚，所以这里直接读同一份偏好）：
     off = 不建画布，用静态渐变；light = 像素预算 ×0.6（低端触屏机默认） */
  const glassLevel = () => {
    if (root.dataset.glass) return root.dataset.glass;
    let v = null;
    try { v = localStorage.getItem('yunqi-glass'); } catch {}
    if (v === 'full' || v === 'light' || v === 'off') return v;
    const coarse = matchMedia('(pointer: coarse)').matches;
    return coarse && ((navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4) ? 'light' : 'full';
  };

  /* ── 水墨山水画布 ───────────────────────────────────────────────── */
  let gl = null, glc = null, U = {}, glOk = false, quality = 4, adapt = 1, softGL = false;
  const VS = 'attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const FS = `
precision highp float;
uniform vec2 uRes;uniform float uTime;uniform vec2 uMouse;uniform float uStir;uniform float uScroll;
uniform vec3 uTint;uniform float uCalm;uniform float uLight;uniform float uQ;
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n1(float x){float i=floor(x),f=fract(x);return mix(h11(i),h11(i+1.0),f*f*(3.0-2.0*f));}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);
 return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),u.x),mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),u.x),u.y);}
float ridge(float x,float det){
 float r1=1.0-abs(n1(x)*2.0-1.0);
 float a=n1(x*0.47+3.1);
 float h=r1*r1*(0.5+0.5*a)*0.78+n1(x*2.3+7.1)*0.2;
 float r2=1.0-abs(n1(x*4.6+3.3)*2.0-1.0);
 return h+r2*r2*0.085+n1(x*9.7+1.7)*0.03*det;
}
float cloud(vec2 p,float t){
 float v=0.0,a=0.5;
 for(int i=0;i<4;i++){
  if(float(i)>=uQ)break;
  v+=a*n2(p);p=p*vec2(2.03,1.97)+vec2(t*0.35+1.7,9.2);a*=0.5;
 }
 return v;
}
void main(){
 vec2 uv=gl_FragCoord.xy/uRes;
 float asp=uRes.x/uRes.y;
 float W=max(asp,0.9);
 float x=uv.x*W;
 float y=uv.y;
 float L=uLight,calm=uCalm,sp=uScroll,t=uTime;
 vec2 m=uMouse/uRes;
 vec2 par=m-0.5;
 bool wide=asp>1.15;
 /* 调色 —— 夜：黛蓝夜空、月白云海、焦墨近山；昼：宣纸、淡墨远山、纸白云海 */
 vec3 skyTop=mix(vec3(0.046,0.064,0.090),vec3(0.905,0.887,0.850),L);
 vec3 skyHor=mix(vec3(0.130,0.158,0.192),vec3(0.958,0.945,0.914),L);
 vec3 ink=mix(vec3(0.022,0.031,0.044),vec3(0.330,0.360,0.370),L);
 vec3 farC=mix(vec3(0.074,0.094,0.120),vec3(0.800,0.805,0.795),L);
 vec3 mist=mix(vec3(0.196,0.228,0.266),vec3(0.962,0.954,0.932),L);
 vec3 rimC=mix(vec3(0.440,0.485,0.540),vec3(1.0,0.996,0.980),L);
 vec3 col=mix(skyHor,skyTop,smoothstep(0.18,1.0,y));
 /* 月 / 朱日：用真实宽高比计算距离，任何屏幕都是正圆 */
 vec2 o=vec2(asp*(wide?0.785:0.70),(wide?0.80:0.84)+sp*0.34+calm*0.04);
 vec2 dv=vec2(uv.x*asp,y)-o;float d2=dot(dv,dv);float od=sqrt(d2);
 float orbR=wide?0.042:0.036;
 vec3 glowC=mix(mix(vec3(0.60,0.68,0.76),vec3(0.97,0.86,0.76),L),uTint,0.22);
 float orbK=mix(1.0,0.5,calm);
 col+=glowC*exp(-d2*mix(14.0,20.0,L))*mix(0.11,0.10,L)*orbK;
 col+=glowC*exp(-d2*220.0)*mix(0.10,0.035,L)*orbK;
 float wob=L>0.01?(n2(dv*60.0+3.0)-0.5)*0.0035*L:0.0;
 float soft=mix(1.8,3.2,L)/uRes.y;
 float disc=smoothstep(orbR+soft+wob,orbR-soft+wob,od);
 vec3 orbC=mix(vec3(0.88,0.885,0.86),vec3(0.78,0.27,0.17),L);
 orbC*=1.0-0.06*smoothstep(0.0,orbR,length(dv+vec2(orbR*0.35,-orbR*0.3)))*(1.0-L);
 col=mix(col,orbC,disc*mix(0.78,0.66,L)*orbK);
 if(y<0.82){
  float stir=0.22+0.55*uStir;
  vec2 cm=(uv-m)*vec2(asp,1.0);
  float clearAt=exp(-dot(cm,cm)*30.0)*stir;
  /* 一角构图：宽屏时山势偏向右侧，左侧大片留白给标题与正文 */
  float env=wide?mix(0.36,1.42,smoothstep(0.12,0.95,uv.x)):mix(0.8,1.15,uv.x);
  for(int i=0;i<4;i++){
   float fi=float(i)/3.0;
   float k=mix(0.18,1.0,fi);
   float base=mix(0.40,0.045,fi)-sp*0.20*k-calm*mix(0.06,0.15,fi);
   float amp=mix(0.29,0.25,fi)*mix(env,1.0,fi*0.3)*mix(1.0,0.7,calm);
   float xs=x+par.x*0.035*k+float(i)*13.37;
   float yy=y+par.y*0.012*k;
   float h=base+amp*(ridge(xs*mix(1.05,1.8,fi),1.0-fi*0.6)-0.22);
   float e=mix(2.8,1.3,fi)/uRes.y;
   float inside=smoothstep(h+e,h-e,yy);
   if(inside>0.0){
    float dd=max(h-yy,0.0);
    float tone=mix(0.34,1.0,exp(-dd*mix(9.0,5.0,fi)));
    float tex=n2(vec2(xs*6.0,yy*18.0))*0.55+n2(vec2(xs*24.0,yy*2.6))*0.45;
    tone*=0.8+0.3*tex;
    tone*=smoothstep(base-0.17,base+0.07,yy);
    float strength=mix(mix(0.85,0.55,L),0.95,fi)*mix(1.0,0.38,calm);
    vec3 lc=mix(farC,ink,fi*fi*0.85+fi*0.15);
    col=mix(col,lc,inside*tone*strength);
   }
   /* 层前云带：盖住本层山脚，下一层山从云里升起；顶缘受月光 / 天光照亮 */
   float c=base+0.012+(i==3?0.025+sp*0.12+calm*0.1:0.0);
   if(yy<c+0.14){
    /* 只在云带可见的窗口里采样噪声；更低处已被厚云盖满，用常量即可（省下大半开销） */
    float n=yy>c-0.11?cloud(vec2(xs*1.3+t*mix(0.006,0.016,fi),(yy-c)*5.0-t*0.003),t*0.02):0.62;
    float top=c+0.045+(n-0.5)*0.17;
    float dens=smoothstep(top+0.014,top-0.08,yy);
    dens*=0.5+0.62*n;
    dens*=1.0-clearAt;
    float rim=smoothstep(top+0.008,top-0.014,yy)*(1.0-smoothstep(top-0.014,top-0.06,yy));
    vec3 cc=mist+(rimC-mist)*rim*0.6+(glowC-mist)*rim*0.1*(1.0-L);
    float ca=mix(0.5,0.9,fi)*mix(1.0,0.84,calm);
    col=mix(col,cc,clamp(dens,0.0,1.0)*ca);
   }
  }
 }
 /* 宣纸纤维（昼）/ 边缘暗角（夜），静态、不闪烁 */
 if(L>0.01){
  vec2 fp=mat2(0.87,0.5,-0.5,0.87)*vec2(x,y);
  float fib=n2(fp*vec2(70.0,16.0))*0.65+n2(fp*vec2(23.0,140.0)+7.0)*0.35;
  col+=(fib-0.5)*0.014*L;
 }
 vec2 vv=(uv-0.5)*vec2(asp*0.62,1.0);
 float vig=smoothstep(0.4,1.2,length(vv));
 col=mix(col*(1.0-vig*0.4),col*(1.0-vig*0.06),L);
 col+=(h21(gl_FragCoord.xy)-0.5)/255.0;
 gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);
}`;
  function initGL() {
    const ctxOpts = { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'default' };
    gl = glc.getContext('webgl2', ctxOpts) || glc.getContext('webgl', ctxOpts);
    if (!gl) return false;
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('[qiguang] shader', gl.getShaderInfoLog(s)); return null; }
      return s;
    };
    /* 不支持 highp 的老设备：退到 mediump（噪声略粗，但不会花屏） */
    let fs = FS;
    const hp = gl.getShaderPrecisionFormat && gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (hp && hp.precision === 0) fs = fs.replace('precision highp float;', 'precision mediump float;');
    const vs = mk(gl.VERTEX_SHADER, VS), f = mk(gl.FRAGMENT_SHADER, fs);
    if (!vs || !f) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, f);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    ['uRes', 'uTime', 'uMouse', 'uStir', 'uScroll', 'uTint', 'uCalm', 'uLight', 'uQ'].forEach(n => U[n] = gl.getUniformLocation(prog, n));
    /* 软件光栅（驱动被拉黑、虚拟机、远程桌面）：一开始就用小预算，而不是等自适应慢慢降 */
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const name = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      softGL = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
      try { if (localStorage.getItem('qg-gpu-budget') === 'hw') softGL = false; } catch {} // 仅供截图验收：按真实 GPU 预算渲染
      S.stats.renderer = name.slice(0, 80);
    } catch {}
    return true;
  }
  safe('canvas', () => {
    if (glassLevel() === 'off') return;
    glc = document.createElement('canvas');
    glc.id = 'qg-canvas';
    glc.setAttribute('aria-hidden', 'true');
    document.body.prepend(glc);
    glOk = initGL();
    if (!glOk) return;
    root.classList.add('qg-gl');
    glc.addEventListener('webglcontextlost', e => { e.preventDefault(); glOk = false; root.classList.remove('qg-gl'); });
    glc.addEventListener('webglcontextrestored', () => {
      glOk = initGL();
      if (glOk) { root.classList.add('qg-gl'); sizeGL(true); renderNow(); }
    });
  });

  /* 渲染分辨率：按像素预算（桌面 ≈ 0.52MP、窄屏 ≈ 0.26MP），不超过设备像素比；
     水墨画面本身柔和，双线性放大后依然细腻。移动端地址栏伸缩只改高度时不重建缓冲，避免闪白。 */
  let bufW = 0, bufH = 0;
  function sizeGL(force) {
    if (!glOk) return;
    const w = innerWidth, h = innerHeight;
    const lite = glassLevel() === 'light';
    const budget = softGL ? (narrow.matches ? 70000 : 120000) : (narrow.matches ? 260000 : 520000) * (lite ? .6 : 1);
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const s = Math.min(dpr, Math.sqrt(budget / Math.max(1, w * h))) * adapt;
    const nw = Math.max(2, Math.round(w * s)), nh = Math.max(2, Math.round(h * s));
    if (!force && Math.abs(nw - bufW) < 2 && Math.abs(nh - bufH) / Math.max(1, bufH) < .18) return;
    bufW = nw; bufH = nh;
    glc.width = nw; glc.height = nh;
    gl.viewport(0, 0, nw, nh);
    S.stats.scale = +s.toFixed(3); S.stats.w = nw; S.stats.h = nh;
  }
  let calm = 0;
  function renderGL(t, sp) {
    if (!glOk) return;
    const sx = glc.width / Math.max(1, innerWidth), sy = glc.height / Math.max(1, innerHeight);
    gl.uniform2f(U.uRes, glc.width, glc.height);
    gl.uniform1f(U.uTime, t);
    gl.uniform2f(U.uMouse, S.rx * sx, (innerHeight - S.ry) * sy);
    gl.uniform1f(U.uStir, clamp(S.vel, 0, 1));
    gl.uniform1f(U.uScroll, sp);
    gl.uniform3f(U.uTint, S.tint[0], S.tint[1], S.tint[2]);
    gl.uniform1f(U.uCalm, calm);
    gl.uniform1f(U.uLight, S.light);
    gl.uniform1f(U.uQ, quality);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const focusToCalm = f => clamp((1 - f) / .62, 0, 1);
  calm = focusToCalm(S.focus);
  quality = softGL ? 2 : narrow.matches ? 3 : 4;
  S.stats.quality = quality;
  S.stats.soft = softGL;
  sizeGL(true);
  const t0 = performance.now();
  /* 减少动态：时间停在一个耐看的时刻，云不再流动；主题 / 尺寸变化仍会重绘 */
  const T_STILL = 37;
  const nowT = () => reduced.matches ? T_STILL : (performance.now() - t0) / 1000 + 12;
  let vw = innerWidth, vh = innerHeight, docH = Math.max(1, document.documentElement.scrollHeight - vh);
  const progress = () => clamp(scrollY / docH, 0, 1);
  function renderNow() { renderGL(nowT(), reduced.matches ? 0 : progress()); }
  renderNow();

  /* ── 光标 ───────────────────────────────────────────────────────── */
  let cursor = null, cDot = null, cRing = null, cLabel = null, ringX = S.mx, ringY = S.my;
  safe('cursor', () => {
    if (!finePointer.matches || reduced.matches || /^admin/.test(page)) return;
    document.body.insertAdjacentHTML('beforeend',
      '<div class="qg-cursor is-hidden" aria-hidden="true"><div class="qg-c-ring"><i></i><span class="qg-c-label"></span></div><div class="qg-c-dot"><i></i></div></div>');
    cursor = $('.qg-cursor'); cDot = $('.qg-c-dot', cursor); cRing = $('.qg-c-ring', cursor); cLabel = $('.qg-c-label', cursor);
    root.classList.add('qg-cursor-on');
    addEventListener('mousedown', () => cursor.classList.add('is-down'));
    addEventListener('mouseup', () => cursor.classList.remove('is-down'));
    let lastT = null;
    document.addEventListener('mouseover', e => {
      const t = e.target;
      if (t === lastT) return;
      lastT = t;
      const big = t.closest('[data-cursor]');
      const text = t.closest('input, textarea, select, [contenteditable="true"], iframe');
      const link = t.closest('a, button, [role="button"], summary, label, .work-thumb');
      cursor.classList.toggle('is-text', !!text);
      if (big && !text && big.dataset.cursor) { cLabel.textContent = big.dataset.cursor; cursor.classList.add('is-big'); cursor.classList.remove('is-link'); }
      else { cursor.classList.remove('is-big'); cursor.classList.toggle('is-link', !!link && !text); }
    });
    document.addEventListener('mouseleave', () => cursor.classList.add('is-hidden'));
    document.addEventListener('mouseenter', () => cursor.classList.remove('is-hidden'));
  });
  addEventListener('mousemove', e => {
    S.mx = e.clientX; S.my = e.clientY;
    if (!S.moved) { S.moved = true; S.rx = S.mx; S.ry = S.my; ringX = S.mx; ringY = S.my; if (cursor) cursor.classList.remove('is-hidden'); }
  }, { passive: true });
  addEventListener('touchmove', e => { const t = e.touches[0]; if (t) { S.mx = t.clientX; S.my = t.clientY; S.moved = true; } }, { passive: true });

  /* ── HUD：XYZ / 北京时间 / 进度 / 当前章节（只在数值变化时写 DOM） ── */
  let hudXYZ, hudClock, hudProg, hudSec, lastXYZ = '', lastProg = '';
  const pageNames = {
    index: '序 · 云栖小站', community: '玩家圈子', chat: '聊天', gallery: '作品展示', monitor: '服务器监控',
    leaderboard: '排行榜', collection: '服务器收录', shop: '商城', sponsor: '支持我们', rules: '服务器规则',
    'commands-player': '命令手册', 'commands-vip': 'VIP 命令', 'commands-admin': '管理命令', download: '源码下载',
    profile: '个人中心', verify: '人机验证', stats: '数据统计', 'not-found': '页面未找到',
  };
  safe('hud', () => {
    if (/^admin/.test(page) || !document.querySelector('[data-site-header]')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="qg-hud" aria-hidden="true">
        <div class="qg-hud-bl">XYZ <span class="num" data-hud="xyz">0000 · 064 · 0000</span><br><span class="dim">北京时间 <span class="num" data-hud="clock">00:00:00</span></span></div>
        <div class="qg-hud-br"><span class="num" data-hud="prog">000</span> / 100<br><span class="dim" data-hud="sec"></span></div>
      </div>`);
    hudXYZ = $('[data-hud="xyz"]'); hudClock = $('[data-hud="clock"]'); hudProg = $('[data-hud="prog"]'); hudSec = $('[data-hud="sec"]');
    hudSec.textContent = pageNames[page] || document.title.split(/[—\-·|]/)[0].trim();
    const tick = () => {
      try { hudClock.textContent = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Shanghai', hour12: false }); }
      catch { hudClock.textContent = new Date().toTimeString().slice(0, 8); }
    };
    tick(); setInterval(tick, 1000);
  });
  const pad = (n, w) => (n < 0 ? '-' : '') + String(Math.abs(Math.round(n))).padStart(w, '0');

  /* ── 章节索引（页面内 [data-q-sec] ≥ 3 个时出现） ──────────────────── */
  let secEls = [], navLinks = [];
  safe('index', () => {
    secEls = $$('[data-q-sec]');
    if (secEls.length < 3) return;
    const nav = document.createElement('nav');
    nav.className = 'qg-index'; nav.setAttribute('aria-label', '本页章节');
    secEls.forEach((el, i) => {
      if (!el.id) el.id = 'q-sec-' + i;
      const a = document.createElement('a');
      a.href = '#' + el.id; a.dataset.cursor = el.dataset.qSec;
      a.innerHTML = '<span></span><i></i>'; a.firstChild.textContent = el.dataset.qSec;
      a.setAttribute('aria-label', el.dataset.qSec);
      nav.appendChild(a);
    });
    document.body.appendChild(nav);
    navLinks = $$('a', nav);
  });
  safe('sections', () => {
    const els = secEls.length ? secEls : $$('[data-q-tint]');
    if (!els.length) return;
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target;
      if (el.dataset.qTint) S.secTint = el.dataset.qTint.split(',').map(Number);
      if (el.dataset.qFocus) S.secFocus = parseFloat(el.dataset.qFocus);
      if (hudSec && el.dataset.qSec) hudSec.textContent = (el.dataset.qNo ? el.dataset.qNo + ' · ' : '') + el.dataset.qSec;
      navLinks.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + el.id));
    }), { rootMargin: '-50% 0px -50% 0px', threshold: 0 });
    els.forEach(el => io.observe(el));
  });

  /* ── 标题逐字显影（只用 opacity / transform，交给合成器，不再逐字模糊） ── */
  function splitChars(el, base = .12, step = .06) {
    if (el.dataset.qSplit === 'done') return;
    el.dataset.qSplit = 'done';
    let i = 0;
    const walk = node => {
      Array.from(node.childNodes).forEach(n => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          Array.from(n.textContent).forEach(c => {
            if (/\s/.test(c)) { frag.appendChild(document.createTextNode(c)); return; }
            const s = document.createElement('span');
            s.className = 'ch'; s.textContent = c; s.setAttribute('aria-hidden', 'true');
            s.style.transitionDelay = (base + i * step).toFixed(3) + 's'; i++;
            frag.appendChild(s);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1 && !n.classList.contains('ch')) walk(n);
      });
    };
    if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    walk(el);
  }
  window.qgSplit = splitChars;

  /* ── 自动章节页眉：给内页的 .yq-page-title 补上「编号 — 分组 ——— ( 页名 )」 ── */
  const REG = {
    community: ['01', '社区', 'Community'], chat: ['02', '社区', 'Live Chat'], gallery: ['03', '社区', 'Gallery'],
    monitor: ['04', '服务器', 'Monitor'], leaderboard: ['05', '服务器', 'Leaderboard'], collection: ['06', '服务器', 'Collection'],
    shop: ['07', '服务器', 'Shop'], rules: ['08', '游戏指南', 'Rules'], 'commands-player': ['09', '游戏指南', 'Commands'],
    'commands-vip': ['09', '游戏指南', 'VIP Commands'], 'commands-admin': ['09', '游戏指南', 'Admin Commands'],
    download: ['10', '游戏指南', 'Download'], sponsor: ['11', '支持我们', 'Sponsor'], profile: ['12', '个人中心', 'Profile'],
    verify: ['—', '安全', 'Verification'], stats: ['—', '服务器', 'Statistics'], 'not-found': ['404', '迷途', 'Not Found'],
  };
  window.QG_REG = REG;
  safe('auto-head', () => {
    const reg = REG[page];
    $$('.site-main .yq-page-title, .site-main .q-title').forEach((h, idx) => {
      if (h.closest('[hidden]') && idx > 0) { splitChars(h); h.classList.add('in'); return; }
      h.classList.add('q-title');
      if (reg && !h.hasAttribute('data-q-no-sec') && !h.parentElement.querySelector(':scope > .q-sec') && !h.closest('.q-head')) {
        const sec = document.createElement('div');
        sec.className = 'q-sec qg-auto-sec rv';
        sec.setAttribute('aria-hidden', 'true');
        sec.innerHTML = `<span class="n">${reg[0]}</span><span class="zh"></span><span class="rule"></span><span class="end"></span>`;
        sec.querySelector('.zh').textContent = reg[1] + ' — ' + reg[2];
        sec.querySelector('.end').textContent = '( ' + (pageNames[page] || '') + ' )';
        const host = h.closest('header, .rules-header, .lb-card') || h;
        if (host.classList.contains('rules-header')) host.parentElement.insertBefore(sec, host);
        else if (host === h) h.before(sec);
        else host.prepend(sec);
      }
      splitChars(h);
    });
  });

  /* ── 滚动显现 ──────────────────────────────────────────────────── */
  const AUTO_RV = [
    '.site-main section > h2', '.journal-entry', '.rule-group', '.cmd-section', '.cmd-group', '.post-box', '.community-feed',
    '.community-aside', '.q-panel', '.q-stats', '.q-rows', '.q-gloss', '.q-lede', '.cl-card', '.gallery-grid', '.sponsor-card',
    '.download-card', '.yq-data-section', '.lb-card > p', '.lb-actions'
  ].join(',');
  let revealIO = null;
  safe('reveal', () => {
    if (reduced.matches) { $$('.rv, .q-title, .q-sec').forEach(el => el.classList.add('in')); return; }
    $$(AUTO_RV).forEach(el => { if (!el.closest('.rv') && !el.closest('header.site-header, footer, dialog')) el.classList.add('rv'); });
    root.classList.add('qg-reveal');
    revealIO = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); }
    }), { threshold: .08, rootMargin: '0px 0px -5% 0px' });
    const vh0 = innerHeight;
    const els = $$('.rv, .q-sec, .q-title').filter(el => !el.hasAttribute('data-q-hold'));
    const rects = els.map(el => el.getBoundingClientRect()); // 一次性批量读取，避免读写交错导致反复回流
    els.forEach((el, i) => {
      const r = rects[i];
      if (r.top < vh0 * .98 && r.bottom > 0) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
      else revealIO.observe(el);
    });
  });
  window.qgReveal = els => {
    if (!revealIO) return;
    (els.length != null ? Array.from(els) : [els]).forEach(el => { el.classList.add('rv'); revealIO.observe(el); });
  };

  /* ── 计数器 ────────────────────────────────────────────────────── */
  window.qgCount = (el, to, dec = 0, dur = 2000) => {
    if (reduced.matches || !isFinite(to)) { el.textContent = isFinite(to) ? Number(to).toFixed(dec) : to; return; }
    const from = parseFloat(el.textContent) || 0, start = performance.now();
    (function tick(now) {
      const k = clamp((now - start) / dur, 0, 1), e = 1 - Math.pow(1 - k, 4);
      el.textContent = (from + (to - from) * e).toFixed(dec);
      if (k < 1) requestAnimationFrame(tick);
    })(start);
  };

  /* ── 磁吸 ──────────────────────────────────────────────────────── */
  safe('magnetic', () => {
    if (!finePointer.matches || reduced.matches) return;
    let cur = null;
    document.addEventListener('mousemove', e => {
      const el = e.target.closest('.magnetic, .button-lg, .qg-foot-addr');
      if (cur && cur !== el) { cur.classList.remove('is-magnet'); cur.style.translate = ''; cur = null; }
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2);
      el.classList.add('is-magnet'); cur = el;
      el.style.translate = `${(x * .14).toFixed(1)}px ${(y * .26).toFixed(1)}px`;
    }, { passive: true });
  });

  /* ── 跑马灯 + 视口尺寸缓存（避免在 rAF 内触发布局回流） ──────── */
  const mqs = [];
  function measureLayout() {
    vw = innerWidth; vh = innerHeight;
    docH = Math.max(1, document.documentElement.scrollHeight - vh);
    mqs.forEach(m => { m.third = m.tr.scrollWidth / 3; });
  }
  safe('marquee', () => {
    $$('.q-marquee').forEach(el => {
      const tr = $('.q-mq-track', el);
      if (!tr) return;
      tr.innerHTML = tr.innerHTML + tr.innerHTML + tr.innerHTML;
      $$('.q-mq-item', tr).forEach((it, i) => { if (i >= tr.children.length / 3) it.setAttribute('aria-hidden', 'true'); });
      const m = { el, tr, x: 0, third: 0, dir: +el.dataset.dir || 1, vis: true };
      mqs.push(m);
      if (window.IntersectionObserver) new IntersectionObserver(es => { m.vis = es[es.length - 1].isIntersecting; }, { rootMargin: '160px 0px' }).observe(el);
    });
  });
  measureLayout();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(measureLayout);
    ro.observe(document.body);
    mqs.forEach(m => ro.observe(m.tr));
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measureLayout, () => {});
  function marqueeFrame(dt) {
    if (reduced.matches || !mqs.length) return;
    const boost = clamp(S.scrollV * .35, -30, 30), skew = clamp(-S.scrollV * .2, -8, 8);
    const k = clamp(dt / 16.67, .25, 3);
    mqs.forEach(m => {
      if (!m.vis || !m.third) return;
      m.x -= (.6 + Math.abs(boost)) * k * m.dir * (boost < -.5 ? -1 : 1);
      if (m.x <= -m.third) m.x += m.third;
      if (m.x > 0) m.x -= m.third;
      m.tr.style.transform = `translate3d(${m.x.toFixed(2)}px,0,0) skewX(${(skew * m.dir).toFixed(2)}deg)`;
    });
  }

  /* ── 主题切换：theme.js 用 View Transitions 整页交叉淡化；
        这里在属性变化的同一微任务里把画布切到新主题并立即重绘，新快照里不会残留旧主题的颜色 ── */
  safe('theme', () => {
    new MutationObserver(() => {
      root.classList.add('qg-no-tr');
      requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('qg-no-tr')));
      S.light = root.dataset.theme === 'light' ? 1 : 0;
      renderNow();
    }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  });

  /* ── 导航：向下滚动收起，向上滚动出现 ───────────────────────────── */
  let navHidden = false, lastDir = 0, accum = 0;
  function navFrame(sy, dy) {
    if (root.dataset.menuOpen === 'true') return;
    if (sy < 80 && navHidden) { navHidden = false; root.classList.remove('qg-nav-hidden'); return; }
    if (!dy) return;
    const dir = Math.sign(dy);
    if (dir !== lastDir) { accum = 0; lastDir = dir; }
    accum += Math.abs(dy);
    const hide = sy > vh * .35 && dir > 0 && accum > 40;
    const show = dir < 0 && accum > 24;
    if (hide && !navHidden) { navHidden = true; root.classList.add('qg-nav-hidden'); }
    else if (show && navHidden) { navHidden = false; root.classList.remove('qg-nav-hidden'); }
  }

  /* ── 跨页幕布：云雾自下而上合拢 / 到达时向上散开 ─────────────────── */
  safe('transitions', () => {
    if (reduced.matches) return;
    document.addEventListener('click', e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest('a[href]');
      if (!a || a.target && a.target !== '_self' || a.hasAttribute('download') || a.dataset.noTransition != null) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // 同页锚点
      if (/\.(apk|zip|gz|tar|jpg|png|webp|pdf)$/i.test(url.pathname) || /^\/(api|downloads|uploads|app)\//.test(url.pathname)) return;
      e.preventDefault();
      try { sessionStorage.setItem('qg-nav', String(Date.now())); } catch {}
      root.classList.add('qg-leaving');
      setTimeout(() => { location.href = url.href; }, 560);
    });
    addEventListener('pageshow', e => { if (e.persisted) root.classList.remove('qg-leaving', 'qg-from-nav'); });
    setTimeout(() => root.classList.remove('qg-from-nav'), 1500);
  });

  /* ── 公共复制：[data-copy] ────────────────────────────────────── */
  window.qgCopy = (text, okMsg) => {
    const done = ok => { if (window.toast) window.toast(ok ? (okMsg || '已复制 ' + text) : '复制失败，请手动复制'); return ok; };
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return done(ok);
      } catch { return done(false); }
    };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => done(true), fallback);
    return Promise.resolve(fallback());
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-copy]');
    if (!el) return;
    e.preventDefault();
    window.qgCopy(el.dataset.copy || el.textContent.trim());
  });

  /* ── 主循环 ────────────────────────────────────────────────────── */
  let running = !reduced.matches, lastNow = performance.now();
  /* 自适应画质：按 1 秒窗口统计平均帧间隔。连续两秒偏慢 → 先减云的细节，再按 0.82 倍降分辨率
     （下限 0.42 倍预算，依然平滑放大，不会出现方块）；持续富余再缓慢回升。全程逐帧渲染。 */
  let winT = 0, winN = 0, slowWins = 0, fastWins = 0, ups = 0;
  const bornAt = performance.now();
  function adaptFrame(now, dt) {
    if (!glOk || now - bornAt < 1800) return;
    winT += Math.min(dt, 250); winN++;
    if (winT < 1000) return;
    const avg = winT / winN; winT = 0; winN = 0;
    S.stats.ema = +avg.toFixed(1);
    if (avg > 21) { slowWins++; fastWins = 0; } else if (avg < 17.6) { fastWins++; slowWins = 0; } else { slowWins = 0; fastWins = 0; }
    if (slowWins >= 2) {
      slowWins = 0;
      if (quality > 3) quality = 3;
      else if (adapt > .43) { adapt = Math.max(.42, adapt * .82); sizeGL(true); }
      else if (quality > 2) quality = 2;
    } else if (fastWins >= 5 && ups < 3) {
      fastWins = 0;
      if (adapt < 1) { adapt = Math.min(1, adapt / .82); ups++; sizeGL(true); }
      else if (quality < (softGL || narrow.matches ? 3 : 4)) { quality++; ups++; }
    }
    S.stats.quality = quality;
    S.stats.adapt = +adapt.toFixed(3);
  }
  function frame(now) {
    if (!running) return;
    const t = (now - t0) / 1000 + 12, dt = now - lastNow; lastNow = now;
    const k = clamp(dt / 16.67, .25, 4); // 帧率无关的平滑系数
    const sy = scrollY, sp = clamp(sy / docH, 0, 1);
    const dy = sy - S.lastSy;
    S.scrollV = lerp(S.scrollV, dy, 1 - Math.pow(1 - .18, k)); S.lastSy = sy;
    const mv = Math.hypot(S.mx - S.pmx, S.my - S.pmy); S.pmx = S.mx; S.pmy = S.my;
    S.vel = lerp(S.vel, clamp(mv / 40, 0, 1.4), 1 - Math.pow(1 - .05, k));
    const pk = 1 - Math.pow(1 - .06, k);
    S.rx = lerp(S.rx, S.mx, pk); S.ry = lerp(S.ry, S.my, pk);
    const tt = S.hoverTint || S.secTint, ck = 1 - Math.pow(1 - .035, k);
    for (let i = 0; i < 3; i++) S.tint[i] = lerp(S.tint[i], tt[i], ck);
    const heroBoost = page === 'index' ? 1 - clamp(sy / Math.max(1, vh * .9), 0, 1) : 0;
    S.focus = lerp(S.focus, S.hoverFocus != null ? S.hoverFocus : Math.max(S.secFocus, heroBoost), ck);
    calm = focusToCalm(S.focus);
    S.light = root.dataset.theme === 'light' ? 1 : 0;

    renderGL(t, sp);
    if (cursor) {
      cDot.style.transform = `translate3d(${S.mx}px,${S.my}px,0)`;
      const rk = 1 - Math.pow(1 - .2, k);
      ringX = lerp(ringX, S.mx, rk); ringY = lerp(ringY, S.my, rk);
      cRing.style.transform = `translate3d(${ringX.toFixed(1)}px,${ringY.toFixed(1)}px,0)`;
    }
    if (hudXYZ) {
      const xyz = pad((S.mx - vw / 2) * 1.6, 4) + ' · ' + pad(64 + (vh / 2 - S.my) * .1, 3) + ' · ' + pad(sy * .5 + (S.my - vh / 2), 4);
      if (xyz !== lastXYZ) { hudXYZ.textContent = xyz; lastXYZ = xyz; }
      const pg = String(Math.round(sp * 100)).padStart(3, '0');
      if (pg !== lastProg) { hudProg.textContent = pg; lastProg = pg; }
    }
    marqueeFrame(dt);
    navFrame(sy, dy);
    for (const fn of frameHooks) { try { fn(t, S, sp); } catch {} }
    adaptFrame(now, dt);
    requestAnimationFrame(frame);
  }
  if (running) requestAnimationFrame(frame);
  const resume = () => { if (!running && !reduced.matches && !document.hidden) { running = true; lastNow = performance.now(); winT = 0; winN = 0; requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else resume(); });
  reduced.addEventListener('change', () => { if (reduced.matches) { running = false; renderNow(); } else resume(); });
  let rz = 0;
  addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => { measureLayout(); sizeGL(false); renderNow(); }, 100);
  });

  requestAnimationFrame(() => root.classList.add('qg-ready'));
})();
