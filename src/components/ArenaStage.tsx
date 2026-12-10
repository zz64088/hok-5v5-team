import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import type { DrawResult, Player, RoomState } from '../types';
import {
  playCardReveal,
  playClashImpact,
  playShuffleTick,
} from '../utils/soundFx';
import { BlueCrystalIcon, KplHonorCrest, RedCrystalIcon } from './KplCrest';
import { PlayerAvatar } from './PlayerAvatar';

interface ArenaStageProps {
  room: RoomState;
  clientId: string;
  serverTimeOffset: number;
  muted: boolean;
  onCopyReport: (success: boolean) => void;
}

const SHUFFLE_PHASE_MS = 900;
const REVEAL_STEP_MS = 250;

const SPARK_POSITIONS = [
  { left: '12%', delay: '0s' },
  { left: '28%', delay: '0.35s' },
  { left: '46%', delay: '0.7s' },
  { left: '64%', delay: '0.2s' },
  { left: '80%', delay: '0.55s' },
  { left: '91%', delay: '0.9s' },
];

export function ArenaStage({
  room,
  clientId,
  serverTimeOffset,
  muted,
  onCopyReport,
}: ArenaStageProps) {
  const drawResult = room.drawResult as DrawResult | null;
  const isFull = room.players.length >= room.maxPlayers;
  const remaining = room.maxPlayers - room.players.length;
  const isLobby = room.status === 'lobby' || !drawResult;

  const [revealedCount, setRevealedCount] = useState<number>(() =>
    room.status === 'result' ? 10 : 0
  );
  const [tickerIndex, setTickerIndex] = useState<number>(0);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);

  const lastSoundRevealRef = useRef<number>(0);
  const lastSoundDrawIdRef = useRef<string>('');
  const impactPlayedDrawIdRef = useRef<string>('');

  useEffect(() => {
    if (!drawResult || room.status === 'lobby') {
      setRevealedCount(0);
      return;
    }

    if (lastSoundDrawIdRef.current !== drawResult.drawId) {
      lastSoundDrawIdRef.current = drawResult.drawId;
      lastSoundRevealRef.current = room.status === 'result' ? 10 : 0;
    }

    if (room.status === 'result') {
      setRevealedCount(drawResult.revealOrder.length);
      if (impactPlayedDrawIdRef.current !== drawResult.drawId) {
        impactPlayedDrawIdRef.current = drawResult.drawId;
        playClashImpact(muted);
      }
      return;
    }

    const updateProgress = () => {
      const serverNow = Date.now() + serverTimeOffset;
      const elapsed = Math.max(0, serverNow - drawResult.startedAt);
      if (elapsed < SHUFFLE_PHASE_MS) {
        setRevealedCount(0);
      } else {
        const count = Math.min(
          drawResult.revealOrder.length,
          Math.floor((elapsed - SHUFFLE_PHASE_MS) / REVEAL_STEP_MS) + 1
        );
        setRevealedCount(count);

        if (count > lastSoundRevealRef.current) {
          const item = drawResult.revealOrder[count - 1];
          if (item) {
            playCardReveal(count - 1, item.team, muted);
          }
          lastSoundRevealRef.current = count;
        }
      }
    };

    updateProgress();
    const progressTimer = window.setInterval(updateProgress, 60);
    const tickerTimer = window.setInterval(() => {
      setTickerIndex((prev) => prev + 1);
      if (lastSoundRevealRef.current === 0) {
        playShuffleTick(muted);
      }
    }, 110);

    return () => {
      window.clearInterval(progressTimer);
      window.clearInterval(tickerTimer);
    };
  }, [drawResult, room.status, serverTimeOffset, muted]);

  const { blueSlots, redSlots, latestBroadcast } = useMemo(() => {
    const blue: (Player | null)[] = [null, null, null, null, null];
    const red: (Player | null)[] = [null, null, null, null, null];
    if (!drawResult || room.status === 'lobby') {
      return { blueSlots: blue, redSlots: red, latestBroadcast: '' };
    }

    const activeItems = drawResult.revealOrder.slice(0, revealedCount);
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
        broadcast = `⚡【${player.name}】进入 ${
          item.team === 'blue' ? '蓝色方' : '红色方'
        } · ${item.slotIndex + 1}L`;
      }
    }
    return { blueSlots: blue, redSlots: red, latestBroadcast: broadcast };
  }, [drawResult, revealedCount, room.status]);

  const isShuffling = !isLobby && room.status === 'drawing' && revealedCount === 0;
  const isRevealing = !isLobby && room.status === 'drawing' && revealedCount > 0;
  const isFinished = !isLobby && room.status === 'result';

  const tickerPlayer =
    room.players.length > 0 ? room.players[tickerIndex % room.players.length] : null;

  const blueIndex =
    !isLobby && drawResult ? drawResult.blueTeam.findIndex((p) => p.id === clientId) : -1;
  const redIndex =
    !isLobby && drawResult ? drawResult.redTeam.findIndex((p) => p.id === clientId) : -1;
  const myTeam = blueIndex !== -1 ? 'blue' : redIndex !== -1 ? 'red' : null;
  const myFloor = blueIndex !== -1 ? blueIndex + 1 : redIndex !== -1 ? redIndex + 1 : null;
  const roundLabel = String(Math.max(1, room.roundCount || 1)).padStart(2, '0');

  const handleCopyReport = async () => {
    if (!drawResult) return;
    const blueText = drawResult.blueTeam
      .map((p, idx) => `${idx + 1}L ${p.name}`)
      .join('\n');
    const redText = drawResult.redTeam
      .map((p, idx) => `${idx + 1}L ${p.name}`)
      .join('\n');
    const report = [
      `🏆 王者5V5内战 · GAME ${roundLabel}`,
      '',
      '🔵 蓝色方：',
      blueText,
      '',
      '🔴 红色方：',
      redText,
    ].join('\n');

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

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-2.5 px-4 pt-3">
      {/* 顶部常驻对阵横幅 */}
      <div
        className={`kpl-cut relative overflow-hidden border px-3.5 py-3 text-center transition ${
          isLobby
            ? isFull
              ? 'gold-border-glow bg-gradient-to-b from-[#172442] via-[#0E162B] to-[#090F1E]'
              : 'border-amber-400/25 bg-gradient-to-b from-[#111A31] to-[#090E1B]'
            : 'gold-border-glow bg-gradient-to-b from-[#172444] via-[#0C1427] to-[#080D19] shadow-2xl'
        }`}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-sky-400 via-amber-300 to-rose-400" />

        {/* 终局金色爆闪 */}
        {isFinished && drawResult && (
          <div
            key={`flash-${drawResult.drawId}`}
            className="animate-arena-flash pointer-events-none absolute inset-0 bg-radial from-amber-300/35 via-amber-400/10 to-transparent"
          />
        )}

        {/* 抽签过程中的上升星火粒子 */}
        {!isLobby && !isFinished && (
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

        {/* 顶栏小标 */}
        <div className="relative flex items-center justify-between">
          <div className="inline-flex items-center gap-1 rounded border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[10px] font-black tracking-widest text-amber-200">
            <Trophy className="h-3 w-3 text-amber-300" />
            {isLobby ? '5V5 峡谷对阵台' : `GAME ${roundLabel}`}
          </div>

          {isFinished ? (
            <button
              type="button"
              onClick={handleCopyReport}
              className="kpl-cut-sm inline-flex items-center gap-1 border border-sky-400/45 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-200 transition hover:bg-sky-500/25 active:scale-95"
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
            <span className="font-mono text-[10px] font-bold text-amber-300">
              {room.players.length}/10
            </span>
          )}
        </div>

        {isShuffling ? (
          <div className="relative flex flex-col items-center py-2">
            <div className="relative flex h-16 w-16 items-center justify-center">
              <div className="animate-spin-slow absolute inset-0 rounded-full border-2 border-dashed border-amber-400/80" />
              <div className="animate-spin-reverse absolute inset-1.5 rounded-full border-2 border-sky-400/80 border-t-rose-500" />
              <KplHonorCrest className="h-8 w-8 drop-shadow-[0_0_16px_rgba(245,215,127,0.75)]" />
            </div>
            <p className="kpl-gold-text mt-2 text-sm font-black italic tracking-wider">
              结界开启 · 命运随机分配中...
            </p>
            <div className="kpl-cut-sm mt-1.5 inline-flex items-center gap-1.5 border border-amber-400/40 bg-slate-950/90 px-3 py-0.5 text-xs font-bold text-amber-100">
              <Sparkles className="h-3 w-3 text-amber-400" />
              <span>{tickerPlayer?.name || '洗牌中'}</span>
            </div>
          </div>
        ) : (
          <div className="relative mt-1.5">
            <div className="flex items-center justify-center gap-4">
              <div className="flex items-center gap-1.5 text-right">
                <div>
                  <p className="font-mono text-[9px] font-black tracking-widest text-sky-400">
                    BLUE SIDE
                  </p>
                  <p className="text-sm font-black text-sky-100">蓝色方</p>
                </div>
                <BlueCrystalIcon className="h-5 w-5 shrink-0" />
              </div>

              <div className="relative flex h-9 w-9 items-center justify-center">
                {isFinished && (
                  <div className="animate-kpl-shockwave absolute inset-0 rounded-full border border-amber-300/75" />
                )}
                <div
                  className={`kpl-cut-sm flex h-8 w-8 items-center justify-center border border-amber-300/80 bg-gradient-to-b from-amber-400/35 to-amber-600/20 text-xs font-black italic text-amber-200 shadow-lg ${
                    isFinished ? 'animate-vs-crash animate-vs-pulse' : 'animate-vs-pulse'
                  }`}
                >
                  VS
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-left">
                <RedCrystalIcon className="h-5 w-5 shrink-0" />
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
                        className={`h-1 rounded-xs transition-all duration-300 ${
                          filled
                            ? isFull
                              ? 'bg-gradient-to-r from-amber-300 to-amber-500 shadow-[0_0_8px_rgba(245,215,127,0.8)]'
                              : 'bg-gradient-to-r from-sky-400 to-amber-300'
                            : 'bg-slate-800'
                        }`}
                      />
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] font-medium text-slate-300">
                  {isFull ? (
                    <span className="font-bold text-amber-200">
                      10 人已满员 · 等待房主点击下方“开始组队”
                    </span>
                  ) : (
                    <span>
                      集结中（还差 {remaining} 人）· 开始组队后将在下方槽位炫酷分队
                    </span>
                  )}
                </p>
              </>
            ) : (
              <div className="mt-2">
                {isRevealing ? (
                  <div className="kpl-cut-sm inline-flex items-center gap-1.5 border border-amber-400/40 bg-slate-950/85 px-3 py-0.5 text-[11px] font-bold text-amber-200">
                    <span>{latestBroadcast || `能量锁定中 (${revealedCount}/10)`}</span>
                  </div>
                ) : myTeam && myFloor ? (
                  <div
                    className={`kpl-cut-sm inline-flex items-center gap-1.5 border px-3 py-0.5 text-[11px] font-extrabold ${
                      myTeam === 'blue'
                        ? 'border-sky-400/55 bg-sky-500/20 text-sky-200'
                        : 'border-rose-400/55 bg-rose-500/20 text-rose-200'
                    }`}
                  >
                    <Swords className="h-3 w-3 text-amber-300" />
                    <span>
                      全军出击！本局你在【{myTeam === 'blue' ? '蓝色方' : '红色方'} ·{' '}
                      {myFloor}L】
                    </span>
                  </div>
                ) : (
                  <p className="text-[11px] font-bold text-amber-200">
                    全军出击！5V5 峡谷分队已就绪
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 常驻蓝红两队 1L-5L 分配槽位 */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="kpl-cut border border-sky-400/40 bg-gradient-to-b from-sky-950/45 via-[#0B1426] to-[#080E1B] p-2 shadow-lg">
          <div className="mb-1.5 flex items-center justify-between border-b border-sky-400/20 px-1 pb-1">
            <span className="flex items-center gap-1 text-[11px] font-black text-sky-200">
              <BlueCrystalIcon className="h-3.5 w-3.5" />
              蓝色方 (5)
            </span>
            <span className="font-mono text-[9px] font-bold text-sky-400">BLUE</span>
          </div>

          <div className="space-y-1.5">
            {blueSlots.map((player, idx) => (
              <TeamSlotCard
                key={`blue-${idx}-${player?.id ?? 'empty'}`}
                team="blue"
                slotIndex={idx}
                player={player}
                isLobby={isLobby}
                isSelf={player?.id === clientId}
                isHost={player?.id === room.hostClientId}
                isLatest={
                  isRevealing &&
                  Boolean(drawResult) &&
                  drawResult?.revealOrder[revealedCount - 1]?.team === 'blue' &&
                  drawResult?.revealOrder[revealedCount - 1]?.slotIndex === idx
                }
              />
            ))}
          </div>
        </div>

        <div className="kpl-cut border border-rose-400/40 bg-gradient-to-b from-rose-950/45 via-[#180D1B] to-[#0D0A16] p-2 shadow-lg">
          <div className="mb-1.5 flex items-center justify-between border-b border-rose-400/20 px-1 pb-1">
            <span className="flex items-center gap-1 text-[11px] font-black text-rose-200">
              <RedCrystalIcon className="h-3.5 w-3.5" />
              红色方 (5)
            </span>
            <span className="font-mono text-[9px] font-bold text-rose-400">RED</span>
          </div>

          <div className="space-y-1.5">
            {redSlots.map((player, idx) => (
              <TeamSlotCard
                key={`red-${idx}-${player?.id ?? 'empty'}`}
                team="red"
                slotIndex={idx}
                player={player}
                isLobby={isLobby}
                isSelf={player?.id === clientId}
                isHost={player?.id === room.hostClientId}
                isLatest={
                  isRevealing &&
                  Boolean(drawResult) &&
                  drawResult?.revealOrder[revealedCount - 1]?.team === 'red' &&
                  drawResult?.revealOrder[revealedCount - 1]?.slotIndex === idx
                }
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function TeamSlotCard({
  team,
  slotIndex,
  player,
  isLobby,
  isSelf,
  isHost,
  isLatest,
}: {
  team: 'blue' | 'red';
  slotIndex: number;
  player: Player | null;
  isLobby: boolean;
  isSelf: boolean;
  isHost: boolean;
  isLatest: boolean;
}) {
  const floorTag = `${slotIndex + 1}L`;

  if (!player) {
    return (
      <div
        className={`kpl-cut-sm flex h-9 items-center justify-between border border-dashed px-2 ${
          team === 'blue'
            ? 'border-sky-500/25 bg-sky-950/20'
            : 'border-rose-500/25 bg-rose-950/20'
        }`}
      >
        <span className="font-mono text-[10px] font-bold text-slate-500">{floorTag}</span>
        <span className="text-[10px] text-slate-500">{isLobby ? '待分配' : '待落位'}</span>
      </div>
    );
  }

  const baseStyle =
    team === 'blue'
      ? isSelf
        ? 'border-amber-300/90 bg-gradient-to-r from-sky-500/30 via-[#152647] to-amber-400/20 shadow-[0_0_16px_rgba(245,215,127,0.3)]'
        : 'border-sky-400/50 bg-sky-950/60'
      : isSelf
        ? 'border-amber-300/90 bg-gradient-to-r from-rose-500/30 via-[#2E162B] to-amber-400/20 shadow-[0_0_16px_rgba(245,215,127,0.3)]'
        : 'border-rose-400/50 bg-rose-950/60';

  const flyAnim = team === 'blue' ? 'animate-fly-blue' : 'animate-fly-red';

  return (
    <div
      className={`kpl-cut-sm ${flyAnim} ${isLatest ? 'kpl-sweep' : ''} flex h-9 items-center justify-between gap-1 border px-1.5 ${baseStyle}`}
    >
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
        <span className="truncate text-[11px] font-extrabold text-slate-100">
          {player.name}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {isHost && <Crown className="h-3 w-3 text-amber-400" />}
        {player.isProxy && (
          <span className="rounded bg-slate-800/90 px-1 py-0.2 text-[8px] text-slate-300">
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
  );
}
