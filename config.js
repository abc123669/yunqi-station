module.exports = {
  // ─── 玩家公开地址（对外展示 / 一键复制） ───
  // 注意：这是给玩家的连接地址，与下方 integration.*（内部通信）不是一回事。
  public: {
    address: 'mc.yunqimc.cn',   // 对外连接地址（默认不带 :25565）
    copyText: 'mc.yunqimc.cn',  // 一键复制文案
    mcVersion: '1.21.11',       // 对外展示的游戏版本
  },

  // ─── MC 服务器探测列表 ───
  // ⚠️ 内部探测入口（状态/延迟检测用），非玩家公开地址；不要对外下发。
  mcServers: [
    { host: 'mc.yunqimc.cn', port: 25565, label: '云栖小站 · 生存', publicHost: 'mc.yunqimc.cn' },
  ],
  server: {
    port: 4999,
    cacheTTL: 30000,
    announceTTL: 60000,
  },
  schedule: {
    openDays: [0,1,2,3,4,5,6],
    openHour: 0,
    closeHour: 23,
    closeMinute: 59,
    timezone: 'Asia/Shanghai',
  },
  mcVersion: '1.21.11',

  // 后端集成服务地址（AuthMe 验证 / squaremap 地图代理 / 聊天桥）
  // 交付版已脱敏：统一指向本机，真实地址请按你的部署环境填写。
  // ⚠️ 内部通信地址，禁止作为玩家公开地址，也不得通过任何公开接口下发。
  integration: {
    // AuthMe 验证 + stats API（.99 生存服 stats-api.js :8321）
    authmeHost: '127.0.0.1',
    authmePort: 8322,
    // squaremap 地图（.99 生存服 :8804）
    dynmapHost: '127.0.0.1',
    dynmapPort: 8805,
    // 聊天桥 WebSocket（.99 chat-bridge.js :3001）
    chatBridgeHost: '127.0.0.1',
    chatBridgePort: 3001,
  },
};
