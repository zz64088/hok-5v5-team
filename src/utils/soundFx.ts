const MUTE_KEY = 'hok_5v5_muted';

type SfxKey =
  | 'ui_click'
  | 'seat_join'
  | 'lane_lock'
  | 'start_riser'
  | 'tension_bg'
  | 'heartbeat'
  | 'tick_mech'
  | 'wheel_spin'
  | 'card_whoosh'
  | 'card_heavy'
  | 'hero_sword_a'
  | 'hero_sword_b'
  | 'drum_boom'
  | 'finale_epic';

const SFX_URLS: Record<SfxKey, string> = {
  ui_click: '/sfx/ui_click.mp3',
  seat_join: '/sfx/seat_join.mp3',
  lane_lock: '/sfx/lane_lock.mp3',
  start_riser: '/sfx/start_riser.mp3',
  tension_bg: '/sfx/tension_bg.mp3',
  heartbeat: '/sfx/heartbeat.mp3',
  tick_mech: '/sfx/tick_mech.mp3',
  wheel_spin: '/sfx/wheel_spin.mp3',
  card_whoosh: '/sfx/card_whoosh.mp3',
  card_heavy: '/sfx/card_heavy.mp3',
  hero_sword_a: '/sfx/hero_sword_a.mp3',
  hero_sword_b: '/sfx/hero_sword_b.mp3',
  drum_boom: '/sfx/drum_boom.mp3',
  finale_epic: '/sfx/finale_epic.mp3',
};

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let globalUnlockInstalled = false;
let preloadStarted = false;

// 原始二进制与解码后的 AudioBuffer 缓存
const rawCache = new Map<SfxKey, ArrayBuffer>();
const rawPromises = new Map<SfxKey, Promise<ArrayBuffer | null>>();
const bufferCache = new Map<SfxKey, AudioBuffer>();
const decodePromises = new Map<SfxKey, Promise<AudioBuffer | null>>();

// 当前播放中的紧张氛围背景轨（用于平滑淡出与静音立刻切断）
let activeTensionSource: AudioBufferSourceNode | null = null;
let activeTensionGain: GainNode | null = null;
let tensionDelayTimer: number | null = null;

function getAudioContext(): { ctx: AudioContext; out: GainNode } | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-10, audioCtx.currentTime);
      compressor.knee.setValueAtTime(14, audioCtx.currentTime);
      compressor.ratio.setValueAtTime(3.5, audioCtx.currentTime);
      compressor.attack.setValueAtTime(0.004, audioCtx.currentTime);
      compressor.release.setValueAtTime(0.16, audioCtx.currentTime);

      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(0.95, audioCtx.currentTime);
      masterGain.connect(compressor);
      compressor.connect(audioCtx.destination);
    } catch {
      return null;
    }
  }
  if (!masterGain) return null;
  return { ctx: audioCtx, out: masterGain };
}

function fetchRawAudio(key: SfxKey): Promise<ArrayBuffer | null> {
  const cached = rawCache.get(key);
  if (cached) return Promise.resolve(cached);
  const existing = rawPromises.get(key);
  if (existing) return existing;

  const p = fetch(SFX_URLS[key])
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => {
      if (buf) rawCache.set(key, buf);
      return buf;
    })
    .catch(() => null);

  rawPromises.set(key, p);
  return p;
}

async function getDecodedBuffer(key: SfxKey, ctx: AudioContext): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(key);
  if (cached) return cached;
  const existing = decodePromises.get(key);
  if (existing) return existing;

  const p = (async () => {
    const raw = await fetchRawAudio(key);
    if (!raw) return null;
    try {
      // slice(0) 防止 decodeAudioData detach 原始缓存
      const decoded = await ctx.decodeAudioData(raw.slice(0));
      bufferCache.set(key, decoded);
      return decoded;
    } catch {
      return null;
    }
  })();

  decodePromises.set(key, p);
  return p;
}

/** 静默预加载全部真实音效文件，首次抽签零延迟 */
export function preloadAllSfx(): void {
  if (typeof window === 'undefined' || preloadStarted) return;
  preloadStarted = true;

  const keys = Object.keys(SFX_URLS) as SfxKey[];
  for (const key of keys) {
    void fetchRawAudio(key);
  }
}

function primeSilentFrame(ctx: AudioContext): void {
  try {
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // ignore
  }
}

export function unlockAudio(): void {
  preloadAllSfx();
  const engine = getAudioContext();
  if (!engine) return;
  if (engine.ctx.state !== 'running') {
    engine.ctx
      .resume()
      .then(() => {
        primeSilentFrame(engine.ctx);
        // 解锁后把已缓存的二进制提前解码成 AudioBuffer
        for (const key of rawCache.keys()) {
          void getDecodedBuffer(key, engine.ctx);
        }
      })
      .catch(() => {});
  } else {
    for (const key of rawCache.keys()) {
      if (!bufferCache.has(key)) {
        void getDecodedBuffer(key, engine.ctx);
      }
    }
  }
}

export function installGlobalAudioUnlock(): void {
  if (typeof window === 'undefined' || globalUnlockInstalled) return;
  globalUnlockInstalled = true;
  preloadAllSfx();

  const handler = () => {
    unlockAudio();
  };
  window.addEventListener('pointerdown', handler, { passive: true, capture: true });
  window.addEventListener('touchstart', handler, { passive: true, capture: true });
  window.addEventListener('click', handler, { passive: true, capture: true });
  window.addEventListener('keydown', handler, { passive: true, capture: true });
}

installGlobalAudioUnlock();

export function getSavedMuteState(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMuteState(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // ignore
  }
  if (muted) {
    stopTensionAmbience();
  }
}

interface PlaySampleOptions {
  volume?: number;
  rate?: number;
  offset?: number;
  duration?: number;
  loop?: boolean;
}

function playSample(key: SfxKey, muted: boolean, opts: PlaySampleOptions = {}): void {
  if (muted) return;
  const engine = getAudioContext();
  if (!engine) return;

  const trigger = async () => {
    if (engine.ctx.state !== 'running') {
      try {
        await engine.ctx.resume();
      } catch {
        return;
      }
    }
    if (engine.ctx.state !== 'running') return;

    const buffer = await getDecodedBuffer(key, engine.ctx);
    if (!buffer) return;

    try {
      const src = engine.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.setValueAtTime(opts.rate ?? 1, engine.ctx.currentTime);
      src.loop = Boolean(opts.loop);

      const gain = engine.ctx.createGain();
      gain.gain.setValueAtTime(opts.volume ?? 0.85, engine.ctx.currentTime);

      src.connect(gain);
      gain.connect(engine.out);

      const offset = opts.offset ?? 0;
      if (opts.duration !== undefined) {
        src.start(0, offset, opts.duration);
      } else {
        src.start(0, offset);
      }
    } catch {
      // ignore
    }
  };

  void trigger();
}

/** 停止并平滑淡出抽签中的电影级紧张心跳氛围音轨 */
export function stopTensionAmbience(): void {
  if (tensionDelayTimer !== null) {
    window.clearTimeout(tensionDelayTimer);
    tensionDelayTimer = null;
  }
  const src = activeTensionSource;
  const gain = activeTensionGain;
  activeTensionSource = null;
  activeTensionGain = null;

  if (!src || !gain || !audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(Math.max(0.001, gain.gain.value), now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.22);
    src.stop(now + 0.25);
  } catch {
    try {
      src.stop();
    } catch {
      // ignore
    }
  }
}

/** 启动抽签期间的电影级紧张心跳氛围铺底音轨 */
function startTensionAmbience(muted: boolean, volume = 0.58): void {
  stopTensionAmbience();
  if (muted) return;
  const engine = getAudioContext();
  if (!engine) return;

  const run = async () => {
    if (engine.ctx.state !== 'running') {
      try {
        await engine.ctx.resume();
      } catch {
        return;
      }
    }
    if (engine.ctx.state !== 'running') return;

    const buffer = await getDecodedBuffer('tension_bg', engine.ctx);
    if (!buffer) return;

    stopTensionAmbience();
    try {
      const src = engine.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;

      const gain = engine.ctx.createGain();
      const now = engine.ctx.currentTime;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.45);

      src.connect(gain);
      gain.connect(engine.out);
      src.start(now);

      activeTensionSource = src;
      activeTensionGain = gain;
    } catch {
      // ignore
    }
  };

  void run();
}

/** 1. 公开开关 / 麦听筒开关 / 音效试音：清脆真实电竞点击音 */
export function playUiToggle(enabled: boolean, muted: boolean): void {
  playSample('ui_click', muted, {
    volume: 0.72,
    rate: enabled ? 1.06 : 0.9,
  });
}

/** 2. 召唤师入座 / 代加：高光解锁清透和弦 */
export function playSeatJoin(muted: boolean): void {
  playSample('seat_join', muted, { volume: 0.68, rate: 1.02 });
}

/** 3. 自选分路：真实金属装甲齿轮卡扣上锁 */
export function playLaneLock(muted: boolean): void {
  playSample('lane_lock', muted, { volume: 0.78, rate: 1.05 });
}

/** 4. 第一轮 / 第二轮开抽瞬间：电影预告片拉升蓄力 + 紧张心跳铺底（第二轮加机械轮盘飞转） */
export function playDrawStartHorn(round: 1 | 2, muted: boolean): void {
  playSample('start_riser', muted, { volume: 0.86, rate: round === 2 ? 1.08 : 1.0 });
  if (round === 2) {
    playSample('wheel_spin', muted, { volume: 0.72, rate: 1.05 });
  }
  // 蓄力后半程无缝切入电影级紧张心跳氛围轨，拉满全程心跳压迫感
  if (tensionDelayTimer !== null) {
    window.clearTimeout(tensionDelayTimer);
  }
  tensionDelayTimer = window.setTimeout(() => {
    tensionDelayTimer = null;
    startTensionAmbience(muted, round === 2 ? 0.52 : 0.56);
  }, 650);
}

/** 5. 第一轮洗牌期：冷峻机械钟表滴答 */
export function playShuffleTick(muted: boolean, step = 0): void {
  playSample('tick_mech', muted, {
    volume: 0.48,
    rate: 0.95 + Math.min(12, step) * 0.02,
    duration: 0.22,
  });
}

/** 6. 最后 4 人压轴时刻：真实低沉心跳叠加 */
export function playSuspenseHeartbeat(intensity: number, muted: boolean): void {
  if (intensity < 6) return;
  playSample('heartbeat', muted, {
    volume: Math.min(0.85, 0.52 + (intensity - 6) * 0.08),
    rate: 1.0 + (intensity - 6) * 0.035,
  });
}

/** 7. 进入压轴最后 4 席时：史诗战鼓震天提示 */
export function playFinalStageAlert(muted: boolean): void {
  playSample('drum_boom', muted, { volume: 0.75, rate: 1.06 });
}

/** 8. 第一轮选手飞入落位：前 6 席金属疾风划屏，后 4 席电影气浪深沉砸地 */
export function playCardReveal(index: number, team: 'blue' | 'red', muted: boolean): void {
  const isFinalFour = index >= 6;
  if (isFinalFour) {
    playSample('card_heavy', muted, {
      volume: 0.85,
      rate: team === 'blue' ? 1.04 : 0.96,
      duration: 0.95,
    });
  } else {
    playSample('card_whoosh', muted, {
      volume: 0.75,
      rate: (team === 'blue' ? 1.0 : 0.94) + index * 0.025,
    });
  }
}

/** 9. 第二轮英雄轮盘滚动：精准机械钟表跳动（高频不吵耳，紧张有节奏） */
export function playHeroReelTick(step: number, muted: boolean, focused = false): void {
  // 降低触发密度，避免 95ms 连发成杂音，保持清脆节奏感
  if (step % 2 !== 0) return;
  playSample('tick_mech', muted, {
    volume: focused ? 0.5 : 0.34,
    rate: focused ? 1.12 : 1.0,
    duration: 0.16,
  });
}

/** 10. 第二轮英雄定格锁定：真实刀锋铿锵斩击锁定（抽中本人叠加高光解锁和弦） */
export function playHeroLockReveal(
  index: number,
  team: 'blue' | 'red',
  isSelf: boolean,
  muted: boolean
): void {
  const key: SfxKey = team === 'blue' ? 'hero_sword_a' : 'hero_sword_b';
  playSample(key, muted, {
    volume: isSelf ? 0.95 : 0.78,
    rate: 0.96 + index * 0.015,
  });
  if (isSelf) {
    window.setTimeout(() => {
      playSample('seat_join', muted, { volume: 0.88, rate: 1.06 });
    }, 90);
  }
}

/** 11. 终局全员锁定爆发：平滑淡出紧张底轨，引爆战鼓/好莱坞史诗三连重击！ */
export function playClashImpact(muted: boolean, isGrandFinale = false): void {
  stopTensionAmbience();
  if (isGrandFinale) {
    playSample('finale_epic', muted, { volume: 0.95, rate: 1.0 });
  } else {
    playSample('drum_boom', muted, { volume: 0.9, rate: 0.98 });
  }
}
