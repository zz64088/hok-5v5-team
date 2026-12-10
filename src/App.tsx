import { useCallback, useEffect, useRef, useState } from 'react';
import { DrawStage } from './components/DrawStage';
import { HomeView } from './components/HomeView';
import { LobbyView } from './components/LobbyView';
import { RoomHeader } from './components/RoomHeader';
import { Toast, type ToastData } from './components/Toast';
import { saveNickname, useRoomSocket } from './hooks/useRoomSocket';
import { useWechatAuth } from './hooks/useWechatAuth';
import { getSavedMuteState, saveMuteState, unlockAudio } from './utils/soundFx';

function getInitialRoomIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room')?.trim().toUpperCase();
    return code || null;
  } catch {
    return null;
  }
}

function syncRoomUrl(roomId: string | null): void {
  try {
    const url = new URL(window.location.href);
    if (roomId) {
      url.searchParams.set('room', roomId);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // 忽略 URL 更新异常
  }
}

export function App() {
  const [activeRoomId, setActiveRoomId] = useState<string | null>(() =>
    getInitialRoomIdFromUrl()
  );
  const [muted, setMuted] = useState<boolean>(() => getSavedMuteState());
  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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
    (message: string, code?: string) => {
      showToast('error', message);
      if (code === 'ROOM_NOT_FOUND') {
        setActiveRoomId(null);
        syncRoomUrl(null);
      }
    },
    [showToast]
  );

  const {
    clientId,
    room,
    connectionStatus,
    serverTimeOffset,
    sendMessage,
    clearRoom,
  } = useRoomSocket({
    activeRoomId,
    onError: handleSocketError,
  });

  useEffect(() => {
    if (room && room.roomId !== activeRoomId) {
      setActiveRoomId(room.roomId);
      syncRoomUrl(room.roomId);
    }
  }, [room, activeRoomId]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    saveMuteState(next);
    if (!next) {
      unlockAudio();
      showToast('success', '已开启抽签音效');
    } else {
      showToast('success', '已静音');
    }
  };

  const handleCreateRoom = (name: string) => {
    unlockAudio();
    saveNickname(name);
    sendMessage({
      type: 'CREATE_ROOM',
      clientId,
      name,
      avatar: wxUser?.avatar,
    });
  };

  const handleJoinRoomByCode = (code: string) => {
    unlockAudio();
    const normalized = code.trim().toUpperCase();
    setActiveRoomId(normalized);
    syncRoomUrl(normalized);
  };

  const handleExitView = () => {
    setActiveRoomId(null);
    clearRoom();
    syncRoomUrl(null);
  };

  const handleJoinSeat = (name: string) => {
    if (!room) return;
    unlockAudio();
    saveNickname(name);
    sendMessage({
      type: 'JOIN_SEAT',
      roomId: room.roomId,
      clientId,
      name,
      avatar: wxUser?.avatar,
    });
  };

  const handleLeaveSeat = () => {
    if (!room) return;
    sendMessage({ type: 'LEAVE_SEAT', roomId: room.roomId, clientId });
  };

  const handleAddProxyPlayer = (name: string) => {
    if (!room) return;
    unlockAudio();
    sendMessage({ type: 'ADD_PROXY_PLAYER', roomId: room.roomId, clientId, name });
  };

  const handleKickPlayer = (playerId: string) => {
    if (!room) return;
    sendMessage({ type: 'KICK_PLAYER', roomId: room.roomId, clientId, playerId });
  };

  const handleTransferHost = (targetClientId: string) => {
    if (!room) return;
    sendMessage({ type: 'TRANSFER_HOST', roomId: room.roomId, clientId, targetClientId });
    showToast('success', '已移交房主权限');
  };

  const handleStartDraw = () => {
    if (!room) return;
    unlockAudio();
    sendMessage({ type: 'START_DRAW', roomId: room.roomId, clientId });
  };

  const handleReroll = () => {
    if (!room) return;
    unlockAudio();
    sendMessage({ type: 'REROLL_DRAW', roomId: room.roomId, clientId });
  };

  const handleBackToLobby = () => {
    if (!room) return;
    sendMessage({ type: 'BACK_TO_LOBBY', roomId: room.roomId, clientId });
  };

  const handleCopyInvite = (success: boolean) => {
    if (success) {
      showToast('success', '邀请链接已复制，快发到微信群召集召唤师');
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

      {!room && !activeRoomId && (
        <HomeView
          connected={connectionStatus === 'connected'}
          wxUser={wxUser}
          wechatEnabled={wechatEnabled}
          onStartWechatAuth={startWechatAuth}
          onCreateRoom={handleCreateRoom}
          onJoinRoomByCode={handleJoinRoomByCode}
        />
      )}

      {!room && activeRoomId && (
        <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-4 text-center">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-amber-400/30 border-t-amber-300" />
          <p className="text-sm font-bold text-amber-200">
            正在进入王者峡谷房间{' '}
            <span className="font-mono tracking-widest">{activeRoomId}</span>...
          </p>
          <button
            type="button"
            onClick={handleExitView}
            className="kpl-cut-sm mt-2 border border-slate-700 bg-slate-900 px-4 py-2 text-xs text-slate-300"
          >
            返回首页
          </button>
        </div>
      )}

      {room && (
        <>
          <RoomHeader
            room={room}
            connectionStatus={connectionStatus}
            muted={muted}
            onToggleMute={handleToggleMute}
            onCopyInvite={handleCopyInvite}
            onExitView={handleExitView}
          />

          {room.status === 'lobby' ? (
            <LobbyView
              room={room}
              clientId={clientId}
              wxUser={wxUser}
              wechatEnabled={wechatEnabled}
              onStartWechatAuth={startWechatAuth}
              onJoinSeat={handleJoinSeat}
              onLeaveSeat={handleLeaveSeat}
              onAddProxyPlayer={handleAddProxyPlayer}
              onKickPlayer={handleKickPlayer}
              onTransferHost={handleTransferHost}
              onStartDraw={handleStartDraw}
            />
          ) : (
            <DrawStage
              room={room}
              clientId={clientId}
              serverTimeOffset={serverTimeOffset}
              muted={muted}
              onReroll={handleReroll}
              onBackToLobby={handleBackToLobby}
              onCopyReport={handleCopyReport}
            />
          )}
        </>
      )}
    </div>
  );
}

export default App;
