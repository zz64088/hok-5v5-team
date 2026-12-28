import { useCallback, useRef, useState } from 'react';
import { ArenaStage } from './components/ArenaStage';
import { GameOptionsBar } from './components/GameOptionsBar';
import { HostPasswordModal } from './components/HostPasswordModal';
import { RoomHeader } from './components/RoomHeader';
import { Toast, type ToastData } from './components/Toast';
import { WaitingArea } from './components/WaitingArea';
import { saveNickname, useRoomSocket } from './hooks/useRoomSocket';
import { useVoiceChat } from './hooks/useVoiceChat';
import { useWechatAuth } from './hooks/useWechatAuth';
import type {
  GameOptions,
  HeroControlConfig,
  LaneId,
  PairingControlConfig,
  VoiceSignalPayload,
} from './types';
import {
  getSavedMuteState,
  playLaneLock,
  playSeatJoin,
  playUiToggle,
  saveMuteState,
  unlockAudio,
} from './utils/soundFx';

export function App() {
  const [muted, setMuted] = useState<boolean>(() => getSavedMuteState());
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const voiceSignalHandlerRef = useRef<
    ((fromPeerId: string, signal: VoiceSignalPayload) => void) | null
  >(null);

  const { wechatEnabled, wxUser, startWechatAuth } = useWechatAuth();

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), type, message });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2800);
  }, []);

  const handleSocketError = useCallback(
    (message: string) => {
      showToast('error', message);
    },
    [showToast]
  );

  const handleAuthResult = useCallback(
    (role: 'host' | 'super_host' | 'none', message: string) => {
      if (role !== 'super_host') {
        setAuthModalOpen(false);
      }
      showToast('success', message);
    },
    [showToast]
  );

  const handleControlSaved = useCallback(
    (message: string) => {
      showToast('success', message);
    },
    [showToast]
  );

  const handleVoiceSignalBridge = useCallback(
    (fromPeerId: string, signal: VoiceSignalPayload) => {
      voiceSignalHandlerRef.current?.(fromPeerId, signal);
    },
    []
  );

  const {
    clientId,
    selfPlayerId,
    room,
    isSuperHost,
    pairingControl,
    heroControl,
    connectionStatus,
    serverTimeOffset,
    sendMessage,
  } = useRoomSocket({
    onError: handleSocketError,
    onAuthResult: handleAuthResult,
    onPairingControlSaved: handleControlSaved,
    onHeroControlSaved: handleControlSaved,
    onVoiceSignal: handleVoiceSignalBridge,
  });

  const {
    micOn,
    speakerOn,
    micBusy,
    speakingPeerIds,
    toggleMic,
    toggleSpeaker,
    handleVoiceSignal,
  } = useVoiceChat({
    clientId,
    selfPeerId: selfPlayerId,
    voicePeers: room?.voicePeers ?? [],
    sendMessage,
    onToast: showToast,
  });

  voiceSignalHandlerRef.current = (fromPeerId, signal) => {
    void handleVoiceSignal(fromPeerId, signal);
  };

  const canControl = Boolean(room && (room.hostClientId === selfPlayerId || isSuperHost));

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    saveMuteState(next);
    if (!next) {
      unlockAudio();
      playUiToggle(true, false);
      showToast('success', '已开启赛事音效');
    } else {
      showToast('success', '已静音赛事音效');
    }
  };

  const handleToggleMicClick = () => {
    unlockAudio();
    playUiToggle(!micOn, muted);
    void toggleMic();
  };

  const handleToggleSpeakerClick = () => {
    unlockAudio();
    playUiToggle(!speakerOn, muted);
    toggleSpeaker();
  };

  const handleJoinSeat = (name: string) => {
    unlockAudio();
    playSeatJoin(muted);
    saveNickname(name);
    sendMessage({
      type: 'JOIN_SEAT',
      clientId,
      name,
      avatar: wxUser?.avatar,
    });
  };

  const handleLeaveSeat = () => {
    sendMessage({ type: 'LEAVE_SEAT', clientId });
  };

  const handleAddProxyPlayer = (name: string) => {
    unlockAudio();
    playSeatJoin(muted);
    sendMessage({ type: 'ADD_PROXY_PLAYER', clientId, name });
  };

  const handleKickPlayer = (playerId: string) => {
    sendMessage({ type: 'KICK_PLAYER', clientId, playerId });
  };

  const handleRenamePlayer = (playerId: string, name: string) => {
    sendMessage({ type: 'RENAME_PLAYER', clientId, playerId, name });
  };

  const handleTransferHost = (targetClientId: string) => {
    sendMessage({ type: 'TRANSFER_HOST', clientId, targetClientId });
    showToast('success', '已更新页面房主');
  };

  const handleRevokeHost = () => {
    sendMessage({ type: 'REVOKE_HOST', clientId });
    showToast('success', '已撤掉当前页面房主');
  };

  const handleSubmitPassword = (password: string) => {
    sendMessage({ type: 'AUTH_HOST_PASSWORD', clientId, password });
  };

  const handleClearSuperHost = () => {
    sendMessage({ type: 'CLEAR_SUPER_HOST', clientId });
  };

  const handleUpdatePairingControl = (config: PairingControlConfig) => {
    sendMessage({ type: 'UPDATE_PAIRING_CONTROL', clientId, config });
  };

  const handleUpdateHeroControl = (config: HeroControlConfig) => {
    sendMessage({ type: 'UPDATE_HERO_CONTROL', clientId, config });
  };

  const handleUpdateGameOptions = (options: GameOptions) => {
    unlockAudio();
    const anyChangedOn =
      room &&
      ((options.randomHeroEnabled && !room.options.randomHeroEnabled) ||
        (options.uniqueLanePerTeam && !room.options.uniqueLanePerTeam) ||
        (options.selfPickLaneEnabled && !room.options.selfPickLaneEnabled) ||
        (options.allowMultiLaneHero && !room.options.allowMultiLaneHero));
    playUiToggle(Boolean(anyChangedOn), muted);
    sendMessage({ type: 'UPDATE_GAME_OPTIONS', clientId, options });
  };

  const handlePickLane = (lane: LaneId | null, targetPlayerId?: string) => {
    unlockAudio();
    if (lane) {
      playLaneLock(muted);
    } else {
      playUiToggle(false, muted);
    }
    sendMessage({ type: 'PICK_LANE', clientId, lane, targetPlayerId });
  };

  const handleStartDraw = () => {
    unlockAudio();
    sendMessage({ type: 'START_DRAW', clientId });
  };

  const handleStartHeroDraw = () => {
    unlockAudio();
    sendMessage({ type: 'START_HERO_DRAW', clientId });
  };

  const handleRerollHeroDraw = () => {
    unlockAudio();
    sendMessage({ type: 'REROLL_HERO_DRAW', clientId });
  };

  const handleFinishLanePick = () => {
    sendMessage({ type: 'FINISH_LANE_PICK', clientId });
  };

  const handleRerollDraw = () => {
    unlockAudio();
    sendMessage({ type: 'REROLL_DRAW', clientId });
  };

  const handleBackToLobby = () => {
    sendMessage({ type: 'BACK_TO_LOBBY', clientId });
  };

  const handleCopyInvite = (success: boolean) => {
    if (success) {
      showToast('success', '组队链接已复制，快发到微信群召集召唤师');
    } else {
      showToast('error', '复制失败，请长按浏览器地址栏复制链接');
    }
  };

  const handleCopyReport = (success: boolean) => {
    if (success) {
      showToast('success', '对阵战报已复制，快去微信群粘贴通知开房');
    } else {
      showToast('error', '复制战报失败，请手动截图转发群内');
    }
  };

  return (
    <div className="arena-bg min-h-dvh text-slate-100">
      <Toast toast={toast} />

      <HostPasswordModal
        open={authModalOpen}
        isSuperHost={isSuperHost}
        hostClientId={room?.hostClientId ?? ''}
        isAnimating={room?.status === 'drawing' || room?.status === 'drawing_heroes'}
        pairingControl={pairingControl}
        heroControl={heroControl}
        players={room?.players ?? []}
        onClose={() => setAuthModalOpen(false)}
        onSubmitPassword={handleSubmitPassword}
        onClearSuperHost={handleClearSuperHost}
        onRevokeHost={handleRevokeHost}
        onUpdatePairingControl={handleUpdatePairingControl}
        onUpdateHeroControl={handleUpdateHeroControl}
      />

      {!room ? (
        <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-amber-400/30 border-t-amber-300" />
          <p className="text-sm font-bold text-amber-200">
            正在连接王者 5V5 峡谷赛场...
          </p>
        </div>
      ) : (
        <>
          <RoomHeader
            room={room}
            connectionStatus={connectionStatus}
            muted={muted}
            micOn={micOn}
            speakerOn={speakerOn}
            micBusy={micBusy}
            speakingPeerIds={speakingPeerIds}
            onToggleMute={handleToggleMute}
            onToggleMic={handleToggleMicClick}
            onToggleSpeaker={handleToggleSpeakerClick}
            onOpenHostAuth={() => setAuthModalOpen(true)}
            onCopyInvite={handleCopyInvite}
          />

          <ArenaStage
            room={room}
            clientId={selfPlayerId}
            canControl={canControl}
            serverTimeOffset={serverTimeOffset}
            muted={muted}
            onPickLane={handlePickLane}
            onCopyReport={handleCopyReport}
          />

          <GameOptionsBar
            options={room.options}
            status={room.status}
            canControl={canControl}
            onUpdateOptions={handleUpdateGameOptions}
          />

          <WaitingArea
            room={room}
            clientId={selfPlayerId}
            isSuperHost={isSuperHost}
            speakingPeerIds={speakingPeerIds}
            wxUser={wxUser}
            wechatEnabled={wechatEnabled}
            onStartWechatAuth={startWechatAuth}
            onJoinSeat={handleJoinSeat}
            onLeaveSeat={handleLeaveSeat}
            onAddProxyPlayer={handleAddProxyPlayer}
            onKickPlayer={handleKickPlayer}
            onRenamePlayer={handleRenamePlayer}
            onTransferHost={handleTransferHost}
            onRevokeHost={handleRevokeHost}
            onStartDraw={handleStartDraw}
            onStartHeroDraw={handleStartHeroDraw}
            onRerollHeroDraw={handleRerollHeroDraw}
            onFinishLanePick={handleFinishLanePick}
            onRerollDraw={handleRerollDraw}
            onBackToLobby={handleBackToLobby}
          />
        </>
      )}
    </div>
  );
}

export default App;
