import type { CharacterKind, DuckEntity, DuckProjectile, RemotePlayerSnapshot, RoomMode, StoneEntity } from './types';

export type ServerMessage =
  | {
      type: 'room:init';
      playerId: string;
      roomCode: string;
      roomMode: RoomMode;
      stones: StoneEntity[];
      ducks: DuckEntity[];
      projectiles: DuckProjectile[];
      players: RemotePlayerSnapshot[];
      winnerName: string | null;
    }
  | { type: 'room:mode'; roomMode: RoomMode }
  | { type: 'player:joined'; player: RemotePlayerSnapshot }
  | { type: 'player:updated'; player: RemotePlayerSnapshot }
  | { type: 'player:left'; playerId: string }
  | { type: 'stone:updated'; stone: StoneEntity }
  | { type: 'stones:reset'; stones: StoneEntity[] }
  | { type: 'ducks:sync'; ducks: DuckEntity[] }
  | {
      type: 'projectile:spawned';
      projectile: DuckProjectile;
      throwerId: string;
      hand: 'left' | 'right';
    }
  | {
      type: 'projectile:impact';
      id: string;
      hit: 'player' | 'stone' | 'building' | 'ground';
      x: number;
      y: number;
      z: number;
      targetPlayerId?: string;
      targetHp?: number;
      ownerId?: string;
      stoneId?: string;
    }
  | { type: 'round:over'; winnerId: string; winnerName: string }
  | {
      type: 'round:reset';
      stones: StoneEntity[];
      ducks: DuckEntity[];
      players: RemotePlayerSnapshot[];
    }
  | {
      type: 'action:rejected';
      action: 'pickup' | 'place' | 'duck_grab' | 'duck_throw';
      carriedStoneId: string | null;
      stones: StoneEntity[];
    };

export interface MultiplayerClientHandlers {
  onConnectionChange: (connected: boolean) => void;
  onRoomInit: (msg: Extract<ServerMessage, { type: 'room:init' }>) => void;
  onRoomModeChange: (roomMode: RoomMode) => void;
  onPlayerJoined: (player: RemotePlayerSnapshot) => void;
  onPlayerUpdated: (player: RemotePlayerSnapshot) => void;
  onPlayerLeft: (playerId: string) => void;
  onStoneUpdated: (stone: StoneEntity) => void;
  onStonesReset: (stones: StoneEntity[]) => void;
  onDucksSync: (ducks: DuckEntity[]) => void;
  onProjectileSpawned: (msg: Extract<ServerMessage, { type: 'projectile:spawned' }>) => void;
  onProjectileImpact: (msg: Extract<ServerMessage, { type: 'projectile:impact' }>) => void;
  onRoundOver: (msg: Extract<ServerMessage, { type: 'round:over' }>) => void;
  onRoundReset: (msg: Extract<ServerMessage, { type: 'round:reset' }>) => void;
  onActionRejected: (msg: Extract<ServerMessage, { type: 'action:rejected' }>) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private handlers: MultiplayerClientHandlers;
  private disposed = false;
  private reconnectTimer: number | null = null;
  private reconnectDelayMs = 1000;
  private joinParams: {
    roomCode: string;
    roomMode: RoomMode;
    name: string;
    character: CharacterKind;
    x: number;
    y: number;
    z: number;
    yaw: number;
  };

  constructor(
    initialJoin: {
      roomCode: string;
      roomMode: RoomMode;
      name: string;
      character: CharacterKind;
      x: number;
      y: number;
      z: number;
      yaw: number;
    },
    handlers: MultiplayerClientHandlers,
  ) {
    this.joinParams = { ...initialJoin };
    this.handlers = handlers;
    this.connect();
  }

  private getWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  private connect(): void {
    if (this.disposed) return;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.getWsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.disposed || this.ws !== socket) return;
      this.reconnectDelayMs = 1000;
      this.handlers.onConnectionChange(true);
      this.sendRaw({ type: 'join', ...this.joinParams });
    });

    socket.addEventListener('message', (event) => {
      if (this.disposed || typeof event.data !== 'string') return;
      let parsed: ServerMessage;
      try {
        parsed = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }

      if (!parsed || typeof parsed.type !== 'string') return;
      switch (parsed.type) {
        case 'room:init':
          this.handlers.onRoomInit(parsed);
          break;
        case 'room:mode':
          this.handlers.onRoomModeChange(parsed.roomMode);
          break;
        case 'player:joined':
          this.handlers.onPlayerJoined(parsed.player);
          break;
        case 'player:updated':
          this.handlers.onPlayerUpdated(parsed.player);
          break;
        case 'player:left':
          this.handlers.onPlayerLeft(parsed.playerId);
          break;
        case 'stone:updated':
          this.handlers.onStoneUpdated(parsed.stone);
          break;
        case 'stones:reset':
          this.handlers.onStonesReset(parsed.stones);
          break;
        case 'ducks:sync':
          this.handlers.onDucksSync(parsed.ducks);
          break;
        case 'projectile:spawned':
          this.handlers.onProjectileSpawned(parsed);
          break;
        case 'projectile:impact':
          this.handlers.onProjectileImpact(parsed);
          break;
        case 'round:over':
          this.handlers.onRoundOver(parsed);
          break;
        case 'round:reset':
          this.handlers.onRoundReset(parsed);
          break;
        case 'action:rejected':
          this.handlers.onActionRejected(parsed);
          break;
      }
    });

    socket.addEventListener('close', () => {
      if (this.ws === socket) {
        this.ws = null;
        this.handlers.onConnectionChange(false);
        this.scheduleReconnect();
      }
    });

    socket.addEventListener('error', () => {
      // Close event handles reconnect cleanly
    });
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer !== null) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(12000, this.reconnectDelayMs * 1.8);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private sendRaw(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public joinRoom(params: {
    roomCode: string;
    roomMode: RoomMode;
    name: string;
    character: CharacterKind;
    x: number;
    y: number;
    z: number;
    yaw: number;
  }): void {
    this.joinParams = { ...params };
    this.sendRaw({ type: 'join', ...this.joinParams });
  }

  public sendRoomMode(roomMode: RoomMode): void {
    this.joinParams.roomMode = roomMode;
    this.sendRaw({ type: 'room:mode', roomMode });
  }

  public sendPlayerUpdate(snapshot: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    vx: number;
    vy: number;
    vz: number;
    grounded: boolean;
    squashY: number;
    squashXZ: number;
  }): void {
    this.joinParams.x = snapshot.x;
    this.joinParams.y = snapshot.y;
    this.joinParams.z = snapshot.z;
    this.joinParams.yaw = snapshot.yaw;
    this.sendRaw({ type: 'player:update', ...snapshot });
  }

  public sendCharacterChange(character: CharacterKind, name?: string): void {
    this.joinParams.character = character;
    if (name) this.joinParams.name = name;
    this.sendRaw({ type: 'character:change', character, name });
  }

  public sendPickupStone(stoneId: string, px: number, py: number, pz: number): void {
    this.sendRaw({ type: 'stone:pickup', stoneId, px, py, pz });
  }

  public sendPlaceStone(stoneId: string, px: number, py: number, pz: number, pyaw: number): void {
    this.sendRaw({ type: 'stone:place', stoneId, px, py, pz, pyaw });
  }

  public sendGrabDuck(duckId: string, px: number, py: number, pz: number): void {
    this.sendRaw({ type: 'duck:grab', duckId, px, py, pz });
  }

  public sendThrowDuck(
    dirX: number,
    dirY: number,
    dirZ: number,
    px: number,
    py: number,
    pz: number,
    targetId?: string | null,
  ): void {
    this.sendRaw({ type: 'duck:throw', dirX, dirY, dirZ, px, py, pz, targetId: targetId ?? null });
  }

  public sendResetStones(): void {
    this.sendRaw({ type: 'stones:reset' });
  }

  public sendResetRound(): void {
    this.sendRaw({ type: 'round:reset' });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
