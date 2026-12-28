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
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const roomManager = new RoomManager();

function extractClientIp(req: http.IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0 && xff[0].trim()) {
    return xff[0].split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

wss.on('connection', (ws, req) => {
  const clientIp = extractClientIp(req);

  ws.on('message', (raw, isBinary) => {
    if (isBinary) {
      const buf = Buffer.isBuffer(raw)
        ? raw
        : Array.isArray(raw)
          ? Buffer.concat(raw)
          : Buffer.from(raw);
      roomManager.relayVoiceAudio(ws, buf);
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString());
    } catch {
      ws.send(JSON.stringify({ type: 'ERROR', message: '无效的消息格式' }));
      return;
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof (parsed as { type?: unknown }).type !== 'string'
    ) {
      ws.send(JSON.stringify({ type: 'ERROR', message: '无效的消息格式' }));
      return;
    }

    const msg = parsed as ClientMessage;

    try {
      switch (msg.type) {
        case 'PING':
          ws.send(JSON.stringify({ type: 'PONG', serverTime: Date.now() }));
          break;
        case 'JOIN_ROOM':
          roomManager.joinRoom(msg.clientId, ws, clientIp);
          break;
        case 'JOIN_SEAT':
          roomManager.joinSeat(ws, msg.name, msg.avatar);
          break;
        case 'LEAVE_SEAT':
          roomManager.leaveSeat(ws);
          break;
        case 'ADD_PROXY_PLAYER':
          roomManager.addProxyPlayer(ws, msg.name, msg.avatar);
          break;
        case 'KICK_PLAYER':
          roomManager.kickPlayer(ws, msg.playerId);
          break;
        case 'RENAME_PLAYER':
          roomManager.renamePlayer(ws, msg.playerId, msg.name);
          break;
        case 'TRANSFER_HOST':
          roomManager.transferHost(ws, msg.targetClientId);
          break;
        case 'UPDATE_GAME_OPTIONS':
          roomManager.updateGameOptions(ws, msg.options);
          break;
        case 'START_DRAW':
          roomManager.startDraw(ws);
          break;
        case 'PICK_LANE':
          roomManager.pickLane(ws, msg.lane, msg.targetPlayerId);
          break;
        case 'START_HERO_DRAW':
          roomManager.startHeroDraw(ws);
          break;
        case 'REROLL_HERO_DRAW':
          roomManager.rerollHeroDraw(ws);
          break;
        case 'FINISH_LANE_PICK':
          roomManager.finishLanePick(ws);
          break;
        case 'REROLL_DRAW':
          roomManager.rerollDraw(ws);
          break;
        case 'BACK_TO_LOBBY':
          roomManager.backToLobby(ws);
          break;
        case 'AUTH_HOST_PASSWORD':
          roomManager.authHostPassword(ws, msg.password);
          break;
        case 'CLEAR_SUPER_HOST':
          roomManager.clearSuperHost(ws);
          break;
        case 'REVOKE_HOST':
          roomManager.revokeHost(ws);
          break;
        case 'UPDATE_PAIRING_CONTROL':
          roomManager.updatePairingControl(ws, msg.config);
          break;
        case 'UPDATE_HERO_CONTROL':
          roomManager.updateHeroControl(ws, msg.config);
          break;
        case 'VOICE_STATE':
          roomManager.updateVoiceState(ws, msg.micOn, msg.speakerOn);
          break;
        case 'VOICE_SIGNAL':
          roomManager.relayVoiceSignal(ws, msg.targetPeerId, msg.signal);
          break;
        default:
          ws.send(JSON.stringify({ type: 'ERROR', message: '不支持的操作类型' }));
      }
    } catch (err) {
      console.error('[WS] 处理消息异常:', err);
      if (ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'ERROR', message: '请求处理失败' }));
      }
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
