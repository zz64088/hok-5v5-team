import type {
  DrawResult,
  GameOptions,
  HeroControlConfig,
  PairingControlConfig,
  Player,
  RoomStatus,
} from './types.js';

const REQUEST_TIMEOUT_MS = 5000;
const DEFAULT_KEY = 'hok5v5:room:MAIN';

export interface PersistedRoomSnapshot {
  version: 1;
  roomId: string;
  hostClientId: string;
  superHostClientId: string;
  status: RoomStatus;
  players: Player[];
  roundCount: number;
  options?: GameOptions;
  drawResult: DrawResult | null;
  pairingControl?: PairingControlConfig;
  heroControl?: HeroControlConfig;
  updatedAt: number;
}

/**
 * 基于 Upstash Redis REST API 的轻量持久化存储（零第三方依赖）
 */
export class RoomStore {
  private readonly url: string;
  private readonly token: string;
  private readonly key: string;
  private readonly enabled: boolean;

  private pendingSnapshot: PersistedRoomSnapshot | null = null;
  private flushing = false;
  private flushWaiters: Array<() => void> = [];

  constructor() {
    this.url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
    this.token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
    this.key = (process.env.UPSTASH_REDIS_KEY || DEFAULT_KEY).trim() || DEFAULT_KEY;
    this.enabled = Boolean(this.url && this.token);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private async executeCommand(command: unknown[]): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(this.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`HTTP ${response.status} ${text.slice(0, 160)}`);
      }

      const data = (await response.json()) as { result?: unknown; error?: string };
      if (data.error) {
        throw new Error(data.error);
      }
      return data.result;
    } finally {
      clearTimeout(timer);
    }
  }

  private isValidSnapshot(value: unknown): value is PersistedRoomSnapshot {
    if (!value || typeof value !== 'object') return false;
    const snap = value as Partial<PersistedRoomSnapshot>;
    if (snap.roomId !== 'MAIN') return false;
    if (!Array.isArray(snap.players)) return false;
    if (
      snap.status !== 'lobby' &&
      snap.status !== 'drawing' &&
      snap.status !== 'team_ready' &&
      snap.status !== 'drawing_heroes' &&
      snap.status !== 'result'
    ) {
      return false;
    }
    if (typeof snap.roundCount !== 'number' || !Number.isFinite(snap.roundCount)) {
      return false;
    }
    return true;
  }

  public async load(): Promise<PersistedRoomSnapshot | null> {
    if (!this.enabled) return null;

    try {
      const rawResult = await this.executeCommand(['GET', this.key]);
      if (typeof rawResult !== 'string' || !rawResult.trim()) {
        return null;
      }

      const parsed: unknown = JSON.parse(rawResult);
      if (!this.isValidSnapshot(parsed)) {
        console.warn('[RoomStore] Upstash 快照格式校验失败，已忽略并从空房间启动');
        return null;
      }
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[RoomStore] 读取 Upstash 快照失败，已降级为空房间启动: ${msg}`);
      return null;
    }
  }

  public scheduleSave(snapshot: PersistedRoomSnapshot): void {
    if (!this.enabled) return;
    this.pendingSnapshot = snapshot;
    if (!this.flushing) {
      void this.drainQueue();
    }
  }

  private async drainQueue(): Promise<void> {
    this.flushing = true;
    try {
      while (this.pendingSnapshot !== null) {
        const next = this.pendingSnapshot;
        this.pendingSnapshot = null;
        try {
          await this.executeCommand(['SET', this.key, JSON.stringify(next)]);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(`[RoomStore] 写入 Upstash 快照失败: ${msg}`);
        }
      }
    } finally {
      this.flushing = false;
      const waiters = this.flushWaiters.splice(0, this.flushWaiters.length);
      for (const resolve of waiters) {
        resolve();
      }
    }
  }

  public flush(): Promise<void> {
    if (!this.enabled || (!this.flushing && this.pendingSnapshot === null)) {
      return Promise.resolve();
    }
    if (!this.flushing && this.pendingSnapshot !== null) {
      void this.drainQueue();
    }
    return new Promise((resolve) => {
      this.flushWaiters.push(resolve);
    });
  }
}
