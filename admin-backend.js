/**
 * admin-backend.js - 云栖小站 MC 管理后台模块
 *
 * 在 server.js 中引入: require('./admin-backend')(app, server, sessionParser)
 * 使用同一个 HTTP server 添加 WebSocket 中继 + /manage 路由
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

// ─── 配置 ───
// 管理员密码从环境变量读取；未配置时默认拒绝启动（避免弱密码/默认密码风险）
const ADMIN_PASSWORD = process.env.ADMIN_PW || '';
const ADMIN_ENABLED = !!process.env.ADMIN_PW;
if (!ADMIN_ENABLED) {
  console.error('[admin-backend] 未设置 ADMIN_PW 环境变量，管理后台登录已强制拒绝。请参考 .env.example 配置后重启。');
}
const ADMIN_SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const RELAY_PORT = process.env.RELAY_PORT || 5003; // WebSocket relay runs on the main server port

// 中继连接管理
const relays = new Map();

module.exports = function(app, httpServer, sessionMiddleware) {

  // ─── 管理后台登录路由 ───
  app.post('/manage/login', (req, res) => {
    const { password } = req.body;
    const candidate = typeof password === 'string' ? password : '';
    const passwordOk = ADMIN_ENABLED && candidate.length === ADMIN_PASSWORD.length &&
      crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(ADMIN_PASSWORD));
    if (passwordOk) {
      req.session.admin = true;
      req.session.save(function(err) {
        console.log('[AdminLogin] session saved, err:', err);
        res.json({ ok: true });
      });
    } else {
      res.json({ ok: false, error: '密码错误' });
    }
  });

  app.get('/manage/logout', (req, res) => {
    req.session.destroy(() => res.redirect('/manage'));
  });

  // ─── 管理后台静态页面 ───
  const ADMIN_DIR = path.join(__dirname, 'public', 'admin');
  if (!fs.existsSync(ADMIN_DIR)) {
    fs.mkdirSync(ADMIN_DIR, { recursive: true });
  }

  // 管理后台入口
  app.get('/manage', (req, res) => {
    if (req.session && req.session.admin) return res.redirect('/manage/dashboard');
    res.redirect('/manage/login');
  });

  app.get('/manage/login', (req, res) => {
    if (req.session && req.session.admin) return res.redirect('/manage/dashboard');
    res.sendFile(path.join(ADMIN_DIR, 'login.html'));
  });

  // 受保护的管理页面
  app.use('/manage/dashboard', requireAdmin);
  app.use('/manage/console', requireAdmin);
  app.use('/manage/files', requireAdmin);
  app.use('/manage/config', requireAdmin);
  app.use('/manage/settings', requireAdmin);

  app.get('/manage/*', requireAdmin, (req, res) => {
    res.sendFile(path.join(ADMIN_DIR, 'index.html'));
  });

  function requireAdmin(req, res, next) {
    if (req.session && req.session.admin) return next();
    // API 请求返回 JSON，页面请求重定向
    if (req.xhr || req.headers.accept?.includes('json')) {
      return res.status(401).json({ error: '未登录' });
    }
    res.redirect('/manage/login');
  }

  // ─── API 路由 ───

  // 检查中继状态
  app.get('/api/admin/relays', requireAdmin, (req, res) => {
    const list = [];
    for (const [id, relay] of relays) {
      list.push({
        id,
        servers: relay.servers,
        connectedAt: relay.connectedAt,
        alive: relay.ws.readyState === 1
      });
    }
    res.json({ ok: true, relays: list });
  });

  // 仪表盘概览
  app.get('/api/admin/dashboard', requireAdmin, async (req, res) => {
    const summary = { totalPlayers: 0, serverCount: relays.size, servers: [] };
    const snapshots = await Promise.all([...relays].map(async ([id,relay])=>{
      const targets = ['velocity','survival','lobby'].filter(t=>relay.servers.includes(t));
      const list=await Promise.all(targets.map(async target=>{
        try {
          const d=await sendToRelay(relay.ws,target,'status',{});
          if(!d || d.ok===false || d.error)return null;
          return { id:target==='velocity'?id:id+'-'+target,
            type:target==='velocity'?'proxy':target, online:d.online, players:d.players,
            maxPlayers:d.maxPlayers,version:d.version,playerList:d.playerList||[],
            tps:d.tps,memory:d.memory,worlds:d.worlds };
        } catch { return null; }
      }));
      return list.filter(Boolean);
    }));
    for(const rows of snapshots){
      summary.servers.push(...rows);
      const proxy=rows.find(r=>r.type==='proxy' && r.online!==false && r.players!=null && Number.isFinite(+r.players));
      summary.totalPlayers+=proxy?Number(proxy.players):rows.filter(r=>r.type!=='proxy'&&r.online!==false)
        .reduce((n,r)=>n+(Number(r.players)||0),0);
    }
    res.json({ ok: true, ...summary });
  });

  // 获取服务器状态
  app.post('/api/admin/status', requireAdmin, async (req, res) => {
    const { target } = req.body;
    if (!target) return res.json({ ok: false, error: '未指定目标' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'status', {});
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 执行命令
  app.post('/api/admin/command', requireAdmin, async (req, res) => {
    const { target, command } = req.body;
    if (!target || !command) return res.json({ ok: false, error: '参数不完整' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'command', { command });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 控制台日志
  app.post('/api/admin/console', requireAdmin, async (req, res) => {
    const { target, lines } = req.body;
    if (!target) return res.json({ ok: false, error: '未指定目标' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'console', { lines: lines || 50 });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 配置读取
  app.post('/api/admin/config_get', requireAdmin, async (req, res) => {
    const { target, file } = req.body;
    if (!target) return res.json({ ok: false, error: '未指定目标' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'config_get', { file: file || 'server.properties' });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 配置写入
  app.post('/api/admin/config_set', requireAdmin, async (req, res) => {
    const { target, file, content } = req.body;
    if (!target || !file) return res.json({ ok: false, error: '参数不完整' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'config_set', { file, content });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 文件列表
  app.post('/api/admin/file_list', requireAdmin, async (req, res) => {
    const { target, path: filePath } = req.body;
    if (!target) return res.json({ ok: false, error: '未指定目标' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'file_list', { path: filePath || '.' });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 文件读取
  app.post('/api/admin/file_read', requireAdmin, async (req, res) => {
    const { target, path: filePath } = req.body;
    if (!target || !filePath) return res.json({ ok: false, error: '参数不完整' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'file_read', { path: filePath });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 文件写入
  app.post('/api/admin/file_write', requireAdmin, async (req, res) => {
    const { target, path: filePath, content } = req.body;
    if (!target || !filePath) return res.json({ ok: false, error: '参数不完整' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'file_write', { path: filePath, content });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 文件删除
  app.post('/api/admin/file_delete', requireAdmin, async (req, res) => {
    const { target, path: filePath } = req.body;
    if (!target || !filePath) return res.json({ ok: false, error: '参数不完整' });
    try {
      const data = await sendToRelay(findRelay(target), target, 'file_delete', { path: filePath });
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 服务器操作
  app.post('/api/admin/server_action', requireAdmin, async (req, res) => {
    const { target, action } = req.body;
    if (!target || !['restart', 'stop'].includes(action)) {
      return res.json({ ok: false, error: '参数不完整' });
    }
    try {
      const data = await sendToRelay(findRelay(target), target, action, {});
      res.json({ ok: true, ...data });
    } catch (e) {
      res.json({ ok: false, error: e.message });
    }
  });

  // 修改密码
  app.post('/api/admin/change_password', requireAdmin, (req, res) => {
    const { oldPassword, newPassword } = req.body;
    if (!ADMIN_ENABLED) return res.json({ ok: false, error: '后台未配置密码' });
    const oldOk = typeof oldPassword === 'string' && oldPassword.length === ADMIN_PASSWORD.length &&
      crypto.timingSafeEqual(Buffer.from(oldPassword), Buffer.from(ADMIN_PASSWORD));
    if (!oldOk) return res.json({ ok: false, error: '旧密码错误' });
    if (!newPassword || newPassword.length < 6) return res.json({ ok: false, error: '新密码至少6位' });
    // 注意：修改后仅本次会话有效，重启失效。如需持久化需写入 .env
    process.env.ADMIN_PW = newPassword;
    res.json({ ok: true, message: '密码已修改（临时生效，持久化需修改 .env）' });
  });

  // ─── WebSocket 中继服务器（使用主 HTTP server） ───
  const RELAY_WS_PORT = parseInt(process.env.RELAY_WS_PORT) || 5007;
  const relayWss = new WebSocketServer({ port: RELAY_WS_PORT, path: '/ws/relay', perMessageDeflate: false, clientTracking: false });

  relayWss.on('connection', (ws, req) => {
    const clientIp = req.socket.remoteAddress;
    console.log(`[AdminRelay] 新连接: ${clientIp}`);
    let authenticated = false;
    let serverId = null;

    const authTimer = setTimeout(() => {
      if (!authenticated) { ws.close(); }
    }, 15000);

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ping') { ws.send(JSON.stringify({ type: 'pong' })); return; }
        if (!authenticated) {
          if (msg.type === 'auth' && msg.token === ADMIN_PASSWORD) {
            authenticated = true;
            serverId = msg.serverId || clientIp;
            relays.set(serverId, {
              ws, servers: Array.isArray(msg.servers) ? msg.servers : [],
              connectedAt: Date.now(), ip: clientIp
            });
            clearTimeout(authTimer);
            ws.send(JSON.stringify({ type: 'auth_ok', serverId }));
            console.log(`[AdminRelay] ✅ ${serverId} 认证成功`);
          } else {
            ws.send(JSON.stringify({ type: 'auth_fail' }));
            ws.close();
          }
        }
      } catch (e) {
        console.error('[AdminRelay] 消息错误:', e.message);
      }
    });

    ws.on('close', () => {
      if (serverId && relays.get(serverId)?.ws === ws) {
        relays.delete(serverId);
        console.log(`[AdminRelay] ❌ ${serverId} 断开`);
      }
      clearTimeout(authTimer);
    });

    ws.on('error', (err) => {
      console.error(`[AdminRelay] ${serverId || clientIp} 错误:`, err.message);
    });
  });

  console.log(`[AdminBackend] 管理后台已加载 → /manage（${ADMIN_ENABLED ? '密码校验已启用' : '警告：未配置 ADMIN_PW，登录已拒绝'}）`);
  console.log(`[AdminBackend] 中继 WebSocket → ws://.../ws/relay`);
};

// ─── 辅助函数 ───

function findRelay(target) {
  for (const [id, relay] of relays) {
    if (relay.ws.readyState===1 && relay.servers.includes(target)) return relay.ws;
  }
  throw new Error(`没有找到 ${target} 的中继连接`);
}

// Multiplex all requests over one listener per socket.
const pendingBySocket = new WeakMap();
function sendToRelay(ws,target,action,params) {
  if (!ws || ws.readyState !== 1) return Promise.reject(new Error('中继未连接'));
  let pending=pendingBySocket.get(ws);
  if(!pending){
    pending=new Map();
    pendingBySocket.set(ws,pending);
    const receive=data=>{
      let msg;
      try { msg=JSON.parse(data.toString()); } catch { return; }
      if(msg?.type!=='response')return;
      const end=pending.get(msg.id);
      if(!end)return;
      let payload=msg.data;
      if(typeof payload==='string'){
        try {payload=JSON.parse(payload)} catch {payload=null}
      }
      if(payload && typeof payload==='object' && !Array.isArray(payload)) Object.assign(msg,payload);
      end(null,msg);
    };
    ws.on('message',receive);
    ws.once('close',()=>{
      ws.off('message',receive);
      pendingBySocket.delete(ws);
      for(const finish of pending.values())finish(new Error('中继已断开'));
    });
  }
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    const finish=(error,response)=>{
      if(!pending.delete(id))return;
      clearTimeout(timer);
      if(error)reject(error);else resolve(response);
    };
    const timer=setTimeout(()=>finish(new Error('请求超时')),30000);
    pending.set(id,finish);
    try {ws.send(JSON.stringify({type:'request',id,target,action,...params}),err=>{if(err)finish(err)})}
    catch(err){finish(err)}
  });
}
