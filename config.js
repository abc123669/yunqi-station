module.exports = {
  // 要检测的 MC 服务器列表（修改为你的服务器地址）
  mcServers: [
    { host: 'your-server.example.com', port: 25565, label: '主地址' },
    // { host: 'backup.example.com', port: 25565, label: '备用' },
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

  // 后端集成服务地址（AuthMe 验证 / Dynmap 地图代理等）
  integration: {
    // AuthMe 验证服务（网站账号与游戏密码互通验证）
    authmeHost: 'your-server.example.com',
    authmePort: 17596,
    // Dynmap 地图服务
    dynmapHost: 'your-server.example.com',
    dynmapPort: 48124,
  },
};
