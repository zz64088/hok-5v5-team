import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  RefreshCw,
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

interface DrawStageProps {
  room: RoomState;
  clientId: string;
  serverTimeOffset: number;
  muted: boolean;
  onReroll: () => void;
  onBackToLobby: () => void;
  onCopyReport: (success: boolean) => void;
}

const SHUFFLE_PHASE_MS = 900;
const REVEAL_STEP_MS = 250;

export function DrawStage({
  room,
  clientId,
  serverTimeOffset,
  muted,
  onReroll,
  onBackToLobby,
  onCopyReport,
}: DrawStageProps) {
  const drawResult = room.drawResult as DrawResult | null;
  const isHost = room.hostClientId === clientId;

  const [revealedCount, setRevealedCount] = useState<number>(() =>
    room.status === 'result' ? 10 : 0
  );
  const [tickerIndex, setTickerIndex] = useState<number>(0);
  const [copiedReport, setCopiedReport] = useState<boolean>(false);

  const lastSoundRevealRef = useRef<number>(0);
  const lastSoundDrawIdRef = useRef<string>('');
  const impactPlayedDrawIdRef = useRef<string>('');

  useEffect(() => {
    if (!drawResult) return;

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
    if (!drawResult) {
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
        broadcast = `⚡【${player.name}】锁定 ${
          item.team === 'blue' ? '蓝色方' : '红色方'
        } · ${item.slotIndex + 1}L`;
      }
    }
    return { blueSlots: blue, redSlots: red, latestBroadcast: broadcast };
  }, [drawResult, revealedCount]);

  if (!drawResult) return null;

  const isShuffling = room.status === 'drawing' && revealedCount === 0;
  const isRevealing = room.status === 'drawing' && revealedCount > 0;
  const isFinished = room.status === 'result';

  const tickerPlayer =
    room.players.length > 0 ? room.players[tickerIndex % room.players.length] : null;

  const blueIndex = drawResult.blueTeam.findIndex((p) => p.id === clientId);
  const redIndex = drawResult.redTeam.findIndex((p) => p.id === clientId);
  const myTeam = blueIndex !== -1 ? 'blue' : redIndex !== -1 ? 'red' : null;
  const myFloor = blueIndex !== -1 ? blueIndex + 1 : redIndex !== -1 ? redIndex + 1 : null;

  const roundLabel = String(Math.max(1, room.roundCount || 1)).padStart(2, '0');

  const handleCopyReport = async () => {
    const blueText = drawResult.blueTeam
      .map((p, idx) => `${idx + 1}L ${p.name}`)
      .join('\n');
    const redText = drawResult.redTeam
      .map((p, idx) => `${idx + 1}L ${p.name}`)
      .join('\n');
    const report = [
      `🏆 王者5V5内战 · GAME ${roundLabel}（房间 #${room.roomId}）`,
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
    <div className="mx-auto flex w-full max-w-md flex-col gap-3.5 px-4 pb-32 pt-3.5">
      {/* 赛事转播风格对阵头牌 */}
      <div className="kpl-cut relative overflow-hidden border border-amber-400/35 bg-gradient-to-b from-[#152240] via-[#0C1426] to-[#080D19] px-4 py-4 text-center shadow-2xl">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-sky-400/60 via-amber-300 to-rose-400/60" />

        {/* 局数标签 */}
        <div className="mb-2.5 inline-flex items-center gap-1.5 rounded border border-amber-400/35 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-black tracking-widest text-amber-200">
          <Trophy className="h-3 w-3 text-amber-300" />
          王者 5V5 内战 · GAME {roundLabel}
        </div>

        {isShuffling ? (
          <div className="flex flex-col items-center py-2">
            <div className="relative flex h-20 w-20 items-center justify-center">
              <div className="animate-spin-slow absolute inset-0 rounded-full border-2 border-dashed border-amber-400/75" />
              <div className="animate-spin-reverse absolute inset-2 rounded-full border-2 border-sky-400/70 border-t-rose-500" />
              <KplHonorCrest className="h-10 w-10" />
            </div>
            <p className="kpl-gold-text mt-3 text-base font-black italic tracking-wider">
              正在同步分配峡谷阵营...
            </p>
            <div className="kpl-cut-sm mt-2 inline-flex items-center gap-1.5 border border-amber-400/35 bg-slate-950/90 px-4 py-1 text-xs font-bold text-amber-100">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>{tickerPlayer?.name || '命运洗牌中'}</span>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center justify-center gap-4">
              <div className="flex items-center gap-2 text-right">
                <div>
                  <p className="font-mono text-[10px] font-black tracking-widest text-sky-400">
                    BLUE SIDE
                  </p>
                  <p className="text-base font-black text-sky-100">蓝色方</p>
                </div>
                <BlueCrystalIcon className="h-6 w-6 shrink-0" />
              </div>

              <div className="relative flex h-11 w-11 items-center justify-center">
                {isFinished && (
                  <div className="animate-kpl-shockwave absolute inset-0 rounded-full border border-amber-300/60" />
                )}
                <div className="kpl-cut-sm animate-vs-pulse flex h-10 w-10 items-center justify-center border border-amber-300/70 bg-gradient-to-b from-amber-400/30 to-amber-600/20 font-black italic text-amber-200 shadow-lg">
                  VS
                </div>
              </div>

              <div className="flex items-center gap-2 text-left">
                <RedCrystalIcon className="h-6 w-6 shrink-0" />
                <div>
                  <p className="font-mono text-[10px] font-black tracking-widest text-rose-400">
                    RED SIDE
                  </p>
                  <p className="text-base font-black text-rose-100">红色方</p>
                </div>
              </div>
            </div>

            <div className="mt-3">
              {isRevealing ? (
                <div className="kpl-cut-sm inline-flex items-center gap-1.5 border border-amber-400/35 bg-slate-950/80 px-3 py-1 text-xs font-bold text-amber-200">
                  <span>{latestBroadcast || `翻牌锁定中 (${revealedCount}/10)`}</span>
                </div>
              ) : myTeam && myFloor ? (
                <div
                  className={`kpl-cut-sm inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-extrabold ${
                    myTeam === 'blue'
                      ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                      : 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  }`}
                >
                  <Swords className="h-3.5 w-3.5 text-amber-300" />
                  <span>
                    全军出击！本局你将在【{myTeam === 'blue' ? '蓝色方' : '红色方'} ·{' '}
                    {myFloor}L】出战
                  </span>
                </div>
              ) : (
                <p className="text-xs font-bold text-amber-200">
                  全军出击！5V5 峡谷分队已就绪
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 蓝红两队 1L-5L 对阵面板 */}
      <div className="grid grid-cols-2 gap-3">
        {/* 蓝色方 */}
        <div className="kpl-cut border border-sky-400/40 bg-gradient-to-b from-sky-950/45 via-[#0B1426] to-[#080E1B] p-2.5 shadow-lg">
          <div className="mb-2 flex items-center justify-between border-b border-sky-400/25 px-1 pb-1.5">
            <span className="flex items-center gap-1 text-xs font-black text-sky-200">
              <BlueCrystalIcon className="h-3.5 w-3.5" />
              蓝色方 (5)
            </span>
            <span className="font-mono text-[10px] font-bold text-sky-400">BLUE</span>
          </div>

          <div className="space-y-2">
            {blueSlots.map((player, idx) => (
              <TeamSlotCard
                key={`blue-${idx}-${player?.id ?? 'empty'}`}
                team="blue"
                slotIndex={idx}
                player={player}
                isSelf={player?.id === clientId}
                isHost={player?.id === room.hostClientId}
                isLatest={
                  isRevealing &&
                  drawResult.revealOrder[revealedCount - 1]?.team === 'blue' &&
                  drawResult.revealOrder[revealedCount - 1]?.slotIndex === idx
                }
              />
            ))}
          </div>
        </div>

        {/* 红色方 */}
        <div className="kpl-cut border border-rose-400/40 bg-gradient-to-b from-rose-950/45 via-[#180D1B] to-[#0D0A16] p-2.5 shadow-lg">
          <div className="mb-2 flex items-center justify-between border-b border-rose-400/25 px-1 pb-1.5">
            <span className="flex items-center gap-1 text-xs font-black text-rose-200">
              <RedCrystalIcon className="h-3.5 w-3.5" />
              红色方 (5)
            </span>
            <span className="font-mono text-[10px] font-bold text-rose-400">RED</span>
          </div>

          <div className="space-y-2">
            {redSlots.map((player, idx) => (
              <TeamSlotCard
                key={`red-${idx}-${player?.id ?? 'empty'}`}
                team="red"
                slotIndex={idx}
                player={player}
                isSelf={player?.id === clientId}
                isHost={player?.id === room.hostClientId}
                isLatest={
                  isRevealing &&
                  drawResult.revealOrder[revealedCount - 1]?.team === 'red' &&
                  drawResult.revealOrder[revealedCount - 1]?.slotIndex === idx
                }
              />
            ))}
          </div>
        </div>
      </div>

      {/* 底部操作栏 */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-amber-400/25 bg-[#070B16]/95 px-4 pt-3 backdrop-blur-md">
        <div className="mx-auto max-w-md">
          {!isFinished ? (
            <div className="py-2 text-center text-xs font-bold tracking-wide text-amber-300">
              全员同步抽签仪式中，请稍候...
            </div>
          ) : isHost ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onBackToLobby}
                className="kpl-cut-sm flex items-center justify-center gap-1 border border-slate-700 bg-slate-900 px-3 py-3.5 text-xs font-bold text-slate-200 transition hover:border-slate-500 active:scale-95"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                大厅
              </button>
              <button
                type="button"
                onClick={handleCopyReport}
                className="kpl-cut-sm flex items-center justify-center gap-1 border border-sky-400/45 bg-sky-500/15 px-3 py-3.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 active:scale-95"
              >
                {copiedReport ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制战报
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onReroll}
                className="kpl-cut gold-cta kpl-sweep flex flex-1 items-center justify-center gap-1.5 py-3.5 text-sm font-black transition"
              >
                <RefreshCw className="h-4 w-4" />
                再抽一局
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-400">
                等待房主发起下一轮抽签或返回大厅
              </span>
              <button
                type="button"
                onClick={handleCopyReport}
                className="kpl-cut-sm flex shrink-0 items-center gap-1 border border-sky-400/45 bg-sky-500/15 px-3.5 py-2.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 active:scale-95"
              >
                {copiedReport ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    复制战报
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TeamSlotCard({
  team,
  slotIndex,
  player,
  isSelf,
  isHost,
  isLatest,
}: {
  team: 'blue' | 'red';
  slotIndex: number;
  player: Player | null;
  isSelf: boolean;
  isHost: boolean;
  isLatest: boolean;
}) {
  const floorTag = `${slotIndex + 1}L`;

  if (!player) {
    return (
      <div
        className={`kpl-cut-sm flex h-12 items-center justify-between border border-dashed px-2.5 ${
          team === 'blue'
            ? 'border-sky-500/25 bg-sky-950/20'
            : 'border-rose-500/25 bg-rose-950/20'
        }`}
      >
        <span className="font-mono text-[10px] font-bold text-slate-500">{floorTag}</span>
        <span className="text-[11px] text-slate-500">待锁定</span>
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

  return (
    <div
      className={`kpl-cut-sm animate-kpl-lock ${isLatest ? 'kpl-sweep' : ''} flex h-12 items-center justify-between gap-1.5 border px-2 ${baseStyle}`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          className={`flex h-5 shrink-0 items-center justify-center rounded px-1 font-mono text-[9px] font-black ${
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
        <span className="truncate text-xs font-extrabold text-slate-100">
          {player.name}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {isHost && <Crown className="h-3 w-3 text-amber-400" />}
        {player.isProxy && (
          <span className="rounded bg-slate-800/90 px-1 py-0.2 text-[9px] text-slate-300">
            代
          </span>
        )}
        {isSelf && (
          <span className="rounded bg-amber-400/35 px-1 py-0.2 text-[9px] font-black text-amber-100">
            我
          </span>
        )}
      </div>
    </div>
  );
}
