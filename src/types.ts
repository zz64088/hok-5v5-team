export interface Player {
  id: string;
  name: string;
  avatar?: string;
  isProxy: boolean;
  connected: boolean;
  joinedAt: number;
}

export interface RevealItem {
  playerId: string;
  team: 'blue' | 'red';
  slotIndex: number;
}

export interface DrawResult {
  drawId: string;
  startedAt: number;
  durationMs: number;
  blueTeam: Player[];
  redTeam: Player[];
  revealOrder: RevealItem[];
}

export type PairingRuleMode = 'same' | 'apart';

export interface PairingRule {
  id: string;
  mode: PairingRuleMode;
  enabled: boolean;
  probability: number;
  groupA: string[];
  groupB: string[];
}

export interface PairingControlConfig {
  enabled: boolean;
  rules: PairingRule[];
}

export interface RoomState {
  roomId: string;
  hostClientId: string;
  status: 'lobby' | 'drawing' | 'result';
  maxPlayers: 10;
  players: Player[];
  onlineCount: number;
  roundCount: number;
  drawResult: DrawResult | null;
  updatedAt: number;
}

export type ClientMessage =
  | { type: 'JOIN_ROOM'; clientId: string }
  | { type: 'JOIN_SEAT'; clientId: string; name: string; avatar?: string }
  | { type: 'LEAVE_SEAT'; clientId: string }
  | { type: 'ADD_PROXY_PLAYER'; clientId: string; name: string; avatar?: string }
  | { type: 'KICK_PLAYER'; clientId: string; playerId: string }
  | { type: 'RENAME_PLAYER'; clientId: string; playerId: string; name: string }
  | { type: 'TRANSFER_HOST'; clientId: string; targetClientId: string }
  | { type: 'START_DRAW'; clientId: string }
  | { type: 'REROLL_DRAW'; clientId: string }
  | { type: 'BACK_TO_LOBBY'; clientId: string }
  | { type: 'AUTH_HOST_PASSWORD'; clientId: string; password: string }
  | { type: 'CLEAR_SUPER_HOST'; clientId: string }
  | { type: 'REVOKE_HOST'; clientId: string }
  | { type: 'UPDATE_PAIRING_CONTROL'; clientId: string; config: PairingControlConfig }
  | { type: 'PING' };

export type ServerMessage =
  | {
      type: 'ROOM_STATE';
      room: RoomState;
      serverTime: number;
      selfPlayerId: string;
      isSuperHost: boolean;
      pairingControl?: PairingControlConfig;
    }
  | { type: 'AUTH_RESULT'; role: 'host' | 'super_host' | 'none'; message: string }
  | {
      type: 'PAIRING_CONTROL_SAVED';
      message: string;
      pairingControl: PairingControlConfig;
    }
  | { type: 'ERROR'; message: string; code?: string }
  | { type: 'PONG'; serverTime: number };
