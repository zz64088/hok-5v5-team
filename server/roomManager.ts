import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type { DrawResult, Player, RevealItem, RoomState, ServerMessage } from './types.js';

const MAIN_ROOM_ID = 'MAIN';
const MAX_PLAYERS = 10;
const DRAW_DURATION_MS = 3800;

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
  private room: InternalRoom;

  constructor() {
    this.room = {
      roomId: MAIN_ROOM_ID,
      hostClientId: '',
      status: 'lobby',
      players: [],
      roundCount: 0,
      drawResult: null,
      updatedAt: Date.now(),
      sockets: new Map(),
      drawTimer: null,
    };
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

  private isNicknameTaken(name: string): boolean {
    const lower = name.toLowerCase();
    return this.room.players.some((p) => p.name.toLowerCase() === lower);
  }

  private hasActiveSocketForClient(clientId: string): boolean {
    for (const cid of this.room.sockets.values()) {
      if (cid === clientId) return true;
    }
    return false;
  }

  private toRoomState(): RoomState {
    const room = this.room;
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

  private broadcastRoom(): void {
    const payload: ServerMessage = {
      type: 'ROOM_STATE',
      room: this.toRoomState(),
      serverTime: Date.now(),
    };
    const serialized = JSON.stringify(payload);
    for (const ws of this.room.sockets.keys()) {
      if (ws.readyState === ws.OPEN) {
        ws.send(serialized);
      }
    }
  }

  private pickNextHost(): string {
    const realPlayers = this.room.players.filter((p) => !p.isProxy);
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

  private executeDraw(): void {
    const room = this.room;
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
    this.broadcastRoom();

    room.drawTimer = setTimeout(() => {
      room.drawTimer = null;
      if (room.status === 'drawing') {
        room.status = 'result';
        room.updatedAt = Date.now();
        this.broadcastRoom();
      }
    }, DRAW_DURATION_MS);
  }

  public joinRoom(clientId: string, ws: WebSocket): void {
    if (!clientId) {
      this.sendError(ws, '客户端标识无效');
      return;
    }

    this.room.sockets.set(ws, clientId);
    const seatedPlayer = this.room.players.find((p) => p.id === clientId && !p.isProxy);
    if (seatedPlayer) {
      seatedPlayer.connected = true;
    }

    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  public handleDisconnect(ws: WebSocket): void {
    const clientId = this.room.sockets.get(ws);
    if (!clientId) return;

    this.room.sockets.delete(ws);
    if (!this.hasActiveSocketForClient(clientId)) {
      const player = this.room.players.find((p) => p.id === clientId && !p.isProxy);
      if (player) {
        player.connected = false;
      }
    }
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  public joinSeat(clientId: string, name: string, ws: WebSocket, rawAvatar?: string): void {
    if (!clientId) {
      this.sendError(ws, '客户端标识无效');
      return;
    }
    if (this.room.status !== 'lobby') {
      this.sendError(ws, '组队进行中或已出结果，暂不可加入等候区');
      return;
    }
    if (this.room.players.some((p) => p.id === clientId)) {
      this.sendError(ws, '你已经在等候区中了');
      return;
    }
    if (this.room.players.length >= MAX_PLAYERS) {
      this.sendError(ws, '等候区已满 10 人，当前仅支持观战');
      return;
    }

    const check = this.validateNickname(name);
    if (!check.ok) {
      this.sendError(ws, check.message);
      return;
    }
    if (this.isNicknameTaken(check.name)) {
      this.sendError(ws, '该昵称已被其他玩家使用，请换一个');
      return;
    }

    const avatar = this.sanitizeAvatar(rawAvatar);
    const now = Date.now();
    this.room.players.push({
      id: clientId,
      name: check.name,
      ...(avatar ? { avatar } : {}),
      isProxy: false,
      connected: this.hasActiveSocketForClient(clientId),
      joinedAt: now,
    });

    // 默认第一个进入等候区的真实玩家成为房主
    const hostStillSeated = this.room.players.some(
      (p) => p.id === this.room.hostClientId && !p.isProxy
    );
    if (!this.room.hostClientId || !hostStillSeated) {
      this.room.hostClientId = clientId;
    }

    this.room.updatedAt = now;
    this.broadcastRoom();
  }

  public leaveSeat(clientId: string, ws: WebSocket): void {
    if (this.room.status !== 'lobby') {
      this.sendError(ws, '当前状态不可退出等候区，请等待房主重置准备');
      return;
    }

    const idx = this.room.players.findIndex((p) => p.id === clientId && !p.isProxy);
    if (idx === -1) {
      this.sendError(ws, '你当前不在等候区中');
      return;
    }

    this.room.players.splice(idx, 1);
    if (this.room.hostClientId === clientId) {
      this.room.hostClientId = this.pickNextHost();
    }

    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  public addProxyPlayer(clientId: string, name: string, ws: WebSocket, rawAvatar?: string): void {
    if (this.room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以代加群友/补位');
      return;
    }
    if (this.room.status !== 'lobby') {
      this.sendError(ws, '仅在等候区准备阶段可添加成员');
      return;
    }
    if (this.room.players.length >= MAX_PLAYERS) {
      this.sendError(ws, '已满 10 人，无法继续添加');
      return;
    }

    const check = this.validateNickname(name);
    if (!check.ok) {
      this.sendError(ws, check.message);
      return;
    }
    if (this.isNicknameTaken(check.name)) {
      this.sendError(ws, '该昵称已存在，请换一个昵称');
      return;
    }

    const avatar = this.sanitizeAvatar(rawAvatar);
    const now = Date.now();
    this.room.players.push({
      id: `proxy_${crypto.randomUUID().slice(0, 8)}`,
      name: check.name,
      ...(avatar ? { avatar } : {}),
      isProxy: true,
      connected: true,
      joinedAt: now,
    });
    this.room.updatedAt = now;
    this.broadcastRoom();
  }

  public kickPlayer(clientId: string, playerId: string, ws: WebSocket): void {
    if (this.room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以移出成员');
      return;
    }
    if (this.room.status !== 'lobby') {
      this.sendError(ws, '仅在等候区准备阶段可移出成员');
      return;
    }
    if (playerId === clientId) {
      this.sendError(ws, '不能踢出自己，如需退出请点击“退出等候区”');
      return;
    }

    const idx = this.room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) {
      this.sendError(ws, '未找到该成员');
      return;
    }

    this.room.players.splice(idx, 1);
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  public transferHost(clientId: string, targetClientId: string, ws: WebSocket): void {
    if (this.room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以转让房主权限');
      return;
    }
    if (this.room.status === 'drawing') {
      this.sendError(ws, '抽签动画进行中，请稍后再转让房主');
      return;
    }
    if (targetClientId === clientId) {
      this.sendError(ws, '你已经是房主了');
      return;
    }

    const target = this.room.players.find((p) => p.id === targetClientId);
    if (!target) {
      this.sendError(ws, '目标成员不在等候区中');
      return;
    }
    if (target.isProxy) {
      this.sendError(ws, '无法将房主转让给代录占位成员');
      return;
    }

    this.room.hostClientId = target.id;
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  public startDraw(clientId: string, ws: WebSocket): void {
    if (this.room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以开始组队');
      return;
    }
    if (this.room.status !== 'lobby') {
      this.sendError(ws, '当前不在等候区准备状态');
      return;
    }
    if (this.room.players.length !== MAX_PLAYERS) {
      this.sendError(ws, `需凑齐 10 人才能开始组队（当前 ${this.room.players.length}/10 人）`);
      return;
    }

    this.executeDraw();
  }

  public rerollDraw(clientId: string, ws: WebSocket): void {
    if (this.room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以重新组队');
      return;
    }
    if (this.room.status !== 'result') {
      this.sendError(ws, '请等待本轮组队动画结束后再重新组队');
      return;
    }
    if (this.room.players.length !== MAX_PLAYERS) {
      this.sendError(ws, '人数不足 10 人，请先重置准备补齐人数');
      return;
    }

    this.executeDraw();
  }

  public backToLobby(clientId: string, ws: WebSocket): void {
    if (this.room.hostClientId !== clientId) {
      this.sendError(ws, '仅房主可以重置准备');
      return;
    }
    if (this.room.status !== 'result') {
      this.sendError(ws, '组队动画尚未结束');
      return;
    }

    this.room.status = 'lobby';
    this.room.drawResult = null;
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }
}
