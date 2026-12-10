export type GamePhase = 'title' | 'playing' | 'paused';

export type RoomMode = 'ai' | 'multiplayer';

export type CharacterKind = 'boy' | 'girl';

export type SurfaceType = 'grass' | 'stone' | 'water' | 'redstone';

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  kind: 'wall' | 'pillar' | 'cliff' | 'terrace' | 'step' | 'stone' | 'coping';
  walkableTop?: boolean;
  yaw?: number;
}

export interface PondZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  waterSurfaceY: number;
  floorY: number;
}

export interface StoneEntity {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  discovered: boolean;
  carriedBy?: string | null;
  initialX: number;
  initialY: number;
  initialZ: number;
}

export interface DuckEntity {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pondId: string;
  active: boolean;
  respawnTimer?: number;
}

export interface DuckProjectile {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  targetId?: string | null;
}

export interface RemotePlayerSnapshot {
  id: string;
  name: string;
  character: CharacterKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  carriedStoneId: string | null;
  squashY: number;
  squashXZ: number;
  hp: number;
  leftHandDucks: number;
  rightHandDucks: number;
  isBot?: boolean;
}

export interface PlacementPreview {
  valid: boolean;
  reason: 'ok' | 'too_high' | 'blocked' | 'out_of_bounds';
  x: number;
  y: number;
  z: number;
  isStacking: boolean;
  stackLevel: number;
  targetStoneId: string | null;
}

export interface InteractHint {
  mode: 'none' | 'pickup' | 'place' | 'too_high' | 'blocked' | 'grab_duck' | 'hands_full';
  label: string;
  sublabel?: string;
}

export type PeerConnectionStatus =
  | 'idle'
  | 'creating'
  | 'waiting'
  | 'joining'
  | 'connected'
  | 'error';

export interface HudSnapshot {
  phase: GamePhase;
  stonesFound: number;
  totalStones: number;
  tallestStack: number;
  carryingStone: boolean;
  standingOnStone: boolean;
  cairnAchieved: boolean;
  muted: boolean;
  interactHint: InteractHint;
  character: CharacterKind;
  playerName: string;
  roomCode: string;
  roomMode: RoomMode;
  playerCount: number;
  connected: boolean;
  remotePlayers: Array<{ id: string; name: string; character: CharacterKind; hp: number; isBot?: boolean }>;
  hp: number;
  maxHp: number;
  leftHandDucks: number;
  rightHandDucks: number;
  opponentHp: number | null;
  opponentName: string | null;
  opponentIsBot: boolean;
  winnerName: string | null;
  ducksInPonds: number;
  localScore: number;
  opponentScore: number;
  peerStatus: PeerConnectionStatus;
  peerError: string | null;
  peerRole: 'host' | 'guest' | null;
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  carriedStoneId: string | null;
  standingOnStoneId: string | null;
  walkDistance: number;
  surface: SurfaceType;
  squashY: number;
  squashXZ: number;
  hp: number;
  leftHandDucks: number;
  rightHandDucks: number;
}
