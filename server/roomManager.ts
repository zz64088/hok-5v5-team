import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ALL_LANES,
  HERO_MAP,
  HERO_POOL,
  LANE_META,
  getHeroesByLane,
  isHeroValidForLane,
  type LaneId,
} from './heroes.js';
import { RoomStore, type PersistedRoomSnapshot } from './roomStore.js';
import type {
  DrawResult,
  GameOptions,
  HeroAssignment,
  HeroControlConfig,
  HeroDrawResult,
  HeroRigRule,
  PairingControlConfig,
  PairingRule,
  PairingRuleMode,
  Player,
  RevealItem,
  RoomState,
  RoomStatus,
  ServerMessage,
  VoicePeerState,
  VoiceSignalPayload,
} from './types.js';

const MAIN_ROOM_ID = 'MAIN';
const MAX_PLAYERS = 10;
const TEAM_DRAW_DURATION_MS = 9600;
const HERO_DRAW_DURATION_MS = 11000;
const MAX_PAIRING_RULES = 10;
const MAX_RULE_GROUP_SIZE = 5;
const MAX_HERO_RIG_RULES = 10;
const MAX_HERO_RIG_CHOICES = 10;
const VALID_LANE_SET = new Set<string>(ALL_LANES);

// 预计算 10 人分成 5 蓝 + 5 红的全部 C(10, 5) = 252 种位掩码（bit i = 1 表示玩家 i 在蓝队）
const ALL_FIVE_OF_TEN_MASKS: readonly number[] = (() => {
  const masks: number[] = [];
  for (let mask = 0; mask < 1 << MAX_PLAYERS; mask++) {
    let bits = 0;
    let x = mask;
    while (x > 0) {
      x &= x - 1;
      bits += 1;
    }
    if (bits === 5) {
      masks.push(mask);
    }
  }
  return masks;
})();

const BACKUP_PASSWORD = (process.env.HOST_BACKUP_PASSWORD || '6666').trim();
const MASTER_PASSWORD = (process.env.HOST_MASTER_PASSWORD || '640888').trim();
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
  micOn: boolean;
  speakerOn: boolean;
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
  status: RoomStatus;
  players: Player[];
  roundCount: number;
  options: GameOptions;
  drawResult: DrawResult | null;
  pairingControl: PairingControlConfig;
  heroControl: HeroControlConfig;
  updatedAt: number;
  sockets: Map<WebSocket, SocketSession>;
  drawTimer: NodeJS.Timeout | null;
}

function createDefaultGameOptions(): GameOptions {
  return {
    randomHeroEnabled: false,
    uniqueLanePerTeam: false,
    selfPickLaneEnabled: false,
    allowMultiLaneHero: false,
  };
}

function createDefaultPairingControl(): PairingControlConfig {
  return {
    enabled: false,
    rules: [],
  };
}

function createDefaultHeroControl(): HeroControlConfig {
  return {
    enabled: false,
    rules: [],
  };
}

function clonePairingControl(config: PairingControlConfig): PairingControlConfig {
  return {
    enabled: config.enabled,
    rules: config.rules.map((rule) => ({
      id: rule.id,
      mode: rule.mode,
      enabled: rule.enabled,
      probability: rule.probability,
      groupA: [...rule.groupA],
      groupB: [...rule.groupB],
    })),
  };
}

function cloneHeroControl(config: HeroControlConfig): HeroControlConfig {
  return {
    enabled: config.enabled,
    rules: config.rules.map((rule) => ({
      id: rule.id,
      enabled: rule.enabled,
      playerTerm: rule.playerTerm,
      heroIds: [...rule.heroIds],
      probability: rule.probability,
    })),
  };
}

function cloneHeroDraw(heroDraw: HeroDrawResult | null | undefined): HeroDrawResult | null {
  if (!heroDraw) return null;
  const assignments: Record<string, HeroAssignment> = {};
  if (heroDraw.assignments && typeof heroDraw.assignments === 'object') {
    for (const [pid, item] of Object.entries(heroDraw.assignments)) {
      if (item) {
        assignments[pid] = {
          heroId: item.heroId,
          heroName: item.heroName,
          lane: item.lane,
        };
      }
    }
  }
  return {
    drawId: heroDraw.drawId,
    startedAt: heroDraw.startedAt,
    durationMs: heroDraw.durationMs,
    assignments,
    revealOrder: Array.isArray(heroDraw.revealOrder)
      ? heroDraw.revealOrder.map((r) => ({ ...r }))
      : [],
  };
}

function cloneDrawResult(
  dr: DrawResult | null,
  playerTransform?: (p: Player) => Player
): DrawResult | null {
  if (!dr) return null;
  const mapPlayer = playerTransform ?? ((p: Player) => ({ ...p }));
  const lanePicks: Record<string, LaneId> = {};
  if (dr.lanePicks && typeof dr.lanePicks === 'object') {
    for (const [pid, lane] of Object.entries(dr.lanePicks)) {
      if (VALID_LANE_SET.has(lane)) {
        lanePicks[pid] = lane as LaneId;
      }
    }
  }
  return {
    drawId: dr.drawId,
    startedAt: dr.startedAt,
    durationMs: dr.durationMs,
    blueTeam: dr.blueTeam.map(mapPlayer),
    redTeam: dr.redTeam.map(mapPlayer),
    revealOrder: dr.revealOrder.map((r) => ({ ...r })),
    lanePicks,
    heroDraw: cloneHeroDraw(dr.heroDraw),
  };
}

function sanitizeTermList(raw: unknown, excludeLower?: Set<string>): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(excludeLower ? [...excludeLower] : []);
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = [...item.trim()].slice(0, 12).join('');
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(trimmed);
    if (result.length >= MAX_RULE_GROUP_SIZE) break;
  }
  return result;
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
      options: createDefaultGameOptions(),
      drawResult: null,
      pairingControl: createDefaultPairingControl(),
      heroControl: createDefaultHeroControl(),
      updatedAt: Date.now(),
      sockets: new Map(),
      drawTimer: null,
    };
  }

  private sanitizePairingControl(raw?: unknown): PairingControlConfig {
    if (!raw || typeof raw !== 'object') {
      return createDefaultPairingControl();
    }
    const obj = raw as Record<string, unknown>;
    const enabled = Boolean(obj.enabled);

    // 新版多规则结构
    if (Array.isArray(obj.rules)) {
      const rules: PairingRule[] = [];
      const usedIds = new Set<string>();

      for (let i = 0; i < obj.rules.length; i++) {
        const item = obj.rules[i];
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;

        const rawId = typeof r.id === 'string' ? r.id.trim().slice(0, 40) : '';
        let id = rawId || `rule_${i + 1}`;
        while (usedIds.has(id)) {
          id = `${id}_${rules.length + 1}`;
        }
        usedIds.add(id);

        const mode: PairingRuleMode = r.mode === 'apart' ? 'apart' : 'same';
        const ruleEnabled = r.enabled !== undefined ? Boolean(r.enabled) : true;
        let probability = 100;
        if (typeof r.probability === 'number' && Number.isFinite(r.probability)) {
          probability = Math.max(0, Math.min(100, Math.round(r.probability)));
        }

        const groupA = sanitizeTermList(r.groupA);
        const groupALower = new Set(groupA.map((t) => t.toLowerCase()));
        const groupB = mode === 'apart' ? sanitizeTermList(r.groupB, groupALower) : [];

        rules.push({
          id,
          mode,
          enabled: ruleEnabled,
          probability,
          groupA,
          groupB,
        });

        if (rules.length >= MAX_PAIRING_RULES) break;
      }

      return { enabled, rules };
    }

    // 向下兼容旧版 Upstash 快照：{ enabled, keywords, probability }
    if (Array.isArray(obj.keywords)) {
      const legacyKeywords = sanitizeTermList(obj.keywords);
      let probability = 100;
      if (typeof obj.probability === 'number' && Number.isFinite(obj.probability)) {
        probability = Math.max(0, Math.min(100, Math.round(obj.probability)));
      }
      const rules: PairingRule[] =
        legacyKeywords.length > 0
          ? [
              {
                id: 'legacy_rule_1',
                mode: 'same',
                enabled: true,
                probability,
                groupA: legacyKeywords,
                groupB: [],
              },
            ]
          : [];
      return { enabled, rules };
    }

    return { enabled, rules: [] };
  }

  private sanitizeGameOptions(raw?: unknown): GameOptions {
    if (!raw || typeof raw !== 'object') {
      return createDefaultGameOptions();
    }
    const obj = raw as Record<string, unknown>;
    return {
      randomHeroEnabled: Boolean(obj.randomHeroEnabled),
      uniqueLanePerTeam: Boolean(obj.uniqueLanePerTeam),
      selfPickLaneEnabled: Boolean(obj.selfPickLaneEnabled),
      allowMultiLaneHero: Boolean(obj.allowMultiLaneHero),
    };
  }

  private sanitizeHeroControl(raw?: unknown): HeroControlConfig {
    if (!raw || typeof raw !== 'object') {
      return createDefaultHeroControl();
    }
    const obj = raw as Record<string, unknown>;
    const enabled = Boolean(obj.enabled);
    if (!Array.isArray(obj.rules)) {
      return { enabled, rules: [] };
    }

    const rules: HeroRigRule[] = [];
    const usedIds = new Set<string>();

    for (let i = 0; i < obj.rules.length; i++) {
      const item = obj.rules[i];
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;

      const rawId = typeof r.id === 'string' ? r.id.trim().slice(0, 40) : '';
      let id = rawId || `hero_rule_${i + 1}`;
      while (usedIds.has(id)) {
        id = `${id}_${rules.length + 1}`;
      }
      usedIds.add(id);

      const playerTerm =
        typeof r.playerTerm === 'string' ? [...r.playerTerm.trim()].slice(0, 12).join('') : '';
      const ruleEnabled = r.enabled !== undefined ? Boolean(r.enabled) : true;

      let probability = 100;
      if (typeof r.probability === 'number' && Number.isFinite(r.probability)) {
        probability = Math.max(0, Math.min(100, Math.round(r.probability)));
      }

      const rawHeroIds = Array.isArray(r.heroIds) ? r.heroIds : [];
      const seenHeroIds = new Set<number>();
      const heroIds: number[] = [];
      for (const hid of rawHeroIds) {
        if (typeof hid !== 'number' || !Number.isInteger(hid)) continue;
        // 严格只保留合法的 132 位英雄（自动过滤限时英雄、武则天、嬴政）
        if (!HERO_MAP.has(hid) || seenHeroIds.has(hid)) continue;
        seenHeroIds.add(hid);
        heroIds.push(hid);
        if (heroIds.length >= MAX_HERO_RIG_CHOICES) break;
      }

      if (!playerTerm || heroIds.length === 0) continue;

      rules.push({
        id,
        enabled: ruleEnabled,
        playerTerm,
        heroIds,
        probability,
      });

      if (rules.length >= MAX_HERO_RIG_RULES) break;
    }

    return { enabled, rules };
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
    const options = this.sanitizeGameOptions(snap.options);
    const drawResult = cloneDrawResult(snap.drawResult, resetConnectionFlag);

    // 若服务在抽签动画中途重启，平滑恢复到对应静止状态，避免卡死
    let status: RoomStatus = snap.status;
    if (status === 'drawing') {
      if (!drawResult) {
        status = 'lobby';
      } else if (options.randomHeroEnabled || options.selfPickLaneEnabled) {
        status = 'team_ready';
      } else {
        status = 'result';
      }
    } else if (status === 'drawing_heroes') {
      if (drawResult?.heroDraw) {
        status = 'result';
      } else if (drawResult) {
        status = 'team_ready';
      } else {
        status = 'lobby';
      }
    } else if (status === 'team_ready' && !drawResult) {
      status = 'lobby';
    }

    this.room.hostClientId = typeof snap.hostClientId === 'string' ? snap.hostClientId : '';
    this.room.superHostClientId =
      typeof snap.superHostClientId === 'string' ? snap.superHostClientId : '';
    this.room.players = players;
    this.room.roundCount = snap.roundCount;
    this.room.options = options;
    this.room.drawResult = status === 'lobby' ? null : drawResult;
    this.room.status = status;
    this.room.pairingControl = this.sanitizePairingControl(snap.pairingControl);
    this.room.heroControl = this.sanitizeHeroControl(snap.heroControl);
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
      options: { ...room.options },
      drawResult: cloneDrawResult(room.drawResult),
      pairingControl: clonePairingControl(room.pairingControl),
      heroControl: cloneHeroControl(room.heroControl),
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

  private isAnimating(): boolean {
    return this.room.status === 'drawing' || this.room.status === 'drawing_heroes';
  }

  private collectVoicePeers(): VoicePeerState[] {
    const byPeer = new Map<string, VoicePeerState>();
    for (const session of this.room.sockets.values()) {
      if (!session.micOn && !session.speakerOn) continue;
      const existing = byPeer.get(session.publicId);
      if (existing) {
        existing.micOn = existing.micOn || session.micOn;
        existing.speakerOn = existing.speakerOn || session.speakerOn;
      } else {
        byPeer.set(session.publicId, {
          peerId: session.publicId,
          micOn: session.micOn,
          speakerOn: session.speakerOn,
        });
      }
    }
    return [...byPeer.values()];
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
      options: { ...room.options },
      drawResult: cloneDrawResult(room.drawResult),
      voicePeers: this.collectVoicePeers(),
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
          ...(isSuper
            ? {
                isSuperHost: true,
                pairingControl: clonePairingControl(this.room.pairingControl),
                heroControl: cloneHeroControl(this.room.heroControl),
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

  private resolveRuleIndices(
    rule: PairingRule,
    players: Player[]
  ): { indicesA: number[]; indicesB: number[] } {
    const used = new Set<number>();
    const indicesA: number[] = [];
    const indicesB: number[] = [];
    const unresolvedA: string[] = [];
    const unresolvedB: string[] = [];

    const tryExact = (terms: string[], out: number[], unresolved: string[]): void => {
      for (const term of terms) {
        const lower = term.toLowerCase();
        const exactIdx = players.findIndex(
          (p, idx) => !used.has(idx) && p.name.toLowerCase() === lower
        );
        if (exactIdx !== -1) {
          used.add(exactIdx);
          out.push(exactIdx);
        } else {
          unresolved.push(term);
        }
      }
    };

    const trySubstring = (terms: string[], out: number[]): void => {
      for (const term of terms) {
        const lower = term.toLowerCase();
        const candidates: number[] = [];
        for (let idx = 0; idx < players.length; idx++) {
          if (!used.has(idx) && players[idx].name.toLowerCase().includes(lower)) {
            candidates.push(idx);
          }
        }
        if (candidates.length > 0) {
          const chosen = candidates[crypto.randomInt(0, candidates.length)];
          used.add(chosen);
          out.push(chosen);
        }
      }
    };

    // 先完成 A/B 两边的精确昵称匹配，避免精确目标被另一方的模糊词抢占
    tryExact(rule.groupA, indicesA, unresolvedA);
    if (rule.mode === 'apart') {
      tryExact(rule.groupB, indicesB, unresolvedB);
    }

    // 再对剩余词条进行子串包含匹配
    trySubstring(unresolvedA, indicesA);
    if (rule.mode === 'apart') {
      trySubstring(unresolvedB, indicesB);
    }

    return { indicesA, indicesB };
  }

  private buildTeams(): { blueTeam: Player[]; redTeam: Player[] } {
    const { players, pairingControl } = this.room;

    if (
      players.length === MAX_PLAYERS &&
      pairingControl.enabled &&
      pairingControl.rules.length > 0
    ) {
      let validMasks: number[] = [...ALL_FIVE_OF_TEN_MASKS];

      for (const rule of pairingControl.rules) {
        if (!rule.enabled || rule.probability <= 0) continue;

        const triggered =
          rule.probability >= 100 || crypto.randomInt(0, 100) < rule.probability;
        if (!triggered) continue;

        const { indicesA, indicesB } = this.resolveRuleIndices(rule, players);

        if (rule.mode === 'same') {
          if (indicesA.length < 2 || indicesA.length > MAX_RULE_GROUP_SIZE) continue;
          let aMask = 0;
          for (const idx of indicesA) aMask |= 1 << idx;

          const nextMasks = validMasks.filter(
            (mask) => (mask & aMask) === aMask || (mask & aMask) === 0
          );
          if (nextMasks.length > 0) {
            validMasks = nextMasks;
          }
        } else {
          if (
            indicesA.length < 1 ||
            indicesB.length < 1 ||
            indicesA.length > MAX_RULE_GROUP_SIZE ||
            indicesB.length > MAX_RULE_GROUP_SIZE
          ) {
            continue;
          }
          let aMask = 0;
          for (const idx of indicesA) aMask |= 1 << idx;
          let bMask = 0;
          for (const idx of indicesB) bMask |= 1 << idx;

          const nextMasks = validMasks.filter(
            (mask) =>
              ((mask & aMask) === aMask && (mask & bMask) === 0) ||
              ((mask & aMask) === 0 && (mask & bMask) === bMask)
          );
          if (nextMasks.length > 0) {
            validMasks = nextMasks;
          }
        }
      }

      if (validMasks.length > 0) {
        const chosenMask = validMasks[crypto.randomInt(0, validMasks.length)];
        const blueRaw: Player[] = [];
        const redRaw: Player[] = [];
        for (let idx = 0; idx < players.length; idx++) {
          if ((chosenMask & (1 << idx)) !== 0) {
            blueRaw.push(players[idx]);
          } else {
            redRaw.push(players[idx]);
          }
        }
        return {
          blueTeam: this.fisherYatesShuffle(blueRaw),
          redTeam: this.fisherYatesShuffle(redRaw),
        };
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
      durationMs: TEAM_DRAW_DURATION_MS,
      blueTeam,
      redTeam,
      revealOrder,
      lanePicks: {},
      heroDraw: null,
    };
    room.updatedAt = now;
    this.broadcastRoom();
    this.persist();

    room.drawTimer = setTimeout(() => {
      room.drawTimer = null;
      if (room.status === 'drawing') {
        const needSecondStage =
          room.options.randomHeroEnabled || room.options.selfPickLaneEnabled;
        room.status = needSecondStage ? 'team_ready' : 'result';
        room.updatedAt = Date.now();
        this.broadcastRoom();
        this.persist();
      }
    }, TEAM_DRAW_DURATION_MS);
  }

  private resolveHeroRigTriggers(
    blueTeam: Player[],
    redTeam: Player[]
  ): Array<{ playerId: string; team: 'blue' | 'red'; heroIds: number[] }> {
    const { heroControl } = this.room;
    if (!heroControl.enabled || heroControl.rules.length === 0) {
      return [];
    }

    const allPlayers: Array<{ player: Player; team: 'blue' | 'red' }> = [
      ...blueTeam.map((player) => ({ player, team: 'blue' as const })),
      ...redTeam.map((player) => ({ player, team: 'red' as const })),
    ];

    const claimedPlayerIds = new Set<string>();
    const triggers: Array<{ playerId: string; team: 'blue' | 'red'; heroIds: number[] }> = [];

    for (const rule of heroControl.rules) {
      if (!rule.enabled || rule.probability <= 0 || !rule.playerTerm || rule.heroIds.length === 0) {
        continue;
      }
      const lower = rule.playerTerm.toLowerCase();

      // 优先精确匹配昵称，其次子串包含匹配
      let matched = allPlayers.find(
        (entry) =>
          !claimedPlayerIds.has(entry.player.id) && entry.player.name.toLowerCase() === lower
      );
      if (!matched) {
        const candidates = allPlayers.filter(
          (entry) =>
            !claimedPlayerIds.has(entry.player.id) &&
            entry.player.name.toLowerCase().includes(lower)
        );
        if (candidates.length > 0) {
          matched = candidates[crypto.randomInt(0, candidates.length)];
        }
      }
      if (!matched) continue;

      const validHeroIds = rule.heroIds.filter((hid) => HERO_MAP.has(hid));
      if (validHeroIds.length === 0) continue;

      const hit =
        rule.probability >= 100 || crypto.randomInt(0, 100) < rule.probability;
      if (!hit) continue;

      claimedPlayerIds.add(matched.player.id);
      triggers.push({
        playerId: matched.player.id,
        team: matched.team,
        heroIds: validHeroIds,
      });
    }

    return triggers;
  }

  private fillTeamLanes(
    teamPlayers: Player[],
    existingPicks: Record<string, LaneId>,
    triggers: Array<{ playerId: string; heroIds: number[] }>,
    respectExisting: boolean,
    allowMultiLane: boolean
  ): Record<string, LaneId> {
    const result: Record<string, LaneId> = {};
    const usedLanes = new Set<LaneId>();

    // 1. 若开启自选分路，优先绝对锁定已选分路（绝不违背玩家自选）
    if (respectExisting) {
      for (const p of teamPlayers) {
        const picked = existingPicks[p.id];
        if (picked && VALID_LANE_SET.has(picked) && !usedLanes.has(picked)) {
          result[p.id] = picked;
          usedLanes.add(picked);
        }
      }
    }

    // 2. 对于尚未确定分路的玩家，若命中超级房主英雄内幕，尽量为其分配一个符合当前主/多路规则的分路
    const teamIds = new Set(teamPlayers.map((p) => p.id));
    for (const rig of triggers) {
      if (!teamIds.has(rig.playerId) || result[rig.playerId]) continue;
      const candidateLanes = new Set<LaneId>();
      for (const hid of rig.heroIds) {
        const hero = HERO_MAP.get(hid);
        if (!hero) continue;
        const allowedLanes = allowMultiLane ? hero.lanes : [hero.lanes[0]];
        for (const l of allowedLanes) {
          if (!usedLanes.has(l)) candidateLanes.add(l);
        }
      }
      const laneOptions = [...candidateLanes];
      if (laneOptions.length > 0) {
        const chosenLane = laneOptions[crypto.randomInt(0, laneOptions.length)];
        result[rig.playerId] = chosenLane;
        usedLanes.add(chosenLane);
      }
    }

    // 3. 剩余未分配分路的玩家，随机分配本队剩余空缺分路
    const remainingLanes = this.fisherYatesShuffle(
      ALL_LANES.filter((l) => !usedLanes.has(l))
    );
    const unassignedPlayers = this.fisherYatesShuffle(
      teamPlayers.filter((p) => !result[p.id])
    );
    for (let i = 0; i < unassignedPlayers.length; i++) {
      result[unassignedPlayers[i].id] = remainingLanes[i];
    }

    return result;
  }

  private buildHeroAssignments(drawResult: DrawResult): {
    lanePicks: Record<string, LaneId>;
    assignments: Record<string, HeroAssignment>;
  } {
    const { blueTeam, redTeam } = drawResult;
    const { uniqueLanePerTeam, selfPickLaneEnabled, allowMultiLaneHero } = this.room.options;
    const needUniqueLane = uniqueLanePerTeam || selfPickLaneEnabled;
    const triggers = this.resolveHeroRigTriggers(blueTeam, redTeam);

    const usedHeroIds = new Set<number>();
    const assignments: Record<string, HeroAssignment> = {};

    if (needUniqueLane) {
      const blueLanes = this.fillTeamLanes(
        blueTeam,
        drawResult.lanePicks,
        triggers.filter((t) => t.team === 'blue'),
        selfPickLaneEnabled,
        allowMultiLaneHero
      );
      const redLanes = this.fillTeamLanes(
        redTeam,
        drawResult.lanePicks,
        triggers.filter((t) => t.team === 'red'),
        selfPickLaneEnabled,
        allowMultiLaneHero
      );
      const finalLanes: Record<string, LaneId> = { ...blueLanes, ...redLanes };

      // 先按优先级处理超级房主英雄内幕：严格服从该玩家的分路及当前主/多路开关（若不符则本局不生效）
      for (const rig of triggers) {
        const lane = finalLanes[rig.playerId];
        if (!lane) continue;
        const matchingHeroes = rig.heroIds
          .map((hid) => HERO_MAP.get(hid))
          .filter(
            (h): h is NonNullable<typeof h> =>
              h !== undefined &&
              !usedHeroIds.has(h.id) &&
              isHeroValidForLane(h, lane, allowMultiLaneHero)
          );
        if (matchingHeroes.length > 0) {
          const chosen = matchingHeroes[crypto.randomInt(0, matchingHeroes.length)];
          usedHeroIds.add(chosen.id);
          assignments[rig.playerId] = {
            heroId: chosen.id,
            heroName: chosen.name,
            lane,
          };
        }
      }

      // 其余玩家按各自确定分路与主/多路开关从 132 英雄池随机分配（全场 10 人绝不重复）
      const remainingPlayers = this.fisherYatesShuffle(
        [...blueTeam, ...redTeam].filter((p) => !assignments[p.id])
      );
      for (const p of remainingPlayers) {
        const lane = finalLanes[p.id];
        const pool = getHeroesByLane(lane, allowMultiLaneHero).filter(
          (h) => !usedHeroIds.has(h.id)
        );
        const fallbackPool =
          pool.length > 0 ? pool : HERO_POOL.filter((h) => !usedHeroIds.has(h.id));
        const chosen = fallbackPool[crypto.randomInt(0, fallbackPool.length)];
        usedHeroIds.add(chosen.id);
        assignments[p.id] = {
          heroId: chosen.id,
          heroName: chosen.name,
          lane,
        };
      }

      return { lanePicks: finalLanes, assignments };
    }

    // 自由随机英雄模式（不限分路，全场 10 人互不重复）
    for (const rig of triggers) {
      const candidates = rig.heroIds
        .map((hid) => HERO_MAP.get(hid))
        .filter((h): h is NonNullable<typeof h> => h !== undefined && !usedHeroIds.has(h.id));
      if (candidates.length > 0) {
        const chosen = candidates[crypto.randomInt(0, candidates.length)];
        usedHeroIds.add(chosen.id);
        assignments[rig.playerId] = {
          heroId: chosen.id,
          heroName: chosen.name,
          lane: chosen.lanes[0],
        };
      }
    }

    const remainingPlayers = this.fisherYatesShuffle(
      [...blueTeam, ...redTeam].filter((p) => !assignments[p.id])
    );
    for (const p of remainingPlayers) {
      const pool = HERO_POOL.filter((h) => !usedHeroIds.has(h.id));
      const chosen = pool[crypto.randomInt(0, pool.length)];
      usedHeroIds.add(chosen.id);
      assignments[p.id] = {
        heroId: chosen.id,
        heroName: chosen.name,
        lane: chosen.lanes[0],
      };
    }

    return { lanePicks: {}, assignments };
  }

  private executeHeroDraw(): void {
    const room = this.room;
    const drawResult = room.drawResult;
    if (!drawResult) return;

    if (room.drawTimer) {
      clearTimeout(room.drawTimer);
      room.drawTimer = null;
    }

    const { lanePicks, assignments } = this.buildHeroAssignments(drawResult);

    const revealOrder: RevealItem[] = [];
    for (let i = 0; i < 5; i++) {
      revealOrder.push({ playerId: drawResult.blueTeam[i].id, team: 'blue', slotIndex: i });
      revealOrder.push({ playerId: drawResult.redTeam[i].id, team: 'red', slotIndex: i });
    }

    const now = Date.now();
    drawResult.lanePicks = lanePicks;
    drawResult.heroDraw = {
      drawId: crypto.randomUUID(),
      startedAt: now,
      durationMs: HERO_DRAW_DURATION_MS,
      assignments,
      revealOrder,
    };
    room.status = 'drawing_heroes';
    room.updatedAt = now;
    this.broadcastRoom();
    this.persist();

    room.drawTimer = setTimeout(() => {
      room.drawTimer = null;
      if (room.status === 'drawing_heroes') {
        room.status = 'result';
        room.updatedAt = Date.now();
        this.broadcastRoom();
        this.persist();
      }
    }, HERO_DRAW_DURATION_MS);
  }

  public joinRoom(rawClientId: string, ws: WebSocket, ip = 'unknown'): void {
    const clientId = typeof rawClientId === 'string' ? rawClientId.trim() : '';
    if (!clientId || clientId.length > 128) {
      this.sendError(ws, '客户端标识无效');
      return;
    }

    const publicId = this.derivePublicId(clientId);
    const existing = this.room.sockets.get(ws);
    this.room.sockets.set(ws, {
      clientId,
      publicId,
      ip,
      micOn: existing?.micOn ?? false,
      speakerOn: existing?.speakerOn ?? false,
    });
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
        message: '验证通过',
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
      this.sendError(ws, '权限不足');
      return;
    }
    this.room.superHostClientId = '';
    this.room.updatedAt = Date.now();
    this.send(ws, {
      type: 'AUTH_RESULT',
      role: 'none',
      message: '已退出权限',
    });
    this.broadcastRoom();
    this.persist();
  }

  public revokeHost(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.isSuperHostSession(session)) {
      this.sendError(ws, '权限不足');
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
      pairingControl: clonePairingControl(this.room.pairingControl),
    });
    this.broadcastRoom();
    this.persist();
  }

  public updateHeroControl(ws: WebSocket, config: HeroControlConfig): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.isSuperHostSession(session)) {
      this.sendError(ws, '权限不足');
      return;
    }
    this.room.heroControl = this.sanitizeHeroControl(config);
    this.room.updatedAt = Date.now();
    this.send(ws, {
      type: 'HERO_CONTROL_SAVED',
      message: '隐藏英雄内幕配置已保存',
      heroControl: cloneHeroControl(this.room.heroControl),
    });
    this.broadcastRoom();
    this.persist();
  }

  public updateGameOptions(ws: WebSocket, rawOptions: GameOptions): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以调整本局玩法开关');
      return;
    }
    if (this.isAnimating()) {
      this.sendError(ws, '抽签动画进行中，请稍后再调整开关');
      return;
    }

    const nextOptions = this.sanitizeGameOptions(rawOptions);
    this.room.options = nextOptions;

    if (this.room.status === 'team_ready' && this.room.drawResult) {
      if (!nextOptions.selfPickLaneEnabled) {
        this.room.drawResult.lanePicks = {};
      }
      if (!nextOptions.randomHeroEnabled && !nextOptions.selfPickLaneEnabled) {
        this.room.status = 'result';
      }
    }

    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public pickLane(ws: WebSocket, lane: LaneId | null, targetPlayerId?: string): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (this.room.status !== 'team_ready' || !this.room.drawResult) {
      this.sendError(ws, '当前不在分路选择阶段');
      return;
    }
    if (!this.room.options.selfPickLaneEnabled) {
      this.sendError(ws, '房主未开启自选分路');
      return;
    }

    const canManageOthers = this.hasHostPermission(session);
    const resolvedTargetId =
      canManageOthers && typeof targetPlayerId === 'string' && targetPlayerId.trim()
        ? targetPlayerId.trim()
        : session.publicId;

    const { blueTeam, redTeam, lanePicks } = this.room.drawResult;
    const isBlue = blueTeam.some((p) => p.id === resolvedTargetId);
    const isRed = !isBlue && redTeam.some((p) => p.id === resolvedTargetId);
    if (!isBlue && !isRed) {
      this.sendError(ws, '仅对阵中的成员可以选择分路');
      return;
    }

    if (lane === null) {
      delete lanePicks[resolvedTargetId];
      this.room.updatedAt = Date.now();
      this.broadcastRoom();
      this.persist();
      return;
    }

    if (typeof lane !== 'string' || !VALID_LANE_SET.has(lane)) {
      this.sendError(ws, '无效的分路选项');
      return;
    }

    const teamPlayers = isBlue ? blueTeam : redTeam;
    const occupiedBy = teamPlayers.find(
      (p) => p.id !== resolvedTargetId && lanePicks[p.id] === lane
    );
    if (occupiedBy) {
      const label = LANE_META[lane].label;
      this.sendError(ws, `本队「${label}」已被【${occupiedBy.name}】抢先选择`);
      return;
    }

    lanePicks[resolvedTargetId] = lane;
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public finishLanePick(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以锁定分路');
      return;
    }
    if (this.room.status !== 'team_ready' || !this.room.drawResult) {
      this.sendError(ws, '当前不在分路选择阶段');
      return;
    }

    const dr = this.room.drawResult;
    const blueLanes = this.fillTeamLanes(
      dr.blueTeam,
      dr.lanePicks,
      [],
      true,
      this.room.options.allowMultiLaneHero
    );
    const redLanes = this.fillTeamLanes(
      dr.redTeam,
      dr.lanePicks,
      [],
      true,
      this.room.options.allowMultiLaneHero
    );
    dr.lanePicks = { ...blueLanes, ...redLanes };
    this.room.status = 'result';
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }

  public startHeroDraw(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以开始抽英雄');
      return;
    }
    if (this.room.status !== 'team_ready' || !this.room.drawResult) {
      this.sendError(ws, '请先完成第一轮分队后再抽英雄');
      return;
    }
    if (!this.room.options.randomHeroEnabled) {
      this.sendError(ws, '请先开启「随机指定英雄」开关');
      return;
    }

    this.executeHeroDraw();
  }

  public updateVoiceState(ws: WebSocket, micOn: boolean, speakerOn: boolean): void {
    const session = this.requireSession(ws);
    if (!session) return;

    session.micOn = Boolean(micOn);
    session.speakerOn = Boolean(speakerOn);
    this.broadcastRoom();
  }

  public relayVoiceAudio(ws: WebSocket, raw: Buffer): void {
    const session = this.room.sockets.get(ws);
    if (!session || !session.micOn) return;

    // 校验魔数 "V1" (0x56, 0x31) 与长度边界（防止异常大包）
    if (raw.length < 12 || raw.length > 8192) return;
    if (raw[0] !== 0x56 || raw[1] !== 0x31) return;

    const idBuf = Buffer.from(session.publicId, 'utf8');
    if (idBuf.length === 0 || idBuf.length > 64) return;

    // 拼装下行语音帧："V2" + idLen(1B) + fromPeerId + sampleRate(2B) + mulawPayload
    const payload = raw.subarray(2);
    const outFrame = Buffer.allocUnsafe(3 + idBuf.length + payload.length);
    outFrame[0] = 0x56;
    outFrame[1] = 0x32;
    outFrame[2] = idBuf.length;
    idBuf.copy(outFrame, 3);
    payload.copy(outFrame, 3 + idBuf.length);

    for (const [peerWs, peerSession] of this.room.sockets.entries()) {
      if (
        peerWs !== ws &&
        peerSession.speakerOn &&
        peerWs.readyState === peerWs.OPEN &&
        peerWs.bufferedAmount < 65536
      ) {
        peerWs.send(outFrame, { binary: true });
      }
    }
  }

  public relayVoiceSignal(
    ws: WebSocket,
    targetPeerId: string,
    signal: VoiceSignalPayload
  ): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (typeof targetPeerId !== 'string' || !targetPeerId || targetPeerId === session.publicId) {
      return;
    }
    if (!signal || typeof signal !== 'object') return;

    let sanitized: VoiceSignalPayload | null = null;
    if (signal.kind === 'offer' || signal.kind === 'answer') {
      if (typeof signal.sdp === 'string' && signal.sdp.length > 0 && signal.sdp.length <= 32768) {
        sanitized = { kind: signal.kind, sdp: signal.sdp };
      }
    } else if (signal.kind === 'ice') {
      if (
        typeof signal.candidate === 'string' &&
        signal.candidate.length <= 2048
      ) {
        sanitized = {
          kind: 'ice',
          candidate: signal.candidate,
          sdpMid: typeof signal.sdpMid === 'string' || signal.sdpMid === null ? signal.sdpMid : undefined,
          sdpMLineIndex:
            typeof signal.sdpMLineIndex === 'number' || signal.sdpMLineIndex === null
              ? signal.sdpMLineIndex
              : undefined,
        };
      }
    }
    if (!sanitized) return;

    const outbound: ServerMessage = {
      type: 'VOICE_SIGNAL',
      fromPeerId: session.publicId,
      signal: sanitized,
    };

    for (const [peerWs, peerSession] of this.room.sockets.entries()) {
      if (peerSession.publicId === targetPeerId && peerWs.readyState === peerWs.OPEN) {
        this.send(peerWs, outbound);
      }
    }
  }

  public rerollHeroDraw(ws: WebSocket): void {
    const session = this.requireSession(ws);
    if (!session) return;

    if (!this.hasHostPermission(session)) {
      this.sendError(ws, '仅房主可以重抽英雄');
      return;
    }
    if (this.room.status !== 'result' || !this.room.drawResult) {
      this.sendError(ws, '请等待当前抽签结束后再重抽英雄');
      return;
    }
    if (!this.room.options.randomHeroEnabled) {
      this.sendError(ws, '请先开启「随机指定英雄」开关');
      return;
    }

    this.executeHeroDraw();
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
    if (this.isAnimating()) {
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
    if (this.isAnimating()) {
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
    if (this.room.status !== 'result' && this.room.status !== 'team_ready') {
      this.sendError(ws, '请等待本轮抽签动画结束后再重新组队');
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
    if (this.room.status !== 'result' && this.room.status !== 'team_ready') {
      this.sendError(ws, '抽签动画尚未结束');
      return;
    }

    this.room.status = 'lobby';
    this.room.drawResult = null;
    this.room.updatedAt = Date.now();
    this.broadcastRoom();
    this.persist();
  }
}
