import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, RoomState, ServerMessage } from '../types';

const CLIENT_ID_KEY = 'hok_5v5_client_id';
const NICKNAME_KEY = 'hok_5v5_nickname';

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
  activeRoomId: string | null;
  onError: (message: string, code?: string) => void;
}

export function useRoomSocket({ activeRoomId, onError }: UseRoomSocketOptions) {
  const [clientId] = useState<string>(() => getOrCreateClientId());
  const [room, setRoom] = useState<RoomState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [serverTimeOffset, setServerTimeOffset] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingMessagesRef = useRef<ClientMessage[]>([]);
  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  const onErrorRef = useRef(onError);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef<boolean>(false);

  activeRoomIdRef.current = activeRoomId;
  onErrorRef.current = onError;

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
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptRef.current = 0;
      setConnectionStatus('connected');

      if (activeRoomIdRef.current) {
        ws.send(
          JSON.stringify({
            type: 'JOIN_ROOM',
            roomId: activeRoomIdRef.current,
            clientId,
          } satisfies ClientMessage)
        );
      }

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
      let data: ServerMessage;
      try {
        data = JSON.parse(event.data as string) as ServerMessage;
      } catch {
        return;
      }

      if (data.type === 'ROOM_STATE') {
        setServerTimeOffset(data.serverTime - Date.now());
        setRoom(data.room);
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
        } else if (ws.readyState === WebSocket.OPEN && activeRoomIdRef.current) {
          ws.send(
            JSON.stringify({
              type: 'JOIN_ROOM',
              roomId: activeRoomIdRef.current,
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

  useEffect(() => {
    if (!activeRoomId) {
      setRoom(null);
      return;
    }
    sendMessage({ type: 'JOIN_ROOM', roomId: activeRoomId, clientId });
  }, [activeRoomId, clientId, sendMessage]);

  return {
    clientId,
    room,
    connectionStatus,
    serverTimeOffset,
    sendMessage,
    clearRoom: () => setRoom(null),
  };
}
