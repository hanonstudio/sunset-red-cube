import type {
  CharacterKind,
  DuckEntity,
  DuckProjectile,
  GreenWaterProjectile,
  LobsterBossPhase,
  LobsterBossState,
  PeerConnectionStatus,
  RemotePlayerSnapshot,
  StoneEntity,
} from './types';

interface PeerJsDataConnection {
  peer: string;
  open: boolean;
  send: (data: unknown) => void;
  close: () => void;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
}

interface PeerJsInstance {
  id: string;
  destroyed: boolean;
  connect: (peerId: string, options?: { reliable?: boolean; serialization?: string }) => PeerJsDataConnection;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
  destroy: () => void;
}

type PeerJsConstructor = new (
  id?: string,
  options?: {
    debug?: number;
    config?: { iceServers: Array<{ urls: string }> };
  },
) => PeerJsInstance;

declare global {
  interface Window {
    Peer?: PeerJsConstructor;
  }
}

const PEER_PREFIX = 'sunlit-ruins-v1-';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateFourCharRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeFourCharCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

export type PeerMessage =
  | {
      type: 'p2p:hello';
      name: string;
      character: CharacterKind;
    }
  | {
      type: 'p2p:init';
      roomCode: string;
      hostId: string;
      guestId: string;
      guestSpawn: { x: number; y: number; z: number; yaw: number };
      stones: StoneEntity[];
      ducks: DuckEntity[];
      hostSnapshot: RemotePlayerSnapshot;
      lobster: LobsterBossState;
      hostScore: number;
      guestScore: number;
      winnerName: string | null;
    }
  | {
      type: 'p2p:player_state';
      player: RemotePlayerSnapshot;
    }
  | {
      type: 'p2p:lobster_state';
      lobster: LobsterBossState;
    }
  | {
      type: 'p2p:green_water_spawned';
      projectile: GreenWaterProjectile;
    }
  | {
      type: 'p2p:green_water_impact';
      id: string;
      hit: 'player' | 'stone' | 'building' | 'ground';
      x: number;
      y: number;
      z: number;
      targetPlayerId?: string;
      hostHp: number;
      guestHp: number;
      hostScore: number;
      guestScore: number;
      winnerName: string | null;
    }
  | {
      type: 'p2p:duck_grab';
      duckId: string;
    }
  | {
      type: 'p2p:ducks_sync';
      ducks: DuckEntity[];
    }
  | {
      type: 'p2p:duck_throw';
      projectile: DuckProjectile;
      hand: 'left' | 'right';
    }
  | {
      type: 'p2p:projectile_spawned';
      projectile: DuckProjectile;
      throwerId: string;
      hand: 'left' | 'right';
    }
  | {
      type: 'p2p:projectile_impact';
      id: string;
      hit: 'player' | 'stone' | 'building' | 'ground';
      x: number;
      y: number;
      z: number;
      targetPlayerId?: string;
      targetHp?: number;
      hostHp: number;
      guestHp: number;
      hostScore: number;
      guestScore: number;
      winnerName: string | null;
      lobsterHp?: number;
      lobsterPhase?: LobsterBossPhase;
      lobsterDefeats?: number;
    }
  | {
      type: 'p2p:stone_pickup';
      stoneId: string;
      playerId: string;
    }
  | {
      type: 'p2p:stone_place';
      stone: StoneEntity;
    }
  | {
      type: 'p2p:stone_updated';
      stone: StoneEntity;
    }
  | {
      type: 'p2p:stones_reset';
      stones: StoneEntity[];
    }
  | {
      type: 'p2p:round_reset';
      stones: StoneEntity[];
      ducks: DuckEntity[];
      lobster: LobsterBossState;
      hostScore: number;
      guestScore: number;
    };

export interface PeerMultiplayerHandlers {
  onStatusChange: (status: PeerConnectionStatus, roomCode: string, error: string | null, role: 'host' | 'guest' | null) => void;
  onGuestConnected: (guestId: string, name: string, character: CharacterKind) => void;
  onMessage: (msg: PeerMessage) => void;
  onDisconnect: () => void;
}

export class PeerMultiplayerClient {
  private peer: PeerJsInstance | null = null;
  private conn: PeerJsDataConnection | null = null;
  private handlers: PeerMultiplayerHandlers;
  private role: 'host' | 'guest' | null = null;
  private roomCode = '';
  private status: PeerConnectionStatus = 'idle';
  private connectTimeoutId: number | null = null;
  private disposed = false;

  constructor(handlers: PeerMultiplayerHandlers) {
    this.handlers = handlers;
  }

  public getStatus(): PeerConnectionStatus {
    return this.status;
  }

  public getRole(): 'host' | 'guest' | null {
    return this.role;
  }

  public getRoomCode(): string {
    return this.roomCode;
  }

  public isConnected(): boolean {
    return this.status === 'connected' && Boolean(this.conn?.open);
  }

  public getPeerId(): string {
    return this.peer?.id ?? '';
  }

  private setStatus(status: PeerConnectionStatus, error: string | null = null): void {
    this.status = status;
    this.handlers.onStatusChange(status, this.roomCode, error, this.role);
  }

  private clearTimeoutHandle(): void {
    if (this.connectTimeoutId !== null) {
      window.clearTimeout(this.connectTimeoutId);
      this.connectTimeoutId = null;
    }
  }

  private cleanupPeer(): void {
    this.clearTimeoutHandle();
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore close error
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore destroy error
      }
      this.peer = null;
    }
  }

  public createRoom(preferredCode?: string, retryCount = 0): string {
    this.cleanupPeer();
    this.role = 'host';
    const code = normalizeFourCharCode(preferredCode ?? '') || generateFourCharRoomCode();
    this.roomCode = code;

    const PeerCtor = typeof window !== 'undefined' ? window.Peer : undefined;
    if (!PeerCtor) {
      this.setStatus('error', 'PeerJS failed to load. Refresh and try again.');
      return code;
    }

    this.setStatus('creating', null);

    let peer: PeerJsInstance;
    try {
      peer = new PeerCtor(`${PEER_PREFIX}${code}`, {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ],
        },
      });
    } catch {
      this.setStatus('error', 'Unable to initialize peer connection.');
      return code;
    }

    this.peer = peer;

    peer.on('open', () => {
      if (this.disposed || this.peer !== peer) return;
      this.setStatus('waiting', null);
    });

    peer.on('connection', (incomingUnknown) => {
      const incoming = incomingUnknown as PeerJsDataConnection;
      if (this.disposed || this.peer !== peer) return;
      // Only allow 1 opponent in 1v1 room
      if (this.conn && this.conn.open) {
        try {
          incoming.close();
        } catch {
          // ignore
        }
        return;
      }

      this.conn = incoming;
      this.bindConnectionEvents(incoming);
    });

    peer.on('error', (errUnknown) => {
      const err = errUnknown as { type?: string; message?: string };
      if (this.disposed || this.peer !== peer) return;
      if (err?.type === 'unavailable-id' && retryCount < 4) {
        this.createRoom(generateFourCharRoomCode(), retryCount + 1);
        return;
      }
      this.setStatus('error', err?.message || 'Peer network error.');
    });

    return code;
  }

  public joinRoom(rawCode: string, name: string, character: CharacterKind): void {
    this.cleanupPeer();
    this.role = 'guest';
    const code = normalizeFourCharCode(rawCode);
    this.roomCode = code;

    if (code.length !== 4) {
      this.setStatus('error', 'Enter a 4-character Room Code.');
      return;
    }

    const PeerCtor = typeof window !== 'undefined' ? window.Peer : undefined;
    if (!PeerCtor) {
      this.setStatus('error', 'PeerJS failed to load. Refresh and try again.');
      return;
    }

    this.setStatus('joining', null);

    let peer: PeerJsInstance;
    try {
      peer = new PeerCtor(undefined, {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ],
        },
      });
    } catch {
      this.setStatus('error', 'Unable to initialize peer connection.');
      return;
    }

    this.peer = peer;

    this.connectTimeoutId = window.setTimeout(() => {
      if (this.disposed || this.peer !== peer) return;
      if (this.status !== 'connected') {
        this.cleanupPeer();
        this.setStatus('error', `Room ${code} did not respond. Check the code and try again.`);
      }
    }, 10500);

    peer.on('open', () => {
      if (this.disposed || this.peer !== peer) return;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: true,
        serialization: 'json',
      });
      this.conn = conn;
      this.bindConnectionEvents(conn, () => {
        this.send({ type: 'p2p:hello', name, character });
      });
    });

    peer.on('error', (errUnknown) => {
      const err = errUnknown as { type?: string; message?: string };
      if (this.disposed || this.peer !== peer) return;
      this.clearTimeoutHandle();
      if (err?.type === 'peer-unavailable') {
        this.setStatus('error', `Room ${code} was not found.`);
      } else {
        this.setStatus('error', err?.message || 'Could not join room.');
      }
    });
  }

  private bindConnectionEvents(conn: PeerJsDataConnection, onOpen?: () => void): void {
    conn.on('open', () => {
      if (this.disposed || this.conn !== conn) return;
      this.clearTimeoutHandle();
      this.setStatus('connected', null);
      onOpen?.();
    });

    conn.on('data', (raw) => {
      if (this.disposed || this.conn !== conn) return;
      const msg = raw as PeerMessage;
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'p2p:hello' && this.role === 'host') {
        this.handlers.onGuestConnected(conn.peer, msg.name, msg.character);
        return;
      }
      this.handlers.onMessage(msg);
    });

    conn.on('close', () => {
      if (this.disposed || this.conn !== conn) return;
      this.clearTimeoutHandle();
      this.conn = null;
      this.setStatus('error', 'Opponent disconnected.');
      this.handlers.onDisconnect();
    });

    conn.on('error', () => {
      if (this.disposed || this.conn !== conn) return;
      this.clearTimeoutHandle();
      this.setStatus('error', 'Connection lost.');
      this.handlers.onDisconnect();
    });
  }

  public send(msg: PeerMessage): void {
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(msg);
      } catch {
        // ignore transient send error
      }
    }
  }

  public disconnect(): void {
    this.cleanupPeer();
    this.role = null;
    this.roomCode = '';
    this.setStatus('idle', null);
  }

  public dispose(): void {
    this.disposed = true;
    this.cleanupPeer();
  }
}
