import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type { DrawResult, Player, RevealItem, RoomState, ServerMessage } from './types.js';

const ROOM_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_ID_LENGTH = 6;
const MAX_PLAYERS = 10;
const DRAW_DURATION_MS = 3800;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

interface SocketMeta {
  roomId: string;
  clientId: string;
}

interface InternalRoom {
  roomId: string;
  hostClientId: string;
  status: 'lobby' | 'drawing' | 'result';
  players: Player[];
  roundCount: number;
  drawResult: DrawResult | null;
  updatedAt: number;
  sockets: Map<WebSocket, string>; // ws -> clientId
  drawTimer: NodeJS.Timeout | null;
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToRoom = new Map<WebSocket, SocketMeta>();
  private cleanupTimer: NodeJS.Timeout;

  constructor() {
    this.cleanupTimer = setInterval(() => {
      this.cleanupExpiredRooms();
    }, CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  private cleanupExpiredRooms(): void {
    const now = Date.now();
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.sockets.size === 0 && now - room.updatedAt > ROOM_TTL_MS) {
        if (room.drawTimer) {
          clearTimeout(room.drawTimer);
        }
        this.rooms.delete(roomId);
      }
    }
  }

  private generateRoomId(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let id = '';
      for (let i = 0; i < ROOM_ID_LENGTH; i++) {
        id += ROOM_CHARSET[crypto.randomInt(0, ROOM_CHARSET.length)];
      }
      if (!this.rooms.has(id)) {
        return id;
      }
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  private sanitizeAvatar(raw?: string): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 500) return undefined;
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed.replace(/^http:\/\//i, 'https://');
    }
    return undefined;
  }

  private validateNickname(raw: string): { ok: true; name: string } | { ok: false; message: string } {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) {
      return { ok: false, message: '请输入昵称' };
    }
    if ([...trimmed].length > 12) {
      return { ok: false, message: '昵称最多 12 个字符' };
    }
    return { ok: true, name: trimmed };
  }

  private isNicknameTaken(room: InternalRoom, name: string): boolean {
    const lower = name.toLowerCase();
    return room.players.some((p) => p.name.toLowerCase() === lower);
  }

  private hasActiveSocketForClient(room: InternalRoom, clientId: string): boolean {
    for (const cid of room.sockets.values()) {
      if (cid === clientId) return true;
    }
    return false;
  }

  private toRoomState(room: InternalRoom): RoomState {
    return {
      roomId: room.roomId,
      hostClientId: room.hostClientId,
      status: room.status,
      maxPlayers: MAX_PLAYERS,
      players: room.players.map((p) => ({ ...p })),
      onlineCount: room.sockets.size,
      roundCount: room.roundCount,
      drawResult: room.drawResult
        ? {
            ...room.drawResult,
            blueTeam: room.drawResult.blueTeam.map((p) => ({ ...p })),
            redTeam: room.drawResult.redTeam.map((p) => ({ ...p })),
            revealOrder: room.drawResult.revealOrder.map((r) => ({ ...r })),
          }
        : null,
      updatedAt: room.updatedAt,
    };
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, message: string, code?: string): void {
    this.send(ws, { type: 'ERROR', message, code });
  }

  private broadcastRoom(room: InternalRoom): void {
    const payload: ServerMessage = {
      type: 'ROOM_STATE',
      room: this.toRoomState(room),
      serverTime: Date.now(),
    };
    const serialized = JSON.stringify(payload);
    for (const ws of room.sockets.keys()) {
      if (ws.readyState === ws.OPEN) {
        ws.send(serialized);
      }
    }
  }

  private detachSocket(ws: WebSocket): void {
    const meta = this.socketToRoom.get(ws);
    if (!meta) return;
    this.socketToRoom.delete(ws);

    const room = this.rooms.get(meta.roomId);
    if (!room) return;

    room.sockets.delete(ws);
    if (!this.hasActiveSocketForClient(room, meta.clientId)) {
      const player = room.players.find((p) => p.id === meta.clientId && !p.isProxy);
      if (player) {
        player.connected = false;
      }
    }
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
  }

  private attachSocket(room: InternalRoom, clientId: string, ws: WebSocket): void {
    const prev = this.socketToRoom.get(ws);
    if (prev && prev.roomId !== room.roomId) {
      this.detachSocket(ws);
    }
    room.sockets.set(ws, clientId);
    this.socketToRoom.set(ws, { roomId: room.roomId, clientId });

    const seatedPlayer = room.players.find((p) => p.id === clientId && !p.isProxy);
    if (seatedPlayer) {
      seatedPlayer.connected = true;
    }
  }

  private getRoomOrError(roomId: string, ws: WebSocket): InternalRoom | null {
    const normalized = typeof roomId === 'string' ? roomId.trim().toUpperCase() : '';
    const room = this.rooms.get(normalized);
    if (!room) {
      this.sendError(ws, '房间不存在或已过期', 'ROOM_NOT_FOUND');
      return null;
    }
    return room;
  }

  private pickNextHost(room: InternalRoom): string {
    const realPlayers = room.players.filter((p) => !p.isProxy);
    const connectedReal = realPlayers
      .filter((p) => p.connected)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    if (connectedReal.length > 0) {
      return connectedReal[0].id;
    }
    const fallbackReal = realPlayers.sort((a, b) => a.joinedAt - b.joinedAt);
    return fallbackReal.length > 0 ? fallbackReal[0].id : '';
  }

  private fisherYatesShuffle<T>(items: T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = crypto.randomInt(0, i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  private executeDraw(room: InternalRoom): void {
    if (room.drawTimer) {
      clearTimeout(room.drawTimer);
      room.drawTimer = null;
    }

    const shuffled = this.fisherYatesShuffle(room.players);
    const blueTeam = shuffled.slice(0, 5);
    const redTeam = shuffled.slice(5, 10);

    const revealOrder: RevealItem[] = [];
    for (let i = 0; i < 5; i++) {
      revealOrder.push({ playerId: blueTeam[i].id, team: 'blue', slotIndex: i });
      revealOrder.push({ playerId: redTeam[i].id, team: 'red', slotIndex: i });
    }

    const now = Date.now();
    room.roundCount += 1;
    room.status = 'drawing';
    room.drawResult = {
      drawId: crypto.randomUUID(),
      startedAt: now,
      durationMs: DRAW_DURATION_MS,
      blueTeam,
      redTeam,
      revealOrder,
    };
    room.updatedAt = now;
    this.broadcastRoom(room);

    room.drawTimer = setTimeout(() => {
      room.drawTimer = null;
      if (room.status === 'drawing') {
        room.status = 'result';
        room.updatedAt = Date.now();
        this.broadcastRoom(room);
      }
    }, DRAW_DURATION_MS);
  }

  public createRoom(clientId: string, name: string, ws: WebSocket, rawAvatar?: string): void {
    if (!clientId) {
      this.sendError(ws, '客户端标识无效');
      return;
    }
    const check = this.validateNickname(name);
    if (!check.ok) {
      this.sendError(ws, check.message);
      return;
    }

    const avatar = this.sanitizeAvatar(rawAvatar);
    const roomId = this.generateRoomId();
    const now = Date.now();
    const room: InternalRoom = {
      roomId,
      hostClientId: clientId,
      status: 'lobby',
      players: [
        {
          id: clientId,
          name: check.name,
          ...(avatar ? { avatar } : {}),
          isProxy: false,
          connected: true,
          joinedAt: now,
        },
      ],
      drawResult: null,
      roundCount: 0,
      updatedAt: now,
      sockets: new Map(),
      drawTimer: null,
    };

    this.rooms.set(roomId, room);
    this.attachSocket(room, clientId, ws);
    this.broadcastRoom(room);
  }

  public joinRoom(roomId: string, clientId: string, ws: WebSocket): void {
    if (!clientId) {
      this.sendError(ws, '客户端标识无效');
      return;
    }
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    this.attachSocket(room, clientId, ws);
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
  }

  public handleDisconnect(ws: WebSocket): void {
    this.detachSocket(ws);
  }

  public joinSeat(roomId: string, clientId: string, name: string, ws: WebSocket, rawAvatar?: string): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.status !== 'lobby') {
      this.sendError(ws, '抽签进行中或已出结果，暂不可加入座位');
      return;
    }
    if (room.players.some((p) => p.id === clientId)) {
      this.sendError(ws, '你已经在座位中了');
      return;
    }
    if (room.players.length >= MAX_PLAYERS) {
      this.sendError(ws, '房间已满 10 人，当前仅支持围观');
      return;
    }

    const check = this.validateNickname(name);
    if (!check.ok) {
      this.sendError(ws, check.message);
      return;
    }
    if (this.isNicknameTaken(room, check.name)) {
      this.sendError(ws, '该昵称已被房间内其他玩家使用，请换一个');
      return;
    }

    const avatar = this.sanitizeAvatar(rawAvatar);
    const now = Date.now();
    room.players.push({
      id: clientId,
      name: check.name,
      ...(avatar ? { avatar } : {}),
      isProxy: false,
      connected: this.hasActiveSocketForClient(room, clientId),
      joinedAt: now,
    });

    if (!room.hostClientId) {
      room.hostClientId = clientId;
    }

    room.updatedAt = now;
    this.broadcastRoom(room);
  }

  public leaveSeat(roomId: string, clientId: string, ws: WebSocket): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.status !== 'lobby') {
      this.sendError(ws, '当前状态不可退出座位，请等待房主返回大厅');
      return;
    }

    const idx = room.players.findIndex((p) => p.id === clientId && !p.isProxy);
    if (idx === -1) {
      this.sendError(ws, '你当前不在座位中');
      return;
    }

    room.players.splice(idx, 1);
    if (room.hostClientId === clientId) {
      room.hostClientId = this.pickNextHost(room);
    }

    room.updatedAt = Date.now();
    this.broadcastRoom(room);
  }

  public addProxyPlayer(roomId: string, clientId: string, name: string, ws: WebSocket, rawAvatar?: string): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以代加群友/补位');
      return;
    }
    if (room.status !== 'lobby') {
      this.sendError(ws, '仅在大厅等待阶段可添加成员');
      return;
    }
    if (room.players.length >= MAX_PLAYERS) {
      this.sendError(ws, '房间已满 10 人，无法继续添加');
      return;
    }

    const check = this.validateNickname(name);
    if (!check.ok) {
      this.sendError(ws, check.message);
      return;
    }
    if (this.isNicknameTaken(room, check.name)) {
      this.sendError(ws, '该昵称已存在，请换一个昵称');
      return;
    }

    const avatar = this.sanitizeAvatar(rawAvatar);
    const now = Date.now();
    room.players.push({
      id: `proxy_${crypto.randomUUID().slice(0, 8)}`,
      name: check.name,
      ...(avatar ? { avatar } : {}),
      isProxy: true,
      connected: true,
      joinedAt: now,
    });
    room.updatedAt = now;
    this.broadcastRoom(room);
  }

  public kickPlayer(roomId: string, clientId: string, playerId: string, ws: WebSocket): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以移出成员');
      return;
    }
    if (room.status !== 'lobby') {
      this.sendError(ws, '仅在大厅等待阶段可移出成员');
      return;
    }
    if (playerId === clientId) {
      this.sendError(ws, '不能踢出自己，如需退出请点击“退出座位”');
      return;
    }

    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) {
      this.sendError(ws, '未找到该成员');
      return;
    }

    room.players.splice(idx, 1);
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
  }

  public transferHost(roomId: string, clientId: string, targetClientId: string, ws: WebSocket): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以移交房主权限');
      return;
    }
    if (targetClientId === clientId) {
      this.sendError(ws, '你已经是房主了');
      return;
    }

    const target = room.players.find((p) => p.id === targetClientId);
    if (!target) {
      this.sendError(ws, '目标成员不在房间座位中');
      return;
    }
    if (target.isProxy) {
      this.sendError(ws, '无法将房主移交给代录占位成员');
      return;
    }

    room.hostClientId = target.id;
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
  }

  public startDraw(roomId: string, clientId: string, ws: WebSocket): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以开始随机分组');
      return;
    }
    if (room.status !== 'lobby') {
      this.sendError(ws, '当前不在等待大厅状态');
      return;
    }
    if (room.players.length !== MAX_PLAYERS) {
      this.sendError(ws, `需凑齐 10 人才能开始分组（当前 ${room.players.length}/10 人）`);
      return;
    }

    this.executeDraw(room);
  }

  public rerollDraw(roomId: string, clientId: string, ws: WebSocket): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以重新随机');
      return;
    }
    if (room.status !== 'result') {
      this.sendError(ws, '请等待本轮抽签动画结束后再重新随机');
      return;
    }
    if (room.players.length !== MAX_PLAYERS) {
      this.sendError(ws, '房间人数不足 10 人，请先返回大厅补齐人数');
      return;
    }

    this.executeDraw(room);
  }

  public backToLobby(roomId: string, clientId: string, ws: WebSocket): void {
    const room = this.getRoomOrError(roomId, ws);
    if (!room) return;

    if (room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以返回大厅');
      return;
    }
    if (room.status !== 'result') {
      this.sendError(ws, '抽签动画尚未结束');
      return;
    }

    room.status = 'lobby';
    room.drawResult = null;
    room.updatedAt = Date.now();
    this.broadcastRoom(room);
  }
}
