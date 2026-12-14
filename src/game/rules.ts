import type {
  ColliderBox,
  DuckEntity,
  DuckProjectile,
  GreenWaterProjectile,
  InteractHint,
  LobsterBossState,
  PlacementPreview,
  PlayerState,
  PondZone,
  StoneEntity,
  SurfaceType,
} from './types.ts';
import { POND_ZONES, STONE_SIZE, WORLD_COLLIDERS, WORLD_PLAY_RADIUS } from './worldLayout.ts';

export const PLAYER_RADIUS = 0.34;
export const PLAYER_HEIGHT = 1.42;
export const MOVE_SPEED = 5.4;
export const CARRY_MOVE_SPEED = 4.35;

export const MAX_HP = 10;
export const MAX_LOBSTER_HP = 20;
export const LOBSTER_BOSS_ID = 'evil-lobster';
export const LOBSTER_SPAWN_DELAY = 10.0;
export const LOBSTER_ENRAGE_HP = 10;
export const LOBSTER_BASE_SPEED = 2.25;
export const LOBSTER_ENRAGED_SPEED = MOVE_SPEED * 2;
export const LOBSTER_HEIGHT = 1.56;
export const LOBSTER_HIT_RADIUS = 0.60;
export const LOBSTER_WARP_COOLDOWN_NORMAL = 5.8;
export const LOBSTER_WARP_COOLDOWN_ENRAGED = 3.0;
export const LOBSTER_WARP_VANISH_DURATION = 0.20;
export const LOBSTER_WARP_SPAWN_DURATION = 0.24;
export const GREEN_WATER_SPEED = 14.5;
export const GREEN_WATER_GRAVITY = 7.2;
export const GREEN_WATER_RADIUS = 0.24;

export const MAX_DUCKS_PER_HAND = 2;
export const DUCK_GRAB_RANGE = 2.75;
export const DUCK_GRAVITY = 15.5;
export const DUCK_THROW_SPEED = 17.5;
export const DUCK_THROW_UP = 5.4;
export const DUCK_HIT_RADIUS = 0.44;
export const DUCK_PROJ_RADIUS = 0.16;
export const GRAVITY = 21.0;
export const JUMP_SPEED = 8.8;
export const COYOTE_TIME = 0.11;
export const JUMP_BUFFER_TIME = 0.12;
export const PICKUP_RANGE = 2.35;
export const MAX_REACH_ABOVE_FEET = 1.45;
export const MAX_REACH_BELOW_FEET = 1.25;
export const PLACE_DISTANCE = 1.38;

/**
 * Returns the static terrain/pond/terrace/stair height at (x, z) for a given actor feet height.
 */
export function getEnvironmentFloorAt(
  x: number,
  z: number,
  currentFeetY: number,
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
  stepTolerance = 0.38,
): { y: number; surface: SurfaceType } {
  let bestY = 0;
  let surface: SurfaceType = isFlagstonePath(x, z) ? 'stone' : 'grass';

  // Check ponds
  for (let i = 0; i < ponds.length; i++) {
    const p = ponds[i];
    if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
      bestY = p.floorY;
      surface = 'water';
      break;
    }
  }

  // Check walkable terraces, steps, boulders, and stone building ledges
  const pad = PLAYER_RADIUS * 0.70;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.walkableTop) continue;

    let inside = false;
    if (c.yaw && Math.abs(c.yaw) > 1e-5) {
      const cx = (c.minX + c.maxX) * 0.5;
      const cz = (c.minZ + c.maxZ) * 0.5;
      const halfW = (c.maxX - c.minX) * 0.5;
      const halfD = (c.maxZ - c.minZ) * 0.5;
      const cosY = Math.cos(c.yaw);
      const sinY = Math.sin(c.yaw);
      const dx = x - cx;
      const dz = z - cz;
      const lx = dx * cosY - dz * sinY;
      const lz = dx * sinY + dz * cosY;
      inside = Math.abs(lx) <= halfW + pad && Math.abs(lz) <= halfD + pad;
    } else {
      inside =
        x >= c.minX - pad &&
        x <= c.maxX + pad &&
        z >= c.minZ - pad &&
        z <= c.maxZ + pad;
    }

    if (inside) {
      // Allow stepping up onto low stairs/curbs or landing cleanly on taller stone tops
      if (currentFeetY >= c.maxY - stepTolerance && c.maxY > bestY) {
        bestY = c.maxY;
        surface = 'stone';
      }
    }
  }

  return { y: bestY, surface };
}

export function isFlagstonePath(x: number, z: number): boolean {
  // Central walkway from south garden to north plinth & around pond
  if (Math.abs(x) < 3.6 && z >= -12 && z <= 15) return true;
  // Pond rim apron
  if (x >= -6.4 && x <= 5.6 && z >= -7.4 && z <= 2.8) return true;
  return false;
}

/**
 * Returns true if any other unheld stone is resting on top of `stone`.
 */
export function hasStoneOnTop(
  stone: StoneEntity,
  stones: StoneEntity[],
  carriedStoneId: string | null,
): boolean {
  const half = STONE_SIZE * 0.65;
  for (let i = 0; i < stones.length; i++) {
    const other = stones[i];
    if (other.id === stone.id || other.id === carriedStoneId || Boolean(other.carriedBy)) continue;
    const dx = Math.abs(other.x - stone.x);
    const dz = Math.abs(other.z - stone.z);
    const dy = other.y - (stone.y + STONE_SIZE);
    if (dx < half && dz < half && Math.abs(dy) < 0.12) {
      return true;
    }
  }
  return false;
}

/**
 * Returns the stone currently directly under the player's feet (if any), so we never
 * let the player pull a stone out from directly underneath their own boots.
 */
export function findStoneUnderFoot(
  playerX: number,
  playerY: number,
  playerZ: number,
  stones: StoneEntity[],
  carriedStoneId: string | null,
): StoneEntity | null {
  const half = STONE_SIZE * 0.5 + PLAYER_RADIUS * 0.45;
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.id === carriedStoneId || Boolean(s.carriedBy)) continue;
    const topY = s.y + STONE_SIZE;
    if (
      Math.abs(playerX - s.x) <= half &&
      Math.abs(playerZ - s.z) <= half &&
      Math.abs(playerY - topY) <= 0.14
    ) {
      return s;
    }
  }
  return null;
}

/**
 * Finds the best pickupable stone within reach in front of / around the player.
 */
export function findPickupCandidate(
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'carriedStoneId'>,
  stones: StoneEntity[],
): StoneEntity | null {
  if (player.carriedStoneId !== null) return null;

  const fwdX = -Math.sin(player.yaw);
  const fwdZ = -Math.cos(player.yaw);
  const underFoot = findStoneUnderFoot(player.x, player.y, player.z, stones, null);

  let best: StoneEntity | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (Boolean(s.carriedBy)) continue;
    if (underFoot && underFoot.id === s.id) continue;
    if (hasStoneOnTop(s, stones, null)) continue;

    const dx = s.x - player.x;
    const dz = s.z - player.z;
    const distXZ = Math.hypot(dx, dz);
    if (distXZ > PICKUP_RANGE) continue;

    const dy = s.y - player.y;
    if (dy > MAX_REACH_ABOVE_FEET || dy < -MAX_REACH_BELOW_FEET) continue;

    // Prefer stones in front of the player
    const invLen = distXZ > 0.001 ? 1 / distXZ : 0;
    const dot = distXZ > 0.001 ? (dx * fwdX + dz * fwdZ) * invLen : 1;
    const score = distXZ - dot * 0.65;

    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }

  return best;
}

export function canPlayerGrabRedCube(
  player: Pick<PlayerState, 'carriedStoneId' | 'leftHandDucks' | 'rightHandDucks'>,
): boolean {
  return player.carriedStoneId === null && player.leftHandDucks === 0 && player.rightHandDucks === 0;
}

export function canPlayerGrabDuck(
  player: Pick<PlayerState, 'carriedStoneId' | 'leftHandDucks' | 'rightHandDucks'>,
): boolean {
  return (
    player.carriedStoneId === null &&
    (player.leftHandDucks < MAX_DUCKS_PER_HAND || player.rightHandDucks < MAX_DUCKS_PER_HAND)
  );
}

export function findDuckGrabCandidate(
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'carriedStoneId' | 'leftHandDucks' | 'rightHandDucks'>,
  ducks: DuckEntity[],
): DuckEntity | null {
  if (!canPlayerGrabDuck(player)) return null;

  const fwdX = -Math.sin(player.yaw);
  const fwdZ = -Math.cos(player.yaw);
  let best: DuckEntity | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < ducks.length; i++) {
    const d = ducks[i];
    if (!d.active) continue;
    const dx = d.x - player.x;
    const dz = d.z - player.z;
    const distXZ = Math.hypot(dx, dz);
    if (distXZ > DUCK_GRAB_RANGE) continue;
    const dy = Math.abs(d.y - player.y);
    if (dy > 1.65) continue;

    const inv = distXZ > 0.001 ? 1 / distXZ : 0;
    const dot = distXZ > 0.001 ? (dx * fwdX + dz * fwdZ) * inv : 1;
    const score = distXZ - dot * 0.55;
    if (score < bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/**
 * Computes how many stones are stacked in the column beneath (and including) a stone.
 */
export function getStackLevelForStone(
  stone: StoneEntity,
  stones: StoneEntity[],
  carriedStoneId: string | null,
): number {
  let level = 1;
  let current = stone;
  const half = STONE_SIZE * 0.55;

  for (let depth = 0; depth < 12; depth++) {
    let below: StoneEntity | null = null;
    for (let i = 0; i < stones.length; i++) {
      const candidate = stones[i];
      if (candidate.id === current.id || candidate.id === carriedStoneId || Boolean(candidate.carriedBy)) continue;
      if (
        Math.abs(candidate.x - current.x) < half &&
        Math.abs(candidate.z - current.z) < half &&
        Math.abs(candidate.y + STONE_SIZE - current.y) < 0.12
      ) {
        below = candidate;
        break;
      }
    }
    if (!below) break;
    level += 1;
    current = below;
  }

  return level;
}

/**
 * Computes the placement preview for the currently carried stone.
 *
 * Enforces the signature stacking rule:
 * - Standing on ground (y=0): can place on ground (level 1, y=0) or stack on 1 stone (level 2, y=0.96).
 * - Trying to stack a 3rd stone (y=1.92) while standing on the ground exceeds MAX_REACH_ABOVE_FEET (1.45),
 *   returning `valid: false, reason: 'too_high'`.
 * - Standing on another stone (y=0.96): can now reach y=1.92 (1.92 - 0.96 = 0.96 <= 1.45) to stack the 3rd stone!
 */
export function computePlacementPreview(
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'carriedStoneId'>,
  stones: StoneEntity[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
): PlacementPreview {
  const fwdX = -Math.sin(player.yaw);
  const fwdZ = -Math.cos(player.yaw);
  const probeX = player.x + fwdX * PLACE_DISTANCE;
  const probeZ = player.z + fwdZ * PLACE_DISTANCE;

  // 1. Check if the player is aiming at / adjacent to an exposed top stone to stack onto
  let bestStackTarget: StoneEntity | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.id === player.carriedStoneId || Boolean(s.carriedBy)) continue;
    if (hasStoneOnTop(s, stones, player.carriedStoneId)) continue;

    // Don't snap-stack onto the stone the player is currently standing on
    const topY = s.y + STONE_SIZE;
    const isUnderFoot =
      Math.abs(player.x - s.x) <= STONE_SIZE * 0.5 + PLAYER_RADIUS * 0.45 &&
      Math.abs(player.z - s.z) <= STONE_SIZE * 0.5 + PLAYER_RADIUS * 0.45 &&
      Math.abs(player.y - topY) <= 0.14;
    if (isUnderFoot) continue;

    const dxP = s.x - player.x;
    const dzP = s.z - player.z;
    const distFromPlayer = Math.hypot(dxP, dzP);
    if (distFromPlayer > PICKUP_RANGE) continue;

    // Must be generally in front of the player and close to the forward probe
    const dot = distFromPlayer > 0.001 ? (dxP * fwdX + dzP * fwdZ) / distFromPlayer : 1;
    if (dot < 0.38) continue;

    const distToProbe = Math.hypot(s.x - probeX, s.z - probeZ);
    if (distToProbe > 1.08) continue;

    const score = distToProbe - dot * 0.25;
    if (score < bestScore) {
      bestScore = score;
      bestStackTarget = s;
    }
  }

  if (bestStackTarget) {
    const targetY = bestStackTarget.y + STONE_SIZE;
    const targetLevel = getStackLevelForStone(bestStackTarget, stones, player.carriedStoneId) + 1;
    const heightDelta = targetY - player.y;

    // Check ceiling clearance against arches/walls above targetY
    const blockedByWall = isBoxBlockedByCollider(
      bestStackTarget.x,
      targetY,
      bestStackTarget.z,
      colliders,
    );

    if (blockedByWall) {
      return {
        valid: false,
        reason: 'blocked',
        x: bestStackTarget.x,
        y: targetY,
        z: bestStackTarget.z,
        isStacking: true,
        stackLevel: targetLevel,
        targetStoneId: bestStackTarget.id,
      };
    }

    if (heightDelta > MAX_REACH_ABOVE_FEET) {
      return {
        valid: false,
        reason: 'too_high',
        x: bestStackTarget.x,
        y: targetY,
        z: bestStackTarget.z,
        isStacking: true,
        stackLevel: targetLevel,
        targetStoneId: bestStackTarget.id,
      };
    }

    if (heightDelta < -MAX_REACH_BELOW_FEET) {
      return {
        valid: false,
        reason: 'too_high',
        x: bestStackTarget.x,
        y: targetY,
        z: bestStackTarget.z,
        isStacking: true,
        stackLevel: targetLevel,
        targetStoneId: bestStackTarget.id,
      };
    }

    return {
      valid: true,
      reason: 'ok',
      x: bestStackTarget.x,
      y: targetY,
      z: bestStackTarget.z,
      isStacking: true,
      stackLevel: targetLevel,
      targetStoneId: bestStackTarget.id,
    };
  }

  // 2. Otherwise, place on the ground / terrace in front of the player
  const targetX = probeX;
  const targetZ = probeZ;

  if (Math.hypot(targetX, targetZ) > WORLD_PLAY_RADIUS - 0.8) {
    return {
      valid: false,
      reason: 'out_of_bounds',
      x: targetX,
      y: player.y,
      z: targetZ,
      isStacking: false,
      stackLevel: 1,
      targetStoneId: null,
    };
  }

  const floor = getEnvironmentFloorAt(targetX, targetZ, player.y + 0.35, colliders, ponds);
  const targetY = floor.y;

  // Prevent placing inside solid pillars/walls or overlapping other ground stones
  if (isBoxBlockedByCollider(targetX, targetY, targetZ, colliders)) {
    return {
      valid: false,
      reason: 'blocked',
      x: targetX,
      y: targetY,
      z: targetZ,
      isStacking: false,
      stackLevel: 1,
      targetStoneId: null,
    };
  }

  const half = STONE_SIZE * 0.94;
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.id === player.carriedStoneId || Boolean(s.carriedBy)) continue;
    if (
      Math.abs(s.x - targetX) < half &&
      Math.abs(s.z - targetZ) < half &&
      Math.abs(s.y - targetY) < STONE_SIZE * 0.85
    ) {
      return {
        valid: false,
        reason: 'blocked',
        x: targetX,
        y: targetY,
        z: targetZ,
        isStacking: false,
        stackLevel: 1,
        targetStoneId: null,
      };
    }
  }

  const heightDelta = targetY - player.y;
  if (heightDelta > MAX_REACH_ABOVE_FEET || heightDelta < -MAX_REACH_BELOW_FEET) {
    return {
      valid: false,
      reason: 'too_high',
      x: targetX,
      y: targetY,
      z: targetZ,
      isStacking: false,
      stackLevel: 1,
      targetStoneId: null,
    };
  }

  return {
    valid: true,
    reason: 'ok',
    x: targetX,
    y: targetY,
    z: targetZ,
    isStacking: false,
    stackLevel: 1,
    targetStoneId: null,
  };
}

function isBoxBlockedByCollider(
  cx: number,
  baseY: number,
  cz: number,
  colliders: ColliderBox[],
): boolean {
  const half = STONE_SIZE * 0.45;
  const topY = baseY + STONE_SIZE;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    // Skip walkable surface strictly below baseY
    if (c.maxY <= baseY + 0.04) continue;
    if (c.minY >= topY - 0.04) continue;
    if (c.yaw && Math.abs(c.yaw) > 1e-5) {
      const boxCx = (c.minX + c.maxX) * 0.5;
      const boxCz = (c.minZ + c.maxZ) * 0.5;
      const halfW = (c.maxX - c.minX) * 0.5;
      const halfD = (c.maxZ - c.minZ) * 0.5;
      const cosY = Math.cos(c.yaw);
      const sinY = Math.sin(c.yaw);
      const dx = cx - boxCx;
      const dz = cz - boxCz;
      const lx = dx * cosY - dz * sinY;
      const lz = dx * sinY + dz * cosY;
      if (Math.abs(lx) < halfW + half && Math.abs(lz) < halfD + half) {
        return true;
      }
    } else if (
      cx + half > c.minX &&
      cx - half < c.maxX &&
      cz + half > c.minZ &&
      cz - half < c.maxZ
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves player horizontal movement, gravity, jumping, and vertical collision against
 * world colliders AND placed red cube stones so the boy can jump onto stones!
 */
export function stepPlayerPhysics(
  player: PlayerState,
  inputMoveX: number,
  inputMoveZ: number,
  jumpJustPressed: boolean,
  jumpHeld: boolean,
  dt: number,
  stones: StoneEntity[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
  moveSpeedOverride?: number,
): { landed: boolean; jumped: boolean; impactSpeed: number } {
  const speed = moveSpeedOverride ?? (player.carriedStoneId ? CARRY_MOVE_SPEED : MOVE_SPEED);

  // Normalize movement vector
  const mag = Math.hypot(inputMoveX, inputMoveZ);
  const dirX = mag > 0.01 ? inputMoveX / Math.max(1, mag) : 0;
  const dirZ = mag > 0.01 ? inputMoveZ / Math.max(1, mag) : 0;

  // Smooth horizontal acceleration / deceleration
  const targetVx = dirX * speed;
  const targetVz = dirZ * speed;
  const accel = player.grounded ? 14 : 7.5;
  const blend = 1 - Math.exp(-accel * dt);
  player.vx += (targetVx - player.vx) * blend;
  player.vz += (targetVz - player.vz) * blend;

  // Smoothly turn character toward movement direction
  if (mag > 0.08) {
    const desiredYaw = Math.atan2(-dirX, -dirZ);
    const diff = normalizeAngle(desiredYaw - player.yaw);
    player.yaw = normalizeAngle(player.yaw + diff * (1 - Math.exp(-12 * dt)));
  }

  // Coyote time & jump buffering
  if (player.grounded) {
    player.coyoteTimer = COYOTE_TIME;
  } else {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  if (jumpJustPressed) {
    player.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  let jumped = false;
  if (player.jumpBufferTimer > 0 && player.coyoteTimer > 0) {
    player.vy = JUMP_SPEED;
    player.grounded = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    player.squashY = 1.18;
    player.squashXZ = 0.88;
    jumped = true;
  }

  // Variable jump height cut when Space is released early (minimum tap still clears a red stone)
  if (!jumpHeld && player.vy > 6.0) {
    player.vy *= Math.pow(0.72, dt * 10);
  }

  // Apply gravity
  player.vy -= GRAVITY * dt;

  // Move X & resolve X collisions
  const prevX = player.x;
  const prevZ = player.z;
  player.x += player.vx * dt;
  resolveHorizontalCollisions(player, colliders, stones);

  // Move Z & resolve Z collisions
  player.z += player.vz * dt;
  resolveHorizontalCollisions(player, colliders, stones);

  // Keep within natural circular sanctuary perimeter
  const r = Math.hypot(player.x, player.z);
  if (r > WORLD_PLAY_RADIUS) {
    const scale = WORLD_PLAY_RADIUS / r;
    player.x *= scale;
    player.z *= scale;
  }

  // Track ground distance traveled for gait animation sync
  if (player.grounded) {
    player.walkDistance += Math.hypot(player.x - prevX, player.z - prevZ);
  }

  // Vertical integration & floor resolution
  const prevY = player.y;
  player.y += player.vy * dt;

  const envStepTolerance = player.grounded ? 0.38 : 0.22;
  const envFloor = getEnvironmentFloorAt(
    player.x,
    player.z,
    prevY,
    colliders,
    ponds,
    envStepTolerance,
  );
  let supportY = envFloor.y;
  let supportSurface: SurfaceType = envFloor.surface;
  let supportStoneId: string | null = null;

  // Check if standing on / landing on any placed red stone
  const stoneSupportHalf = STONE_SIZE * 0.5 + PLAYER_RADIUS * 0.45;
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.id === player.carriedStoneId || Boolean(s.carriedBy)) continue;
    if (
      Math.abs(player.x - s.x) <= stoneSupportHalf &&
      Math.abs(player.z - s.z) <= stoneSupportHalf
    ) {
      const topY = s.y + STONE_SIZE;
      // Can land on top if previously above or within small step-tolerance
      if (prevY >= topY - 0.18 && topY > supportY) {
        supportY = topY;
        supportSurface = 'redstone';
        supportStoneId = s.id;
      }
    }
  }

  let landed = false;
  let impactSpeed = 0;

  if (player.y <= supportY) {
    if (!player.grounded && player.vy < -2.2) {
      landed = true;
      impactSpeed = Math.abs(player.vy);
      player.squashY = 0.78;
      player.squashXZ = 1.18;
    }
    player.y = supportY;
    player.vy = 0;
    player.grounded = true;
    player.surface = supportSurface;
    player.standingOnStoneId = supportStoneId;
  } else {
    player.grounded = false;
    player.standingOnStoneId = null;
  }

  // Relax squash-and-stretch back to (1, 1)
  const squashRelax = 1 - Math.exp(-14 * dt);
  player.squashY += (1 - player.squashY) * squashRelax;
  player.squashXZ += (1 - player.squashXZ) * squashRelax;

  return { landed, jumped, impactSpeed };
}

function resolveHorizontalCollisions(
  player: PlayerState,
  colliders: ColliderBox[],
  stones: StoneEntity[],
): void {
  const feetY = player.y;
  const headY = feetY + PLAYER_HEIGHT;
  const stepAllowance = player.grounded ? 0.36 : 0.20;

  // 1. Static colliders
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    // Walkable stairs / ledges / boulders within step-up range don't block horizontally
    if (c.walkableTop && c.maxY <= feetY + stepAllowance) continue;
    if (c.minY >= headY - 0.05 || c.maxY <= feetY + 0.05) continue;

    if (c.yaw && Math.abs(c.yaw) > 1e-5) {
      pushCircleOutOfOrientedBox(player, c, PLAYER_RADIUS);
    } else {
      pushCircleOutOfBox(player, c.minX, c.maxX, c.minZ, c.maxZ, PLAYER_RADIUS);
    }
  }

  // 2. Placed red cube stones
  const half = STONE_SIZE * 0.5;
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.id === player.carriedStoneId || Boolean(s.carriedBy)) continue;
    const sTop = s.y + STONE_SIZE;
    // If player feet are near or above the top of the stone, they can stand on it
    if (feetY >= sTop - 0.16) continue;
    if (s.y >= headY - 0.05) continue;

    pushCircleOutOfBox(
      player,
      s.x - half,
      s.x + half,
      s.z - half,
      s.z + half,
      PLAYER_RADIUS,
    );
  }
}

function pushCircleOutOfOrientedBox(
  player: PlayerState,
  c: ColliderBox,
  radius: number,
): void {
  const cx = (c.minX + c.maxX) * 0.5;
  const cz = (c.minZ + c.maxZ) * 0.5;
  const halfW = (c.maxX - c.minX) * 0.5;
  const halfD = (c.maxZ - c.minZ) * 0.5;
  const yaw = c.yaw ?? 0;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const dx = player.x - cx;
  const dz = player.z - cz;
  const localPlayer = {
    x: dx * cosY - dz * sinY,
    z: dx * sinY + dz * cosY,
  };
  const beforeX = localPlayer.x;
  const beforeZ = localPlayer.z;
  pushCircleOutOfBox(localPlayer, -halfW, halfW, -halfD, halfD, radius);
  if (localPlayer.x !== beforeX || localPlayer.z !== beforeZ) {
    player.x = cx + localPlayer.x * cosY + localPlayer.z * sinY;
    player.z = cz - localPlayer.x * sinY + localPlayer.z * cosY;
  }
}

function pushCircleOutOfBox(
  player: { x: number; z: number },
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  radius: number,
): void {
  const closestX = Math.max(minX, Math.min(player.x, maxX));
  const closestZ = Math.max(minZ, Math.min(player.z, maxZ));
  const dx = player.x - closestX;
  const dz = player.z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) return;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    player.x += (dx / dist) * push;
    player.z += (dz / dist) * push;
  } else {
    // Center is inside the box; push out along shortest axis
    const leftPen = player.x - minX;
    const rightPen = maxX - player.x;
    const frontPen = player.z - minZ;
    const backPen = maxZ - player.z;
    const minPen = Math.min(leftPen, rightPen, frontPen, backPen);
    if (minPen === leftPen) player.x = minX - radius;
    else if (minPen === rightPen) player.x = maxX + radius;
    else if (minPen === frontPen) player.z = minZ - radius;
    else player.z = maxZ + radius;
  }
}

export function computeStackMetrics(
  stones: StoneEntity[],
  carriedStoneId: string | null,
): { stonesFound: number; tallestStack: number; cairnAchieved: boolean } {
  let stonesFound = 0;
  let tallestStack = 0;

  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.discovered) stonesFound += 1;
    if (s.id === carriedStoneId || Boolean(s.carriedBy)) continue;
    const level = getStackLevelForStone(s, stones, carriedStoneId);
    if (level > tallestStack) tallestStack = level;
  }

  return {
    stonesFound,
    tallestStack,
    cairnAchieved: tallestStack >= 3,
  };
}

export function deriveInteractHint(
  player: Pick<PlayerState, 'carriedStoneId' | 'leftHandDucks' | 'rightHandDucks'>,
  pickupCandidate: StoneEntity | null,
  placementPreview: PlacementPreview | null,
  duckCandidate: DuckEntity | null = null,
): InteractHint {
  if (player.carriedStoneId && placementPreview) {
    if (placementPreview.valid) {
      if (placementPreview.isStacking) {
        return {
          mode: 'place',
          label: `Stack Stone (${placementPreview.stackLevel} high)`,
          sublabel: 'Press E to stack',
        };
      }
      return {
        mode: 'place',
        label: 'Place Stone',
        sublabel: 'Press E to place down',
      };
    }
    if (placementPreview.reason === 'too_high') {
      return {
        mode: 'too_high',
        label: 'Too High to Reach',
        sublabel: 'Place another stone nearby and stand on it to stack higher',
      };
    }
    return {
      mode: 'blocked',
      label: 'Space Blocked',
      sublabel: 'Step into an open spot to place',
    };
  }

  if (duckCandidate) {
    const totalDucks = player.leftHandDucks + player.rightHandDucks;
    return {
      mode: 'grab_duck',
      label: 'Grab Rubber Duck',
      sublabel: `Press E · ${totalDucks}/4 held (2 per hand max)`,
    };
  }

  if (pickupCandidate) {
    if (!canPlayerGrabRedCube(player)) {
      return {
        mode: 'hands_full',
        label: 'Need Both Hands Free',
        sublabel: 'Throw your held ducks first (Left-Click) to grab the Red Cube',
      };
    }
    return {
      mode: 'pickup',
      label: 'Red Cube Stone',
      sublabel: 'Press E to pick up',
    };
  }

  return { mode: 'none', label: '' };
}

export interface DuckProjectileActor {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  carriedStoneId: string | null;
  hitRadius?: number;
  hitHeight?: number;
}

export interface DuckProjectileStepResult {
  impact: {
    hit: 'player' | 'stone' | 'building' | 'ground';
    x: number;
    y: number;
    z: number;
    targetPlayerId?: string;
    stoneId?: string;
  } | null;
}

function segmentIntersectsAABB(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  pad: number,
): number | null {
  let tMin = 0;
  let tMax = 1;
  const dirs = [bx - ax, by - ay, bz - az];
  const starts = [ax, ay, az];
  const mins = [minX - pad, minY - pad, minZ - pad];
  const maxs = [maxX + pad, maxY + pad, maxZ + pad];

  for (let axis = 0; axis < 3; axis++) {
    const d = dirs[axis];
    const s = starts[axis];
    if (Math.abs(d) < 1e-8) {
      if (s < mins[axis] || s > maxs[axis]) return null;
    } else {
      const inv = 1 / d;
      let t1 = (mins[axis] - s) * inv;
      let t2 = (maxs[axis] - s) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  return tMin;
}

function segmentIntersectsCollider(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  c: ColliderBox,
  pad: number,
): number | null {
  if (!c.yaw || Math.abs(c.yaw) <= 1e-5) {
    return segmentIntersectsAABB(ax, ay, az, bx, by, bz, c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ, pad);
  }
  const cx = (c.minX + c.maxX) * 0.5;
  const cz = (c.minZ + c.maxZ) * 0.5;
  const hw = (c.maxX - c.minX) * 0.5;
  const hd = (c.maxZ - c.minZ) * 0.5;
  const cosY = Math.cos(c.yaw);
  const sinY = Math.sin(c.yaw);

  const dax = ax - cx;
  const daz = az - cz;
  const dbx = bx - cx;
  const dbz = bz - cz;
  return segmentIntersectsAABB(
    dax * cosY - daz * sinY,
    ay,
    dax * sinY + daz * cosY,
    dbx * cosY - dbz * sinY,
    by,
    dbx * sinY + dbz * cosY,
    -hw,
    hw,
    c.minY,
    c.maxY,
    -hd,
    hd,
    pad,
  );
}

/**
 * Steps a thrown duck projectile along a ballistic arc and checks swept collisions
 * against placed & held red stone blocks, solid stone buildings, players, and ground.
 */
export function stepDuckProjectile(
  proj: DuckProjectile,
  dt: number,
  stones: StoneEntity[],
  actors: DuckProjectileActor[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
): DuckProjectileStepResult {
  const ax = proj.x;
  const ay = proj.y;
  const az = proj.z;

  proj.age += dt;

  // Apply smooth mid-air homing/curving toward locked opponent center mass
  if (proj.targetId && proj.age < 1.35) {
    const target = actors.find((a) => a.id === proj.targetId && a.id !== proj.ownerId);
    if (target) {
      const tx = target.x;
      const ty = target.y + 0.88;
      const tz = target.z;
      const dx = tx - ax;
      const dz = tz - az;
      const distXZ = Math.hypot(dx, dz);
      if (distXZ > 0.25) {
        const horizSpeed = Math.max(8.5, Math.hypot(proj.vx, proj.vz));
        const desiredVx = (dx / distXZ) * horizSpeed;
        const desiredVz = (dz / distXZ) * horizSpeed;
        const horizSteer = 1 - Math.exp(-5.8 * dt);
        proj.vx += (desiredVx - proj.vx) * horizSteer;
        proj.vz += (desiredVz - proj.vz) * horizSteer;

        const estTime = Math.max(0.08, Math.min(1.2, distXZ / horizSpeed));
        const idealVy = Math.max(-9.0, Math.min(12.0, (ty - ay) / estTime + 0.5 * DUCK_GRAVITY * estTime));
        const vertSteer = 1 - Math.exp(-3.4 * dt);
        proj.vy += (idealVy - proj.vy) * vertSteer;
      }
    }
  }

  proj.vy -= DUCK_GRAVITY * dt;
  const bx = ax + proj.vx * dt;
  const by = ay + proj.vy * dt;
  const bz = az + proj.vz * dt;

  let bestT = Infinity;
  let bestImpact: DuckProjectileStepResult['impact'] = null;

  const halfStone = STONE_SIZE * 0.5;

  // 1. Red cube stones (both placed on courtyard/stacks AND held in front of carriers as mobile shields)
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (!s.carriedBy) {
      const t = segmentIntersectsAABB(
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        s.x - halfStone,
        s.x + halfStone,
        s.y,
        s.y + STONE_SIZE,
        s.z - halfStone,
        s.z + halfStone,
        DUCK_PROJ_RADIUS,
      );
      if (t !== null && t < bestT) {
        bestT = t;
        bestImpact = {
          hit: 'stone',
          stoneId: s.id,
          x: ax + (bx - ax) * t,
          y: ay + (by - ay) * t,
          z: az + (bz - az) * t,
        };
      }
    } else if (s.carriedBy !== proj.ownerId) {
      // Carried stone acts as a sturdy red shield directly in front of the carrier
      const holder = actors.find((a) => a.id === s.carriedBy);
      if (holder) {
        const shieldX = holder.x - Math.sin(holder.yaw) * 0.66;
        const shieldZ = holder.z - Math.cos(holder.yaw) * 0.66;
        const shieldHalf = STONE_SIZE * 0.36;
        const shieldMinY = holder.y + 0.42;
        const shieldMaxY = shieldMinY + STONE_SIZE * 0.68;
        const t = segmentIntersectsAABB(
          ax,
          ay,
          az,
          bx,
          by,
          bz,
          shieldX - shieldHalf,
          shieldX + shieldHalf,
          shieldMinY,
          shieldMaxY,
          shieldZ - shieldHalf,
          shieldZ + shieldHalf,
          DUCK_PROJ_RADIUS,
        );
        if (t !== null && t < bestT) {
          bestT = t;
          bestImpact = {
            hit: 'stone',
            stoneId: s.id,
            x: ax + (bx - ax) * t,
            y: ay + (by - ay) * t,
            z: az + (bz - az) * t,
          };
        }
      }
    }
  }

  // 2. Solid stone buildings, ruins piers, arches, watchtower, pillars, cliffs, boulders
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind === 'coping') continue; // Low 9cm pond curbs don't block throws across water
    const t = segmentIntersectsCollider(ax, ay, az, bx, by, bz, c, DUCK_PROJ_RADIUS);
    if (t !== null && t < bestT) {
      bestT = t;
      bestImpact = {
        hit: 'building',
        x: ax + (bx - ax) * t,
        y: ay + (by - ay) * t,
        z: az + (bz - az) * t,
      };
    }
  }

  // 3. Target player / boss hitboxes (excluding thrower)
  for (let i = 0; i < actors.length; i++) {
    const actor = actors[i];
    if (actor.id === proj.ownerId) continue;
    const hitRadius = actor.hitRadius ?? DUCK_HIT_RADIUS;
    const hitHeight = actor.hitHeight ?? PLAYER_HEIGHT;
    const t = segmentIntersectsAABB(
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      actor.x - hitRadius,
      actor.x + hitRadius,
      actor.y,
      actor.y + hitHeight,
      actor.z - hitRadius,
      actor.z + hitRadius,
      DUCK_PROJ_RADIUS * 0.5,
    );
    if (t !== null && t < bestT) {
      const hx = ax + (bx - ax) * t;
      const hz = az + (bz - az) * t;
      if (Math.hypot(hx - actor.x, hz - actor.z) <= hitRadius + DUCK_PROJ_RADIUS) {
        bestT = t;
        bestImpact = {
          hit: 'player',
          targetPlayerId: actor.id,
          x: hx,
          y: ay + (by - ay) * t,
          z: hz,
        };
      }
    }
  }

  // 4. Floor / Water impact check
  const env = getEnvironmentFloorAt(bx, bz, Math.max(0, by), colliders, ponds, 0.05);
  const floorY = (env.surface === 'water' ? 0.02 : env.y) + DUCK_PROJ_RADIUS;
  if (by <= floorY && by < ay) {
    const denom = ay - by;
    const t = denom > 1e-6 ? Math.max(0, Math.min(1, (ay - floorY) / denom)) : 1;
    if (t < bestT) {
      bestT = t;
      bestImpact = {
        hit: 'ground',
        x: ax + (bx - ax) * t,
        y: floorY,
        z: az + (bz - az) * t,
      };
    }
  }

  if (bestImpact) {
    proj.x = bestImpact.x;
    proj.y = bestImpact.y;
    proj.z = bestImpact.z;
    return { impact: bestImpact };
  }

  proj.x = bx;
  proj.y = by;
  proj.z = bz;
  return { impact: null };
}

/**
 * Returns true if a stone building collider or placed red block blocks direct line of sight
 * between two points (used by AI to flank cover or hide behind stone walls).
 */
export function hasCoverBetween(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  stones: StoneEntity[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
): boolean {
  const half = STONE_SIZE * 0.5;
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (s.carriedBy) continue;
    if (
      segmentIntersectsAABB(
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        s.x - half,
        s.x + half,
        s.y,
        s.y + STONE_SIZE,
        s.z - half,
        s.z + half,
        0.05,
      ) !== null
    ) {
      return true;
    }
  }
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind === 'coping') continue;
    if (segmentIntersectsCollider(ax, ay, az, bx, by, bz, c, 0.05) !== null) {
      return true;
    }
  }
  return false;
}

export interface ConeTargetCandidate {
  id: string;
  x: number;
  y: number;
  z: number;
}

/**
 * Selects the best visible opponent inside a generous forward cone (~30 deg half-angle)
 * from the camera's facing direction while respecting ruin/block line-of-sight cover.
 */
export function findConeTargetOpponent(
  playerOrigin: { x: number; y: number; z: number },
  cameraOrigin: { x: number; y: number; z: number },
  cameraForward: { x: number; y: number; z: number },
  candidates: ConeTargetCandidate[],
  stones: StoneEntity[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  options: { maxAngleRad?: number; maxRange?: number } = {},
): ConeTargetCandidate | null {
  const maxAngleRad = options.maxAngleRad ?? (30 * Math.PI) / 180;
  const maxRange = options.maxRange ?? 28;
  const fwdLen = Math.hypot(cameraForward.x, cameraForward.y, cameraForward.z) || 1;
  const cfx = cameraForward.x / fwdLen;
  const cfy = cameraForward.y / fwdLen;
  const cfz = cameraForward.z / fwdLen;

  let best: ConeTargetCandidate | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const pDx = c.x - playerOrigin.x;
    const pDy = c.y - playerOrigin.y;
    const pDz = c.z - playerOrigin.z;
    const playerDist = Math.hypot(pDx, pDy, pDz);
    if (playerDist < 0.4 || playerDist > maxRange) continue;

    // Ignore targets well behind the player character relative to camera facing
    if (playerDist > 1.6 && pDx * cfx + pDz * cfz <= -0.5) continue;

    const vx = c.x - cameraOrigin.x;
    const vy = c.y + 0.88 - cameraOrigin.y;
    const vz = c.z - cameraOrigin.z;
    const camDist = Math.hypot(vx, vy, vz);
    if (camDist < 0.2) continue;

    const cosAngle = Math.max(-1, Math.min(1, (vx * cfx + vy * cfy + vz * cfz) / camDist));
    const angle = Math.acos(cosAngle);
    if (angle > maxAngleRad) continue;

    if (
      hasCoverBetween(
        playerOrigin.x,
        playerOrigin.y + 1.05,
        playerOrigin.z,
        c.x,
        c.y + 0.95,
        c.z,
        stones,
        colliders,
      )
    ) {
      continue;
    }

    const score = angle + playerDist * 0.008;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }

  return best;
}

export function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ---------------------------------------------------------------------------
// Evil Lobster Kid Boss & Green Water Projectile Mechanics
// ---------------------------------------------------------------------------
const LOBSTER_POND_CENTER_X = -0.4;
const LOBSTER_POND_CENTER_Z = -2.3;
const LOBSTER_POND_FLOOR_Y = -0.22;
const LOBSTER_SUBMERGED_Y = -1.78;
const LOBSTER_EMERGE_DURATION = 1.25;
const LOBSTER_STEER_OFFSETS = [0, 0.48, -0.48, 0.96, -0.96, 1.5, -1.5, 2.2, -2.2];
const LOBSTER_WARP_ANCHORS: ReadonlyArray<{ x: number; z: number }> = [
  { x: -0.4, z: -2.3 }, // Central pond
  { x: -8.8, z: -7.2 }, // Waterfall plunge pool
  { x: 0.2, z: -9.8 }, // North overlook plinth
  { x: 7.2, z: 5.2 }, // East courtyard
  { x: -7.4, z: 7.6 }, // West courtyard
  { x: 0.0, z: 12.2 }, // South archway courtyard
  { x: 8.5, z: -8.5 }, // Northeast lawn
  { x: 14.8, z: 0.2 }, // East stone terrace
  { x: -4.8, z: -12.8 }, // Northwest rim
  { x: -9.5, z: 2.8 }, // Southwest colonnade yard
];

export function createInitialLobsterBoss(): LobsterBossState {
  return {
    id: LOBSTER_BOSS_ID,
    name: 'Evil Lobster Kid',
    x: LOBSTER_POND_CENTER_X,
    y: LOBSTER_SUBMERGED_Y,
    z: LOBSTER_POND_CENTER_Z,
    yaw: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    hp: MAX_LOBSTER_HP,
    maxHp: MAX_LOBSTER_HP,
    phase: 'submerged',
    timer: LOBSTER_SPAWN_DELAY,
    shootCooldown: 1.1,
    windupTimer: 0,
    walkDistance: 0,
    grounded: false,
    targetPlayerId: null,
    patrolAngle: 0,
    warpState: 'none',
    warpTimer: 0,
    warpCooldown: LOBSTER_WARP_COOLDOWN_NORMAL,
    warpTargetX: LOBSTER_POND_CENTER_X,
    warpTargetY: LOBSTER_POND_FLOOR_Y,
    warpTargetZ: LOBSTER_POND_CENTER_Z,
    warpOriginY: LOBSTER_POND_FLOOR_Y,
  };
}

export interface LobsterTargetCandidate {
  id: string;
  x: number;
  y: number;
  z: number;
  hp: number;
}

export interface LobsterStepCallbacks {
  onStartEmerge: () => void;
  onShootGreenWater: (dirX: number, dirY: number, dirZ: number) => void;
  onRespawnFromWater?: () => void;
  onWarpVanish?: (x: number, y: number, z: number) => void;
  onWarpSpawn?: (x: number, y: number, z: number) => void;
}

export function chooseLobsterWarpSpot(
  lobster: LobsterBossState,
  targets: LobsterTargetCandidate[],
  stones: StoneEntity[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
): { x: number; y: number; z: number } {
  const living = targets.filter((t) => t.hp > 0);
  const scored: Array<{ x: number; y: number; z: number; score: number }> = [];

  for (const anchor of LOBSTER_WARP_ANCHORS) {
    const distFromCurrent = Math.hypot(anchor.x - lobster.x, anchor.z - lobster.z);
    if (distFromCurrent < 6.2) continue;

    const floor = getEnvironmentFloorAt(anchor.x, anchor.z, 3.0, colliders, ponds);
    const probe: PlayerState = {
      x: anchor.x,
      y: floor.y,
      z: anchor.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      grounded: true,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      carriedStoneId: null,
      standingOnStoneId: null,
      walkDistance: 0,
      surface: floor.surface,
      squashY: 1,
      squashXZ: 1,
      hp: lobster.hp,
      leftHandDucks: 0,
      rightHandDucks: 0,
    };
    resolveHorizontalCollisions(probe, colliders, stones);
    if (Math.hypot(probe.x - anchor.x, probe.z - anchor.z) > 0.25) continue;

    let minTargetDist = Infinity;
    for (const t of living) {
      const d = Math.hypot(anchor.x - t.x, anchor.z - t.z);
      if (d < minTargetDist) minTargetDist = d;
    }
    if (minTargetDist < 3.8) continue;

    // Favor mid-range tactical spots (7..14m from players) that aren't right beside current spot
    const idealDistScore =
      living.length > 0 ? -Math.abs(minTargetDist - 9.5) * 0.45 : distFromCurrent * 0.2;
    const score = idealDistScore + Math.min(distFromCurrent, 16) * 0.22;
    scored.push({ x: anchor.x, y: floor.y, z: anchor.z, score });
  }

  if (scored.length > 0) {
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(4, scored.length));
    const idx = Math.floor(Math.random() * pool.length);
    const pick = pool[idx];
    return { x: pick.x, y: pick.y, z: pick.z };
  }

  const fallbackFloor = getEnvironmentFloorAt(
    LOBSTER_POND_CENTER_X,
    LOBSTER_POND_CENTER_Z,
    2.0,
    colliders,
    ponds,
  );
  return { x: LOBSTER_POND_CENTER_X, y: fallbackFloor.y, z: LOBSTER_POND_CENTER_Z };
}

function chooseLobsterArenaSteer(
  lobster: LobsterBossState,
  desiredX: number,
  desiredZ: number,
  stones: StoneEntity[],
  colliders: ColliderBox[],
): { x: number; z: number; blockedAhead: boolean } {
  const mag = Math.hypot(desiredX, desiredZ);
  if (mag < 0.01) return { x: 0, z: 0, blockedAhead: false };
  const baseX = desiredX / mag;
  const baseZ = desiredZ / mag;
  const probeY = Math.max(0.25, lobster.y + 0.65);

  let bestScore = -Infinity;
  let bestX = baseX;
  let bestZ = baseZ;
  let centerBlocked = false;

  for (let i = 0; i < LOBSTER_STEER_OFFSETS.length; i++) {
    const angle = LOBSTER_STEER_OFFSETS[i];
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cx = baseX * cosA - baseZ * sinA;
    const cz = baseX * sinA + baseZ * cosA;

    const nearBlocked = hasCoverBetween(
      lobster.x,
      probeY,
      lobster.z,
      lobster.x + cx * 1.4,
      probeY,
      lobster.z + cz * 1.4,
      stones,
      colliders,
    );
    if (i === 0) centerBlocked = nearBlocked;
    const farBlocked =
      nearBlocked ||
      hasCoverBetween(
        lobster.x,
        probeY,
        lobster.z,
        lobster.x + cx * 2.7,
        probeY,
        lobster.z + cz * 2.7,
        stones,
        colliders,
      );

    const projR = Math.hypot(lobster.x + cx * 2.2, lobster.z + cz * 2.2);
    const outOfArena = projR > WORLD_PLAY_RADIUS - 2.2 ? 1 : 0;

    let score = (cx * baseX + cz * baseZ) * 2.0;
    if (nearBlocked) score -= 5.2;
    else if (farBlocked) score -= 1.8;
    if (outOfArena) score -= 4.0;

    if (score > bestScore) {
      bestScore = score;
      bestX = cx;
      bestZ = cz;
    }
  }

  return { x: bestX, z: bestZ, blockedAhead: centerBlocked };
}

export function stepLobsterBoss(
  lobster: LobsterBossState,
  targets: LobsterTargetCandidate[],
  stones: StoneEntity[],
  dt: number,
  callbacks: LobsterStepCallbacks,
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
): void {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const enraged = lobster.hp <= LOBSTER_ENRAGE_HP;

  const livingTargets = targets.filter((t) => t.hp > 0);
  let chosenTarget: LobsterTargetCandidate | null = null;
  let bestScore = Infinity;
  for (const t of livingTargets) {
    const d = Math.hypot(t.x - lobster.x, t.z - lobster.z);
    const blocked = hasCoverBetween(
      lobster.x,
      Math.max(0.45, lobster.y + 1.05),
      lobster.z,
      t.x,
      t.y + 0.9,
      t.z,
      stones,
      colliders,
    );
    const score = d + (blocked ? 7.5 : 0);
    if (score < bestScore) {
      bestScore = score;
      chosenTarget = t;
    }
  }
  lobster.targetPlayerId = chosenTarget ? chosenTarget.id : null;

  if (lobster.phase === 'submerged') {
    lobster.vx = 0;
    lobster.vy = 0;
    lobster.vz = 0;
    lobster.y = LOBSTER_SUBMERGED_Y;
    lobster.grounded = false;
    lobster.timer -= safeDt;
    if (lobster.timer <= 0) {
      lobster.phase = 'emerging';
      lobster.timer = LOBSTER_EMERGE_DURATION;
      callbacks.onStartEmerge();
    }
    return;
  }

  if (lobster.phase === 'emerging') {
    lobster.timer = Math.max(0, lobster.timer - safeDt);
    const progress = 1 - lobster.timer / LOBSTER_EMERGE_DURATION;
    const eased = 1 - Math.pow(1 - progress, 3);
    lobster.y = LOBSTER_SUBMERGED_Y + (LOBSTER_POND_FLOOR_Y - LOBSTER_SUBMERGED_Y) * eased;
    lobster.vx = 0;
    lobster.vz = 0;
    lobster.grounded = progress >= 0.99;

    if (chosenTarget) {
      const dx = chosenTarget.x - lobster.x;
      const dz = chosenTarget.z - lobster.z;
      const desiredYaw = Math.atan2(-dx, -dz);
      const diff = normalizeAngle(desiredYaw - lobster.yaw);
      lobster.yaw = normalizeAngle(lobster.yaw + diff * (1 - Math.exp(-8 * safeDt)));
    }

    if (lobster.timer <= 0) {
      lobster.phase = 'active';
      lobster.y = LOBSTER_POND_FLOOR_Y;
      lobster.grounded = true;
      lobster.shootCooldown = 0.75;
      lobster.windupTimer = 0;
      lobster.warpState = 'none';
      lobster.warpTimer = 0;
      lobster.warpCooldown = enraged ? LOBSTER_WARP_COOLDOWN_ENRAGED : LOBSTER_WARP_COOLDOWN_NORMAL;
    }
    return;
  }

  // Appears only once per level: when defeated, sink and stay defeated forever (no respawn)
  if (lobster.phase === 'defeated') {
    lobster.vx = 0;
    lobster.vy = 0;
    lobster.vz = 0;
    lobster.grounded = false;
    lobster.windupTimer = 0;
    lobster.warpState = 'none';
    lobster.warpTimer = 0;
    lobster.y += (LOBSTER_SUBMERGED_Y - lobster.y) * (1 - Math.exp(-3.8 * safeDt));
    return;
  }

  // Fast warp transition: vanish at current spot and re-spawn rapidly at a new arena spot
  const warpState = lobster.warpState ?? 'none';
  if (warpState === 'vanishing') {
    const dur = enraged ? 0.16 : LOBSTER_WARP_VANISH_DURATION;
    lobster.warpTimer = Math.max(0, (lobster.warpTimer ?? dur) - safeDt);
    const p = Math.min(1, Math.max(0, 1 - lobster.warpTimer / dur));
    lobster.vx = 0;
    lobster.vy = 0;
    lobster.vz = 0;
    lobster.windupTimer = 0;
    lobster.grounded = false;
    lobster.y = (lobster.warpOriginY ?? 0) - 1.45 * p * p;

    if (lobster.warpTimer <= 0) {
      const targetX = lobster.warpTargetX ?? LOBSTER_POND_CENTER_X;
      const targetY = lobster.warpTargetY ?? LOBSTER_POND_FLOOR_Y;
      const targetZ = lobster.warpTargetZ ?? LOBSTER_POND_CENTER_Z;
      lobster.x = targetX;
      lobster.z = targetZ;
      lobster.y = targetY - 1.2;
      if (chosenTarget) {
        const dx = chosenTarget.x - lobster.x;
        const dz = chosenTarget.z - lobster.z;
        lobster.yaw = Math.atan2(-dx, -dz);
      }
      lobster.warpState = 'spawning';
      lobster.warpTimer = enraged ? 0.18 : LOBSTER_WARP_SPAWN_DURATION;
      callbacks.onWarpSpawn?.(lobster.x, targetY, lobster.z);
    }
    return;
  }

  if (warpState === 'spawning') {
    const dur = enraged ? 0.18 : LOBSTER_WARP_SPAWN_DURATION;
    lobster.warpTimer = Math.max(0, (lobster.warpTimer ?? dur) - safeDt);
    const p = Math.min(1, Math.max(0, 1 - lobster.warpTimer / dur));
    const eased = 1 - Math.pow(1 - p, 3);
    const targetY = lobster.warpTargetY ?? LOBSTER_POND_FLOOR_Y;
    lobster.vx = 0;
    lobster.vy = 0;
    lobster.vz = 0;
    lobster.y = targetY - 1.2 * (1 - eased);
    lobster.grounded = p >= 0.99;

    if (chosenTarget) {
      const dx = chosenTarget.x - lobster.x;
      const dz = chosenTarget.z - lobster.z;
      const desiredYaw = Math.atan2(-dx, -dz);
      const diff = normalizeAngle(desiredYaw - lobster.yaw);
      lobster.yaw = normalizeAngle(lobster.yaw + diff * (1 - Math.exp(-16 * safeDt)));
    }

    if (lobster.warpTimer <= 0) {
      lobster.y = targetY;
      lobster.grounded = true;
      lobster.warpState = 'none';
      lobster.warpTimer = 0;
      lobster.warpCooldown = enraged ? LOBSTER_WARP_COOLDOWN_ENRAGED : LOBSTER_WARP_COOLDOWN_NORMAL;
      lobster.shootCooldown = Math.min(lobster.shootCooldown, enraged ? 0.35 : 0.65);
    }
    return;
  }

  // Active phase: roam freely anywhere in the ruins arena, pursue/strafe players & shoot green water!
  lobster.patrolAngle += safeDt * (enraged ? 1.35 : 0.62);
  let rawGoalDirX = Math.cos(lobster.patrolAngle);
  let rawGoalDirZ = Math.sin(lobster.patrolAngle * 1.25);

  if (chosenTarget) {
    const dx = chosenTarget.x - lobster.x;
    const dz = chosenTarget.z - lobster.z;
    const dist = Math.hypot(dx, dz) || 1;
    const toTargetX = dx / dist;
    const toTargetZ = dz / dist;
    const strafeSign = Math.sin(lobster.patrolAngle * 0.55) >= 0 ? 1 : -1;
    const perpX = -toTargetZ * strafeSign;
    const perpZ = toTargetX * strafeSign;

    const preferredMin = enraged ? 4.2 : 5.4;
    const preferredMax = enraged ? 8.2 : 10.5;
    if (dist > preferredMax) {
      rawGoalDirX = toTargetX * 0.86 + perpX * 0.36;
      rawGoalDirZ = toTargetZ * 0.86 + perpZ * 0.36;
    } else if (dist < preferredMin) {
      rawGoalDirX = -toTargetX * 0.55 + perpX * 0.84;
      rawGoalDirZ = -toTargetZ * 0.55 + perpZ * 0.84;
    } else {
      rawGoalDirX = perpX * 0.88 + toTargetX * 0.25;
      rawGoalDirZ = perpZ * 0.88 + toTargetZ * 0.25;
    }
  } else {
    // Roam smoothly across courtyard & terraces when no living target
    const roamGoalX = Math.cos(lobster.patrolAngle) * 9.5;
    const roamGoalZ = Math.sin(lobster.patrolAngle * 0.75) * 9.5;
    rawGoalDirX = roamGoalX - lobster.x;
    rawGoalDirZ = roamGoalZ - lobster.z;
  }

  const steered = chooseLobsterArenaSteer(lobster, rawGoalDirX, rawGoalDirZ, stones, colliders);
  const baseSpeed = enraged ? LOBSTER_ENRAGED_SPEED : LOBSTER_BASE_SPEED;
  const moveSpeed = lobster.windupTimer > 0 ? (enraged ? 4.8 : 0.75) : baseSpeed;

  const prevX = lobster.x;
  const prevZ = lobster.z;
  const shouldHop =
    lobster.grounded &&
    steered.blockedAhead &&
    Math.hypot(lobster.vx, lobster.vz) < 0.45 &&
    Math.hypot(steered.x, steered.z) > 0.25;

  const simActor: PlayerState = {
    x: lobster.x,
    y: lobster.y,
    z: lobster.z,
    vx: lobster.vx,
    vy: lobster.vy,
    vz: lobster.vz,
    yaw: lobster.yaw,
    grounded: lobster.grounded,
    coyoteTimer: lobster.grounded ? 0.1 : 0,
    jumpBufferTimer: 0,
    carriedStoneId: null,
    standingOnStoneId: null,
    walkDistance: lobster.walkDistance,
    surface: 'stone',
    squashY: 1,
    squashXZ: 1,
    hp: lobster.hp,
    leftHandDucks: 0,
    rightHandDucks: 0,
  };

  stepPlayerPhysics(
    simActor,
    steered.x,
    steered.z,
    shouldHop,
    shouldHop,
    safeDt,
    stones,
    colliders,
    ponds,
    moveSpeed,
  );

  lobster.x = simActor.x;
  lobster.y = simActor.y;
  lobster.z = simActor.z;
  lobster.vx = simActor.vx;
  lobster.vy = simActor.vy;
  lobster.vz = simActor.vz;
  lobster.grounded = simActor.grounded;
  lobster.walkDistance += Math.hypot(lobster.x - prevX, lobster.z - prevZ);
  if (!chosenTarget) {
    lobster.yaw = simActor.yaw;
  }

  // Trigger fast warp-spawn relocation when cooldown expires (or sooner if stuck against cover)
  const stuckWarpAccel =
    steered.blockedAhead && Math.hypot(lobster.vx, lobster.vz) < 0.35 ? 2.5 : 1.0;
  const baseCooldown = enraged ? LOBSTER_WARP_COOLDOWN_ENRAGED : LOBSTER_WARP_COOLDOWN_NORMAL;
  lobster.warpCooldown = Math.min(
    lobster.warpCooldown ?? baseCooldown,
    baseCooldown,
  ) - safeDt * stuckWarpAccel;

  if (lobster.warpCooldown <= 0 && lobster.windupTimer <= 0) {
    const dest = chooseLobsterWarpSpot(lobster, targets, stones, colliders, ponds);
    lobster.warpState = 'vanishing';
    lobster.warpTimer = enraged ? 0.16 : LOBSTER_WARP_VANISH_DURATION;
    lobster.warpOriginY = lobster.y;
    lobster.warpTargetX = dest.x;
    lobster.warpTargetY = dest.y;
    lobster.warpTargetZ = dest.z;
    callbacks.onWarpVanish?.(lobster.x, lobster.y, lobster.z);
    return;
  }

  if (chosenTarget) {
    const dx = chosenTarget.x - lobster.x;
    const dz = chosenTarget.z - lobster.z;
    const desiredYaw = Math.atan2(-dx, -dz);
    const diff = normalizeAngle(desiredYaw - lobster.yaw);
    const turnRate = enraged ? 16.0 : 9.0;
    lobster.yaw = normalizeAngle(lobster.yaw + diff * (1 - Math.exp(-turnRate * safeDt)));

    if (lobster.windupTimer > 0) {
      lobster.windupTimer = Math.max(0, lobster.windupTimer - safeDt);
      if (lobster.windupTimer === 0) {
        const startY = lobster.y + 1.08;
        const distXZ = Math.max(0.6, Math.hypot(dx, dz));
        const flightTime = Math.min(1.35, distXZ / GREEN_WATER_SPEED);
        const dy = chosenTarget.y + 0.85 - startY;
        const neededVy = dy / Math.max(0.15, flightTime) + 0.5 * GREEN_WATER_GRAVITY * flightTime;
        const rawX = dx / distXZ;
        const rawZ = dz / distXZ;
        const rawY = Math.max(-0.25, Math.min(0.68, neededVy / GREEN_WATER_SPEED));
        const norm = Math.hypot(rawX, rawY, rawZ) || 1;
        callbacks.onShootGreenWater(rawX / norm, rawY / norm, rawZ / norm);
        lobster.shootCooldown = enraged
          ? 0.95 + Math.random() * 0.4
          : 1.95 + Math.random() * 0.65;
      }
    } else {
      lobster.shootCooldown = Math.max(0, lobster.shootCooldown - safeDt);
      if (lobster.shootCooldown <= 0 && Math.abs(diff) < 0.48) {
        lobster.windupTimer = enraged ? 0.22 : 0.36;
      }
    }
  } else {
    lobster.windupTimer = 0;
  }
}

export function stepGreenWaterProjectile(
  proj: GreenWaterProjectile,
  dt: number,
  stones: StoneEntity[],
  actors: DuckProjectileActor[],
  colliders: ColliderBox[] = WORLD_COLLIDERS,
  ponds: PondZone[] = POND_ZONES,
): DuckProjectileStepResult {
  const ax = proj.x;
  const ay = proj.y;
  const az = proj.z;

  proj.age += dt;
  proj.vy -= GREEN_WATER_GRAVITY * dt;
  const bx = ax + proj.vx * dt;
  const by = ay + proj.vy * dt;
  const bz = az + proj.vz * dt;

  let bestT = Infinity;
  let bestImpact: DuckProjectileStepResult['impact'] = null;
  const halfStone = STONE_SIZE * 0.5;

  // 1. Placed & held Red Cube blocks stop green water shots!
  for (let i = 0; i < stones.length; i++) {
    const s = stones[i];
    if (!s.carriedBy) {
      const t = segmentIntersectsAABB(
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        s.x - halfStone,
        s.x + halfStone,
        s.y,
        s.y + STONE_SIZE,
        s.z - halfStone,
        s.z + halfStone,
        GREEN_WATER_RADIUS,
      );
      if (t !== null && t < bestT) {
        bestT = t;
        bestImpact = {
          hit: 'stone',
          stoneId: s.id,
          x: ax + (bx - ax) * t,
          y: ay + (by - ay) * t,
          z: az + (bz - az) * t,
        };
      }
    } else if (s.carriedBy !== proj.ownerId) {
      const holder = actors.find((a) => a.id === s.carriedBy);
      if (holder) {
        const shieldX = holder.x - Math.sin(holder.yaw) * 0.66;
        const shieldZ = holder.z - Math.cos(holder.yaw) * 0.66;
        const shieldHalf = STONE_SIZE * 0.36;
        const shieldMinY = holder.y + 0.42;
        const shieldMaxY = shieldMinY + STONE_SIZE * 0.68;
        const t = segmentIntersectsAABB(
          ax,
          ay,
          az,
          bx,
          by,
          bz,
          shieldX - shieldHalf,
          shieldX + shieldHalf,
          shieldMinY,
          shieldMaxY,
          shieldZ - shieldHalf,
          shieldZ + shieldHalf,
          GREEN_WATER_RADIUS,
        );
        if (t !== null && t < bestT) {
          bestT = t;
          bestImpact = {
            hit: 'stone',
            stoneId: s.id,
            x: ax + (bx - ax) * t,
            y: ay + (by - ay) * t,
            z: az + (bz - az) * t,
          };
        }
      }
    }
  }

  // 2. Stone buildings, ruins piers, arches, cliffs stop green water
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind === 'coping') continue;
    const t = segmentIntersectsCollider(ax, ay, az, bx, by, bz, c, GREEN_WATER_RADIUS);
    if (t !== null && t < bestT) {
      bestT = t;
      bestImpact = {
        hit: 'building',
        x: ax + (bx - ax) * t,
        y: ay + (by - ay) * t,
        z: az + (bz - az) * t,
      };
    }
  }

  // 3. Player hitboxes (excluding Lobster Kid)
  for (let i = 0; i < actors.length; i++) {
    const actor = actors[i];
    if (actor.id === proj.ownerId) continue;
    const hitRadius = actor.hitRadius ?? DUCK_HIT_RADIUS;
    const hitHeight = actor.hitHeight ?? PLAYER_HEIGHT;
    const t = segmentIntersectsAABB(
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      actor.x - hitRadius,
      actor.x + hitRadius,
      actor.y,
      actor.y + hitHeight,
      actor.z - hitRadius,
      actor.z + hitRadius,
      GREEN_WATER_RADIUS * 0.5,
    );
    if (t !== null && t < bestT) {
      const hx = ax + (bx - ax) * t;
      const hz = az + (bz - az) * t;
      if (Math.hypot(hx - actor.x, hz - actor.z) <= hitRadius + GREEN_WATER_RADIUS) {
        bestT = t;
        bestImpact = {
          hit: 'player',
          targetPlayerId: actor.id,
          x: hx,
          y: ay + (by - ay) * t,
          z: hz,
        };
      }
    }
  }

  // 4. Floor / Water splash
  const env = getEnvironmentFloorAt(bx, bz, Math.max(0, by), colliders, ponds, 0.05);
  const floorY = (env.surface === 'water' ? 0.02 : env.y) + GREEN_WATER_RADIUS;
  if (by <= floorY && by < ay) {
    const denom = ay - by;
    const t = denom > 1e-6 ? Math.max(0, Math.min(1, (ay - floorY) / denom)) : 1;
    if (t < bestT) {
      bestT = t;
      bestImpact = {
        hit: 'ground',
        x: ax + (bx - ax) * t,
        y: floorY,
        z: az + (bz - az) * t,
      };
    }
  }

  if (bestImpact) {
    proj.x = bestImpact.x;
    proj.y = bestImpact.y;
    proj.z = bestImpact.z;
    return { impact: bestImpact };
  }

  proj.x = bx;
  proj.y = by;
  proj.z = bz;
  return { impact: null };
}

