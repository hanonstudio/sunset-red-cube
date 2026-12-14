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
import { POND_ZONES, TEAMMATE_SPAWN, WORLD_COLLIDERS } from './worldLayout.ts';

export type BotBehaviorState = 'seek_duck' | 'seek_los' | 'aim_and_throw' | 'shield_cover';

export interface BotAgentState extends PlayerState {
  id: string;
  name: string;
  character: CharacterKind;
  isBot: true;
  aiState: BotBehaviorState;
  aimDelayTimer: number;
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
  spawn = TEAMMATE_SPAWN,
): BotAgentState {
  return {
    id,
    name: character === 'girl' ? 'AI Girl' : 'AI Boy',
    character,
    isBot: true,
    aiState: 'seek_duck',
    aimDelayTimer: 0.45,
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
    throwCooldown: 0.9,
    grabCooldown: 0.35,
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
  const flightTime = Math.min(1.15, distXZ / DUCK_THROW_SPEED);

  const leadX = target.x + target.vx * flightTime * 0.48;
  const leadZ = target.z + target.vz * flightTime * 0.48;
  const targetY = target.y + 0.88;

  const neededVy = (targetY - startY + 0.5 * DUCK_GRAVITY * flightTime * flightTime) / Math.max(0.15, flightTime);
  const dx = leadX - bot.x;
  const dz = leadZ - bot.z;

  const yawScatter = (Math.random() - 0.5) * 0.08;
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

const STEER_OFFSETS = [0, 0.45, -0.45, 0.92, -0.92, 1.45, -1.45];

/**
 * Proactive obstacle-avoidance steering around pillars, walls, and red stones.
 */
function chooseObstacleAwareSteer(
  bot: BotAgentState,
  desiredX: number,
  desiredZ: number,
  stones: StoneEntity[],
): { x: number; z: number } {
  const mag = Math.hypot(desiredX, desiredZ);
  if (mag < 0.01) return { x: 0, z: 0 };
  const baseX = desiredX / mag;
  const baseZ = desiredZ / mag;

  const probeY = bot.y + 0.62;
  let bestScore = -Infinity;
  let bestX = baseX;
  let bestZ = baseZ;

  for (let i = 0; i < STEER_OFFSETS.length; i++) {
    const rawOffset = STEER_OFFSETS[i];
    const angle = rawOffset * (rawOffset === 0 ? 1 : bot.strafeDir);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = baseX * cosA - baseZ * sinA;
    const cz = baseX * sinA + baseZ * cosA;

    const nearBlocked = hasCoverBetween(
      bot.x,
      probeY,
      bot.z,
      bot.x + cx * 1.45,
      probeY,
      bot.z + cz * 1.45,
      stones,
      WORLD_COLLIDERS,
    );
    const farBlocked =
      nearBlocked ||
      hasCoverBetween(
        bot.x,
        probeY,
        bot.z,
        bot.x + cx * 2.6,
        probeY,
        bot.z + cz * 2.6,
        stones,
        WORLD_COLLIDERS,
      );

    // Keep slight bounds awareness so bot stays inside courtyard arena
    const projX = bot.x + cx * 2.2;
    const projZ = bot.z + cz * 2.2;
    const outOfArena = Math.abs(projX) > 20 || Math.abs(projZ) > 20 ? 1 : 0;

    let score = (cx * baseX + cz * baseZ) * 2.0;
    if (nearBlocked) score -= 5.0;
    else if (farBlocked) score -= 1.8;
    if (outOfArena) score -= 3.5;

    if (score > bestScore) {
      bestScore = score;
      bestX = cx;
      bestZ = cz;
    }
  }

  return { x: bestX, z: bestZ };
}

function turnBotSmoothlyToward(bot: BotAgentState, targetYaw: number, dt: number, rate = 10.5): void {
  const diff = normalizeAngle(targetYaw - bot.yaw);
  const step = Math.min(1, dt * rate);
  bot.yaw = normalizeAngle(bot.yaw + diff * step);
}

export function stepBotAgent(
  bot: BotAgentState,
  target: BotTargetInfo | null,
  ducks: DuckEntity[],
  stones: StoneEntity[],
  dt: number,
  callbacks: BotStepCallbacks,
  bossTarget: BotTargetInfo | null = null,
): void {
  if (bot.hp <= 0) {
    bot.vx = 0;
    bot.vz = 0;
    stepPlayerPhysics(bot, 0, 0, false, false, dt, stones, WORLD_COLLIDERS, POND_ZONES);
    return;
  }

  bot.throwCooldown = Math.max(0, bot.throwCooldown - dt);
  bot.grabCooldown = Math.max(0, bot.grabCooldown - dt);
  bot.shieldTimer = Math.max(0, bot.shieldTimer - dt);
  bot.aimDelayTimer = Math.max(0, bot.aimDelayTimer - dt);
  bot.strafeTimer -= dt;
  bot.coverWaitTimer = Math.max(0, bot.coverWaitTimer - dt);

  if (bot.strafeTimer <= 0) {
    bot.strafeDir = Math.random() > 0.5 ? 1 : -1;
    bot.strafeTimer = 1.5 + Math.random() * 1.6;
  }

  let moveX = 0;
  let moveZ = 0;
  let wantJump = false;
  let explicitFacing = false;

  const totalDucks = bot.leftHandDucks + bot.rightHandDucks;

  // Co-op teammate: AI ONLY attacks Evil Lobster Kid, never the human teammate!
  const activeTarget: BotTargetInfo | null = bossTarget && bossTarget.hp > 0 ? bossTarget : null;

  // Determine state transitions cleanly
  if (bot.carriedStoneId) {
    bot.aiState = 'shield_cover';
  } else if (totalDucks === 0 || (!activeTarget && totalDucks < 3)) {
    bot.aiState = 'seek_duck';
  } else if (!activeTarget) {
    bot.aiState = 'seek_los';
  } else {
    const dist = Math.hypot(activeTarget.x - bot.x, activeTarget.z - bot.z);
    const blockedByCover = hasCoverBetween(
      bot.x,
      bot.y + 0.95,
      bot.z,
      activeTarget.x,
      activeTarget.y + 0.95,
      activeTarget.z,
      stones,
      WORLD_COLLIDERS,
    );
    if (blockedByCover || dist > 17.5) {
      bot.aiState = 'seek_los';
    } else if (bot.aiState !== 'aim_and_throw') {
      bot.aiState = 'aim_and_throw';
      // Brief realistic aim telegraph delay after acquiring line of sight
      bot.aimDelayTimer = Math.max(bot.aimDelayTimer, 0.34 + Math.random() * 0.24);
    }
  }

  // Execute active state machine behavior
  if (bot.aiState === 'shield_cover' && bot.carriedStoneId) {
    if (activeTarget) {
      const dx = activeTarget.x - bot.x;
      const dz = activeTarget.z - bot.z;
      const d = Math.hypot(dx, dz) || 1;
      turnBotSmoothlyToward(bot, Math.atan2(-dx / d, -dz / d), dt, 12);
      explicitFacing = true;
      if (d > 6.5) {
        const steered = chooseObstacleAwareSteer(bot, dx / d, dz / d, stones);
        moveX = steered.x;
        moveZ = steered.z;
      } else {
        const steered = chooseObstacleAwareSteer(
          bot,
          (-dz / d) * bot.strafeDir * 0.65,
          (dx / d) * bot.strafeDir * 0.65,
          stones,
        );
        moveX = steered.x * 0.7;
        moveZ = steered.z * 0.7;
      }
    }
    if (bot.shieldTimer <= 0) {
      callbacks.onPlaceStone(bot.carriedStoneId);
    }
  } else if (bot.aiState === 'seek_duck') {
    // Opportunistic grab if right beside an active duck
    if (bot.grabCooldown <= 0 && canPlayerGrabDuck(bot)) {
      const grabCandidate = findDuckGrabCandidate(bot, ducks);
      if (grabCandidate) {
        callbacks.onGrabDuck(grabCandidate);
        bot.grabCooldown = 0.4;
        bot.aimDelayTimer = 0.38 + Math.random() * 0.24;
      }
    }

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
      const steered = chooseObstacleAwareSteer(bot, dx / dist, dz / dist, stones);
      moveX = steered.x;
      moveZ = steered.z;
      if (dist <= DUCK_GRAB_RANGE * 0.94 && bot.grabCooldown <= 0 && canPlayerGrabDuck(bot)) {
        callbacks.onGrabDuck(nearestDuck);
        bot.grabCooldown = 0.4;
        bot.aimDelayTimer = 0.38 + Math.random() * 0.24;
      }
    } else if (target) {
      const dx = target.x - bot.x;
      const dz = target.z - bot.z;
      const d = Math.hypot(dx, dz) || 1;
      const steered = chooseObstacleAwareSteer(bot, (-dz / d) * bot.strafeDir, (dx / d) * bot.strafeDir, stones);
      moveX = steered.x * 0.65;
      moveZ = steered.z * 0.65;
    }
  } else if (bot.aiState === 'seek_los') {
    if (activeTarget) {
      const dx = activeTarget.x - bot.x;
      const dz = activeTarget.z - bot.z;
      const dist = Math.hypot(dx, dz) || 1;
      const dirToTargetX = dx / dist;
      const dirToTargetZ = dz / dist;
      const perpX = -dirToTargetZ * bot.strafeDir;
      const perpZ = dirToTargetX * bot.strafeDir;

      // Test which flank step gives quicker line of sight around cover
      const leftStepX = bot.x + (-dirToTargetZ) * 2.2;
      const leftStepZ = bot.z + dirToTargetX * 2.2;
      const rightStepX = bot.x + dirToTargetZ * 2.2;
      const rightStepZ = bot.z - dirToTargetX * 2.2;
      const leftClear = !hasCoverBetween(leftStepX, bot.y + 0.95, leftStepZ, activeTarget.x, activeTarget.y + 0.95, activeTarget.z, stones, WORLD_COLLIDERS);
      const rightClear = !hasCoverBetween(rightStepX, bot.y + 0.95, rightStepZ, activeTarget.x, activeTarget.y + 0.95, activeTarget.z, stones, WORLD_COLLIDERS);
      if (leftClear && !rightClear) bot.strafeDir = 1;
      else if (rightClear && !leftClear) bot.strafeDir = -1;

      const rawX = dist > 16.5 ? dirToTargetX * 0.8 + perpX * 0.5 : dirToTargetX * 0.42 + perpX * 0.9;
      const rawZ = dist > 16.5 ? dirToTargetZ * 0.8 + perpZ * 0.5 : dirToTargetZ * 0.42 + perpZ * 0.9;
      const steered = chooseObstacleAwareSteer(bot, rawX, rawZ, stones);
      moveX = steered.x;
      moveZ = steered.z;

      // Opportunistically shield with a nearby red block when low HP & boss is active
      if (canPlayerGrabRedCube(bot) && bot.hp <= 5 && Math.random() < 0.03) {
        const stone = findPickupCandidate(bot, stones);
        if (stone) {
          callbacks.onPickupStone(stone);
          bot.shieldTimer = 2.4;
        }
      }
    } else {
      // Wait alertly near the south courtyard facing the pond while the monster is still underwater
      const guardX = target ? Math.max(-5.5, Math.min(5.5, target.x + 2.2)) : TEAMMATE_SPAWN.x;
      const guardZ = target ? Math.max(3.6, Math.min(10.5, target.z)) : TEAMMATE_SPAWN.z;
      const dx = guardX - bot.x;
      const dz = guardZ - bot.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.2) {
        const steered = chooseObstacleAwareSteer(bot, dx / d, dz / d, stones);
        moveX = steered.x * 0.72;
        moveZ = steered.z * 0.72;
      } else {
        const pondDx = -0.4 - bot.x;
        const pondDz = -2.3 - bot.z;
        turnBotSmoothlyToward(bot, Math.atan2(-pondDx, -pondDz), dt, 6.5);
        explicitFacing = true;
      }
    }
  } else if (bot.aiState === 'aim_and_throw' && activeTarget) {
    const dx = activeTarget.x - bot.x;
    const dz = activeTarget.z - bot.z;
    const dist = Math.hypot(dx, dz) || 1;
    const dirToTargetX = dx / dist;
    const dirToTargetZ = dz / dist;
    const perpX = -dirToTargetZ * bot.strafeDir;
    const perpZ = dirToTargetX * bot.strafeDir;

    // Strafe and maintain medium combat distance
    let desiredX = perpX;
    let desiredZ = perpZ;
    if (dist > 12.2) {
      desiredX = dirToTargetX * 0.72 + perpX * 0.65;
      desiredZ = dirToTargetZ * 0.72 + perpZ * 0.65;
    } else if (dist < 4.8) {
      desiredX = -dirToTargetX * 0.72 + perpX * 0.65;
      desiredZ = -dirToTargetZ * 0.72 + perpZ * 0.65;
    }
    const steered = chooseObstacleAwareSteer(bot, desiredX, desiredZ, stones);
    moveX = steered.x * 0.82;
    moveZ = steered.z * 0.82;

    // Smoothly turn to face the target before releasing the duck
    const desiredFaceYaw = Math.atan2(-dirToTargetX, -dirToTargetZ);
    turnBotSmoothlyToward(bot, desiredFaceYaw, dt, 13);
    explicitFacing = true;

    const facingDiff = Math.abs(normalizeAngle(desiredFaceYaw - bot.yaw));
    if (
      totalDucks > 0 &&
      bot.aimDelayTimer <= 0 &&
      bot.throwCooldown <= 0 &&
      facingDiff < 0.34
    ) {
      const aim = computeBotThrowDirection(bot, activeTarget);
      callbacks.onThrowDuck(aim.dirX, aim.dirY, aim.dirZ);
      bot.throwCooldown = 1.05 + Math.random() * 0.7;
      bot.aimDelayTimer = 0.32 + Math.random() * 0.25;
    }
  }

  // Stuck detection: flip strafe direction & hop cleanly over curbs/blocks
  const movedDist = Math.hypot(bot.x - bot.lastProgressX, bot.z - bot.lastProgressZ);
  if (Math.hypot(moveX, moveZ) > 0.3 && movedDist < 0.045) {
    bot.stuckTimer += dt;
    if (bot.stuckTimer > 0.5) {
      wantJump = true;
      bot.strafeDir *= -1;
      bot.stuckTimer = 0;
    }
  } else {
    bot.stuckTimer = Math.max(0, bot.stuckTimer - dt);
  }
  bot.lastProgressX = bot.x;
  bot.lastProgressZ = bot.z;

  const prevYaw = bot.yaw;
  stepPlayerPhysics(bot, moveX, moveZ, wantJump, wantJump, dt, stones, WORLD_COLLIDERS, POND_ZONES);
  // Keep explicit target-facing orientation when aiming/throwing instead of overwriting with strafe velocity yaw
  if (explicitFacing) {
    bot.yaw = prevYaw;
  }
}
