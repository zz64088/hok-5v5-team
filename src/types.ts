import type { LaneId } from './utils/heroes';

export type { LaneId };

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

export interface HeroAssignment {
  heroId: number;
  heroName: string;
  lane: LaneId;
}

export interface HeroDrawResult {
  drawId: string;
  startedAt: number;
  durationMs: number;
  assignments: Record<string, HeroAssignment>;
  revealOrder: RevealItem[];
}

export interface DrawResult {
  drawId: string;
  startedAt: number;
  durationMs: number;
  blueTeam: Player[];
  redTeam: Player[];
  revealOrder: RevealItem[];
  lanePicks: Record<string, LaneId>;
  heroDraw: HeroDrawResult | null;
}

export interface GameOptions {
  randomHeroEnabled: boolean;
  uniqueLanePerTeam: boolean;
  selfPickLaneEnabled: boolean;
  allowMultiLaneHero: boolean;
}

export interface VoicePeerState {
  peerId: string;
  micOn: boolean;
  speakerOn: boolean;
}

export type VoiceSignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | { kind: 'ice'; candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null };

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

export interface HeroRigRule {
  id: string;
  enabled: boolean;
  playerTerm: string;
  heroIds: number[];
  probability: number;
}

export interface HeroControlConfig {
  enabled: boolean;
  rules: HeroRigRule[];
}

export type RoomStatus = 'lobby' | 'drawing' | 'team_ready' | 'drawing_heroes' | 'result';

export interface RoomState {
  roomId: string;
  hostClientId: string;
  status: RoomStatus;
  maxPlayers: 10;
  players: Player[];
  onlineCount: number;
  roundCount: number;
  options: GameOptions;
  drawResult: DrawResult | null;
  voicePeers: VoicePeerState[];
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
  | { type: 'UPDATE_GAME_OPTIONS'; clientId: string; options: GameOptions }
  | { type: 'START_DRAW'; clientId: string }
  | { type: 'PICK_LANE'; clientId: string; lane: LaneId | null; targetPlayerId?: string }
  | { type: 'START_HERO_DRAW'; clientId: string }
  | { type: 'REROLL_HERO_DRAW'; clientId: string }
  | { type: 'FINISH_LANE_PICK'; clientId: string }
  | { type: 'REROLL_DRAW'; clientId: string }
  | { type: 'BACK_TO_LOBBY'; clientId: string }
  | { type: 'AUTH_HOST_PASSWORD'; clientId: string; password: string }
  | { type: 'CLEAR_SUPER_HOST'; clientId: string }
  | { type: 'REVOKE_HOST'; clientId: string }
  | { type: 'UPDATE_PAIRING_CONTROL'; clientId: string; config: PairingControlConfig }
  | { type: 'UPDATE_HERO_CONTROL'; clientId: string; config: HeroControlConfig }
  | { type: 'VOICE_STATE'; clientId: string; micOn: boolean; speakerOn: boolean }
  | { type: 'VOICE_SIGNAL'; clientId: string; targetPeerId: string; signal: VoiceSignalPayload }
  | { type: 'PING' };

export type ServerMessage =
  | {
      type: 'ROOM_STATE';
      room: RoomState;
      serverTime: number;
      selfPlayerId: string;
      isSuperHost?: boolean;
      pairingControl?: PairingControlConfig;
      heroControl?: HeroControlConfig;
    }
  | { type: 'AUTH_RESULT'; role: 'host' | 'super_host' | 'none'; message: string }
  | {
      type: 'PAIRING_CONTROL_SAVED';
      message: string;
      pairingControl: PairingControlConfig;
    }
  | {
      type: 'HERO_CONTROL_SAVED';
      message: string;
      heroControl: HeroControlConfig;
    }
  | {
      type: 'VOICE_SIGNAL';
      fromPeerId: string;
      signal: VoiceSignalPayload;
    }
  | { type: 'ERROR'; message: string; code?: string }
  | { type: 'PONG'; serverTime: number };
