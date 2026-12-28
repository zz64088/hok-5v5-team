import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Crown,
  Sparkles,
  Swords,
  Trophy,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import type { DrawResult, HeroAssignment, LaneId, Player, RoomState } from '../types';
import {
  ALL_LANES,
  HERO_POOL,
  HERO_POOL_EXCLUSION_NOTE,
  LANE_META,
  type HeroInfo,
} from '../utils/heroes';
import {
  playCardReveal,
  playClashImpact,
  playDrawStartHorn,
  playFinalStageAlert,
  playHeroLockReveal,
  playHeroReelTick,
  playShuffleTick,
  playSuspenseHeartbeat,
  stopTensionAmbience,
} from '../utils/soundFx';
import { HeroAvatar, LanePill } from './HeroBadge';
import { BlueCrystalIcon, KplHonorCrest, RedCrystalIcon } from './KplCrest';
import { PlayerAvatar } from './PlayerAvatar';

interface ArenaStageProps {
  room: RoomState;
  clientId: string;
  canControl: boolean;
  serverTimeOffset: number;
  muted: boolean;
  onPickLane: (lane: LaneId | null, targetPlayerId?: string) => void;
  onCopyReport: (success: boolean) => void;
}

// 第一轮：9600ms 慢节奏非线性时间轴（前 6 人 650ms，后 4 人压轴放慢到 850ms）
const TEAM_REVEAL_OFFSETS_MS = [
  1600, 2250, 2900, 3550, 4200, 4850, 5700, 6550, 7400, 8250,
];

// 第二轮：11000ms 老虎机慢节奏悬念时间轴（前 6 人 750ms，后 4 人压轴放慢到 1000ms）
const HERO_REVEAL_OFFSETS_MS = [
  1600, 2350, 3100, 3850, 4600, 5350, 6350, 7350, 8350, 9350,
];

const SPARK_POSITIONS = [
  { left: '10%', delay: '0s' },
  { left: '24%', delay: '0.32s' },
  { left: '42%', delay: '0.68s' },
  { left: '60%', delay: '0.18s' },
  { left: '78%', delay: '0.52s' },
  { left: '90%', delay: '0.88s' },
];

function countRevealed(elapsedMs: number, offsets: readonly number[]): number {
  let count = 0;
  for (let i = 0; i < offsets.length; i++) {
    if (elapsedMs >= offsets[i]) {
      count = i + 1;
    } else {
      break;
    }
  }
  return count;
}

export function ArenaStage({
  room,
  clientId,
  canControl,
  serverTimeOffset,
  muted,
  onPickLane,
  onCopyReport,
}: ArenaStageProps) {
  const drawResult = room.drawResult as DrawResult | null;
  const heroDraw = drawResult?.heroDraw ?? null;
  const isFull = room.players.length >= room.maxPlayers;
  const remaining = room.maxPlayers - room.players.length;
  const isLobby = room.status === 'lobby' || !drawResult;
  const isDrawingTeam = !isLobby && room.status === 'drawing';
  const isTeamReady = !isLobby && room.status === 'team_ready';
  const isDrawingHeroes = !isLobby && room.status === 'drawing_heroes' && Boolean(heroDraw);
  const isFinished = !isLobby && room.status === 'result';

  const [revealedTeamCount, setRevealedTeamCount] = useState<number>(() =>
    room.status === 'team_ready' || room.status === 'drawing_heroes' || room.status === 'result'
      ? 10
      : 0
  );
  const [revealedHeroCount, setRevealedHeroCount] = useState<number>(() =>
    room.status === 'result' && heroDraw ? 10 : 0
  );
  const [tickerIndex, setTickerIndex] = useState<number>(0);
  const [heroReelTick, setHeroReelTick] = useState<number>(0);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);
  const [manageLanePlayerId, setManageLanePlayerId] = useState<string | null>(null);

  const lastTeamSoundCountRef = useRef<number>(0);
  const lastTeamDrawIdRef = useRef<string>('');
  const teamHornDrawIdRef = useRef<string>('');
  const teamAlertDrawIdRef = useRef<string>('');

  const lastHeroSoundCountRef = useRef<number>(0);
  const lastHeroDrawIdRef = useRef<string>('');
  const heroHornDrawIdRef = useRef<string>('');
  const heroAlertDrawIdRef = useRef<string>('');

  const impactKeyRef = useRef<string>('');

  // 离开分路选择阶段时清理代选目标
  useEffect(() => {
    if (!isTeamReady || !room.options.selfPickLaneEnabled) {
      setManageLanePlayerId(null);
    }
  }, [isTeamReady, room.options.selfPickLaneEnabled]);

  // 非抽签阶段或卸载时确保紧张氛围音轨干净淡出
  useEffect(() => {
    if (!isDrawingTeam && !isDrawingHeroes) {
      stopTensionAmbience();
    }
    return () => {
      stopTensionAmbience();
    };
  }, [isDrawingTeam, isDrawingHeroes]);

  // 第一轮：分队慢节奏动画与赛事音效
  useEffect(() => {
    if (!drawResult || room.status === 'lobby') {
      setRevealedTeamCount(0);
      return;
    }

    if (lastTeamDrawIdRef.current !== drawResult.drawId) {
      lastTeamDrawIdRef.current = drawResult.drawId;
      lastTeamSoundCountRef.current = room.status === 'drawing' ? 0 : 10;
    }

    if (room.status !== 'drawing') {
      setRevealedTeamCount(drawResult.revealOrder.length);
      if (
        (room.status === 'team_ready' || (room.status === 'result' && !heroDraw)) &&
        impactKeyRef.current !== `team-${drawResult.drawId}`
      ) {
        impactKeyRef.current = `team-${drawResult.drawId}`;
        playClashImpact(muted, !room.options.randomHeroEnabled && !room.options.selfPickLaneEnabled);
      }
      return;
    }

    // 第一轮开场号角 Braam
    if (teamHornDrawIdRef.current !== drawResult.drawId) {
      teamHornDrawIdRef.current = drawResult.drawId;
      playDrawStartHorn(1, muted);
    }

    let tickStep = 0;
    const updateProgress = () => {
      const serverNow = Date.now() + serverTimeOffset;
      const elapsed = Math.max(0, serverNow - drawResult.startedAt);
      const count = countRevealed(elapsed, TEAM_REVEAL_OFFSETS_MS);
      setRevealedTeamCount(count);

      if (count > lastTeamSoundCountRef.current) {
        const item = drawResult.revealOrder[count - 1];
        if (item) {
          playCardReveal(count - 1, item.team, muted);
        }
        // 进入最后 4 位压轴阶段触发赛事高能双响警示音
        if (count === 6 && teamAlertDrawIdRef.current !== drawResult.drawId) {
          teamAlertDrawIdRef.current = drawResult.drawId;
          window.setTimeout(() => playFinalStageAlert(muted), 260);
        }
        lastTeamSoundCountRef.current = count;
      }
    };

    updateProgress();
    const progressTimer = window.setInterval(updateProgress, 50);
    const tickerTimer = window.setInterval(() => {
      tickStep += 1;
      setTickerIndex((prev) => prev + 1);
      if (lastTeamSoundCountRef.current === 0) {
        playShuffleTick(muted, tickStep);
      }
    }, 100);
    const heartbeatTimer = window.setInterval(() => {
      if (lastTeamSoundCountRef.current > 0 && lastTeamSoundCountRef.current < 10) {
        playSuspenseHeartbeat(lastTeamSoundCountRef.current, muted);
      }
    }, 460);

    return () => {
      window.clearInterval(progressTimer);
      window.clearInterval(tickerTimer);
      window.clearInterval(heartbeatTimer);
    };
  }, [
    drawResult,
    heroDraw,
    room.status,
    room.options.randomHeroEnabled,
    room.options.selfPickLaneEnabled,
    serverTimeOffset,
    muted,
  ]);

  // 第二轮：英雄命运抽签慢节奏动画与赛事音效
  useEffect(() => {
    if (
      !heroDraw ||
      room.status === 'lobby' ||
      room.status === 'drawing' ||
      room.status === 'team_ready'
    ) {
      setRevealedHeroCount(0);
      return;
    }

    if (lastHeroDrawIdRef.current !== heroDraw.drawId) {
      lastHeroDrawIdRef.current = heroDraw.drawId;
      lastHeroSoundCountRef.current = room.status === 'drawing_heroes' ? 0 : 10;
    }

    if (room.status === 'result') {
      setRevealedHeroCount(heroDraw.revealOrder.length);
      if (impactKeyRef.current !== `hero-${heroDraw.drawId}`) {
        impactKeyRef.current = `hero-${heroDraw.drawId}`;
        playClashImpact(muted, true);
      }
      return;
    }

    // 第二轮史诗号角起势
    if (heroHornDrawIdRef.current !== heroDraw.drawId) {
      heroHornDrawIdRef.current = heroDraw.drawId;
      playDrawStartHorn(2, muted);
    }

    let stepCounter = 0;
    const updateHeroProgress = () => {
      const serverNow = Date.now() + serverTimeOffset;
      const elapsed = Math.max(0, serverNow - heroDraw.startedAt);
      const count = countRevealed(elapsed, HERO_REVEAL_OFFSETS_MS);
      setRevealedHeroCount(count);

      if (count > lastHeroSoundCountRef.current) {
        const item = heroDraw.revealOrder[count - 1];
        if (item) {
          playHeroLockReveal(count - 1, item.team, item.playerId === clientId, muted);
        }
        if (count === 6 && heroAlertDrawIdRef.current !== heroDraw.drawId) {
          heroAlertDrawIdRef.current = heroDraw.drawId;
          window.setTimeout(() => playFinalStageAlert(muted), 300);
        }
        lastHeroSoundCountRef.current = count;
      }
    };

    updateHeroProgress();
    const progressTimer = window.setInterval(updateHeroProgress, 50);
    const reelTimer = window.setInterval(() => {
      stepCounter += 1;
      setHeroReelTick((prev) => prev + 1);
      if (lastHeroSoundCountRef.current < 10) {
        playHeroReelTick(stepCounter, muted, lastHeroSoundCountRef.current >= 6);
      }
    }, 95);
    const heroHeartTimer = window.setInterval(() => {
      if (lastHeroSoundCountRef.current >= 6 && lastHeroSoundCountRef.current < 10) {
        playSuspenseHeartbeat(lastHeroSoundCountRef.current + 1, muted);
      }
    }, 520);

    return () => {
      window.clearInterval(progressTimer);
      window.clearInterval(reelTimer);
      window.clearInterval(heroHeartTimer);
    };
  }, [heroDraw, room.status, serverTimeOffset, clientId, muted]);

  // 实时在线映射表（从 room.players 同步最新在场状态到对阵台）
  const liveConnectedMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const p of room.players) {
      map.set(p.id, p.isProxy ? true : p.connected);
    }
    return map;
  }, [room.players]);

  // 计算蓝红 1L-5L 人员落位
  const { blueSlots, redSlots, latestTeamBroadcast, nextTeamFocus } = useMemo(() => {
    const blue: (Player | null)[] = [null, null, null, null, null];
    const red: (Player | null)[] = [null, null, null, null, null];
    if (!drawResult || room.status === 'lobby') {
      return {
        blueSlots: blue,
        redSlots: red,
        latestTeamBroadcast: '',
        nextTeamFocus: null as { team: 'blue' | 'red'; slotIndex: number } | null,
      };
    }

    const activeCount = isDrawingTeam ? revealedTeamCount : drawResult.revealOrder.length;
    const activeItems = drawResult.revealOrder.slice(0, activeCount);
    let broadcast = '';
    for (const item of activeItems) {
      const player =
        item.team === 'blue'
          ? drawResult.blueTeam[item.slotIndex]
          : drawResult.redTeam[item.slotIndex];
      if (item.team === 'blue') {
        blue[item.slotIndex] = player ?? null;
      } else {
        red[item.slotIndex] = player ?? null;
      }
      if (player) {
        broadcast = `⚡【${player.name}】落位 ${
          item.team === 'blue' ? '蓝色方' : '红色方'
        } · ${item.slotIndex + 1}L`;
      }
    }

    const nextItem =
      isDrawingTeam && activeCount < drawResult.revealOrder.length
        ? drawResult.revealOrder[activeCount]
        : null;

    return {
      blueSlots: blue,
      redSlots: red,
      latestTeamBroadcast: broadcast,
      nextTeamFocus: nextItem
        ? { team: nextItem.team, slotIndex: nextItem.slotIndex }
        : null,
    };
  }, [drawResult, revealedTeamCount, isDrawingTeam, room.status]);

  // 计算第二轮已锁定英雄集合、聚光灯大卡对象与当前聚焦格子
  const {
    revealedHeroPlayerIds,
    latestHeroSpotlight,
    nextHeroFocus,
    latestHeroPlayerId,
  } = useMemo(() => {
    const set = new Set<string>();
    if (!heroDraw || (!isDrawingHeroes && !isFinished)) {
      return {
        revealedHeroPlayerIds: set,
        latestHeroSpotlight: null as {
          player: Player;
          team: 'blue' | 'red';
          slotIndex: number;
          assign: HeroAssignment;
        } | null,
        nextHeroFocus: null as { team: 'blue' | 'red'; slotIndex: number } | null,
        latestHeroPlayerId: '',
      };
    }

    const activeCount = isDrawingHeroes ? revealedHeroCount : heroDraw.revealOrder.length;
    const activeItems = heroDraw.revealOrder.slice(0, activeCount);
    let spotlight: {
      player: Player;
      team: 'blue' | 'red';
      slotIndex: number;
      assign: HeroAssignment;
    } | null = null;
    let latestPid = '';

    for (const item of activeItems) {
      set.add(item.playerId);
      latestPid = item.playerId;
      const player =
        item.team === 'blue'
          ? drawResult?.blueTeam[item.slotIndex]
          : drawResult?.redTeam[item.slotIndex];
      const assign = heroDraw.assignments[item.playerId];
      if (player && assign) {
        spotlight = {
          player,
          team: item.team,
          slotIndex: item.slotIndex,
          assign,
        };
      }
    }

    const nextItem =
      isDrawingHeroes && activeCount < heroDraw.revealOrder.length
        ? heroDraw.revealOrder[activeCount]
        : null;

    return {
      revealedHeroPlayerIds: set,
      latestHeroSpotlight: spotlight,
      nextHeroFocus: nextItem
        ? { team: nextItem.team, slotIndex: nextItem.slotIndex }
        : null,
      latestHeroPlayerId: isDrawingHeroes ? latestPid : '',
    };
  }, [heroDraw, isDrawingHeroes, isFinished, revealedHeroCount, drawResult]);

  const isTeamShuffling = isDrawingTeam && revealedTeamCount === 0;
  const isTeamRevealing = isDrawingTeam && revealedTeamCount > 0;
  const isHeroSpinningAll = isDrawingHeroes && revealedHeroCount === 0;

  const tickerPlayer =
    room.players.length > 0 ? room.players[tickerIndex % room.players.length] : null;

  const blueIndex =
    !isLobby && drawResult ? drawResult.blueTeam.findIndex((p) => p.id === clientId) : -1;
  const redIndex =
    !isLobby && drawResult ? drawResult.redTeam.findIndex((p) => p.id === clientId) : -1;
  const myTeam = blueIndex !== -1 ? 'blue' : redIndex !== -1 ? 'red' : null;
  const myFloor = blueIndex !== -1 ? blueIndex + 1 : redIndex !== -1 ? redIndex + 1 : null;
  const myHeroAssign =
    isFinished && heroDraw && clientId ? heroDraw.assignments[clientId] ?? null : null;
  const myLanePick =
    drawResult?.lanePicks && clientId ? drawResult.lanePicks[clientId] ?? null : null;
  const roundLabel = String(Math.max(1, room.roundCount || 1)).padStart(2, '0');

  // 是否展示扩展双行 BP 战卡
  const showExpandedCard =
    Boolean(heroDraw) ||
    isDrawingHeroes ||
    (isTeamReady && room.options.selfPickLaneEnabled) ||
    Boolean(drawResult && Object.keys(drawResult.lanePicks || {}).length > 0);

  // 自选分路当前操作目标
  const activeLanePickerPlayer = useMemo(() => {
    if (!isTeamReady || !room.options.selfPickLaneEnabled || !drawResult) return null;
    if (canControl && manageLanePlayerId) {
      const managed =
        drawResult.blueTeam.find((p) => p.id === manageLanePlayerId) ||
        drawResult.redTeam.find((p) => p.id === manageLanePlayerId);
      if (managed) return managed;
    }
    return (
      drawResult.blueTeam.find((p) => p.id === clientId) ||
      drawResult.redTeam.find((p) => p.id === clientId) ||
      null
    );
  }, [
    isTeamReady,
    room.options.selfPickLaneEnabled,
    drawResult,
    canControl,
    manageLanePlayerId,
    clientId,
  ]);

  const activeLanePickerTeam: 'blue' | 'red' | null = useMemo(() => {
    if (!activeLanePickerPlayer || !drawResult) return null;
    if (drawResult.blueTeam.some((p) => p.id === activeLanePickerPlayer.id)) return 'blue';
    if (drawResult.redTeam.some((p) => p.id === activeLanePickerPlayer.id)) return 'red';
    return null;
  }, [activeLanePickerPlayer, drawResult]);

  const pickedLaneCount = drawResult ? Object.keys(drawResult.lanePicks || {}).length : 0;

  const handleCopyReport = async () => {
    if (!drawResult) return;
    const formatLine = (p: Player, idx: number) => {
      const assign = heroDraw?.assignments[p.id];
      const lane = assign?.lane ?? drawResult.lanePicks?.[p.id];
      const laneText = lane ? `[${LANE_META[lane].label}] ` : '';
      const heroText = assign ? ` -> ${assign.heroName}` : '';
      return `${idx + 1}L ${laneText}${p.name}${heroText}`;
    };

    const blueText = drawResult.blueTeam.map(formatLine).join('\n');
    const redText = drawResult.redTeam.map(formatLine).join('\n');

    const modeTags: string[] = [];
    if (heroDraw) modeTags.push(`随机英雄（${HERO_POOL_EXCLUSION_NOTE}）`);
    if (room.options.uniqueLanePerTeam || room.options.selfPickLaneEnabled) {
      modeTags.push('每条分路只可一人');
    }

    const lines = [`🏆 王者5V5内战 · GAME ${roundLabel}`];
    if (modeTags.length > 0) {
      lines.push(`⚔️ ${modeTags.join(' · ')}`);
    }
    lines.push('', '🔵 蓝色方：', blueText, '', '🔴 红色方：', redText);
    const report = lines.join('\n');

    let ok = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(report);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = report;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        textarea.setSelectionRange(0, report.length);
        ok = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    }
    onCopyReport(ok);
  };

  // 为滚动中的槽位生成稳定的轮播英雄（每格偏移不同，看起来全员各自高速飞转）
  const getSpinningHero = (slotSeed: number, isFocused: boolean): HeroInfo => {
    const slowTick = isFocused ? Math.floor(heroReelTick / 2) : heroReelTick;
    const idx = (slowTick * 7 + slotSeed * 19) % HERO_POOL.length;
    return HERO_POOL[idx];
  };

  // 职业赛事阶段灯
  const stageSteps = useMemo(() => {
    const steps: Array<{ key: string; label: string; active: boolean; done: boolean }> = [
      {
        key: 'team',
        label: '01 分队',
        active: isDrawingTeam || (isLobby && isFull),
        done: isTeamReady || isDrawingHeroes || isFinished,
      },
    ];
    if (room.options.selfPickLaneEnabled) {
      steps.push({
        key: 'lane',
        label: '02 分路',
        active: isTeamReady,
        done: isDrawingHeroes || isFinished,
      });
    }
    if (room.options.randomHeroEnabled) {
      steps.push({
        key: 'hero',
        label: room.options.selfPickLaneEnabled ? '03 英雄' : '02 英雄',
        active: isDrawingHeroes,
        done: isFinished,
      });
    }
    steps.push({
      key: 'go',
      label: '开战',
      active: isFinished,
      done: false,
    });
    return steps;
  }, [
    isDrawingTeam,
    isLobby,
    isFull,
    isTeamReady,
    isDrawingHeroes,
    isFinished,
    room.options.selfPickLaneEnabled,
    room.options.randomHeroEnabled,
  ]);

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-2.5 px-4 pt-3">
      {/* 职业赛事级主舞台播报计分板 */}
      <div
        className={`kpl-cut esports-stage-card relative overflow-hidden border px-3.5 py-3 text-center transition ${
          isLobby
            ? 'bg-gradient-to-b from-[#13203C] via-[#0C1427] to-[#070C18]'
            : 'bg-gradient-to-b from-[#18274A] via-[#0C1428] to-[#070B16]'
        }`}
      >
        {/* 顶部双阵营激光边条 */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-sky-400 via-amber-300 to-rose-400" />
        {/* 两侧赛场光晕 */}
        <div className="pointer-events-none absolute -left-8 top-0 h-24 w-28 rounded-full bg-sky-500/15 blur-2xl" />
        <div className="pointer-events-none absolute -right-8 top-0 h-24 w-28 rounded-full bg-rose-500/15 blur-2xl" />

        {/* 终局金色爆闪 */}
        {(isFinished || isTeamReady) && drawResult && (
          <div
            key={`flash-${drawResult.drawId}-${heroDraw?.drawId ?? 'team'}-${room.status}`}
            className="animate-arena-flash pointer-events-none absolute inset-0 bg-radial from-amber-300/40 via-amber-400/12 to-transparent"
          />
        )}

        {/* 第一轮/第二轮抽签过程中的上升金火粒子 */}
        {(isDrawingTeam || isDrawingHeroes) && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {SPARK_POSITIONS.map((sp, i) => (
              <span
                key={i}
                style={{ left: sp.left, animationDelay: sp.delay }}
                className="animate-float-spark absolute bottom-1 h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(253,224,71,0.95)]"
              />
            ))}
          </div>
        )}

        {/* 顶栏小标 + 赛事流程灯 */}
        <div className="relative flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-amber-400/12 px-2 py-0.5 text-[10px] font-black tracking-widest text-amber-200">
            <Trophy className="h-3 w-3 text-amber-300" />
            {isLobby ? 'CHAMPIONSHIP ARENA' : `GAME ${roundLabel}`}
          </div>

          {isFinished || isTeamReady ? (
            <button
              type="button"
              onClick={handleCopyReport}
              className="kpl-cut-sm inline-flex items-center gap-1 border border-sky-400/50 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/25 active:scale-95"
            >
              {copiedReport ? (
                <>
                  <Check className="h-3 w-3 text-emerald-300" />
                  已复制战报
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  复制战报
                </>
              )}
            </button>
          ) : (
            <div className="flex items-center gap-1">
              {stageSteps.map((s) => (
                <span
                  key={s.key}
                  className={`rounded px-1.5 py-0.5 text-[9px] font-black ${
                    s.active
                      ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-300/60'
                      : s.done
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-slate-900/80 text-slate-500'
                  }`}
                >
                  {s.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {isTeamShuffling ? (
          <div className="relative flex flex-col items-center py-2">
            <div className="relative flex h-16 w-16 items-center justify-center">
              <div className="animate-spin-slow absolute inset-0 rounded-full border-2 border-dashed border-amber-400/85" />
              <div className="animate-spin-reverse absolute inset-1.5 rounded-full border-2 border-sky-400/85 border-t-rose-500" />
              <KplHonorCrest className="h-8 w-8 drop-shadow-[0_0_16px_rgba(245,215,127,0.85)]" />
            </div>
            <p className="kpl-gold-text mt-2 text-sm font-black italic tracking-wider">
              ROUND 01 · 赛场能量蓄力，随机分队即将揭晓...
            </p>
            <div className="kpl-cut-sm mt-1.5 inline-flex items-center gap-1.5 border border-amber-400/45 bg-slate-950/90 px-3 py-0.5 text-xs font-bold text-amber-100">
              <Sparkles className="h-3 w-3 text-amber-400" />
              <span>{tickerPlayer?.name || '洗牌中'}</span>
            </div>
          </div>
        ) : (
          <div className="relative mt-2">
            <div className="flex items-center justify-center gap-4">
              <div className="flex items-center gap-1.5 text-right">
                <div>
                  <p className="font-mono text-[9px] font-black tracking-widest text-sky-400">
                    BLUE SIDE
                  </p>
                  <p className="text-sm font-black text-sky-100">蓝色方</p>
                </div>
                <BlueCrystalIcon className="h-5 w-5 shrink-0 drop-shadow-[0_0_8px_rgba(56,189,248,0.65)]" />
              </div>

              <div className="relative flex h-10 w-10 items-center justify-center">
                {(isFinished || isTeamReady) && (
                  <div className="animate-kpl-shockwave absolute inset-0 rounded-full border border-amber-300/80" />
                )}
                <div
                  className={`kpl-cut-sm flex h-9 w-9 items-center justify-center border border-amber-300/85 bg-gradient-to-b from-amber-400/40 to-amber-600/20 text-xs font-black italic text-amber-100 shadow-lg ${
                    isFinished ? 'animate-vs-crash animate-vs-pulse' : 'animate-vs-pulse'
                  }`}
                >
                  VS
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-left">
                <RedCrystalIcon className="h-5 w-5 shrink-0 drop-shadow-[0_0_8px_rgba(244,63,94,0.65)]" />
                <div>
                  <p className="font-mono text-[9px] font-black tracking-widest text-rose-400">
                    RED SIDE
                  </p>
                  <p className="text-sm font-black text-rose-100">红色方</p>
                </div>
              </div>
            </div>

            {isLobby ? (
              <>
                <div className="mt-2.5 grid grid-cols-10 gap-1">
                  {Array.from({ length: 10 }, (_, idx) => {
                    const filled = idx < room.players.length;
                    return (
                      <div
                        key={idx}
                        className={`h-1.5 rounded-xs transition-all duration-300 ${
                          filled
                            ? isFull
                              ? 'bg-gradient-to-r from-amber-300 to-amber-500 shadow-[0_0_10px_rgba(245,215,127,0.85)]'
                              : 'bg-gradient-to-r from-sky-400 to-amber-300'
                            : 'bg-slate-800/90'
                        }`}
                      />
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] font-semibold text-slate-300">
                  {isFull ? (
                    <span className="font-extrabold text-amber-200">
                      10 位选手集结完毕 · 等待房主开启赛事分队
                    </span>
                  ) : (
                    <span>
                      赛前集结中（还差 {remaining} 位选手）· 满员后开启两轮仪式感抽签
                    </span>
                  )}
                </p>
              </>
            ) : isTeamRevealing ? (
              <div className="mt-2 space-y-1">
                <div className="kpl-cut-sm inline-flex items-center gap-1.5 border border-amber-400/50 bg-slate-950/90 px-3 py-1 text-[11px] font-extrabold text-amber-200 shadow-inner">
                  <span>{latestTeamBroadcast || `命运落位中 (${revealedTeamCount}/10)`}</span>
                </div>
                {revealedTeamCount >= 6 && revealedTeamCount < 10 && (
                  <p className="text-[10px] font-extrabold tracking-wide text-amber-300">
                    🔥 最后压轴席位揭晓 · 屏住呼吸...
                  </p>
                )}
              </div>
            ) : isTeamReady ? (
              <div className="mt-2 space-y-1.5">
                {myTeam && myFloor && (
                  <div
                    className={`kpl-cut-sm inline-flex items-center gap-1.5 border px-3 py-0.5 text-[11px] font-extrabold ${
                      myTeam === 'blue'
                        ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                        : 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                    }`}
                  >
                    <Swords className="h-3 w-3 text-amber-300" />
                    <span>
                      第一轮锁定！你在【{myTeam === 'blue' ? '蓝色方' : '红色方'} · {myFloor}L】
                      {myLanePick ? ` · ${LANE_META[myLanePick].label}` : ''}
                    </span>
                  </div>
                )}

                <p className="text-[11px] font-bold text-amber-200">
                  {room.options.selfPickLaneEnabled
                    ? room.options.randomHeroEnabled
                      ? `请先自选本队分路（${pickedLaneCount}/10），随后由房主开启第二轮抽英雄`
                      : `请在下方抢选本队分路（${pickedLaneCount}/10 · 同队每路限 1 人）`
                    : '第一轮分队已定！等待房主点击下方「第二轮 · 开始抽英雄」'}
                </p>

                {room.options.randomHeroEnabled && (
                  <p className="text-[10px] font-semibold text-amber-300/90">
                    ※ 英雄抽选说明：{HERO_POOL_EXCLUSION_NOTE} · 全场 10 人不重复
                  </p>
                )}
              </div>
            ) : isDrawingHeroes ? (
              <div className="mt-2 space-y-1.5">
                {/* 第二轮赛事级聚光灯大头像播报卡 */}
                {latestHeroSpotlight ? (
                  <div
                    key={`spot-${latestHeroSpotlight.player.id}-${latestHeroSpotlight.assign.heroId}`}
                    className={`animate-spotlight-pop kpl-cut-sm mx-auto flex max-w-xs items-center justify-between gap-2.5 border px-2.5 py-1.5 text-left ${
                      latestHeroSpotlight.team === 'blue'
                        ? 'border-sky-400/70 bg-gradient-to-r from-sky-950/90 via-[#0F1E3A] to-amber-950/40'
                        : 'border-rose-400/70 bg-gradient-to-r from-rose-950/90 via-[#281226] to-amber-950/40'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <HeroAvatar
                        heroId={latestHeroSpotlight.assign.heroId}
                        heroName={latestHeroSpotlight.assign.heroName}
                        lane={latestHeroSpotlight.assign.lane}
                        size="lg"
                        ring
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-300">
                          <span
                            className={
                              latestHeroSpotlight.team === 'blue'
                                ? 'text-sky-300'
                                : 'text-rose-300'
                            }
                          >
                            {latestHeroSpotlight.team === 'blue' ? '蓝方' : '红方'}{' '}
                            {latestHeroSpotlight.slotIndex + 1}L
                          </span>
                          <span className="truncate font-extrabold text-white">
                            {latestHeroSpotlight.player.name}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <span className="truncate text-sm font-black text-amber-200">
                            {latestHeroSpotlight.assign.heroName}
                          </span>
                          <LanePill lane={latestHeroSpotlight.assign.lane} />
                        </div>
                      </div>
                    </div>

                    <span className="shrink-0 font-mono text-xs font-black text-amber-300">
                      {revealedHeroCount}/10
                    </span>
                  </div>
                ) : (
                  <div className="kpl-cut-sm inline-flex items-center gap-1.5 border border-amber-400/55 bg-amber-950/60 px-3 py-1 text-[11px] font-extrabold text-amber-200">
                    <Sparkles className="h-3.5 w-3.5 animate-spin text-amber-300" />
                    <span>
                      {isHeroSpinningAll
                        ? 'ROUND 02 · 英雄命运轮盘全速充能中...'
                        : `英雄锁定中 (${revealedHeroCount}/10)`}
                    </span>
                  </div>
                )}

                <p className="text-[10px] font-semibold text-amber-300/85">
                  {revealedHeroCount >= 6 && revealedHeroCount < 10
                    ? `🔥 压轴慢镜定格 · ${HERO_POOL_EXCLUSION_NOTE}`
                    : `${HERO_POOL_EXCLUSION_NOTE} · 全场 10 人不重复`}
                </p>
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                {myTeam && myFloor ? (
                  myHeroAssign ? (
                    <div
                      className={`kpl-cut-sm mx-auto flex max-w-xs items-center justify-between gap-2 border px-2.5 py-1.5 text-left ${
                        myTeam === 'blue'
                          ? 'border-amber-300/75 bg-gradient-to-r from-sky-950/85 via-[#132544] to-amber-950/40'
                          : 'border-amber-300/75 bg-gradient-to-r from-rose-950/85 via-[#2C1329] to-amber-950/40'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <HeroAvatar
                          heroId={myHeroAssign.heroId}
                          heroName={myHeroAssign.heroName}
                          lane={myHeroAssign.lane}
                          size="md"
                          ring
                        />
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold text-slate-300">
                            本局你在【{myTeam === 'blue' ? '蓝色方' : '红色方'} · {myFloor}L】
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-black text-amber-200">
                              本命英雄：{myHeroAssign.heroName}
                            </span>
                            <LanePill lane={myHeroAssign.lane} compact />
                          </div>
                        </div>
                      </div>
                      <Swords className="h-4 w-4 shrink-0 text-amber-300" />
                    </div>
                  ) : (
                    <div
                      className={`kpl-cut-sm inline-flex items-center gap-1.5 border px-3 py-0.5 text-[11px] font-extrabold ${
                        myTeam === 'blue'
                          ? 'border-sky-400/55 bg-sky-500/20 text-sky-200'
                          : 'border-rose-400/55 bg-rose-500/20 text-rose-200'
                      }`}
                    >
                      <Swords className="h-3 w-3 text-amber-300" />
                      <span>
                        全军出击！你在【{myTeam === 'blue' ? '蓝色方' : '红色方'} · {myFloor}L】
                        {myLanePick ? ` · ${LANE_META[myLanePick].label}` : ''}
                      </span>
                    </div>
                  )
                ) : (
                  <p className="text-[11px] font-extrabold text-amber-200">
                    全军出击！5V5 赛场阵容已全部锁定
                  </p>
                )}
                {heroDraw && (
                  <p className="text-[10px] text-slate-400">
                    {HERO_POOL_EXCLUSION_NOTE} · 全场 10 个英雄互不重复
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 职业联赛 BP 对阵席位（蓝红 1L-5L） */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="kpl-cut border border-sky-400/45 bg-gradient-to-b from-sky-950/55 via-[#0A1326] to-[#070C18] p-2 shadow-xl">
          <div className="mb-1.5 flex items-center justify-between border-b border-sky-400/25 px-1 pb-1">
            <span className="flex items-center gap-1 text-[11px] font-black text-sky-100">
              <BlueCrystalIcon className="h-3.5 w-3.5" />
              蓝色方 (5)
            </span>
            <span className="font-mono text-[9px] font-black tracking-widest text-sky-400">
              BLUE
            </span>
          </div>

          <div className="space-y-1.5">
            {blueSlots.map((player, idx) => {
              const isNextTeamTarget =
                isDrawingTeam &&
                !isTeamShuffling &&
                nextTeamFocus?.team === 'blue' &&
                nextTeamFocus.slotIndex === idx;
              const isNextHeroTarget =
                isDrawingHeroes &&
                nextHeroFocus?.team === 'blue' &&
                nextHeroFocus.slotIndex === idx;
              const heroAssign =
                player && heroDraw && revealedHeroPlayerIds.has(player.id)
                  ? heroDraw.assignments[player.id] ?? null
                  : null;
              const pickedLane =
                player && drawResult ? drawResult.lanePicks?.[player.id] ?? null : null;
              const isManagedLaneTarget =
                Boolean(player) &&
                isTeamReady &&
                room.options.selfPickLaneEnabled &&
                activeLanePickerPlayer?.id === player?.id;
              const isOffline = Boolean(
                player && !player.isProxy && liveConnectedMap.get(player.id) === false
              );

              return (
                <TeamSlotCard
                  key={`blue-${idx}-${player?.id ?? 'empty'}`}
                  team="blue"
                  slotIndex={idx}
                  player={player}
                  isOffline={isOffline}
                  isLobby={isLobby}
                  isDrawingTeam={isDrawingTeam}
                  isSelf={player?.id === clientId}
                  isHost={player?.id === room.hostClientId}
                  isLatest={
                    isTeamRevealing &&
                    Boolean(drawResult) &&
                    drawResult?.revealOrder[revealedTeamCount - 1]?.team === 'blue' &&
                    drawResult?.revealOrder[revealedTeamCount - 1]?.slotIndex === idx
                  }
                  isNextTeamTarget={isNextTeamTarget}
                  tickerName={tickerPlayer?.name || '锁定中'}
                  showExpanded={showExpandedCard}
                  pickedLane={pickedLane}
                  isHeroSpinning={Boolean(player && isDrawingHeroes && !heroAssign)}
                  isHeroFocused={isNextHeroTarget}
                  spinningHero={getSpinningHero(idx, isNextHeroTarget)}
                  heroAssign={heroAssign}
                  isHeroJustLocked={Boolean(player && latestHeroPlayerId === player.id)}
                  clickableForLane={
                    Boolean(player && canControl && isTeamReady && room.options.selfPickLaneEnabled)
                  }
                  isManagedLaneTarget={isManagedLaneTarget}
                  randomHeroEnabled={room.options.randomHeroEnabled}
                  onSelectForLane={() => {
                    if (player && canControl && isTeamReady && room.options.selfPickLaneEnabled) {
                      setManageLanePlayerId(player.id);
                    }
                  }}
                />
              );
            })}
          </div>
        </div>

        <div className="kpl-cut border border-rose-400/45 bg-gradient-to-b from-rose-950/55 via-[#170C1B] to-[#0B0814] p-2 shadow-xl">
          <div className="mb-1.5 flex items-center justify-between border-b border-rose-400/25 px-1 pb-1">
            <span className="flex items-center gap-1 text-[11px] font-black text-rose-100">
              <RedCrystalIcon className="h-3.5 w-3.5" />
              红色方 (5)
            </span>
            <span className="font-mono text-[9px] font-black tracking-widest text-rose-400">
              RED
            </span>
          </div>

          <div className="space-y-1.5">
            {redSlots.map((player, idx) => {
              const isNextTeamTarget =
                isDrawingTeam &&
                !isTeamShuffling &&
                nextTeamFocus?.team === 'red' &&
                nextTeamFocus.slotIndex === idx;
              const isNextHeroTarget =
                isDrawingHeroes &&
                nextHeroFocus?.team === 'red' &&
                nextHeroFocus.slotIndex === idx;
              const heroAssign =
                player && heroDraw && revealedHeroPlayerIds.has(player.id)
                  ? heroDraw.assignments[player.id] ?? null
                  : null;
              const pickedLane =
                player && drawResult ? drawResult.lanePicks?.[player.id] ?? null : null;
              const isManagedLaneTarget =
                Boolean(player) &&
                isTeamReady &&
                room.options.selfPickLaneEnabled &&
                activeLanePickerPlayer?.id === player?.id;
              const isOffline = Boolean(
                player && !player.isProxy && liveConnectedMap.get(player.id) === false
              );

              return (
                <TeamSlotCard
                  key={`red-${idx}-${player?.id ?? 'empty'}`}
                  team="red"
                  slotIndex={idx}
                  player={player}
                  isOffline={isOffline}
                  isLobby={isLobby}
                  isDrawingTeam={isDrawingTeam}
                  isSelf={player?.id === clientId}
                  isHost={player?.id === room.hostClientId}
                  isLatest={
                    isTeamRevealing &&
                    Boolean(drawResult) &&
                    drawResult?.revealOrder[revealedTeamCount - 1]?.team === 'red' &&
                    drawResult?.revealOrder[revealedTeamCount - 1]?.slotIndex === idx
                  }
                  isNextTeamTarget={isNextTeamTarget}
                  tickerName={tickerPlayer?.name || '锁定中'}
                  showExpanded={showExpandedCard}
                  pickedLane={pickedLane}
                  isHeroSpinning={Boolean(player && isDrawingHeroes && !heroAssign)}
                  isHeroFocused={isNextHeroTarget}
                  spinningHero={getSpinningHero(idx + 5, isNextHeroTarget)}
                  heroAssign={heroAssign}
                  isHeroJustLocked={Boolean(player && latestHeroPlayerId === player.id)}
                  clickableForLane={
                    Boolean(player && canControl && isTeamReady && room.options.selfPickLaneEnabled)
                  }
                  isManagedLaneTarget={isManagedLaneTarget}
                  randomHeroEnabled={room.options.randomHeroEnabled}
                  onSelectForLane={() => {
                    if (player && canControl && isTeamReady && room.options.selfPickLaneEnabled) {
                      setManageLanePlayerId(player.id);
                    }
                  }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* 自选分路互动控制台（仅在第一轮完成且房主开启「玩家自选分路」时展示） */}
      {isTeamReady && room.options.selfPickLaneEnabled && drawResult && (
        <div className="kpl-cut esports-stage-card border bg-[#0E172E]/95 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-200">
              <Compass className="h-3.5 w-3.5 text-emerald-300" />
              {activeLanePickerPlayer ? (
                <span>
                  {activeLanePickerPlayer.id === clientId
                    ? '选择你的本局分路'
                    : `代【${activeLanePickerPlayer.name}】选分路`}
                  <span
                    className={`ml-1.5 text-[10px] ${
                      activeLanePickerTeam === 'blue' ? 'text-sky-300' : 'text-rose-300'
                    }`}
                  >
                    ({activeLanePickerTeam === 'blue' ? '蓝色方' : '红色方'})
                  </span>
                </span>
              ) : (
                <span>分路选择进行中（{pickedLaneCount}/10）</span>
              )}
            </div>

            {canControl && (
              <span className="text-[10px] text-slate-400">点上方队员可帮选</span>
            )}
          </div>

          {activeLanePickerPlayer && activeLanePickerTeam ? (
            <div className="grid grid-cols-5 gap-1.5">
              {ALL_LANES.map((lane) => {
                const teamPlayers =
                  activeLanePickerTeam === 'blue' ? drawResult.blueTeam : drawResult.redTeam;
                const owner = teamPlayers.find((p) => drawResult.lanePicks?.[p.id] === lane);
                const isMine = owner?.id === activeLanePickerPlayer.id;
                const takenByOther = Boolean(owner && !isMine);

                return (
                  <button
                    key={lane}
                    type="button"
                    disabled={takenByOther}
                    onClick={() => {
                      const targetId =
                        activeLanePickerPlayer.id === clientId
                          ? undefined
                          : activeLanePickerPlayer.id;
                      onPickLane(isMine ? null : lane, targetId);
                    }}
                    className={`kpl-cut-sm flex flex-col items-center justify-center border px-1 py-2 text-center transition ${
                      isMine
                        ? 'border-amber-300 bg-amber-400/25 text-amber-100 shadow-[0_0_12px_rgba(251,191,36,0.3)]'
                        : takenByOther
                          ? 'cursor-not-allowed border-slate-800 bg-slate-950/75 text-slate-500'
                          : 'cursor-pointer border-slate-700 bg-[#081020] text-slate-200 hover:border-emerald-400/60 active:scale-95'
                    }`}
                  >
                    <span className="text-[11px] font-extrabold leading-tight">
                      {LANE_META[lane].shortLabel}
                    </span>
                    <span className="mt-1 max-w-full truncate text-[9px] leading-none">
                      {isMine ? (
                        <span className="inline-flex items-center gap-0.5 font-bold text-amber-200">
                          <UserCheck className="h-2.5 w-2.5" />
                          已选
                        </span>
                      ) : takenByOther ? (
                        owner?.name
                      ) : (
                        <span className="text-emerald-300/80">可选</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              {canControl
                ? '你是观战房主，点击上方任意蓝/红队成员卡片即可帮 TA 指定分路（未选队员将在开抽时自动补齐）。'
                : '当前为观战视角，正在实时同步两队分路选择情况。'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function TeamSlotCard({
  team,
  slotIndex,
  player,
  isOffline,
  isLobby,
  isDrawingTeam,
  isSelf,
  isHost,
  isLatest,
  isNextTeamTarget,
  tickerName,
  showExpanded,
  pickedLane,
  isHeroSpinning,
  isHeroFocused,
  spinningHero,
  heroAssign,
  isHeroJustLocked,
  clickableForLane,
  isManagedLaneTarget,
  randomHeroEnabled,
  onSelectForLane,
}: {
  team: 'blue' | 'red';
  slotIndex: number;
  player: Player | null;
  isOffline: boolean;
  isLobby: boolean;
  isDrawingTeam: boolean;
  isSelf: boolean;
  isHost: boolean;
  isLatest: boolean;
  isNextTeamTarget: boolean;
  tickerName: string;
  showExpanded: boolean;
  pickedLane: LaneId | null;
  isHeroSpinning: boolean;
  isHeroFocused: boolean;
  spinningHero: HeroInfo;
  heroAssign: HeroAssignment | null;
  isHeroJustLocked: boolean;
  clickableForLane: boolean;
  isManagedLaneTarget: boolean;
  randomHeroEnabled: boolean;
  onSelectForLane: () => void;
}) {
  const floorTag = `${slotIndex + 1}L`;

  if (!player) {
    return (
      <div
        className={`kpl-cut-sm flex h-9 items-center justify-between border px-2 transition ${
          isNextTeamTarget
            ? 'animate-focus-pulse border-amber-300 bg-amber-500/18'
            : team === 'blue'
              ? 'border-dashed border-sky-500/25 bg-sky-950/20'
              : 'border-dashed border-rose-500/25 bg-rose-950/20'
        }`}
      >
        <span className="font-mono text-[10px] font-bold text-slate-500">{floorTag}</span>
        {isNextTeamTarget ? (
          <span className="truncate text-[10px] font-black text-amber-200">
            ⚡ {tickerName}
          </span>
        ) : (
          <span className="text-[10px] text-slate-500">{isLobby ? '待分配' : '待落位'}</span>
        )}
      </div>
    );
  }

  const baseStyle =
    team === 'blue'
      ? isSelf
        ? 'border-amber-300/90 bg-gradient-to-r from-sky-500/30 via-[#152647] to-amber-400/20 shadow-[0_0_16px_rgba(245,215,127,0.3)]'
        : 'border-sky-400/45 bg-sky-950/55'
      : isSelf
        ? 'border-amber-300/90 bg-gradient-to-r from-rose-500/30 via-[#2E162B] to-amber-400/20 shadow-[0_0_16px_rgba(245,215,127,0.3)]'
        : 'border-rose-400/45 bg-rose-950/55';

  const flyAnim = isDrawingTeam
    ? team === 'blue'
      ? 'animate-fly-blue'
      : 'animate-fly-red'
    : '';
  const effectiveLane = heroAssign?.lane ?? pickedLane;
  const accentStrip = team === 'blue' ? 'bg-sky-400' : 'bg-rose-400';

  return (
    <div
      onClick={clickableForLane ? onSelectForLane : undefined}
      className={`kpl-cut-sm relative overflow-hidden ${flyAnim} ${isLatest ? 'kpl-sweep' : ''} ${
        isHeroFocused ? 'animate-focus-pulse border-amber-300' : ''
      } ${isHeroJustLocked ? 'animate-hero-lock' : ''} ${
        isManagedLaneTarget ? 'ring-1 ring-emerald-300/90' : ''
      } flex flex-col justify-center border py-1 pl-2 pr-1.5 transition ${
        showExpanded ? 'min-h-[64px] gap-1' : 'h-9'
      } ${baseStyle} ${clickableForLane ? 'cursor-pointer' : ''}`}
    >
      {/* 左侧职业赛场阵营能量边条 */}
      <span className={`pointer-events-none absolute inset-y-0 left-0 w-[3px] ${accentStrip}`} />

      {/* 第一行：楼层 + 玩家头像 + 昵称 + 在线/房主标记 */}
      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1">
          <span
            className={`flex h-4 shrink-0 items-center justify-center rounded px-1 font-mono text-[9px] font-black ${
              team === 'blue'
                ? 'bg-sky-500/30 text-sky-100'
                : 'bg-rose-500/30 text-rose-100'
            }`}
          >
            {floorTag}
          </span>
          <PlayerAvatar
            name={player.name}
            avatar={player.avatar}
            size="sm"
            tone={isSelf ? 'gold' : team}
          />
          <span
            className={`truncate text-[11px] font-extrabold ${
              isOffline ? 'text-slate-400' : 'text-slate-100'
            }`}
          >
            {player.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {effectiveLane && !heroAssign && <LanePill lane={effectiveLane} compact />}
          {isOffline && (
            <span
              title="当前离线"
              className="inline-flex items-center gap-0.5 rounded border border-amber-500/40 bg-amber-950/75 px-1 py-0.2 text-[8px] font-bold text-amber-300"
            >
              <WifiOff className="h-2 w-2" />
              离线
            </span>
          )}
          {isHost && <Crown className="h-3 w-3 text-amber-400" />}
          {player.isProxy && (
            <span className="rounded bg-indigo-950/90 px-1 py-0.2 text-[8px] font-bold text-indigo-300">
              代
            </span>
          )}
          {isSelf && (
            <span className="rounded bg-amber-400/35 px-1 py-0.2 text-[8px] font-black text-amber-100">
              我
            </span>
          )}
        </div>
      </div>

      {/* 第二行：赛事 BP 高清英雄槽 */}
      {showExpanded && (
        <div className="flex items-center justify-between gap-1.5 rounded bg-black/45 px-1.5 py-1">
          {heroAssign ? (
            <>
              <div className="flex min-w-0 items-center gap-1.5">
                <HeroAvatar
                  heroId={heroAssign.heroId}
                  heroName={heroAssign.heroName}
                  lane={heroAssign.lane}
                  size="sm"
                  ring={isSelf}
                />
                <span className="truncate text-[11px] font-black text-amber-100">
                  {heroAssign.heroName}
                </span>
              </div>
              <LanePill lane={heroAssign.lane} compact />
            </>
          ) : isHeroSpinning ? (
            <>
              <div className="flex min-w-0 items-center gap-1.5">
                <HeroAvatar
                  heroId={spinningHero.id}
                  heroName={spinningHero.name}
                  lane={spinningHero.lanes[0]}
                  size="sm"
                />
                <span
                  className={`truncate text-[10px] font-extrabold ${
                    isHeroFocused ? 'text-amber-200' : 'text-slate-300/85'
                  }`}
                >
                  {spinningHero.name}
                </span>
              </div>
              <span className="shrink-0 text-[8px] font-black text-amber-300">
                {isHeroFocused ? '锁定中' : '抽选中'}
              </span>
            </>
          ) : (
            <div className="flex w-full items-center justify-between text-[9px] text-slate-400">
              <span>{pickedLane ? `已选 ${LANE_META[pickedLane].label}` : '待选分路'}</span>
              <span className="text-slate-500">
                {randomHeroEnabled ? '待抽英雄' : pickedLane ? '已就位' : '未锁定'}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
