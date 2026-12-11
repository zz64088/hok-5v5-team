import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import { RoomStore, type PersistedRoomSnapshot } from './roomStore.js';
import type {
  DrawResult,
  PairingControlConfig,
  Player,
  RevealItem,
  RoomState,
  ServerMessage,
} from './types.js';

const MAIN_ROOM_ID = 'MAIN';
const MAX_PLAYERS = 10;
const DRAW_DURATION_MS = 3800;

const BACKUP_PASSWORD = (process.env.HOST_BACKUP_PASSWORD || '6666').trim();
const MASTER_PASSWORD = (process.env.HOST_MASTER_PASSWORD || '888888').trim();
const PUBLIC_ID_SECRET = (
  process.env.SESSION_SECRET ||
  process.env.HOST_MASTER_PASSWORD ||
  'hok5v5-public-id-salt'
).trim();

const AUTH_WINDOW_MS = 60_000;
const AUTH_MAX_FAILS = 5;
const AUTH_LOCK_MS = 60_000;

interface SocketSession {
  clientId: string;
  publicId: string;
  ip: string;
}

interface AuthRateRecord {
  fails: number;
  windowStart: number;
  lockedUntil: number;
}

interface InternalRoom {
  roomId: string;
  hostClientId: string; // 公开 playerId (p_xxxx)
  superHostClientId: string; // 私密 clientId，绝不下发前端
  status: 'lobby' | 'drawing' | 'result';
  players: Player[];
  roundCount: number;
  drawResult: DrawResult | null;
  pairingControl: PairingControlConfig;
  updatedAt: number;
  sockets: Map<WebSocket, SocketSession>;
  drawTimer: NodeJS.Timeout | null;
}

function createDefaultPairingControl(): PairingControlConfig {
  return {
    enabled: false,
    keywords: [],
    probability: 100,
  };
}

export class RoomManager {
  private room: InternalRoom;
  private readonly store: RoomStore;
  private readonly authRateLimit = new Map<string, AuthRateRecord>();
  private hydrated = false;

  constructor(store?: RoomStore) {
    this.store = store ?? new RoomStore();
    this.room = {
      roomId: MAIN_ROOM_ID,
      hostClientId: '',
      superHostClientId: '',
      status: 'lobby',
      players: [],
      roundCount: 0,
      drawResult: null,
      pairingControl: createDefaultPairingControl(),
      updatedAt: Date.now(),
      sockets: new Map(),
      drawTimer: null,
    };
  }

  private sanitizePairingControl(raw?: Partial<PairingControlConfig>): PairingControlConfig {
    const enabled = Boolean(raw?.enabled);
    const rawKeywords = Array.isArray(raw?.keywords) ? raw.keywords : [];
    const keywords: string[] = [];
    for (const item of rawKeywords) {
      if (typeof item !== 'string') continue;
      const trimmed = [...item.trim()].slice(0, 12).join('');
      if (!trimmed) continue;
      keywords.push(trimmed);
      if (keywords.length >= 3) break;
    }

    let probability = 100;
    if (typeof raw?.probability === 'number' && Number.isFinite(raw.probability)) {
      probability = Math.max(0, Math.min(100, Math.round(raw.probability)));
    }

    return {
      enabled,
      keywords,
      probability,
    };
  }

  public async init(): Promise<void> {
    if (!this.store.isEnabled()) return;

    const snap = await this.store.load();
    if (!snap) return;

    const resetConnectionFlag = (player: Player): Player => ({
      ...player,
      connected: player.isProxy ? true : false,
    });

    const players = snap.players.map(resetConnectionFlag);
    const drawResult = snap.drawResult
      ? {
          ...snap.drawResult,
          blueTeam: snap.drawResult.blueTeam.map(resetConnectionFlag),
          redTeam: snap.drawResult.redTeam.map(resetConnectionFlag),
          revealOrder: snap.drawResult.revealOrder.map((item) => ({ ...item })),
        }
      : null;

    // 若服务在抽签动画中途重启，直接恢复为结果（有 drawResult 时）或回退准备区，避免状态永久卡死
    let status: 'lobby' | 'drawing' | 'result' = snap.status;
    if (status === 'drawing') {
      status = drawResult ? 'result' : 'lobby';
    }

    this.room.hostClientId = typeof snap.hostClientId === 'string' ? snap.hostClientId : '';
    this.room.superHostClientId =
      typeof snap.superHostClientId === 'string' ? snap.superHostClientId : '';
    this.room.players = players;
    this.room.roundCount = snap.roundCount;
    this.room.drawResult = status === 'result' ? drawResult : null;
    this.room.status = status;
    this.room.pairingControl = this.sanitizePairingControl(snap.pairingControl);
    this.room.updatedAt = typeof snap.updatedAt === 'number' ? snap.updatedAt : Date.now();
    this.hydrated = true;

    console.log(
      `[RoomManager] 已从 Upstash 恢复房间状态: ${players.length} 人, 状态=${status}, 第 ${snap.roundCount} 局`
    );
  }

  private toSnapshot(): PersistedRoomSnapshot {
    const room = this.room;
    return {
      version: 1,
      roomId: room.roomId,
      hostClientId: room.hostClientId,
      superHostClientId: room.superHostClientId,
      status: room.status,
      players: room.players.map((p) => ({ ...p })),
      roundCount: room.roundCount,
      drawResult: room.drawResult
        ? {
            ...room.drawResult,
            blueTeam: room.drawResult.blueTeam.map((p) => ({ ...p })),
            redTeam: room.drawResult.redTeam.map((p) => ({ ...p })),
            revealOrder: room.drawResult.revealOrder.map((r) => ({ ...r })),
          }
        : null,
      pairingControl: {
        enabled: room.pairingControl.enabled,
        keywords: [...room.pairingControl.keywords],
        probability: room.pairingControl.probability,
      },
      updatedAt: room.updatedAt,
    };
  }

  private persist(): void {
    this.store.scheduleSave(this.toSnapshot());
  }

  public async flushPersistence(): Promise<void> {
    await this.store.flush();
  }

  public getHealthInfo(): {
    storage: 'upstash' | 'memory';
    hydrated: boolean;
    players: number;
    status: RoomState['status'];
    roundCount: number;
  } {
    return {
      storage: this.store.isEnabled() ? 'upstash' : 'memory',
      hydrated: this.hydrated,
      players: this.room.players.length,
      status: this.room.status,
      roundCount: this.room.roundCount,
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

  private derivePublicId(clientId: string): string {
    const digest = crypto
      .createHmac('sha256', PUBLIC_ID_SECRET)
      .update(clientId)
      .digest('hex')
      .slice(0, 16);
    return `p_${digest}`;
  }

  private verifyPassword(input: string, expected: string): boolean {
    const a = crypto.createHash('sha256').update(input).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(a, b);
  }

  private requireSession(ws: WebSocket): SocketSession | null {
    const session = this.room.sockets.get(ws);
    if (!session) {
      this.sendError(ws, '请先加入房间');
      return null;
    }
    return session;
  }

  private hasActiveSocketForPublicId(publicId: string): boolean {
    for (const session of this.room.sockets.values()) {
      if (session.publicId === publicId) return true;
    }
    return false;
  }

  private isSuperHostSession(session: SocketSession): boolean {
    return Boolean(
      this.room.superHostClientId && session.clientId === this.room.superHostClientId
    );
  }

  private isSuperHostPublicId(publicId: string): boolean {
    return Boolean(
      this.room.superHostClientId &&
        publicId === this.derivePublicId(this.room.superHostClientId)
    );
  }

  private hasHostPermission(session: SocketSession): boolean {
    return session.publicId === this.room.hostClientId || this.isSuperHostSession(session);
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
    const state = this.toRoomState();
    const serverTime = Date.now();
    for (const [ws, session] of this.room.sockets.entries()) {
      if (ws.readyState === ws.OPEN) {
        const isSuper = this.isSuperHostSession(session);
        const payload: ServerMessage = {
          type: 'ROOM_STATE',
          room: state,
          serverTime,
          selfPlayerId: session.publicId,
          isSuperHost: isSuper,
          ...(isSuper
            ? {
                pairingControl: {
                  enabled: this.room.pairingControl.enabled,
                  keywords: [...this.room.pairingControl.keywords],
                  probability: this.room.pairingControl.probability,
                },
              }
            : {}),
        };
        ws.send(JSON.stringify(payload));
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

  private buildTeams(): { blueTeam: Player[]; redTeam: Player[] } {
    const { players, pairingControl } = this.room;

    if (
      pairingControl.enabled &&
      pairingControl.keywords.length >= 2 &&
      pairingControl.probability > 0
    ) {
      const pickedIds = new Set<string>();
      const boundPlayers: Player[] = [];

      for (const kw of pairingControl.keywords.slice(0, 3)) {
        const lowerKw = kw.toLowerCase();
        const candidates = players.filter(
          (p) => !pickedIds.has(p.id) && p.name.toLowerCase().includes(lowerKw)
        );
        if (candidates.length > 0) {
          const chosen = candidates[crypto.randomInt(0, candidates.length)];
          pickedIds.add(chosen.id);
          boundPlayers.push(chosen);
        }
        if (boundPlayers.length >= 3) break;
      }

      const hit =
        boundPlayers.length >= 2 &&
        (pairingControl.probability >= 100 ||
          crypto.randomInt(0, 100) < pairingControl.probability);

      if (hit) {
        const remaining = this.fisherYatesShuffle(
          players.filter((p) => !pickedIds.has(p.id))
        );
        const needForTarget = 5 - boundPlayers.length;
        const targetTeam = this.fisherYatesShuffle([
          ...boundPlayers,
          ...remaining.slice(0, needForTarget),
        ]);
        const otherTeam = this.fisherYatesShuffle(remaining.slice(needForTarget));
        const targetIsBlue = crypto.randomInt(0, 2) === 0;
        return targetIsBlue
          ? { blueTeam: targetTeam, redTeam: otherTeam }
          : { blueTeam: otherTeam, redTeam: targetTeam };
      }
    }

    const shuffled = this.fisherYatesShuffle(players);
    return {
      blueTeam: shuffled.slice(0, 5),
      redTeam: shuffled.slice(5, 10),
    };
  }

  private executeDraw(): void {
    const room = this.room;
    if (room.drawTimer) {
      clearTimeout(room.drawTimer);
      room.drawTimer = null;
    }

    const { blueTeam, redTeam } = this.buildTeams();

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
    this.persist();

    room.drawTimer = setTimeout(() => {
      room.drawTimer = null;
      if (room.status === 'drawing') {
        room.status = 'result';
        room.updatedAt = Date.now();
        this.broadcastRoom();
        this.persist();
      }
    }, DRAW_DURATION_MS);
  }

  public joinRoom(rawClientId: string, ws: WebSocket, ip = 'unknown'): void {
    const clientId = typeof rawClientId === 'string' ? rawClientId.trim() : '';
    if (!clientId || clientId.length > 128) {
      this.sendError(ws, '客户端标识无效');
      return;
    }

    const publicId = this.derivePublicId(clientId);
    this.room.sockets.set(ws, { clientId, publicId, ip });
    const seatedPlayer = this.room.players.find((p) => p.id === publicId && !p.isProxy);
    if (seatedPlayer) {
      seatedPlayer.connected = true;
    }

    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  public handleDisconnect(ws: WebSocket): void {
    const session = this.room.sockets.get(ws);
    if (!session) return;

    this.room.sockets.delete(ws);
    if (!this.hasActiveSocketForPublicId(session.publicId)) {
      const player = this.room.players.find((p) => p.id === session.publicId && !p.isProxy);
      if (player) {
        player.connected = false;
      }
    }
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
  }

  private pruneAuthRateLimit(now: number): void {
    if (this.authRateLimit.size <= 500) return;
    for (const [key, rec] of this.authRateLimit.entries()) {
      if (now >= rec.lockedUntil && now - rec.windowStart > AUTH_WINDOW_MS) {
        this.authRateLimit.delete(key);
      }
    }
  }

  public authHostPassword(ws: WebSocket, rawPassword: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    const now = Date.now();
    this.pruneAuthRateLimit(now);
    const rateKey = session.ip || session.clientId;
    const record = this.authRateLimit.get(rateKey);
    if (record && now < record.lockedUntil) {
      const waitSec = Math.max(1, Math.ceil((record.lockedUntil - now) / 1000));
      this.sendError(ws, `尝试次数过多，请 ${waitSec} 秒后再试`);
      return;
    }

    const password = typeof rawPassword === 'string' ? rawPassword.trim() : '';
    if (!password) {
      this.sendError(ws, '请输入房主口令');
      return;
    }

    if (this.verifyPassword(password, MASTER_PASSWORD)) {
      this.authRateLimit.delete(rateKey);
      this.room.superHostClientId = session.clientId;
      this.room.updatedAt = now;
      this.send(ws, {
        type: 'AUTH_RESULT',
        role: 'super_host',
        message: '最高权限已激活（隐藏模式）',
      });
      this.broadcastRoom();
      this.persist();
      return;
    }

    if (this.verifyPassword(password, BACKUP_PASSWORD)) {
      this.authRateLimit.delete(rateKey);
      this.room.hostClientId = session.publicId;
      this.room.updatedAt = now;
      this.send(ws, {
        type: 'AUTH_RESULT',
        role: 'host',
        message: '口令正确，你已成为当前房主',
      });
      this.broadcastRoom();
      this.persist();
      return;
    }

    // 记录口令失败次数，60 秒内输错 5 次后锁定 60 秒
    const nextRec: AuthRateRecord =
      record && now - record.windowStart <= AUTH_WINDOW_MS
        ? { ...record, fails: record.fails + 1 }
        : { fails: 1, windowStart: now, lockedUntil: 0 };

    if (nextRec.fails >= AUTH_MAX_FAILS) {
      nextRec.lockedUntil = now + AUTH_LOCK_MS;
      this.authRateLimit.set(rateKey, nextRec);
      this.sendError(ws, '尝试次数过多，请 60 秒后再试');
      return;
    }

    this.authRateLimit.set(rateKey, nextRec);
    this.sendError(ws, '房主口令不正确');
  }

  public clearSuperHost(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.isSuperHostSession(session)) {
      this.sendError(ws, '当前未激活隐藏最高权限');
      return;
    }
    this.room.superHostClientId = '';
    this.room.updatedAt = Date.now();
    this.send(ws, {
      type: 'AUTH_RESULT',
      role: 'none',
      message: '已退出隐藏最高权限',
    });
    this.broadcastRoom();
    this.persist();
  }

  public revokeHost(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.isSuperHostSession(session)) {
      this.sendError(ws, '仅隐藏超级房主可撤掉当前页面房主');
      return;
    }
    if (!this.room.hostClientId) {
      this.sendError(ws, '当前暂无页面房主');
      return;
    }
    this.room.hostClientId = '';
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public updatePairingControl(ws: WebSocket, config: PairingControlConfig): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.isSuperHostSession(session)) {
      this.sendError(ws, '权限不足');
      return;
    }
    this.room.pairingControl = this.sanitizePairingControl(config);
    this.room.updatedAt = Date.now();
    this.send(ws, {
      type: 'PAIRING_CONTROL_SAVED',
      message: '隐藏配队配置已保存',
      pairingControl: {
        enabled: this.room.pairingControl.enabled,
        keywords: [...this.room.pairingControl.keywords],
        probability: this.room.pairingControl.probability,
      },
    });
    this.broadcastRoom();
    this.persist();
  }

  public joinSeat(ws: WebSocket, name: string, rawAvatar?: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (this.room.status !== 'lobby') {
      this.sendError(ws, '组队进行中或已出结果，暂不可加入等候区');
      return;
    }
    if (this.room.players.some((p) => p.id === session.publicId)) {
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
      id: session.publicId,
      name: check.name,
      ...(avatar ? { avatar } : {}),
      isProxy: false,
      connected: this.hasActiveSocketForPublicId(session.publicId),
      joinedAt: now,
    });

    // 若当前无任何房主，首位进入等候区的真实玩家默认成为页面房主
    if (!this.room.hostClientId) {
      this.room.hostClientId = session.publicId;
    }

    this.room.updatedAt = now;
    this.broadcastRoom();
    this.persist();
  }

  public leaveSeat(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (this.room.status !== 'lobby') {
      this.sendError(ws, '当前状态不可退出等候区，请等待房主重置准备');
      return;
    }

    const idx = this.room.players.findIndex((p) => p.id === session.publicId && !p.isProxy);
    if (idx === -1) {
      this.sendError(ws, '你当前不在等候区中');
      return;
    }

    this.room.players.splice(idx, 1);
    if (this.room.hostClientId === session.publicId) {
      this.room.hostClientId = this.pickNextHost();
    }

    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public addProxyPlayer(ws: WebSocket, name: string, rawAvatar?: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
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
    this.persist();
  }

  public kickPlayer(ws: WebSocket, playerId: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以移出成员');
      return;
    }
    if (this.room.status !== 'lobby') {
      this.sendError(ws, '仅在等候区准备阶段可移出成员');
      return;
    }
    if (playerId === session.publicId) {
      this.sendError(ws, '不能踢出自己，如需退出请点击“退出等候区”');
      return;
    }
    if (this.isSuperHostPublicId(playerId) && !this.isSuperHostSession(session)) {
      // 模糊提示，避免暴露隐藏超级房主身份
      this.sendError(ws, '操作暂未生效，请稍后重试');
      return;
    }

    const idx = this.room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) {
      this.sendError(ws, '未找到该成员');
      return;
    }

    this.room.players.splice(idx, 1);
    if (playerId === this.room.hostClientId) {
      this.room.hostClientId = '';
    }
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public renamePlayer(ws: WebSocket, playerId: string, rawName: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以修改成员昵称');
      return;
    }
    if (this.room.status === 'drawing') {
      this.sendError(ws, '抽签动画进行中，请稍后再修改昵称');
      return;
    }
    if (this.isSuperHostPublicId(playerId) && !this.isSuperHostSession(session)) {
      // 模糊提示，避免暴露隐藏超级房主身份
      this.sendError(ws, '操作暂未生效，请稍后重试');
      return;
    }

    const target = this.room.players.find((p) => p.id === playerId);
    if (!target) {
      this.sendError(ws, '未找到该成员');
      return;
    }

    const check = this.validateNickname(rawName);
    if (!check.ok) {
      this.sendError(ws, check.message);
      return;
    }

    const lower = check.name.toLowerCase();
    const duplicated = this.room.players.some(
      (p) => p.id !== playerId && p.name.toLowerCase() === lower
    );
    if (duplicated) {
      this.sendError(ws, '该昵称已被其他成员使用，请换一个');
      return;
    }

    target.name = check.name;
    if (this.room.drawResult) {
      for (const p of this.room.drawResult.blueTeam) {
        if (p.id === playerId) p.name = check.name;
      }
      for (const p of this.room.drawResult.redTeam) {
        if (p.id === playerId) p.name = check.name;
      }
    }

    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public transferHost(ws: WebSocket, targetPlayerId: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以转让房主权限');
      return;
    }
    if (this.room.status === 'drawing') {
      this.sendError(ws, '抽签动画进行中，请稍后再操作');
      return;
    }

    const isSuper = this.isSuperHostSession(session);
    if (!isSuper && targetPlayerId === session.publicId) {
      this.sendError(ws, '你已经是房主了');
      return;
    }

    const target = this.room.players.find((p) => p.id === targetPlayerId);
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
    this.persist();
  }

  public startDraw(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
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

  public rerollDraw(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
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

  public backToLobby(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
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
    this.persist();
  }
}
