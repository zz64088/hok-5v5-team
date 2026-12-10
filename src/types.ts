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
  | { type: 'CREATE_ROOM'; clientId: string; name: string; avatar?: string }
  | { type: 'JOIN_ROOM'; roomId: string; clientId: string }
  | { type: 'JOIN_SEAT'; roomId: string; clientId: string; name: string; avatar?: string }
  | { type: 'LEAVE_SEAT'; roomId: string; clientId: string }
  | { type: 'ADD_PROXY_PLAYER'; roomId: string; clientId: string; name: string; avatar?: string }
  | { type: 'KICK_PLAYER'; roomId: string; clientId: string; playerId: string }
  | { type: 'TRANSFER_HOST'; roomId: string; clientId: string; targetClientId: string }
  | { type: 'START_DRAW'; roomId: string; clientId: string }
  | { type: 'REROLL_DRAW'; roomId: string; clientId: string }
  | { type: 'BACK_TO_LOBBY'; roomId: string; clientId: string }
  | { type: 'PING' };

export type ServerMessage =
  | { type: 'ROOM_STATE'; room: RoomState; serverTime: number }
  | { type: 'ERROR'; message: string; code?: string }
  | { type: 'PONG'; serverTime: number };
