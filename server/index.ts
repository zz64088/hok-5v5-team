import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { RoomManager } from './roomManager.js';
import type { ClientMessage } from './types.js';
import { mountWechatAuth } from './wechatAuth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    time: Date.now(),
    ...roomManager.getHealthInfo(),
  });
});

mountWechatAuth(app);

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile('index.html', { root: DIST_DIR });
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const roomManager = new RoomManager();

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as ClientMessage;
    } catch {
      ws.send(JSON.stringify({ type: 'ERROR', message: '无效的消息格式' }));
      return;
    }

    switch (msg.type) {
      case 'PING':
        ws.send(JSON.stringify({ type: 'PONG', serverTime: Date.now() }));
        break;
      case 'JOIN_ROOM':
        roomManager.joinRoom(msg.clientId, ws);
        break;
      case 'JOIN_SEAT':
        roomManager.joinSeat(msg.clientId, msg.name, ws, msg.avatar);
        break;
      case 'LEAVE_SEAT':
        roomManager.leaveSeat(msg.clientId, ws);
        break;
      case 'ADD_PROXY_PLAYER':
        roomManager.addProxyPlayer(msg.clientId, msg.name, ws, msg.avatar);
        break;
      case 'KICK_PLAYER':
        roomManager.kickPlayer(msg.clientId, msg.playerId, ws);
        break;
      case 'RENAME_PLAYER':
        roomManager.renamePlayer(msg.clientId, msg.playerId, msg.name, ws);
        break;
      case 'TRANSFER_HOST':
        roomManager.transferHost(msg.clientId, msg.targetClientId, ws);
        break;
      case 'START_DRAW':
        roomManager.startDraw(msg.clientId, ws);
        break;
      case 'REROLL_DRAW':
        roomManager.rerollDraw(msg.clientId, ws);
        break;
      case 'BACK_TO_LOBBY':
        roomManager.backToLobby(msg.clientId, ws);
        break;
      case 'AUTH_HOST_PASSWORD':
        roomManager.authHostPassword(msg.clientId, msg.password, ws);
        break;
      case 'CLEAR_SUPER_HOST':
        roomManager.clearSuperHost(msg.clientId, ws);
        break;
      case 'REVOKE_HOST':
        roomManager.revokeHost(msg.clientId, ws);
        break;
      case 'UPDATE_PAIRING_CONTROL':
        roomManager.updatePairingControl(msg.clientId, msg.config, ws);
        break;
      default:
        ws.send(JSON.stringify({ type: 'ERROR', message: '不支持的操作类型' }));
    }
  });

  ws.on('close', () => {
    roomManager.handleDisconnect(ws);
  });

  ws.on('error', () => {
    roomManager.handleDisconnect(ws);
  });
});

let shuttingDown = false;
async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Server] 收到 ${signal} 信号，正在刷新持久化队列并关闭服务...`);

  const forceExitTimer = setTimeout(() => {
    process.exit(0);
  }, 3000);
  forceExitTimer.unref();

  try {
    await roomManager.flushPersistence();
  } catch {
    // ignore flush error during shutdown
  }

  wss.close(() => {
    server.close(() => {
      process.exit(0);
    });
  });
}

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT');
});

const PORT = Number(process.env.PORT || 3000);
async function bootstrap(): Promise<void> {
  await roomManager.init();
  const health = roomManager.getHealthInfo();
  server.listen(PORT, '0.0.0.0', () => {
    const modeLabel = health.storage === 'upstash' ? 'Upstash Redis 持久化' : '纯内存模式';
    console.log(`王者5v5内战服务已启动: http://localhost:${PORT} (${modeLabel})`);
  });
}

void bootstrap();
