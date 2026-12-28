import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  HeroControlConfig,
  PairingControlConfig,
  RoomState,
  ServerMessage,
  VoiceSignalPayload,
} from '../types';

const CLIENT_ID_KEY = 'hok_5v5_client_id';
const NICKNAME_KEY = 'hok_5v5_nickname';
const DEFAULT_PAIRING_CONTROL: PairingControlConfig = {
  enabled: false,
  rules: [],
};
const DEFAULT_HERO_CONTROL: HeroControlConfig = {
  enabled: false,
  rules: [],
};

function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const created = createClientId();
    localStorage.setItem(CLIENT_ID_KEY, created);
    return created;
  } catch {
    return createClientId();
  }
}

export function getSavedNickname(): string {
  try {
    return localStorage.getItem(NICKNAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveNickname(name: string): void {
  try {
    localStorage.setItem(NICKNAME_KEY, name.trim());
  } catch {
    // 忽略无痕模式下的存储受限
  }
}

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

interface UseRoomSocketOptions {
  onError: (message: string, code?: string) => void;
  onAuthResult?: (role: 'host' | 'super_host' | 'none', message: string) => void;
  onPairingControlSaved?: (message: string) => void;
  onHeroControlSaved?: (message: string) => void;
  onVoiceSignal?: (fromPeerId: string, signal: VoiceSignalPayload) => void;
  onBinaryMessage?: (data: ArrayBuffer) => void;
}

export function useRoomSocket({
  onError,
  onAuthResult,
  onPairingControlSaved,
  onHeroControlSaved,
  onVoiceSignal,
  onBinaryMessage,
}: UseRoomSocketOptions) {
  const [clientId] = useState<string>(() => getOrCreateClientId());
  const [selfPlayerId, setSelfPlayerId] = useState<string>('');
  const [room, setRoom] = useState<RoomState | null>(null);
  const [isSuperHost, setIsSuperHost] = useState<boolean>(false);
  const [pairingControl, setPairingControl] = useState<PairingControlConfig>(
    DEFAULT_PAIRING_CONTROL
  );
  const [heroControl, setHeroControl] = useState<HeroControlConfig>(DEFAULT_HERO_CONTROL);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [serverTimeOffset, setServerTimeOffset] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingMessagesRef = useRef<ClientMessage[]>([]);
  const onErrorRef = useRef(onError);
  const onAuthResultRef = useRef(onAuthResult);
  const onPairingControlSavedRef = useRef(onPairingControlSaved);
  const onHeroControlSavedRef = useRef(onHeroControlSaved);
  const onVoiceSignalRef = useRef(onVoiceSignal);
  const onBinaryMessageRef = useRef(onBinaryMessage);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef<boolean>(false);

  onErrorRef.current = onError;
  onAuthResultRef.current = onAuthResult;
  onPairingControlSavedRef.current = onPairingControlSaved;
  onHeroControlSavedRef.current = onHeroControlSaved;
  onVoiceSignalRef.current = onVoiceSignal;
  onBinaryMessageRef.current = onBinaryMessage;

  const sendMessage = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return;
    }
    if (msg.type !== 'PING') {
      pendingMessagesRef.current.push(msg);
    }
  }, []);

  const sendBinary = useCallback((data: ArrayBuffer | Uint8Array) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 65536) {
      ws.send(data);
    }
  }, []);

  const connect = useCallback(() => {
    if (unmountedRef.current) return;
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptRef.current = 0;
      setConnectionStatus('connected');

      ws.send(
        JSON.stringify({
          type: 'JOIN_ROOM',
          clientId,
        } satisfies ClientMessage)
      );

      if (pendingMessagesRef.current.length > 0) {
        const queued = [...pendingMessagesRef.current];
        pendingMessagesRef.current = [];
        for (const msg of queued) {
          ws.send(JSON.stringify(msg));
        }
      }

      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
      }
      pingTimerRef.current = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'PING' } satisfies ClientMessage));
        }
      }, 25000);
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        onBinaryMessageRef.current?.(event.data);
        return;
      }
      if (typeof event.data !== 'string') {
        return;
      }
      let data: ServerMessage;
      try {
        data = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }

      if (data.type === 'ROOM_STATE') {
        setServerTimeOffset(data.serverTime - Date.now());
        setRoom(data.room);
        if (typeof data.selfPlayerId === 'string') {
          setSelfPlayerId(data.selfPlayerId);
        }
        const superFlag = Boolean(data.isSuperHost);
        setIsSuperHost(superFlag);
        if (superFlag && data.pairingControl) {
          setPairingControl(data.pairingControl);
        } else if (!superFlag) {
          setPairingControl(DEFAULT_PAIRING_CONTROL);
        }
        if (superFlag && data.heroControl) {
          setHeroControl(data.heroControl);
        } else if (!superFlag) {
          setHeroControl(DEFAULT_HERO_CONTROL);
        }
      } else if (data.type === 'AUTH_RESULT') {
        onAuthResultRef.current?.(data.role, data.message);
      } else if (data.type === 'PAIRING_CONTROL_SAVED') {
        setPairingControl(data.pairingControl);
        onPairingControlSavedRef.current?.(data.message);
      } else if (data.type === 'HERO_CONTROL_SAVED') {
        setHeroControl(data.heroControl);
        onHeroControlSavedRef.current?.(data.message);
      } else if (data.type === 'VOICE_SIGNAL') {
        onVoiceSignalRef.current?.(data.fromPeerId, data.signal);
      } else if (data.type === 'PONG') {
        setServerTimeOffset(data.serverTime - Date.now());
      } else if (data.type === 'ERROR') {
        onErrorRef.current(data.message, data.code);
      }
    };

    ws.onclose = () => {
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      wsRef.current = null;
      if (unmountedRef.current) return;

      setConnectionStatus('reconnecting');
      const delay = Math.min(1000 * 2 ** reconnectAttemptRef.current, 10000);
      reconnectAttemptRef.current += 1;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        connect();
      }, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [clientId]);

  useEffect(() => {
    unmountedRef.current = false;
    connect();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED) {
          reconnectAttemptRef.current = 0;
          connect();
        } else if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'JOIN_ROOM',
              clientId,
            } satisfies ClientMessage)
          );
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unmountedRef.current = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
      wsRef.current?.close();
    };
  }, [clientId, connect]);

  return {
    clientId,
    selfPlayerId,
    room,
    isSuperHost,
    pairingControl,
    heroControl,
    connectionStatus,
    serverTimeOffset,
    sendMessage,
    sendBinary,
  };
}
