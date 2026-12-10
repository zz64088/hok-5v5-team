import { useEffect, useRef, useState } from 'react';
import {
  Crown,
  Eye,
  Flame,
  LogOut,
  Plus,
  Sparkles,
  Swords,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { getSavedNickname } from '../hooks/useRoomSocket';
import type { WechatUser } from '../hooks/useWechatAuth';
import type { Player, RoomState } from '../types';
import { PlayerAvatar } from './PlayerAvatar';

interface LobbyViewProps {
  room: RoomState;
  clientId: string;
  wxUser: WechatUser | null;
  wechatEnabled: boolean;
  onStartWechatAuth: () => void;
  onJoinSeat: (name: string) => void;
  onLeaveSeat: () => void;
  onAddProxyPlayer: (name: string) => void;
  onKickPlayer: (playerId: string) => void;
  onTransferHost: (targetClientId: string) => void;
  onStartDraw: () => void;
}

export function LobbyView({
  room,
  clientId,
  wxUser,
  wechatEnabled,
  onStartWechatAuth,
  onJoinSeat,
  onLeaveSeat,
  onAddProxyPlayer,
  onKickPlayer,
  onTransferHost,
  onStartDraw,
}: LobbyViewProps) {
  const [joinName, setJoinName] = useState<string>(() => getSavedNickname());
  const [proxyName, setProxyName] = useState<string>('');
  const touchedRef = useRef(false);

  useEffect(() => {
    if (wxUser?.nickname && !touchedRef.current) {
      setJoinName(wxUser.nickname);
    }
  }, [wxUser]);

  const isHost = room.hostClientId === clientId;
  const selfPlayer = room.players.find((p) => p.id === clientId && !p.isProxy);
  const isSeated = Boolean(selfPlayer);
  const isFull = room.players.length >= room.maxPlayers;
  const remaining = room.maxPlayers - room.players.length;

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinName.trim()) return;
    onJoinSeat(joinName.trim());
  };

  const handleProxySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!proxyName.trim()) return;
    onAddProxyPlayer(proxyName.trim());
    setProxyName('');
  };

  const seats: (Player | null)[] = Array.from({ length: room.maxPlayers }, (_, idx) => {
    return room.players[idx] ?? null;
  });

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3.5 px-4 pb-36 pt-3.5">
      {/* 备战集结能量条 */}
      <div
        className={`kpl-cut-sm border px-3.5 py-2.5 transition ${
          isFull
            ? 'gold-border-glow bg-gradient-to-r from-amber-500/15 via-[#131F3A] to-amber-500/15'
            : 'border-slate-800 bg-[#0B1324]/90'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-bold">
          <span className={`flex items-center gap-1.5 ${isFull ? 'text-amber-300' : 'text-slate-300'}`}>
            <Flame className={`h-3.5 w-3.5 ${isFull ? 'text-amber-400' : 'text-sky-400'}`} />
            {isFull ? '全员集结完毕 · 准备进入峡谷抽签' : `峡谷备战大厅 · 还差 ${remaining} 名召唤师`}
          </span>
          <span className="font-mono text-amber-300">{room.players.length}/10</span>
        </div>

        <div className="mt-2 grid grid-cols-10 gap-1">
          {Array.from({ length: 10 }, (_, idx) => {
            const filled = idx < room.players.length;
            return (
              <div
                key={idx}
                className={`h-1.5 rounded-xs transition-all duration-300 ${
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
      </div>

      {/* 个人身份与快速入座条 */}
      {isSeated ? (
        <div className="kpl-cut-sm flex items-center justify-between border border-emerald-400/30 bg-emerald-950/30 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {selfPlayer ? (
              <PlayerAvatar
                name={selfPlayer.name}
                avatar={selfPlayer.avatar}
                size="md"
                tone="gold"
              />
            ) : (
              <div className="kpl-cut-sm flex h-8 w-8 shrink-0 items-center justify-center bg-emerald-500/20 text-emerald-300">
                <UserCheck className="h-4 w-4" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                <span>已锁定出战席位</span>
                {isHost && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/40 bg-amber-400/15 px-1.5 py-0.5 text-[10px] text-amber-200">
                    <Crown className="h-2.5 w-2.5 text-amber-300" />
                    房主
                  </span>
                )}
              </div>
              <p className="truncate text-xs font-semibold text-slate-200">{selfPlayer?.name}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLeaveSeat}
            className="kpl-cut-sm flex shrink-0 items-center gap-1 border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200 active:scale-95"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出座位
          </button>
        </div>
      ) : isFull ? (
        <div className="kpl-cut-sm flex items-center gap-3 border border-amber-400/35 bg-amber-950/25 px-3.5 py-2.5">
          <div className="kpl-cut-sm flex h-8 w-8 shrink-0 items-center justify-center bg-amber-400/15 text-amber-300">
            <Eye className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-bold text-amber-200">OB 观战席 · 围观模式</p>
            <p className="text-[11px] text-slate-400">
              场上 10 个出战席位已满，可同步观看抽签仪式与对阵名单
            </p>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleJoinSubmit}
          className="kpl-cut gold-border-glow border bg-[#0E162B]/95 p-3.5 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
              <UserPlus className="h-3.5 w-3.5 text-amber-400" />
              填昵称立即上车（剩余 {remaining} 席）
            </span>
            {wechatEnabled && !wxUser && (
              <button
                type="button"
                onClick={onStartWechatAuth}
                className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200"
              >
                <Sparkles className="h-2.5 w-2.5" />
                微信授权
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {wxUser && (
              <PlayerAvatar name={wxUser.nickname} avatar={wxUser.avatar} size="md" tone="gold" />
            )}
            <input
              type="text"
              maxLength={12}
              value={joinName}
              onChange={(e) => {
                touchedRef.current = true;
                setJoinName(e.target.value);
              }}
              placeholder="输入你的召唤师昵称"
              className="kpl-cut-sm min-w-0 flex-1 border border-slate-700 bg-[#070C17] px-3 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/75"
            />
            <button
              type="submit"
              className="kpl-cut-sm gold-cta shrink-0 px-3.5 py-2.5 text-xs font-black transition"
            >
              立即上车占坑
            </button>
          </div>
        </form>
      )}

      {/* 1L ~ 10L 集结席位列表 */}
      <section>
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="text-xs font-extrabold tracking-wider text-slate-200">
            出战名单 ({room.players.length}/10)
          </h2>
          <span className="font-mono text-[10px] tracking-wider text-slate-500">
            1L - 10L DRAFT LOBBY
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {seats.map((player, index) => {
            const floorTag = `${index + 1}L`;
            if (!player) {
              return (
                <div
                  key={`empty-${index}`}
                  className="kpl-cut-sm flex h-[70px] flex-col justify-between border border-dashed border-slate-700/75 bg-[#0A1120]/65 px-3 py-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold text-slate-600">
                      {floorTag}
                    </span>
                    <span className="text-[10px] text-slate-600">待入座</span>
                  </div>
                  <p className="text-xs text-slate-500">等待召唤师...</p>
                </div>
              );
            }

            const isSeatHost = player.id === room.hostClientId;
            const isSelf = player.id === clientId;

            return (
              <div
                key={player.id}
                className={`kpl-cut-sm relative flex h-[70px] flex-col justify-between border px-2.5 py-2 transition ${
                  isSelf
                    ? 'border-amber-400/70 bg-gradient-to-br from-amber-500/20 via-[#14203C] to-[#0D1629] shadow-[0_0_16px_rgba(230,190,83,0.18)]'
                    : isSeatHost
                      ? 'border-amber-400/40 bg-[#111C34]'
                      : 'border-slate-700/80 bg-[#0E1629]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1">
                    <span
                      className={`rounded px-1 py-0.2 font-mono text-[10px] font-black ${
                        isSelf
                          ? 'bg-amber-400/25 text-amber-200'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {floorTag}
                    </span>
                    {!player.isProxy && (
                      <span
                        title={player.connected ? '在线' : '暂离/切后台'}
                        className={`h-1.5 w-1.5 rounded-full ${
                          player.connected ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                    )}
                    {isSeatHost && <Crown className="h-3.5 w-3.5 text-amber-400" />}
                    {player.isProxy && (
                      <span className="rounded bg-slate-700/90 px-1 py-0.2 text-[9px] font-medium text-slate-300">
                        代录
                      </span>
                    )}
                    {isSelf && (
                      <span className="rounded bg-amber-400/30 px-1 py-0.2 text-[9px] font-extrabold text-amber-100">
                        我
                      </span>
                    )}
                  </div>

                  {isHost && !isSelf && (
                    <div className="flex items-center gap-1">
                      {!player.isProxy && (
                        <button
                          type="button"
                          onClick={() => onTransferHost(player.id)}
                          title="移交房主"
                          className="flex h-5 w-5 items-center justify-center rounded bg-slate-800 text-amber-300/80 transition hover:bg-amber-400/20 hover:text-amber-300"
                        >
                          <Crown className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onKickPlayer(player.id)}
                        title="移出房间"
                        className="flex h-5 w-5 items-center justify-center rounded bg-slate-800 text-slate-400 transition hover:bg-rose-500/25 hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <PlayerAvatar
                    name={player.name}
                    avatar={player.avatar}
                    size="sm"
                    tone={isSelf ? 'gold' : 'neutral'}
                  />
                  <p className="truncate text-xs font-bold text-slate-100">{player.name}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 底部房主控制面板 */}
      {isHost ? (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-amber-400/25 bg-[#070B16]/95 px-4 pt-3 backdrop-blur-md">
          <div className="mx-auto max-w-md space-y-2.5">
            {!isFull && (
              <form onSubmit={handleProxySubmit} className="flex gap-2">
                <input
                  type="text"
                  maxLength={12}
                  value={proxyName}
                  onChange={(e) => setProxyName(e.target.value)}
                  placeholder="帮群友代加/补位（输入昵称）"
                  className="kpl-cut-sm min-w-0 flex-1 border border-slate-700 bg-[#0C1426] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/70"
                />
                <button
                  type="submit"
                  className="kpl-cut-sm flex shrink-0 items-center gap-1 border border-amber-400/40 bg-amber-400/15 px-3 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-400/25 active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5" />
                  代加
                </button>
              </form>
            )}

            <button
              type="button"
              disabled={!isFull}
              onClick={onStartDraw}
              className={`kpl-cut flex w-full items-center justify-center gap-2 py-3.5 text-sm font-black tracking-wider transition ${
                isFull
                  ? 'gold-cta kpl-sweep'
                  : 'cursor-not-allowed border border-slate-800 bg-slate-900 text-slate-500'
              }`}
            >
              <Swords className="h-4 w-4" />
              {isFull ? '开启 5V5 峡谷随机抽签' : `还差 ${remaining} 人满员开抽`}
            </button>
          </div>
        </div>
      ) : (
        <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-800/80 bg-[#070B16]/95 px-4 pt-3 text-center backdrop-blur-md">
          <div className="mx-auto max-w-md py-1.5 text-xs text-slate-400">
            {isFull
              ? '10 人已满员，等待房主点击“开启 5V5 峡谷随机抽签”...'
              : '等待召唤师集结满 10 人后由房主开启随机分组'}
          </div>
        </div>
      )}
    </div>
  );
}
