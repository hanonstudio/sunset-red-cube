import {
  canPlayerGrabDuck,
  canPlayerGrabRedCube,
  DUCK_GRAVITY,
  DUCK_GRAB_RANGE,
  DUCK_THROW_SPEED,
  DUCK_THROW_UP,
  findDuckGrabCandidate,
  findPickupCandidate,
  hasCoverBetween,
  MAX_HP,
  normalizeAngle,
  stepPlayerPhysics,
} from './rules.ts';
import type {
  CharacterKind,
  DuckEntity,
  PlayerState,
  StoneEntity,
} from './types.ts';
import { POND_ZONES, WORLD_COLLIDERS } from './worldLayout.ts';

export interface BotAgentState extends PlayerState {
  id: string;
  name: string;
  character: CharacterKind;
  isBot: true;
  throwCooldown: number;
  grabCooldown: number;
  shieldTimer: number;
  strafeDir: number;
  strafeTimer: number;
  coverWaitTimer: number;
  stuckTimer: number;
  lastProgressX: number;
  lastProgressZ: number;
  netSyncAccum: number;
}

export interface BotTargetInfo {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  hp: number;
  totalDucks: number;
}

export interface BotStepCallbacks {
  onGrabDuck: (duck: DuckEntity) => void;
  onThrowDuck: (dirX: number, dirY: number, dirZ: number) => void;
  onPickupStone: (stone: StoneEntity) => void;
  onPlaceStone: (stoneId: string) => void;
}

export function createBotAgentState(
  character: CharacterKind,
  id = 'bot-opponent',
  spawn = { x: -2.4, y: 0, z: -8.6, yaw: Math.PI },
): BotAgentState {
  return {
    id,
    name: character === 'girl' ? 'Maya (Bot)' : 'Leo (Bot)',
    character,
    isBot: true,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw,
    grounded: true,
    coyoteTimer: 0.1,
    jumpBufferTimer: 0,
    carriedStoneId: null,
    standingOnStoneId: null,
    walkDistance: 0,
    surface: 'stone',
    squashY: 1,
    squashXZ: 1,
    hp: MAX_HP,
    leftHandDucks: 0,
    rightHandDucks: 0,
    throwCooldown: 1.2,
    grabCooldown: 0.4,
    shieldTimer: 0,
    strafeDir: 1,
    strafeTimer: 2.0,
    coverWaitTimer: 0,
    stuckTimer: 0,
    lastProgressX: spawn.x,
    lastProgressZ: spawn.z,
    netSyncAccum: 0,
  };
}

/**
 * Computes ballistic throw vector from bot chest to moving target player.
 */
function computeBotThrowDirection(
  bot: BotAgentState,
  target: BotTargetInfo,
): { dirX: number; dirY: number; dirZ: number } {
  const startY = bot.y + 1.05;
  const distXZ = Math.hypot(target.x - bot.x, target.z - bot.z);
  const flightTime = Math.min(1.1, distXZ / DUCK_THROW_SPEED);

  const leadX = target.x + target.vx * flightTime * 0.45;
  const leadZ = target.z + target.vz * flightTime * 0.45;
  const targetY = target.y + 0.85;

  // Compensate gravity drop: y(t) = startY + (dirY*SPEED + DUCK_THROW_UP*0.35)*t - 0.5*g*t^2
  const neededVy = (targetY - startY + 0.5 * DUCK_GRAVITY * flightTime * flightTime) / Math.max(0.15, flightTime);
  const dx = leadX - bot.x;
  const dz = leadZ - bot.z;

  // Add subtle natural aim scatter so fights feel playful & dodgeable
  const yawScatter = (Math.random() - 0.5) * 0.10;
  const cosS = Math.cos(yawScatter);
  const sinS = Math.sin(yawScatter);
  const rx = dx * cosS - dz * sinS;
  const rz = dx * sinS + dz * cosS;

  const flatLen = Math.max(0.01, Math.hypot(rx, rz));
  const desiredPitchVy = Math.max(-2, Math.min(12, neededVy - DUCK_THROW_UP * 0.35));
  const rawX = rx / flatLen;
  const rawZ = rz / flatLen;
  const rawY = desiredPitchVy / DUCK_THROW_SPEED;
  const len = Math.hypot(rawX, rawY, rawZ) || 1;
  return {
    dirX: rawX / len,
    dirY: rawY / len,
    dirZ: rawZ / len,
  };
}

export function stepBotAgent(
  bot: BotAgentState,
  target: BotTargetInfo | null,
  ducks: DuckEntity[],
  stones: StoneEntity[],
  dt: number,
  callbacks: BotStepCallbacks,
): void {
  bot.throwCooldown = Math.max(0, bot.throwCooldown - dt);
  bot.grabCooldown = Math.max(0, bot.grabCooldown - dt);
  bot.shieldTimer = Math.max(0, bot.shieldTimer - dt);
  bot.strafeTimer -= dt;
  bot.coverWaitTimer = Math.max(0, bot.coverWaitTimer - dt);

  if (bot.strafeTimer <= 0) {
    bot.strafeDir = Math.random() > 0.5 ? 1 : -1;
    bot.strafeTimer = 1.6 + Math.random() * 1.8;
  }

  let moveX = 0;
  let moveZ = 0;
  let wantJump = false;

  const totalDucks = bot.leftHandDucks + bot.rightHandDucks;

  // 1. If carrying a red stone block as a mobile shield, hold toward opponent then place it as cover
  if (bot.carriedStoneId) {
    if (target) {
      const dx = target.x - bot.x;
      const dz = target.z - bot.z;
      const d = Math.hypot(dx, dz) || 1;
      bot.yaw = normalizeAngle(Math.atan2(-dx / d, -dz / d));
      if (d > 6.5) {
        moveX = dx / d;
        moveZ = dz / d;
      } else {
        moveX = (-dz / d) * bot.strafeDir * 0.65;
        moveZ = (dx / d) * bot.strafeDir * 0.65;
      }
    }
    if (bot.shieldTimer <= 0) {
      callbacks.onPlaceStone(bot.carriedStoneId);
    }
  } else {
    // 2. Opportunistically pick up adjacent pond duck if within range & slots open
    if (bot.grabCooldown <= 0 && canPlayerGrabDuck(bot)) {
      const grabCandidate = findDuckGrabCandidate(bot, ducks);
      if (grabCandidate) {
        callbacks.onGrabDuck(grabCandidate);
        bot.grabCooldown = 0.45;
      }
    }

    // 3. Decide between gathering ducks vs flanking/throwing at opponent
    const needMoreDucks = totalDucks === 0 || (totalDucks < 2 && target !== null && bot.throwCooldown > 0.7);
    if (needMoreDucks && canPlayerGrabDuck(bot)) {
      let nearestDuck: DuckEntity | null = null;
      let bestDist = Infinity;
      for (const d of ducks) {
        if (!d.active) continue;
        const dist = Math.hypot(d.x - bot.x, d.z - bot.z);
        if (dist < bestDist) {
          bestDist = dist;
          nearestDuck = d;
        }
      }

      if (nearestDuck) {
        const dx = nearestDuck.x - bot.x;
        const dz = nearestDuck.z - bot.z;
        const dist = Math.hypot(dx, dz) || 1;
        moveX = dx / dist;
        moveZ = dz / dist;
        if (dist <= DUCK_GRAB_RANGE * 0.9 && bot.grabCooldown <= 0) {
          callbacks.onGrabDuck(nearestDuck);
          bot.grabCooldown = 0.45;
        }
      }
    } else if (target) {
      const dx = target.x - bot.x;
      const dz = target.z - bot.z;
      const dist = Math.hypot(dx, dz) || 1;
      const dirToTargetX = dx / dist;
      const dirToTargetZ = dz / dist;
      const perpX = -dirToTargetZ * bot.strafeDir;
      const perpZ = dirToTargetX * bot.strafeDir;

      const blockedByCover = hasCoverBetween(
        bot.x,
        bot.y + 0.95,
        bot.z,
        target.x,
        target.y + 0.95,
        target.z,
        stones,
        WORLD_COLLIDERS,
      );

      // Consider grabbing a nearby red cube shield if opponent has ducks, bot hands are free, and stone is right nearby
      if (
        canPlayerGrabRedCube(bot) &&
        target.totalDucks > 0 &&
        bot.hp <= 6 &&
        Math.random() < 0.04
      ) {
        const stone = findPickupCandidate(bot, stones);
        if (stone) {
          callbacks.onPickupStone(stone);
          bot.shieldTimer = 2.6;
        }
      }

      if (blockedByCover) {
        // Flank smoothly around pillar/wall while advancing to throw range
        moveX = dirToTargetX * 0.45 + perpX * 0.88;
        moveZ = dirToTargetZ * 0.45 + perpZ * 0.88;
      } else if (dist > 11.5) {
        moveX = dirToTargetX * 0.85 + perpX * 0.35;
        moveZ = dirToTargetZ * 0.85 + perpZ * 0.35;
      } else if (dist < 4.5) {
        // Backpedal / dodge while facing opponent
        moveX = -dirToTargetX * 0.7 + perpX * 0.65;
        moveZ = -dirToTargetZ * 0.7 + perpZ * 0.65;
      } else {
        // Strafe playfully in throw band
        moveX = perpX;
        moveZ = perpZ;
      }

      // Throw grenade duck if clear line of sight & cooldown ready
      if (totalDucks > 0 && !blockedByCover && dist <= 17.5 && bot.throwCooldown <= 0) {
        bot.yaw = normalizeAngle(Math.atan2(-dirToTargetX, -dirToTargetZ));
        const aim = computeBotThrowDirection(bot, target);
        callbacks.onThrowDuck(aim.dirX, aim.dirY, aim.dirZ);
        bot.throwCooldown = 1.15 + Math.random() * 0.75;
      }
    } else {
      // Idle patrol around central courtyard when target isn't active
      const angle = Math.atan2(bot.z, bot.x) + 0.6;
      moveX = Math.cos(angle) * 0.5;
      moveZ = Math.sin(angle) * 0.5;
    }
  }

  // Stuck detection: flip strafe direction & hop cleanly over low curbs/blocks
  const movedDist = Math.hypot(bot.x - bot.lastProgressX, bot.z - bot.lastProgressZ);
  if (Math.hypot(moveX, moveZ) > 0.3 && movedDist < 0.06) {
    bot.stuckTimer += dt;
    if (bot.stuckTimer > 0.55) {
      wantJump = true;
      bot.strafeDir *= -1;
      bot.stuckTimer = 0;
    }
  } else {
    bot.stuckTimer = Math.max(0, bot.stuckTimer - dt);
  }
  bot.lastProgressX = bot.x;
  bot.lastProgressZ = bot.z;

  stepPlayerPhysics(bot, moveX, moveZ, wantJump, wantJump, dt, stones, WORLD_COLLIDERS, POND_ZONES);
}
