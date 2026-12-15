// 本地协议测试使用独立端口，不复用开发房间或外部 WS_URL。
const { spawn } = require('node:child_process');
process.env.OFFLINE_MS = '2000';
process.env.IDLE_PROXY_MS = '15000';
const server = require('./mock-server.js');
server.listen(0, '127.0.0.1', () => {
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws';
  const client = spawn(process.execPath, ['test-room.js'], {
    cwd: __dirname, stdio: 'inherit', timeout: 180000,
    env: { ...process.env, WS_URL: url }
  });
  // 退出同时释放 WebSocket 和房间定时器。
  client.on('close', code => process.exit(code ?? 1));
});
