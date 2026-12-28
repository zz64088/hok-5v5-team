import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Crown,
  Eye,
  LogOut,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { getSavedNickname } from '../hooks/useRoomSocket';
import type { WechatUser } from '../hooks/useWechatAuth';
import type { Player, RoomState } from '../types';
import { PlayerAvatar } from './PlayerAvatar';

interface WaitingAreaProps {
  room: RoomState;
  clientId: string;
  isSuperHost: boolean;
  speakingPeerIds: string[];
  wxUser: WechatUser | null;
  wechatEnabled: boolean;
  onStartWechatAuth: () => void;
  onJoinSeat: (name: string) => void;
  onLeaveSeat: () => void;
  onAddProxyPlayer: (name: string) => void;
  onKickPlayer: (playerId: string) => void;
  onRenamePlayer: (playerId: string, name: string) => void;
  onTransferHost: (targetClientId: string) => void;
  onRevokeHost: () => void;
  onStartDraw: () => void;
  onStartHeroDraw: () => void;
  onRerollHeroDraw: () => void;
  onFinishLanePick: () => void;
  onRerollDraw: () => void;
  onBackToLobby: () => void;
}

export function WaitingArea({
  room,
  clientId,
  isSuperHost,
  speakingPeerIds,
  wxUser,
  wechatEnabled,
  onStartWechatAuth,
  onJoinSeat,
  onLeaveSeat,
  onAddProxyPlayer,
  onKickPlayer,
  onRenamePlayer,
  onTransferHost,
  onRevokeHost,
  onStartDraw,
  onStartHeroDraw,
  onRerollHeroDraw,
  onFinishLanePick,
  onRerollDraw,
  onBackToLobby,
}: WaitingAreaProps) {
  const [joinName, setJoinName] = useState<string>(() => getSavedNickname());
  const [proxyName, setProxyName] = useState<string>('');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [editingRename, setEditingRename] = useState<boolean>(false);
  const [renameValue, setRenameValue] = useState<string>('');
  const touchedRef = useRef(false);

  useEffect(() => {
    if (wxUser?.nickname && !touchedRef.current) {
      setJoinName(wxUser.nickname);
    }
  }, [wxUser]);

  const isHost = room.hostClientId === clientId;
  const canControl = isHost || isSuperHost;
  const isDrawing = room.status === 'drawing' || room.status === 'drawing_heroes';
  const isTeamReady = room.status === 'team_ready';

  useEffect(() => {
    setEditingRename(false);
    setRenameValue('');
  }, [selectedPlayerId]);

  useEffect(() => {
    if (!canControl || isDrawing) {
      setSelectedPlayerId(null);
      return;
    }
    if (
      selectedPlayerId &&
      !room.players.some(
        (p) => p.id === selectedPlayerId && (isSuperHost || p.id !== clientId)
      )
    ) {
      setSelectedPlayerId(null);
    }
  }, [canControl, isSuperHost, isDrawing, selectedPlayerId, room.players, clientId]);

  const selfPlayer = room.players.find((p) => p.id === clientId && !p.isProxy);
  const isSeated = Boolean(selfPlayer);
  const isFull = room.players.length >= room.maxPlayers;
  const remaining = room.maxPlayers - room.players.length;
  const isLobby = room.status === 'lobby';
  const isResult = room.status === 'result';

  const selectedPlayer = selectedPlayerId
    ? room.players.find((p) => p.id === selectedPlayerId) ?? null
    : null;

  // 在场状态统计：清晰区分真人在房、真人离线、房主代录
  const onlineRealCount = room.players.filter((p) => !p.isProxy && p.connected).length;
  const offlineRealCount = room.players.filter((p) => !p.isProxy && !p.connected).length;
  const proxyCount = room.players.filter((p) => p.isProxy).length;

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

  const getPlayerTeam = (playerId: string): 'blue' | 'red' | null => {
    if ((!isResult && !isTeamReady) || !room.drawResult) return null;
    if (room.drawResult.blueTeam.some((p) => p.id === playerId)) return 'blue';
    if (room.drawResult.redTeam.some((p) => p.id === playerId)) return 'red';
    return null;
  };

  const seats: (Player | null)[] = Array.from({ length: room.maxPlayers }, (_, idx) => {
    return room.players[idx] ?? null;
  });

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 pb-36 pt-3">
      {/* 等候区 2行 × 5列 赛事备战席（主界面零超级房主外露，极致隐蔽） */}
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 px-0.5">
          <div className="flex items-center gap-1.5">
            <h3 className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-slate-100">
              <Users className="h-3.5 w-3.5 text-amber-300" />
              备战席 ({room.players.length}/10)
            </h3>
            {room.players.length > 0 && (
              <div className="flex items-center gap-1 text-[9px] font-bold">
                <span className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  在房 {onlineRealCount}
                </span>
                {offlineRealCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-amber-500/45 bg-amber-950/60 px-1.5 py-0.5 text-amber-300">
                    <WifiOff className="h-2.5 w-2.5" />
                    离线 {offlineRealCount}
                  </span>
                )}
                {proxyCount > 0 && (
                  <span className="rounded border border-indigo-400/40 bg-indigo-500/15 px-1.5 py-0.5 text-indigo-200">
                    代录 {proxyCount}
                  </span>
                )}
              </div>
            )}
          </div>

          <span className="text-[10px] text-slate-400">
            {canControl && !isDrawing ? '点成员可改名/管房主' : '首位加入默认房主'}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {seats.map((player, index) => {
            const floorTag = `${index + 1}L`;
            if (!player) {
              return (
                <div
                  key={`empty-${index}`}
                  className="kpl-cut-sm flex h-[74px] flex-col items-center justify-center gap-0.5 border border-dashed border-slate-700/75 bg-[#0A1120]/60 px-1 text-center"
                >
                  <span className="font-mono text-[9px] font-bold text-slate-600">
                    {floorTag}
                  </span>
                  <span className="text-[10px] text-slate-500">空席</span>
                </div>
              );
            }

            const isSeatHost = player.id === room.hostClientId;
            const isSelf = player.id === clientId;
            const team = getPlayerTeam(player.id);
            const isSelected = selectedPlayerId === player.id;
            const isOffline = !player.isProxy && !player.connected;
            const voiceState = room.voicePeers?.find((v) => v.peerId === player.id);
            const isMicOpen = Boolean(voiceState?.micOn);
            const isSpeaking = speakingPeerIds.includes(player.id);
            const canManage = isSuperHost
              ? !isDrawing && !(isSelf && isHost)
              : isHost && !isSelf && !isDrawing;

            return (
              <button
                key={player.id}
                type="button"
                disabled={!canManage}
                onClick={() => {
                  if (!canManage) return;
                  setSelectedPlayerId((prev) => (prev === player.id ? null : player.id));
                }}
                className={`kpl-cut-sm relative flex h-[74px] min-w-0 flex-col items-center justify-between overflow-hidden border px-1 py-1 text-center transition ${
                  isSelected
                    ? 'border-amber-300 bg-amber-500/25 ring-1 ring-amber-300/70'
                    : isSpeaking
                      ? 'border-emerald-400 bg-emerald-950/45 ring-1 ring-emerald-400/75 shadow-[0_0_14px_rgba(52,211,153,0.4)]'
                      : isOffline
                        ? 'border-dashed border-amber-500/45 bg-[#090D18]/75 opacity-80'
                        : isSelf
                          ? 'border-amber-400/80 bg-gradient-to-b from-amber-500/22 to-[#0E1629] shadow-[0_0_12px_rgba(230,190,83,0.2)]'
                          : isSeatHost
                            ? 'border-amber-400/45 bg-[#121D36]'
                            : 'border-slate-700/85 bg-[#0E1629]'
                } ${canManage ? 'cursor-pointer active:scale-95' : 'cursor-default'}`}
              >
                {/* 第一行：明确清晰的在房/离线/代录状态标签 + 开麦/皇冠/我 */}
                <div className="flex w-full items-center justify-between gap-0.5">
                  {player.isProxy ? (
                    <span className="rounded bg-indigo-500/25 px-1 py-0.2 text-[8px] font-bold leading-tight text-indigo-200">
                      代录
                    </span>
                  ) : isOffline ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-950/90 px-1 py-0.2 text-[8px] font-bold leading-tight text-amber-300">
                      离线
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1 py-0.2 text-[8px] font-bold leading-tight text-emerald-300">
                      <span className="h-1 w-1 animate-pulse rounded-full bg-emerald-400" />
                      在线
                    </span>
                  )}

                  <span className="flex items-center gap-0.5">
                    {isMicOpen && (
                      <Mic
                        className={`h-2.5 w-2.5 ${
                          isSpeaking ? 'animate-bounce text-emerald-300' : 'text-emerald-400/85'
                        }`}
                      />
                    )}
                    {team && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          team === 'blue' ? 'bg-sky-400' : 'bg-rose-400'
                        }`}
                      />
                    )}
                    {isSeatHost && <Crown className="h-2.5 w-2.5 text-amber-400" />}
                    {isSelf && (
                      <span className="rounded bg-amber-400/35 px-0.5 text-[8px] font-black leading-tight text-amber-100">
                        我
                      </span>
                    )}
                  </span>
                </div>

                {/* 中间头像（离线时自动降饱和度视觉区分） */}
                <div className={isOffline ? 'grayscale opacity-70' : ''}>
                  <PlayerAvatar
                    name={player.name}
                    avatar={player.avatar}
                    size="sm"
                    tone={isSelf ? 'gold' : team ?? 'neutral'}
                  />
                </div>

                {/* 底部昵称 */}
                <span
                  className={`w-full truncate text-[10px] font-bold leading-tight ${
                    isOffline ? 'text-slate-400' : 'text-slate-100'
                  }`}
                >
                  {player.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* 房主点击成员后弹出的紧凑管理条 */}
        {canControl && selectedPlayer && !isDrawing && (
          <div className="kpl-cut-sm mt-2 border border-amber-400/45 bg-[#121D35] px-3 py-2">
            {editingRename ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = renameValue.trim();
                  if (!trimmed) return;
                  onRenamePlayer(selectedPlayer.id, trimmed);
                  setEditingRename(false);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  maxLength={12}
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  placeholder="输入新昵称"
                  className="kpl-cut-sm min-w-0 flex-1 border border-amber-400/50 bg-[#070C17] px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-amber-300"
                />
                <button
                  type="submit"
                  className="kpl-cut-sm gold-cta shrink-0 px-2.5 py-1 text-[11px] font-black"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRename(false)}
                  className="shrink-0 rounded px-1.5 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  取消
                </button>
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-amber-200">
                  管理【{selectedPlayer.name}】
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRenameValue(selectedPlayer.name);
                      setEditingRename(true);
                    }}
                    className="kpl-cut-sm inline-flex items-center gap-1 border border-sky-400/50 bg-sky-500/15 px-2 py-1 text-[11px] font-bold text-sky-200 active:scale-95"
                  >
                    <Pencil className="h-3 w-3" />
                    改名
                  </button>
                  {isSuperHost && selectedPlayer.id === room.hostClientId ? (
                    <button
                      type="button"
                      onClick={() => {
                        onRevokeHost();
                        setSelectedPlayerId(null);
                      }}
                      className="kpl-cut-sm inline-flex items-center gap-1 border border-amber-400/50 bg-amber-400/20 px-2 py-1 text-[11px] font-bold text-amber-100 active:scale-95"
                    >
                      <UserMinus className="h-3 w-3 text-amber-300" />
                      撤掉房主
                    </button>
                  ) : (
                    !selectedPlayer.isProxy &&
                    selectedPlayer.id !== room.hostClientId && (
                      <button
                        type="button"
                        onClick={() => {
                          onTransferHost(selectedPlayer.id);
                          setSelectedPlayerId(null);
                        }}
                        className="kpl-cut-sm inline-flex items-center gap-1 border border-amber-400/50 bg-amber-400/20 px-2 py-1 text-[11px] font-bold text-amber-100 active:scale-95"
                      >
                        <Crown className="h-3 w-3 text-amber-300" />
                        {isSuperHost ? '设为房主' : '转让房主'}
                      </button>
                    )
                  )}
                  {isLobby && selectedPlayer.id !== clientId && (
                    <button
                      type="button"
                      onClick={() => {
                        onKickPlayer(selectedPlayer.id);
                        setSelectedPlayerId(null);
                      }}
                      className="kpl-cut-sm inline-flex items-center gap-0.5 border border-rose-500/50 bg-rose-500/20 px-2 py-1 text-[11px] font-bold text-rose-200 active:scale-95"
                    >
                      <X className="h-3 w-3" />
                      移出
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedPlayerId(null)}
                    className="rounded px-1.5 py-1 text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 个人入座 / 身份条 */}
      {isSeated ? (
        <div className="kpl-cut-sm flex items-center justify-between border border-emerald-400/35 bg-emerald-950/30 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {selfPlayer && (
              <PlayerAvatar
                name={selfPlayer.name}
                avatar={selfPlayer.avatar}
                size="sm"
                tone="gold"
              />
            )}
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-bold text-emerald-100">
                {selfPlayer?.name}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                已在房内
              </span>
              {isHost && (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-400/40 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                  <Crown className="h-2.5 w-2.5 text-amber-300" />
                  房主
                </span>
              )}
            </div>
          </div>

          {isLobby && (
            <button
              type="button"
              onClick={onLeaveSeat}
              className="kpl-cut-sm flex shrink-0 items-center gap-1 border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-rose-400/50 hover:text-rose-200 active:scale-95"
            >
              <LogOut className="h-3 w-3" />
              退出席位
            </button>
          )}
        </div>
      ) : isFull || !isLobby ? (
        <div className="kpl-cut-sm flex items-center gap-2.5 border border-amber-400/35 bg-amber-950/25 px-3 py-2">
          <Eye className="h-4 w-4 shrink-0 text-amber-300" />
          <p className="text-[11px] font-medium text-amber-100">
            {isFull
              ? '10 人已满员 · 当前为观战席，可实时观看上方赛场抽签'
              : '抽签进行中或已出结果 · 当前为观战视角'}
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleJoinSubmit}
          className="kpl-cut gold-border-glow border bg-[#0E162B]/95 p-3 shadow-lg"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[11px] font-bold text-amber-200">
              <UserPlus className="h-3.5 w-3.5 text-amber-400" />
              {room.players.length === 0
                ? '首位加入自动成为房主 · 填名字进入备战席'
                : `输入名字加入备战席（还剩 ${remaining} 位）`}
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

          {wxUser && (
            <p className="mb-1.5 flex items-center gap-1 text-[10px] text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              已自动获取微信头像与昵称
            </p>
          )}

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
              placeholder="输入你的游戏昵称"
              className="kpl-cut-sm min-w-0 flex-1 border border-slate-700 bg-[#070C17] px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/75"
            />
            <button
              type="submit"
              className="kpl-cut-sm gold-cta shrink-0 px-3.5 py-2 text-xs font-black transition"
            >
              加入备战席
            </button>
          </div>
        </form>
      )}

      {/* 底部固定房主操作栏 */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-amber-400/30 bg-[#060A15]/95 px-4 pt-2.5 shadow-[0_-8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md">
        <div className="mx-auto max-w-md space-y-2">
          {isDrawing ? (
            <div className="py-2 text-center text-xs font-extrabold text-amber-200">
              {room.status === 'drawing_heroes'
                ? '⚔️ 第二轮 · 命运英雄抽选中，屏住呼吸看上方舞台...'
                : '⚡ 第一轮 · 5V5 阵营分配中，请看上方对阵台...'}
            </div>
          ) : canControl && isLobby ? (
            <>
              {!isFull && (
                <form onSubmit={handleProxySubmit} className="flex gap-2">
                  <input
                    type="text"
                    maxLength={12}
                    value={proxyName}
                    onChange={(e) => setProxyName(e.target.value)}
                    placeholder="帮群友代加/补位（输入昵称）"
                    className="kpl-cut-sm min-w-0 flex-1 border border-slate-700 bg-[#0C1426] px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-amber-400/70"
                  />
                  <button
                    type="submit"
                    className="kpl-cut-sm flex shrink-0 items-center gap-1 border border-amber-400/40 bg-amber-400/15 px-3 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-amber-400/25 active:scale-95"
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
                className={`kpl-cut flex w-full items-center justify-center gap-2 py-3 text-sm font-black tracking-wider transition ${
                  isFull
                    ? 'gold-cta kpl-sweep'
                    : 'cursor-not-allowed border border-slate-800 bg-slate-900 text-slate-500'
                }`}
              >
                <Swords className="h-4 w-4" />
                {isFull
                  ? room.options.randomHeroEnabled
                    ? '开始组队（第一轮分队）'
                    : '开始组队'
                  : `还差 ${remaining} 人满员开抽`}
              </button>
            </>
          ) : canControl && isTeamReady ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onBackToLobby}
                className="kpl-cut-sm flex items-center justify-center gap-1 border border-slate-700 bg-slate-900 px-3 py-3 text-xs font-bold text-slate-200 transition hover:border-slate-500 active:scale-95"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </button>
              <button
                type="button"
                onClick={onRerollDraw}
                className="kpl-cut-sm flex items-center justify-center gap-1 border border-sky-400/40 bg-sky-500/15 px-3 py-3 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 active:scale-95"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重分队
              </button>
              {room.options.randomHeroEnabled ? (
                <button
                  type="button"
                  onClick={onStartHeroDraw}
                  className="kpl-cut gold-cta kpl-sweep flex flex-1 items-center justify-center gap-1.5 py-3 text-xs font-black tracking-wide transition sm:text-sm"
                >
                  <Sparkles className="h-4 w-4" />
                  第二轮 · 开始抽英雄
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onFinishLanePick}
                  className="kpl-cut gold-cta kpl-sweep flex flex-1 items-center justify-center gap-1.5 py-3 text-xs font-black tracking-wide transition sm:text-sm"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  确认锁定分路
                </button>
              )}
            </div>
          ) : canControl && isResult ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onBackToLobby}
                className="kpl-cut-sm flex items-center justify-center gap-1 border border-slate-700 bg-slate-900 px-3.5 py-3 text-xs font-bold text-slate-200 transition hover:border-slate-500 active:scale-95"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置准备
              </button>
              {room.options.randomHeroEnabled && (
                <button
                  type="button"
                  onClick={onRerollHeroDraw}
                  className="kpl-cut-sm flex items-center justify-center gap-1 border border-amber-400/55 bg-amber-400/15 px-3 py-3 text-xs font-extrabold text-amber-200 transition hover:bg-amber-400/25 active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  重抽英雄
                </button>
              )}
              <button
                type="button"
                onClick={onRerollDraw}
                className="kpl-cut gold-cta kpl-sweep flex flex-1 items-center justify-center gap-1.5 py-3 text-xs font-black transition sm:text-sm"
              >
                <RefreshCw className="h-4 w-4" />
                重新组队
              </button>
            </div>
          ) : (
            <div className="py-1.5 text-center text-xs text-slate-400">
              {isTeamReady
                ? room.options.selfPickLaneEnabled
                  ? room.options.randomHeroEnabled
                    ? '请在上方选择本队分路，等待房主开启第二轮抽英雄...'
                    : '请在上方选择本队分路，等待房主锁定确认...'
                  : '第一轮分队完成，等待房主点击“第二轮 · 开始抽英雄”...'
                : isResult
                  ? '等待房主点击“重抽英雄”、“重新组队”或“重置准备”...'
                  : isFull
                    ? '10 人已满员，等待房主点击“开始组队”...'
                    : `等待群友集结满 10 人后由房主点击“开始组队”（当前 ${room.players.length}/10）`}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
