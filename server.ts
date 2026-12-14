import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  type BotAgentState,
  createBotAgentState,
  stepBotAgent,
} from './src/game/aiController.ts';
import {
  canPlayerGrabDuck,
  canPlayerGrabRedCube,
  computePlacementPreview,
  DUCK_GRAB_RANGE,
  DUCK_THROW_SPEED,
  DUCK_THROW_UP,
  findStoneUnderFoot,
  getEnvironmentFloorAt,
  hasStoneOnTop,
  MAX_DUCKS_PER_HAND,
  MAX_HP,
  MAX_REACH_ABOVE_FEET,
  MAX_REACH_BELOW_FEET,
  PICKUP_RANGE,
  stepDuckProjectile,
} from './src/game/rules.ts';
import type {
  CharacterKind,
  DuckEntity,
  DuckProjectile,
  RemotePlayerSnapshot,
  RoomMode,
  StoneEntity,
} from './src/game/types.ts';
import {
  createInitialDucks,
  createInitialStones,
  PLAYER_SPAWN,
  POND_ZONES,
  STONE_SIZE,
  WORLD_COLLIDERS,
  WORLD_PLAY_RADIUS,
} from './src/game/worldLayout.ts';

interface ServerPlayer extends RemotePlayerSnapshot {
  socket: WebSocket;
  roomCode: string;
  lastHeartbeat: number;
}

interface GameRoom {
  code: string;
  allowBot: boolean;
  stones: StoneEntity[];
  ducks: DuckEntity[];
  projectiles: DuckProjectile[];
  players: Map<string, ServerPlayer>;
  bot: BotAgentState | null;
  winnerName: string | null;
  roundResetAt: number | null;
  lastEmptyAt: number;
  lastResetAt: number;
}

function parseCliPortAndHost(argv: string[]): { cliPort: number | null; cliHost: string | null } {
  let cliPort: number | null = null;
  let cliHost: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') {
      const next = Number(argv[i + 1]);
      if (Number.isFinite(next) && next >= 0) {
        cliPort = next;
        i += 1;
      }
    } else if (arg.startsWith('--port=')) {
      const next = Number(arg.slice('--port='.length));
      if (Number.isFinite(next) && next >= 0) {
        cliPort = next;
      }
    } else if (arg === '--host') {
      const val = argv[i + 1];
      if (val && !val.startsWith('-')) {
        cliHost = val;
        i += 1;
      } else {
        cliHost = '0.0.0.0';
      }
    } else if (arg.startsWith('--host=')) {
      const val = arg.slice('--host='.length).trim();
      cliHost = val || '0.0.0.0';
    }
  }
  return { cliPort, cliHost };
}

const { cliPort, cliHost } = parseCliPortAndHost(process.argv.slice(2));
const envPort = process.env.PORT !== undefined ? Number(process.env.PORT) : 3000;
const PORT = cliPort ?? (Number.isFinite(envPort) && envPort >= 0 ? envPort : 3000);
const HOST = cliHost ?? (process.env.HOST?.trim() || '0.0.0.0');
const ROOT_DIR = process.cwd();
const DEFAULT_ROOM = 'ruins';

function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_ROOM;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 16);
  return cleaned || DEFAULT_ROOM;
}

function sanitizeName(raw: unknown, fallbackCharacter: CharacterKind): string {
  if (typeof raw !== 'string') return fallbackCharacter === 'girl' ? 'Maya' : 'Leo';
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned || (fallbackCharacter === 'girl' ? 'Maya' : 'Leo');
}

function sanitizeCharacter(raw: unknown): CharacterKind {
  return raw === 'girl' ? 'girl' : 'boy';
}

function sanitizeRoomMode(raw: unknown): RoomMode {
  return raw === 'multiplayer' ? 'multiplayer' : 'ai';
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function clampPlayCoordinates(x: number, z: number): { x: number; z: number } {
  const r = Math.hypot(x, z);
  if (r <= WORLD_PLAY_RADIUS) return { x, z };
  const s = WORLD_PLAY_RADIUS / r;
  return { x: x * s, z: z * s };
}

function serializePlayer(p: RemotePlayerSnapshot): RemotePlayerSnapshot {
  return {
    id: p.id,
    name: p.name,
    character: p.character,
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    vx: p.vx,
    vy: p.vy,
    vz: p.vz,
    grounded: p.grounded,
    carriedStoneId: p.carriedStoneId,
    squashY: p.squashY,
    squashXZ: p.squashXZ,
    hp: p.hp,
    leftHandDucks: p.leftHandDucks,
    rightHandDucks: p.rightHandDucks,
    isBot: Boolean(p.isBot),
  };
}

function serializeBot(bot: BotAgentState): RemotePlayerSnapshot {
  return {
    id: bot.id,
    name: bot.name,
    character: bot.character,
    x: bot.x,
    y: bot.y,
    z: bot.z,
    yaw: bot.yaw,
    vx: bot.vx,
    vy: bot.vy,
    vz: bot.vz,
    grounded: bot.grounded,
    carriedStoneId: bot.carriedStoneId,
    squashY: bot.squashY,
    squashXZ: bot.squashXZ,
    hp: bot.hp,
    leftHandDucks: bot.leftHandDucks,
    rightHandDucks: bot.rightHandDucks,
    isBot: true,
  };
}

const rooms = new Map<string, GameRoom>();

function getOrCreateRoom(rawCode: unknown): GameRoom {
  const code = sanitizeRoomCode(rawCode);
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      allowBot: true,
      stones: createInitialStones(),
      ducks: createInitialDucks(),
      projectiles: [],
      players: new Map<string, ServerPlayer>(),
      bot: null,
      winnerName: null,
      roundResetAt: null,
      lastEmptyAt: Date.now(),
      lastResetAt: 0,
    };
    rooms.set(code, room);
  }
  return room;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: GameRoom, payload: unknown, excludePlayerId?: string): void {
  const serialized = JSON.stringify(payload);
  for (const player of room.players.values()) {
    if (excludePlayerId && player.id === excludePlayerId) continue;
    if (player.socket.readyState === WebSocket.OPEN) {
      player.socket.send(serialized);
    }
  }
}

function releaseCarriedStoneOnEntity(
  room: GameRoom,
  carrier: { id: string; x: number; y: number; z: number; yaw: number; carriedStoneId: string | null },
  excludeBroadcastId?: string,
): void {
  if (!carrier.carriedStoneId) return;
  const stone = room.stones.find((s) => s.id === carrier.carriedStoneId);
  carrier.carriedStoneId = null;
  if (!stone) return;

  const preview = computePlacementPreview(
    {
      x: carrier.x,
      y: carrier.y,
      z: carrier.z,
      yaw: carrier.yaw,
      carriedStoneId: stone.id,
    },
    room.stones,
    WORLD_COLLIDERS,
    POND_ZONES,
  );

  if (preview.valid) {
    stone.x = preview.x;
    stone.y = preview.y;
    stone.z = preview.z;
    stone.yaw = preview.isStacking ? 0 : carrier.yaw;
  } else {
    const floor = getEnvironmentFloorAt(stone.initialX, stone.initialZ, stone.initialY + 0.35, WORLD_COLLIDERS, POND_ZONES);
    stone.x = stone.initialX;
    stone.y = floor.y;
    stone.z = stone.initialZ;
    stone.yaw = 0;
  }
  stone.carriedBy = null;
  broadcastRoom(room, { type: 'stone:updated', stone }, excludeBroadcastId);
}

function addDuckToHands(actor: { leftHandDucks: number; rightHandDucks: number }): boolean {
  if (actor.leftHandDucks >= MAX_DUCKS_PER_HAND && actor.rightHandDucks >= MAX_DUCKS_PER_HAND) {
    return false;
  }
  if (actor.leftHandDucks <= actor.rightHandDucks && actor.leftHandDucks < MAX_DUCKS_PER_HAND) {
    actor.leftHandDucks += 1;
    return true;
  }
  if (actor.rightHandDucks < MAX_DUCKS_PER_HAND) {
    actor.rightHandDucks += 1;
    return true;
  }
  actor.leftHandDucks += 1;
  return true;
}

function consumeDuckFromHands(actor: { leftHandDucks: number; rightHandDucks: number }): 'left' | 'right' | null {
  if (actor.leftHandDucks <= 0 && actor.rightHandDucks <= 0) return null;
  if (actor.leftHandDucks >= actor.rightHandDucks && actor.leftHandDucks > 0) {
    actor.leftHandDucks -= 1;
    return 'left';
  }
  if (actor.rightHandDucks > 0) {
    actor.rightHandDucks -= 1;
    return 'right';
  }
  actor.leftHandDucks -= 1;
  return 'left';
}

function syncRoomBot(room: GameRoom): void {
  if (room.allowBot && room.players.size === 1) {
    const soleHuman = room.players.values().next().value as ServerPlayer;
    const desiredChar: CharacterKind = soleHuman.character === 'boy' ? 'girl' : 'boy';
    if (!room.bot) {
      room.bot = createBotAgentState(desiredChar, `bot-${room.code}`);
      broadcastRoom(room, { type: 'player:joined', player: serializeBot(room.bot) });
    } else if (room.bot.character !== desiredChar) {
      room.bot.character = desiredChar;
      room.bot.name = desiredChar === 'girl' ? 'Maya (Bot)' : 'Leo (Bot)';
      broadcastRoom(room, { type: 'player:updated', player: serializeBot(room.bot) });
    }
  } else if (room.bot) {
    const removedBot = room.bot;
    releaseCarriedStoneOnEntity(room, removedBot);
    room.bot = null;
    broadcastRoom(room, { type: 'player:left', playerId: removedBot.id });
  }
}

function resetRoomRound(room: GameRoom): void {
  room.stones = createInitialStones();
  room.ducks = createInitialDucks();
  room.projectiles = [];
  room.winnerName = null;
  room.roundResetAt = null;
  for (const p of room.players.values()) {
    p.carriedStoneId = null;
    p.hp = MAX_HP;
    p.leftHandDucks = 0;
    p.rightHandDucks = 0;
  }
  if (room.bot) {
    room.bot.carriedStoneId = null;
    room.bot.hp = MAX_HP;
    room.bot.leftHandDucks = 0;
    room.bot.rightHandDucks = 0;
    room.bot.x = -2.4;
    room.bot.y = 0;
    room.bot.z = -8.6;
  }
  const allPlayers: RemotePlayerSnapshot[] = [];
  for (const p of room.players.values()) allPlayers.push(serializePlayer(p));
  if (room.bot) allPlayers.push(serializeBot(room.bot));
  broadcastRoom(room, {
    type: 'round:reset',
    stones: room.stones,
    ducks: room.ducks,
    players: allPlayers,
  });
}

function detachPlayerFromRoom(player: ServerPlayer | null): void {
  if (!player) return;
  const room = rooms.get(player.roomCode);
  if (!room) return;
  if (!room.players.has(player.id)) return;

  releaseCarriedStoneOnEntity(room, player, player.id);
  room.players.delete(player.id);
  if (room.players.size === 0) {
    room.lastEmptyAt = Date.now();
  }
  broadcastRoom(room, { type: 'player:left', playerId: player.id });
  syncRoomBot(room);
}

export async function startServer(listenPort: number = PORT, listenHost: string = HOST) {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    );
    next();
  });

  let viteReady = process.env.NODE_ENV === 'production';
  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let playerCount = 0;
    for (const room of rooms.values()) {
      playerCount += room.players.size;
    }
    res.json({ ok: true, ready: viteReady, rooms: rooms.size, players: playerCount });
  });

  const vitePromise =
    process.env.NODE_ENV !== 'production'
      ? import('vite')
          .then(({ createServer: createViteServer }) =>
            createViteServer({
              server: { middlewareMode: true },
              appType: 'spa',
            }),
          )
          .then((vite) => {
            viteServer = vite;
            viteReady = true;
            return vite;
          })
          .catch((err) => {
            console.error('Failed to initialize Vite dev middleware:', err);
            throw err;
          })
      : null;

  if (vitePromise) {
    app.use(async (req, res, next) => {
      try {
        const vite = viteServer ?? (await vitePromise);
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const server = http.createServer(app);
  server.on('close', () => {
    void viteServer?.close().catch(() => {});
  });
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16384,
  });

  wss.on('connection', (ws) => {
    let activePlayer: ServerPlayer | null = null;

    ws.on('pong', () => {
      if (activePlayer) {
        activePlayer.lastHeartbeat = Date.now();
      }
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(raw.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'join') {
        const room = getOrCreateRoom(msg.roomCode);
        const character = sanitizeCharacter(msg.character);
        const name = sanitizeName(msg.name, character);
        const requestedMode = typeof msg.roomMode === 'string' ? sanitizeRoomMode(msg.roomMode) : null;

        if (activePlayer) {
          if (activePlayer.roomCode === room.code) {
            activePlayer.character = character;
            activePlayer.name = name;
            if (requestedMode !== null) {
              room.allowBot = requestedMode === 'ai';
              syncRoomBot(room);
              broadcastRoom(room, { type: 'room:mode', roomMode: room.allowBot ? 'ai' : 'multiplayer' });
            }
            broadcastRoom(room, { type: 'player:updated', player: serializePlayer(activePlayer) });
            return;
          }
          detachPlayerFromRoom(activePlayer);
        }

        if (room.players.size === 0 && requestedMode !== null) {
          room.allowBot = requestedMode === 'ai';
        }

        const clamped = clampPlayCoordinates(
          clampFinite(msg.x, -WORLD_PLAY_RADIUS, WORLD_PLAY_RADIUS, PLAYER_SPAWN.x),
          clampFinite(msg.z, -WORLD_PLAY_RADIUS, WORLD_PLAY_RADIUS, PLAYER_SPAWN.z),
        );

        activePlayer = {
          id: randomUUID(),
          socket: ws,
          roomCode: room.code,
          name,
          character,
          x: clamped.x,
          y: clampFinite(msg.y, -1, 30, PLAYER_SPAWN.y),
          z: clamped.z,
          yaw: clampFinite(msg.yaw, -Math.PI * 2, Math.PI * 2, PLAYER_SPAWN.yaw),
          vx: 0,
          vy: 0,
          vz: 0,
          grounded: true,
          carriedStoneId: null,
          squashY: 1,
          squashXZ: 1,
          hp: MAX_HP,
          leftHandDucks: 0,
          rightHandDucks: 0,
          isBot: false,
          lastHeartbeat: Date.now(),
        };

        room.players.set(activePlayer.id, activePlayer);

        const existingPlayers: RemotePlayerSnapshot[] = [];
        for (const p of room.players.values()) {
          if (p.id !== activePlayer.id) {
            existingPlayers.push(serializePlayer(p));
          }
        }
        if (room.bot && room.allowBot && room.players.size === 1) {
          existingPlayers.push(serializeBot(room.bot));
        }

        sendJson(ws, {
          type: 'room:init',
          playerId: activePlayer.id,
          roomCode: room.code,
          roomMode: room.allowBot ? 'ai' : 'multiplayer',
          stones: room.stones,
          ducks: room.ducks,
          projectiles: room.projectiles,
          players: existingPlayers,
          winnerName: room.winnerName,
        });

        broadcastRoom(
          room,
          { type: 'player:joined', player: serializePlayer(activePlayer) },
          activePlayer.id,
        );
        syncRoomBot(room);
        return;
      }

      if (!activePlayer) return;
      const room = rooms.get(activePlayer.roomCode);
      if (!room) return;
      activePlayer.lastHeartbeat = Date.now();

      if (type === 'player:update') {
        const clamped = clampPlayCoordinates(
          clampFinite(msg.x, -WORLD_PLAY_RADIUS, WORLD_PLAY_RADIUS, activePlayer.x),
          clampFinite(msg.z, -WORLD_PLAY_RADIUS, WORLD_PLAY_RADIUS, activePlayer.z),
        );
        activePlayer.x = clamped.x;
        activePlayer.y = clampFinite(msg.y, -1, 30, activePlayer.y);
        activePlayer.z = clamped.z;
        activePlayer.yaw = clampFinite(msg.yaw, -Math.PI * 4, Math.PI * 4, activePlayer.yaw);
        activePlayer.vx = clampFinite(msg.vx, -15, 15, 0);
        activePlayer.vy = clampFinite(msg.vy, -40, 40, 0);
        activePlayer.vz = clampFinite(msg.vz, -15, 15, 0);
        activePlayer.grounded = typeof msg.grounded === 'boolean' ? msg.grounded : activePlayer.grounded;
        activePlayer.squashY = clampFinite(msg.squashY, 0.5, 1.5, 1);
        activePlayer.squashXZ = clampFinite(msg.squashXZ, 0.5, 1.5, 1);

        broadcastRoom(
          room,
          { type: 'player:updated', player: serializePlayer(activePlayer) },
          activePlayer.id,
        );
        return;
      }

      if (type === 'character:change') {
        activePlayer.character = sanitizeCharacter(msg.character);
        if (typeof msg.name === 'string') {
          activePlayer.name = sanitizeName(msg.name, activePlayer.character);
        }
        broadcastRoom(
          room,
          { type: 'player:updated', player: serializePlayer(activePlayer) },
          activePlayer.id,
        );
        syncRoomBot(room);
        return;
      }

      if (type === 'room:mode') {
        const nextMode = sanitizeRoomMode(msg.roomMode);
        room.allowBot = nextMode === 'ai';
        syncRoomBot(room);
        broadcastRoom(room, { type: 'room:mode', roomMode: nextMode });
        return;
      }

      if (type === 'stone:pickup') {
        const stoneId = typeof msg.stoneId === 'string' ? msg.stoneId : '';
        const stone = room.stones.find((s) => s.id === stoneId);

        // Allow client's latest near-sync coordinates (clamped to sane step radius)
        const px = clampFinite(msg.px, activePlayer.x - 2.4, activePlayer.x + 2.4, activePlayer.x);
        const py = clampFinite(msg.py, activePlayer.y - 2.4, activePlayer.y + 2.4, activePlayer.y);
        const pz = clampFinite(msg.pz, activePlayer.z - 2.4, activePlayer.z + 2.4, activePlayer.z);

        // Require BOTH hands free of ducks before picking up a Red Cube
        let valid = Boolean(stone) && canPlayerGrabRedCube(activePlayer);
        if (stone && valid) {
          if (stone.carriedBy) {
            valid = false;
          } else if (hasStoneOnTop(stone, room.stones, null)) {
            valid = false;
          } else {
            const distXZ = Math.hypot(stone.x - px, stone.z - pz);
            const dy = stone.y - py;
            if (distXZ > PICKUP_RANGE + 0.5 || dy > MAX_REACH_ABOVE_FEET + 0.2 || dy < -MAX_REACH_BELOW_FEET - 0.2) {
              valid = false;
            }
            // Prevent pulling a stone out from under any player's feet
            if (valid) {
              for (const other of room.players.values()) {
                const underOther = findStoneUnderFoot(other.x, other.y, other.z, room.stones, other.carriedStoneId);
                if (underOther && underOther.id === stone.id) {
                  valid = false;
                  break;
                }
              }
            }
          }
        }

        if (!valid || !stone) {
          sendJson(ws, {
            type: 'action:rejected',
            action: 'pickup',
            carriedStoneId: activePlayer.carriedStoneId,
            stones: room.stones,
          });
          return;
        }

        activePlayer.x = px;
        activePlayer.y = py;
        activePlayer.z = pz;
        stone.carriedBy = activePlayer.id;
        stone.discovered = true;
        activePlayer.carriedStoneId = stone.id;

        broadcastRoom(room, { type: 'stone:updated', stone });
        broadcastRoom(room, { type: 'player:updated', player: serializePlayer(activePlayer) }, activePlayer.id);
        return;
      }

      if (type === 'stone:place') {
        const stoneId = typeof msg.stoneId === 'string' ? msg.stoneId : '';
        const stone = room.stones.find((s) => s.id === stoneId);

        if (!stone || activePlayer.carriedStoneId !== stone.id || stone.carriedBy !== activePlayer.id) {
          sendJson(ws, {
            type: 'action:rejected',
            action: 'place',
            carriedStoneId: activePlayer.carriedStoneId,
            stones: room.stones,
          });
          return;
        }

        const px = clampFinite(msg.px, activePlayer.x - 2.4, activePlayer.x + 2.4, activePlayer.x);
        const py = clampFinite(msg.py, activePlayer.y - 2.4, activePlayer.y + 2.4, activePlayer.y);
        const pz = clampFinite(msg.pz, activePlayer.z - 2.4, activePlayer.z + 2.4, activePlayer.z);
        const pyaw = clampFinite(msg.pyaw, -Math.PI * 4, Math.PI * 4, activePlayer.yaw);

        const preview = computePlacementPreview(
          { x: px, y: py, z: pz, yaw: pyaw, carriedStoneId: stone.id },
          room.stones,
          WORLD_COLLIDERS,
          POND_ZONES,
        );

        if (!preview.valid) {
          sendJson(ws, {
            type: 'action:rejected',
            action: 'place',
            carriedStoneId: activePlayer.carriedStoneId,
            stones: room.stones,
          });
          return;
        }

        activePlayer.x = px;
        activePlayer.y = py;
        activePlayer.z = pz;
        activePlayer.yaw = pyaw;
        stone.x = preview.x;
        stone.y = preview.y;
        stone.z = preview.z;
        stone.yaw = preview.isStacking ? 0 : pyaw;
        stone.carriedBy = null;
        stone.discovered = true;
        activePlayer.carriedStoneId = null;

        broadcastRoom(room, { type: 'stone:updated', stone });
        broadcastRoom(room, { type: 'player:updated', player: serializePlayer(activePlayer) }, activePlayer.id);
        return;
      }

      if (type === 'duck:grab') {
        const duckId = typeof msg.duckId === 'string' ? msg.duckId : '';
        const duck = room.ducks.find((d) => d.id === duckId);
        const px = clampFinite(msg.px, activePlayer.x - 2.4, activePlayer.x + 2.4, activePlayer.x);
        const py = clampFinite(msg.py, activePlayer.y - 2.4, activePlayer.y + 2.4, activePlayer.y);
        const pz = clampFinite(msg.pz, activePlayer.z - 2.4, activePlayer.z + 2.4, activePlayer.z);

        const valid =
          Boolean(duck) &&
          duck!.active &&
          canPlayerGrabDuck(activePlayer) &&
          Math.hypot(duck!.x - px, duck!.z - pz) <= DUCK_GRAB_RANGE + 0.65 &&
          Math.abs(duck!.y - py) <= 1.85;

        if (!valid || !duck || !addDuckToHands(activePlayer)) {
          sendJson(ws, {
            type: 'action:rejected',
            action: 'duck_grab',
            carriedStoneId: activePlayer.carriedStoneId,
            stones: room.stones,
          });
          return;
        }

        activePlayer.x = px;
        activePlayer.y = py;
        activePlayer.z = pz;
        duck.active = false;
        duck.respawnTimer = 7.5;
        broadcastRoom(room, { type: 'ducks:sync', ducks: room.ducks });
        broadcastRoom(room, { type: 'player:updated', player: serializePlayer(activePlayer) });
        return;
      }

      if (type === 'duck:throw') {
        if (room.winnerName) return;
        const px = clampFinite(msg.px, activePlayer.x - 2.4, activePlayer.x + 2.4, activePlayer.x);
        const py = clampFinite(msg.py, activePlayer.y - 2.4, activePlayer.y + 2.4, activePlayer.y);
        const pz = clampFinite(msg.pz, activePlayer.z - 2.4, activePlayer.z + 2.4, activePlayer.z);

        const hand = consumeDuckFromHands(activePlayer);
        if (!hand) {
          sendJson(ws, {
            type: 'action:rejected',
            action: 'duck_throw',
            carriedStoneId: activePlayer.carriedStoneId,
            stones: room.stones,
          });
          return;
        }

        const rawDx = clampFinite(msg.dirX, -1, 1, -Math.sin(activePlayer.yaw));
        const rawDy = clampFinite(msg.dirY, -0.7, 1, 0.14);
        const rawDz = clampFinite(msg.dirZ, -1, 1, -Math.cos(activePlayer.yaw));
        const len = Math.hypot(rawDx, rawDy, rawDz) || 1;
        const dirX = rawDx / len;
        const dirY = rawDy / len;
        const dirZ = rawDz / len;

        const rawTargetId = typeof msg.targetId === 'string' ? msg.targetId : null;
        const validTargetId =
          rawTargetId &&
          rawTargetId !== activePlayer.id &&
          (room.players.has(rawTargetId) || (room.bot && room.bot.id === rawTargetId))
            ? rawTargetId
            : null;

        const proj: DuckProjectile = {
          id: randomUUID(),
          ownerId: activePlayer.id,
          x: px + dirX * 0.45,
          y: py + 1.05,
          z: pz + dirZ * 0.45,
          vx: dirX * DUCK_THROW_SPEED,
          vy: dirY * DUCK_THROW_SPEED + DUCK_THROW_UP * 0.35,
          vz: dirZ * DUCK_THROW_SPEED,
          age: 0,
          targetId: validTargetId,
        };
        room.projectiles.push(proj);
        broadcastRoom(room, {
          type: 'projectile:spawned',
          projectile: proj,
          throwerId: activePlayer.id,
          hand,
        });
        broadcastRoom(room, { type: 'player:updated', player: serializePlayer(activePlayer) });
        return;
      }

      if (type === 'stones:reset' || type === 'round:reset') {
        const now = Date.now();
        if (now - room.lastResetAt < 800) return;
        room.lastResetAt = now;
        if (type === 'round:reset') {
          resetRoomRound(room);
        } else {
          room.stones = createInitialStones();
          for (const p of room.players.values()) {
            p.carriedStoneId = null;
          }
          if (room.bot) room.bot.carriedStoneId = null;
          broadcastRoom(room, { type: 'stones:reset', stones: room.stones });
        }
      }
    });

    ws.on('close', () => {
      detachPlayerFromRoom(activePlayer);
      activePlayer = null;
    });

    ws.on('error', () => {
      detachPlayerFromRoom(activePlayer);
      activePlayer = null;
    });
  });

  // Authoritative 25Hz simulation loop for pond duck respawns, flying duck grenades, and solo AI opponent
  const simDt = 0.04;
  const simTimer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (room.players.size === 0) continue;

      if (room.roundResetAt && now >= room.roundResetAt) {
        resetRoomRound(room);
        continue;
      }

      // 1. Duck pond respawn timers
      let ducksChanged = false;
      for (const d of room.ducks) {
        if (!d.active && (d.respawnTimer ?? 0) > 0) {
          d.respawnTimer = (d.respawnTimer ?? 0) - simDt;
          if (d.respawnTimer <= 0) {
            d.respawnTimer = 0;
            d.active = true;
            ducksChanged = true;
          }
        }
      }
      if (ducksChanged) {
        broadcastRoom(room, { type: 'ducks:sync', ducks: room.ducks });
      }

      // 2. Step solo AI opponent when 1 human is in the room
      if (room.bot && !room.winnerName) {
        const human = room.players.values().next().value as ServerPlayer | undefined;
        const target = human
          ? {
              id: human.id,
              x: human.x,
              y: human.y,
              z: human.z,
              vx: human.vx,
              vz: human.vz,
              hp: human.hp,
              totalDucks: human.leftHandDucks + human.rightHandDucks,
            }
          : null;

        const bot = room.bot;
        stepBotAgent(bot, target, room.ducks, room.stones, simDt, {
          onGrabDuck: (duck) => {
            if (!duck.active || !addDuckToHands(bot)) return;
            duck.active = false;
            duck.respawnTimer = 7.5;
            broadcastRoom(room, { type: 'ducks:sync', ducks: room.ducks });
            broadcastRoom(room, { type: 'player:updated', player: serializeBot(bot) });
          },
          onThrowDuck: (dirX, dirY, dirZ) => {
            const hand = consumeDuckFromHands(bot);
            if (!hand) return;
            const proj: DuckProjectile = {
              id: randomUUID(),
              ownerId: bot.id,
              x: bot.x + dirX * 0.45,
              y: bot.y + 1.05,
              z: bot.z + dirZ * 0.45,
              vx: dirX * DUCK_THROW_SPEED,
              vy: dirY * DUCK_THROW_SPEED + DUCK_THROW_UP * 0.35,
              vz: dirZ * DUCK_THROW_SPEED,
              age: 0,
            };
            room.projectiles.push(proj);
            broadcastRoom(room, {
              type: 'projectile:spawned',
              projectile: proj,
              throwerId: bot.id,
              hand,
            });
            broadcastRoom(room, { type: 'player:updated', player: serializeBot(bot) });
          },
          onPickupStone: (stone) => {
            if (stone.carriedBy || !canPlayerGrabRedCube(bot) || hasStoneOnTop(stone, room.stones, null)) return;
            stone.carriedBy = bot.id;
            stone.discovered = true;
            bot.carriedStoneId = stone.id;
            broadcastRoom(room, { type: 'stone:updated', stone });
            broadcastRoom(room, { type: 'player:updated', player: serializeBot(bot) });
          },
          onPlaceStone: (stoneId) => {
            const stone = room.stones.find((s) => s.id === stoneId);
            if (!stone || bot.carriedStoneId !== stone.id) return;
            const preview = computePlacementPreview(
              { x: bot.x, y: bot.y, z: bot.z, yaw: bot.yaw, carriedStoneId: stone.id },
              room.stones,
              WORLD_COLLIDERS,
              POND_ZONES,
            );
            if (preview.valid) {
              stone.x = preview.x;
              stone.y = preview.y;
              stone.z = preview.z;
              stone.yaw = preview.isStacking ? 0 : bot.yaw;
              stone.carriedBy = null;
              bot.carriedStoneId = null;
              broadcastRoom(room, { type: 'stone:updated', stone });
              broadcastRoom(room, { type: 'player:updated', player: serializeBot(bot) });
            }
          },
        });

        bot.netSyncAccum += simDt;
        if (bot.netSyncAccum >= 0.05) {
          bot.netSyncAccum = 0;
          broadcastRoom(room, { type: 'player:updated', player: serializeBot(bot) });
        }
      }

      // 3. Step flying duck projectiles against stones, shields, stone buildings, and players
      if (room.projectiles.length > 0) {
        const actors: Array<{
          id: string;
          x: number;
          y: number;
          z: number;
          yaw: number;
          carriedStoneId: string | null;
        }> = [];
        for (const p of room.players.values()) actors.push(p);
        if (room.bot) actors.push(room.bot);

        for (let i = room.projectiles.length - 1; i >= 0; i--) {
          const proj = room.projectiles[i];
          const res = stepDuckProjectile(proj, simDt, room.stones, actors, WORLD_COLLIDERS, POND_ZONES);
          if (res.impact) {
            room.projectiles.splice(i, 1);
            let targetHp: number | undefined;
            if (res.impact.hit === 'player' && res.impact.targetPlayerId && !room.winnerName) {
              const hitHuman = room.players.get(res.impact.targetPlayerId);
              const hitBot = room.bot && room.bot.id === res.impact.targetPlayerId ? room.bot : null;
              const victim = hitHuman ?? hitBot;
              if (victim) {
                victim.hp = Math.max(0, victim.hp - 1);
                targetHp = victim.hp;
                broadcastRoom(room, {
                  type: 'player:updated',
                  player: hitHuman ? serializePlayer(hitHuman) : serializeBot(hitBot!),
                });

                if (victim.hp === 0) {
                  const ownerHuman = room.players.get(proj.ownerId);
                  const winnerName =
                    ownerHuman?.name ??
                    (room.bot && room.bot.id === proj.ownerId ? room.bot.name : 'Champion');
                  room.winnerName = winnerName;
                  room.roundResetAt = now + 3500;
                  broadcastRoom(room, { type: 'round:over', winnerId: proj.ownerId, winnerName });
                }
              }
            }
            broadcastRoom(room, {
              type: 'projectile:impact',
              id: proj.id,
              hit: res.impact.hit,
              x: res.impact.x,
              y: res.impact.y,
              z: res.impact.z,
              targetPlayerId: res.impact.targetPlayerId,
              targetHp,
              ownerId: proj.ownerId,
              stoneId: res.impact.stoneId,
            });
          } else if (proj.age > 5.0) {
            room.projectiles.splice(i, 1);
          }
        }
      }
    }
  }, 40);
  simTimer.unref();

  // Periodic WebSocket heartbeat & stale empty room cleanup
  const maintenanceTimer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      for (const player of room.players.values()) {
        if (now - player.lastHeartbeat > 65000) {
          try {
            player.socket.terminate();
          } catch {
            // ignore
          }
          detachPlayerFromRoom(player);
        } else if (player.socket.readyState === WebSocket.OPEN) {
          player.socket.ping();
        }
      }
      if (code !== DEFAULT_ROOM && room.players.size === 0 && now - room.lastEmptyAt > 60000) {
        rooms.delete(code);
      }
    }
  }, 20000);
  maintenanceTimer.unref();

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, listenHost, () => {
      server.off('error', reject);
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : listenPort;
      console.log(`Sunlit Ruins server listening on http://${listenHost}:${boundPort} (WebSocket /ws)`);
      resolve();
    });
  });

  return { app, server, wss, STONE_SIZE };
}

const isEntryModule = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isEntryModule) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
