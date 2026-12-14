import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPlayerGrabDuck,
  canPlayerGrabRedCube,
  computePlacementPreview,
  computeStackMetrics,
  createInitialLobsterBoss,
  findConeTargetOpponent,
  findDuckGrabCandidate,
  findPickupCandidate,
  GREEN_WATER_SPEED,
  hasCoverBetween,
  LOBSTER_BASE_SPEED,
  LOBSTER_BOSS_ID,
  LOBSTER_ENRAGED_SPEED,
  LOBSTER_ENRAGE_HP,
  LOBSTER_HEIGHT,
  LOBSTER_HIT_RADIUS,
  LOBSTER_SPAWN_DELAY,
  MAX_HP,
  MAX_LOBSTER_HP,
  MOVE_SPEED,
  stepDuckProjectile,
  stepGreenWaterProjectile,
  stepLobsterBoss,
  stepPlayerPhysics,
} from './rules';
import type { DuckProjectile, GreenWaterProjectile, PlayerState, StoneEntity } from './types';
import { createInitialDucks, createInitialStones, PLAYER_SPAWN, STONE_SIZE, TEAMMATE_SPAWN } from './worldLayout';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: PLAYER_SPAWN.x,
    y: PLAYER_SPAWN.y,
    z: PLAYER_SPAWN.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0, // facing -Z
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
    ...overrides,
  };
}

function makeStone(id: string, x: number, y: number, z: number): StoneEntity {
  return {
    id,
    x,
    y,
    z,
    yaw: 0,
    discovered: true,
    initialX: x,
    initialY: y,
    initialZ: z,
  };
}

test('initial stones spawn cleanly and both teammates spawn side by side unobstructed', () => {
  const stones = createInitialStones();
  assert.equal(stones.length, 8);
  const spawnDist = Math.hypot(TEAMMATE_SPAWN.x - PLAYER_SPAWN.x, TEAMMATE_SPAWN.z - PLAYER_SPAWN.z);
  assert.ok(spawnDist >= 1.5 && spawnDist <= 3.5, `Expected side-by-side spawn, got dist=${spawnDist}`);
  assert.equal(PLAYER_SPAWN.z, TEAMMATE_SPAWN.z);
  assert.equal(PLAYER_SPAWN.yaw, TEAMMATE_SPAWN.yaw);

  const player = makePlayer();
  const teammate = makePlayer({ x: TEAMMATE_SPAWN.x, y: TEAMMATE_SPAWN.y, z: TEAMMATE_SPAWN.z });
  const prevX = player.x;
  const prevZ = player.z;
  // Stepping with zero input should keep both teammates stable at spawn
  for (let i = 0; i < 10; i++) {
    stepPlayerPhysics(player, 0, 0, false, false, 0.016, stones);
    stepPlayerPhysics(teammate, 0, 0, false, false, 0.016, stones);
  }
  assert.equal(player.grounded, true);
  assert.equal(teammate.grounded, true);
  assert.ok(Math.abs(player.x - prevX) < 0.01);
  assert.ok(Math.abs(player.z - prevZ) < 0.01);
  assert.equal(player.y, 0);
  assert.equal(teammate.y, 0);
});

test('boy can stack 2nd stone from ground, must stand on another stone to stack 3rd stone', () => {
  const s1 = makeStone('s1', 0, 0, 0);
  const s2 = makeStone('s2', 0, STONE_SIZE, 0);
  const sStep = makeStone('s3', 1.4, 0, 0);
  const sCarried = makeStone('s4', 5, 0, 5);

  // Standing on ground (y=0) facing s1 alone -> can stack level 2!
  const playerOnGroundFacing1 = makePlayer({
    x: 0,
    y: 0,
    z: 1.4,
    yaw: 0, // facing -Z toward (0,0,0)
    carriedStoneId: sCarried.id,
  });
  const previewLevel2 = computePlacementPreview(playerOnGroundFacing1, [s1, sCarried]);
  assert.equal(previewLevel2.valid, true);
  assert.equal(previewLevel2.isStacking, true);
  assert.equal(previewLevel2.stackLevel, 2);
  assert.ok(Math.abs(previewLevel2.y - STONE_SIZE) < 0.001);

  // Standing on ground (y=0) facing a 2-stone stack (s1 + s2) -> TOO HIGH!
  const previewLevel3FromGround = computePlacementPreview(playerOnGroundFacing1, [s1, s2, sCarried]);
  assert.equal(previewLevel3FromGround.valid, false);
  assert.equal(previewLevel3FromGround.reason, 'too_high');
  assert.equal(previewLevel3FromGround.stackLevel, 3);

  // Now boy jumps onto stepping stone sStep (y = STONE_SIZE) at (1.4, STONE_SIZE, 0), facing -X toward (0, 0, 0)
  const playerOnStep = makePlayer({
    x: 1.4,
    y: STONE_SIZE,
    z: 0,
    yaw: Math.PI / 2, // -sin(pi/2)=-1 (-X), -cos(pi/2)=0 -> facing -X toward (0,0,0)
    carriedStoneId: sCarried.id,
  });
  const previewLevel3FromStep = computePlacementPreview(playerOnStep, [s1, s2, sStep, sCarried]);
  assert.equal(previewLevel3FromStep.valid, true);
  assert.equal(previewLevel3FromStep.isStacking, true);
  assert.equal(previewLevel3FromStep.stackLevel, 3);
  assert.ok(Math.abs(previewLevel3FromStep.y - STONE_SIZE * 2) < 0.001);
});

test('cannot pick up bottom stone of a stack or stone directly under boots', () => {
  const s1 = makeStone('s1', 0, 0, 0);
  const s2 = makeStone('s2', 0, STONE_SIZE, 0);
  const playerBeside = makePlayer({ x: 0, y: 0, z: 1.4, yaw: 0 });

  const candidate = findPickupCandidate(playerBeside, [s1, s2]);
  assert.equal(candidate?.id, 's2', 'Only top stone of a stack can be picked up');

  // Standing directly on top of s1 -> cannot pick up s1 from under own feet
  const playerOnTop = makePlayer({ x: 0, y: STONE_SIZE, z: 0, yaw: 0 });
  const underFootCandidate = findPickupCandidate(playerOnTop, [s1]);
  assert.equal(underFootCandidate, null);
});

test('jumping onto a placed stone lands cleanly on top of the stone', () => {
  const s1 = makeStone('s1', 0, 0, 0);
  const player = makePlayer({ x: 0, y: 0, z: 1.15, yaw: 0 });

  // Jump and move forward (-Z) onto s1, releasing movement once centered above s1
  let jumped = false;
  for (let i = 0; i < 60; i++) {
    const moveZ = player.z > 0.12 ? -1 : 0;
    const res = stepPlayerPhysics(player, 0, moveZ, i === 0, i < 18, 0.016, [s1]);
    if (res.jumped) jumped = true;
  }
  assert.equal(jumped, true);
  assert.equal(player.grounded, true);
  assert.equal(player.standingOnStoneId, 's1');
  assert.ok(Math.abs(player.y - STONE_SIZE) < 0.01);
});

test('single-tap jump without holding jump key still lands on top of a red stone', () => {
  const s1 = makeStone('s1', 0, 0, 0);
  const player = makePlayer({ x: 0, y: 0, z: 1.15, yaw: 0 });

  let peakY = 0;
  for (let i = 0; i < 65; i++) {
    const moveZ = player.z > 0.12 ? -1 : 0;
    stepPlayerPhysics(player, 0, moveZ, i === 0, false, 0.016, [s1]);
    if (player.y > peakY) peakY = player.y;
  }
  assert.ok(peakY > STONE_SIZE + 0.05, `Expected peakY (${peakY}) to clear stone top (${STONE_SIZE})`);
  assert.equal(player.grounded, true);
  assert.equal(player.standingOnStoneId, 's1');
});

test('computeStackMetrics detects 3-high cairn achievement', () => {
  const s1 = makeStone('s1', 0, 0, 0);
  const s2 = makeStone('s2', 0, STONE_SIZE, 0);
  const s3 = makeStone('s3', 0, STONE_SIZE * 2, 0);

  const m2 = computeStackMetrics([s1, s2], null);
  assert.equal(m2.tallestStack, 2);
  assert.equal(m2.cairnAchieved, false);

  const m3 = computeStackMetrics([s1, s2, s3], null);
  assert.equal(m3.tallestStack, 3);
  assert.equal(m3.cairnAchieved, true);
});

test('boy can jump onto courtyard broken pillar plinth and stand on broken column crown', () => {
  const stones = createInitialStones();
  // Stand beside the west edge of courtyard-pillar-plinth (-7.89..-6.31, maxY=0.52) and jump onto it
  const player = makePlayer({ x: -8.35, y: 0, z: 3.9, yaw: -Math.PI / 2 });
  for (let i = 0; i < 60; i++) {
    const moveX = player.x < -7.85 ? 1 : 0;
    stepPlayerPhysics(player, moveX, 0, i === 0, i < 16, 0.016, stones);
  }
  assert.equal(player.grounded, true);
  assert.ok(
    Math.abs(player.y - 0.52) < 0.02 || Math.abs(player.y - 0.74) < 0.02,
    `Expected boy on pillar plinth (0.52) or molding (0.74), got y=${player.y}`,
  );
  assert.equal(player.surface, 'stone');

  // Standing atop broken column crown (-7.1, 3.50, 3.9) remains solidly supported
  const atopCrown = makePlayer({ x: -7.1, y: 3.50, z: 3.9 });
  for (let i = 0; i < 15; i++) {
    stepPlayerPhysics(atopCrown, 0, 0, false, false, 0.016, stones);
  }
  assert.equal(atopCrown.grounded, true);
  assert.ok(Math.abs(atopCrown.y - 3.50) < 0.01);
});

test('boy can step onto rotated fallen stone blocks and jump onto stream boulders', () => {
  const stones = createInitialStones();

  // Fallen block 3 at (8.2, 0.36, 5.4, yaw=0.72) rotated in XZ
  const rotatedWalker = makePlayer({ x: 8.2, y: 0, z: 6.3, yaw: 0 });
  for (let i = 0; i < 45; i++) {
    const moveZ = rotatedWalker.z > 5.45 ? -1 : 0;
    stepPlayerPhysics(rotatedWalker, 0, moveZ, false, false, 0.016, stones);
  }
  assert.equal(rotatedWalker.grounded, true);
  assert.ok(
    Math.abs(rotatedWalker.y - 0.36) < 0.01,
    `Expected boy stepped onto rotated fallen stone (0.36), got y=${rotatedWalker.y}`,
  );
  assert.equal(rotatedWalker.surface, 'stone');

  // North-rim stream boulder at (-6.2, 0.72, -11.7)
  const jumper = makePlayer({ x: -6.2, y: 0, z: -13.1, yaw: Math.PI });
  for (let i = 0; i < 70; i++) {
    const moveZ = jumper.z < -11.7 ? 1 : 0;
    stepPlayerPhysics(jumper, 0, moveZ, i === 0, i < 18, 0.016, stones);
  }
  assert.equal(jumper.grounded, true);
  assert.ok(
    Math.abs(jumper.y - 0.72) < 0.01,
    `Expected boy standing on stream boulder (0.72), got y=${jumper.y}`,
  );
});

test('watchtower blocks walking through walls, allows standing on plinth, and arches stay open underneath', () => {
  const stones = createInitialStones();

  // Walking straight into watchtower south wall (minZ = -15.35) stops outside wall
  const walker = makePlayer({ x: 12.2, y: 0, z: -14.2, yaw: 0 });
  for (let i = 0; i < 45; i++) {
    stepPlayerPhysics(walker, 0, -1, false, false, 0.016, stones);
  }
  assert.ok(walker.z > -15.35, `Expected watchtower wall to block player (z=${walker.z})`);

  // Placing a stone or climbing onto watchtower plinth ledge (maxY = 2.20) supports player
  const onWatchtowerPlinth = makePlayer({ x: 12.2, y: 2.20, z: -15.50 });
  for (let i = 0; i < 15; i++) {
    stepPlayerPhysics(onWatchtowerPlinth, 0, 0, false, false, 0.016, stones);
  }
  assert.equal(onWatchtowerPlinth.grounded, true);
  assert.ok(Math.abs(onWatchtowerPlinth.y - 2.20) < 0.01);

  // Walking straight beneath the southern entrance arch center (x=0, z=17.2) passes unobstructed
  const archWalker = makePlayer({ x: 0, y: 0, z: 15.0, yaw: Math.PI });
  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(archWalker, 0, 1, false, false, 0.016, stones);
  }
  assert.ok(archWalker.z > 18.2, `Expected boy to walk cleanly under southern arch (z=${archWalker.z})`);
});

test('duck hand limits (max 2 per hand) and requiring both hands free for Red Cubes', () => {
  const ducks = createInitialDucks();
  assert.equal(ducks.length, 8);

  const emptyPlayer = makePlayer({ x: ducks[0].x, y: 0, z: ducks[0].z + 1.0 });
  assert.equal(canPlayerGrabRedCube(emptyPlayer), true);
  assert.equal(canPlayerGrabDuck(emptyPlayer), true);
  assert.equal(findDuckGrabCandidate(emptyPlayer, ducks)?.id, ducks[0].id);

  // Holding 1 duck in left hand blocks grabbing a Red Cube, but allows grabbing more ducks up to 2 per hand
  const holdingOne = makePlayer({ leftHandDucks: 1, rightHandDucks: 0 });
  assert.equal(canPlayerGrabRedCube(holdingOne), false);
  assert.equal(canPlayerGrabDuck(holdingOne), true);

  // Holding 2 ducks in each hand (4 total) disallows grabbing any more ducks AND disallows Red Cube
  const handsFull = makePlayer({ leftHandDucks: 2, rightHandDucks: 2 });
  assert.equal(canPlayerGrabRedCube(handsFull), false);
  assert.equal(canPlayerGrabDuck(handsFull), false);

  // Carrying a Red Cube prevents grabbing pond ducks
  const carryingCube = makePlayer({ carriedStoneId: 'stone-1', leftHandDucks: 0, rightHandDucks: 0 });
  assert.equal(canPlayerGrabDuck(carryingCube), false);
});

test('thrown duck grenade hits opponent for 1 HP, or is blocked by placed red block, held red block shield, or stone building', () => {
  // 1. Placed Red Block stops flying duck before reaching opponent behind it
  const coverBlock = makeStone('cover-1', 0, 0, 2);
  const projAtPlacedStone: DuckProjectile = {
    id: 'p1',
    ownerId: 'p-thrower',
    x: 0,
    y: 0.55,
    z: 5,
    vx: 0,
    vy: 0,
    vz: -18,
    age: 0,
  };
  let impact1 = null;
  for (let i = 0; i < 30; i++) {
    const res = stepDuckProjectile(
      projAtPlacedStone,
      0.02,
      [coverBlock],
      [
        { id: 'p-thrower', x: 0, y: 0, z: 6, yaw: 0, carriedStoneId: null },
        { id: 'p-target', x: 0, y: 0, z: 0, yaw: Math.PI, carriedStoneId: null },
      ],
    );
    if (res.impact) {
      impact1 = res.impact;
      break;
    }
  }
  assert.equal(impact1?.hit, 'stone');

  // 2. Carried Red Block shield held in front of defender stops incoming duck
  const shieldStone: StoneEntity = { ...makeStone('shield-1', 0, 0, 0), carriedBy: 'p-target' };
  const projAtShield: DuckProjectile = {
    id: 'p2',
    ownerId: 'p-thrower',
    x: 0,
    y: 0.72,
    z: 3.5,
    vx: 0,
    vy: 0,
    vz: -18,
    age: 0,
  };
  let impact2 = null;
  for (let i = 0; i < 30; i++) {
    const res = stepDuckProjectile(
      projAtShield,
      0.02,
      [shieldStone],
      [
        { id: 'p-thrower', x: 0, y: 0, z: 5, yaw: 0, carriedStoneId: null },
        // Facing +Z (yaw = Math.PI) toward the thrower so held shield sits at z ≈ +0.66
        { id: 'p-target', x: 0, y: 0, z: 0, yaw: Math.PI, carriedStoneId: shieldStone.id },
      ],
    );
    if (res.impact) {
      impact2 = res.impact;
      break;
    }
  }
  assert.equal(impact2?.hit, 'stone');

  // 3. Stone building / watchtower collider stops flying ducks so players can hide behind buildings
  assert.equal(hasCoverBetween(12.2, 0.9, -12.0, 12.2, 0.9, -22.0, []), true);
  const projAtWatchtower: DuckProjectile = {
    id: 'p3',
    ownerId: 'p-thrower',
    x: 12.2,
    y: 1.0,
    z: -12.5,
    vx: 0,
    vy: 0,
    vz: -18,
    age: 0,
  };
  let impact3 = null;
  for (let i = 0; i < 30; i++) {
    const res = stepDuckProjectile(projAtWatchtower, 0.02, [], [
      { id: 'p-thrower', x: 12.2, y: 0, z: -12, yaw: 0, carriedStoneId: null },
      { id: 'p-target', x: 12.2, y: 0, z: -22, yaw: Math.PI, carriedStoneId: null },
    ]);
    if (res.impact) {
      impact3 = res.impact;
      break;
    }
  }
  assert.equal(impact3?.hit, 'building');

  // 4. Direct unobstructed duck throw hits opponent player cleanly
  const projDirect: DuckProjectile = {
    id: 'p4',
    ownerId: 'p-thrower',
    x: 0,
    y: 0.85,
    z: 4,
    vx: 0,
    vy: 0,
    vz: -18,
    age: 0,
  };
  let impact4 = null;
  for (let i = 0; i < 30; i++) {
    const res = stepDuckProjectile(projDirect, 0.02, [], [
      { id: 'p-thrower', x: 0, y: 0, z: 5, yaw: 0, carriedStoneId: null },
      { id: 'p-target', x: 0, y: 0, z: 0, yaw: Math.PI, carriedStoneId: null },
    ]);
    if (res.impact) {
      impact4 = res.impact;
      break;
    }
  }
  assert.equal(impact4?.hit, 'player');
  assert.equal(impact4?.targetPlayerId, 'p-target');
});

test('cone aiming detects opponent inside 30-deg cone, ignores outside cone, and respects stone cover', () => {
  const playerOrigin = { x: 0, y: 0, z: 6 };
  const cameraOrigin = { x: 0.9, y: 1.7, z: 10.5 };
  const cameraForward = { x: 0, y: -0.08, z: -1 };

  // Opponent roughly 16 deg off center (-X, -Z) -> inside 30 deg cone
  const inside = findConeTargetOpponent(
    playerOrigin,
    cameraOrigin,
    cameraForward,
    [{ id: 'opp-1', x: -1.8, y: 0, z: 0 }],
    [],
  );
  assert.equal(inside?.id, 'opp-1');

  // Opponent far off to the side (~55 deg off camera forward) -> rejected
  const outside = findConeTargetOpponent(
    playerOrigin,
    cameraOrigin,
    cameraForward,
    [{ id: 'opp-2', x: -12, y: 0, z: 3 }],
    [],
  );
  assert.equal(outside, null);

  // Opponent inside cone but hidden behind a stone block -> rejected
  const blockingStone = makeStone('cover-stone', 0, 0, 3.0);
  const behindStone = findConeTargetOpponent(
    playerOrigin,
    cameraOrigin,
    cameraForward,
    [{ id: 'opp-3', x: 0, y: 0, z: 0 }],
    [blockingStone],
  );
  assert.equal(behindStone, null);
});

test('homing duck projectile curves mid-air toward locked opponent unless blocked', () => {
  const proj: DuckProjectile = {
    id: 'p-home',
    ownerId: 'p-thrower',
    x: 0,
    y: 1.05,
    z: 7,
    vx: 4.5, // initially launched noticeably to the right (+X) while opponent is at x=0
    vy: 2.8,
    vz: -18,
    age: 0,
    targetId: 'p-target',
  };
  let impact = null;
  for (let i = 0; i < 60; i++) {
    const res = stepDuckProjectile(proj, 0.02, [], [
      { id: 'p-thrower', x: 0, y: 0, z: 8, yaw: 0, carriedStoneId: null },
      { id: 'p-target', x: 0, y: 0, z: 0, yaw: Math.PI, carriedStoneId: null },
    ]);
    if (res.impact) {
      impact = res.impact;
      break;
    }
  }
  assert.equal(impact?.hit, 'player');
  assert.equal(impact?.targetPlayerId, 'p-target');
});

test('Evil Lobster Kid emerges after 10s, moves everywhere, moves 2x player speed at <=10 HP, warps fast, and appears only once', () => {
  const lobster = createInitialLobsterBoss();
  assert.equal(lobster.hp, 20);
  assert.equal(lobster.maxHp, MAX_LOBSTER_HP);
  assert.equal(lobster.phase, 'submerged');
  assert.equal(lobster.timer, LOBSTER_SPAWN_DELAY);
  assert.ok(LOBSTER_SPAWN_DELAY === 10, 'Expected 10-second delay before monster appears');
  assert.equal(LOBSTER_ENRAGED_SPEED, MOVE_SPEED * 2, 'Enraged lobster must be twice as fast as player');
  assert.ok(lobster.y < -1.0, `Expected lobster to start underwater, got y=${lobster.y}`);

  let emerged = false;
  const shots: Array<{ dirX: number; dirY: number; dirZ: number }> = [];
  const targets = [
    { id: 'local', x: 7.5, y: 0, z: 7.5, hp: MAX_HP },
    { id: 'teammate', x: 9.0, y: 0, z: 6.5, hp: MAX_HP },
  ];

  // 9.2 seconds -> still submerged underwater
  for (let i = 0; i < 230; i++) {
    stepLobsterBoss(lobster, targets, [], 0.04, {
      onStartEmerge: () => {
        emerged = true;
      },
      onShootGreenWater: (dirX, dirY, dirZ) => {
        shots.push({ dirX, dirY, dirZ });
      },
    });
  }
  assert.equal(emerged, false);
  assert.equal(lobster.phase, 'submerged');

  // Step past 10s + emergence + active pursuit out onto the courtyard
  for (let i = 0; i < 160; i++) {
    stepLobsterBoss(lobster, targets, [], 0.04, {
      onStartEmerge: () => {
        emerged = true;
      },
      onShootGreenWater: (dirX, dirY, dirZ) => {
        shots.push({ dirX, dirY, dirZ });
      },
    });
  }

  assert.equal(emerged, true, 'Evil Lobster Kid should emerge after 10 seconds');
  assert.equal(lobster.phase, 'active');
  assert.ok(shots.length >= 1, 'Active Evil Lobster Kid should shoot green water projectiles at players');
  assert.ok(
    lobster.x > 4.0 || lobster.z > 1.5,
    `Expected Evil Lobster Kid to leave the central pond and roam everywhere (pos=${lobster.x.toFixed(2)}, ${lobster.z.toFixed(2)})`,
  );

  // Measure enraged speed after losing 10 HP (hp <= 10) -> twice as fast as player (MOVE_SPEED * 2 = 10.8)
  lobster.hp = LOBSTER_ENRAGE_HP;
  lobster.warpState = 'none';
  lobster.warpCooldown = 10.0;
  lobster.windupTimer = 0;
  lobster.shootCooldown = 5.0;
  targets[0].x = -12;
  targets[0].z = 12;
  targets[1].x = -11;
  targets[1].z = 11;
  for (let i = 0; i < 45; i++) {
    stepLobsterBoss(lobster, targets, [], 0.02, {
      onStartEmerge: () => {},
      onShootGreenWater: () => {},
    });
  }
  const enragedActualSpeed = Math.hypot(lobster.vx, lobster.vz);
  assert.ok(
    enragedActualSpeed > MOVE_SPEED * 1.85,
    `Expected enraged lobster speed ~2x player (${(MOVE_SPEED * 2).toFixed(2)}), got ${enragedActualSpeed.toFixed(2)}`,
  );

  // Fast warp transition: vanishes at old position and spawns at a distant new position within ~0.5s
  const startWarpX = lobster.x;
  const startWarpZ = lobster.z;
  lobster.warpCooldown = 0.02;
  lobster.windupTimer = 0;
  let vanishEvents = 0;
  let spawnEvents = 0;
  for (let i = 0; i < 30; i++) {
    stepLobsterBoss(lobster, targets, [], 0.02, {
      onStartEmerge: () => {},
      onShootGreenWater: () => {},
      onWarpVanish: () => {
        vanishEvents += 1;
      },
      onWarpSpawn: () => {
        spawnEvents += 1;
      },
    });
  }
  const warpDist = Math.hypot(lobster.x - startWarpX, lobster.z - startWarpZ);
  assert.equal(vanishEvents, 1, 'Expected warp vanish event');
  assert.equal(spawnEvents, 1, 'Expected warp spawn event');
  assert.equal(lobster.warpState, 'none', 'Expected fast warp transition to finish in <= 0.6s');
  assert.ok(warpDist >= 6.0, `Expected lobster to spawn in a distant new place, moved ${warpDist.toFixed(2)}m`);

  // Defeating Evil Lobster Kid keeps it defeated permanently (one-time appearance only)
  lobster.hp = 0;
  lobster.phase = 'defeated';
  for (let i = 0; i < 400; i++) {
    stepLobsterBoss(lobster, targets, [], 0.04, {
      onStartEmerge: () => {
        assert.fail('Defeated Evil Lobster Kid must never re-emerge');
      },
      onShootGreenWater: () => {
        assert.fail('Defeated Evil Lobster Kid must not shoot');
      },
    });
  }
  assert.equal(lobster.phase, 'defeated');
  assert.equal(lobster.hp, 0);
});

test('players can hit Evil Lobster Kid with ducks (20 HP) and block green water with Red Cubes or stone buildings', () => {
  // 1. Duck hits Evil Lobster Kid using boss hitRadius & hitHeight
  const boss = createInitialLobsterBoss();
  boss.phase = 'active';
  boss.y = -0.22;
  const duckAtBoss: DuckProjectile = {
    id: 'duck-boss-1',
    ownerId: 'local',
    x: boss.x,
    y: boss.y + 0.95,
    z: boss.z + 3.2,
    vx: 0,
    vy: 0.4,
    vz: -18,
    age: 0,
  };
  let bossImpact = null;
  for (let i = 0; i < 30; i++) {
    const res = stepDuckProjectile(duckAtBoss, 0.02, [], [
      { id: 'local', x: 0, y: 0, z: 6, yaw: 0, carriedStoneId: null },
      {
        id: LOBSTER_BOSS_ID,
        x: boss.x,
        y: boss.y,
        z: boss.z,
        yaw: boss.yaw,
        carriedStoneId: null,
        hitRadius: LOBSTER_HIT_RADIUS,
        hitHeight: LOBSTER_HEIGHT,
      },
    ]);
    if (res.impact) {
      bossImpact = res.impact;
      break;
    }
  }
  assert.equal(bossImpact?.hit, 'player');
  assert.equal(bossImpact?.targetPlayerId, LOBSTER_BOSS_ID);

  // 2. Green water hits unobstructed player
  const gwHit: GreenWaterProjectile = {
    id: 'gw-1',
    ownerId: LOBSTER_BOSS_ID,
    x: 0,
    y: 0.9,
    z: 0,
    vx: 0,
    vy: 0.2,
    vz: GREEN_WATER_SPEED,
    age: 0,
  };
  let gwPlayerImpact = null;
  for (let i = 0; i < 35; i++) {
    const res = stepGreenWaterProjectile(gwHit, 0.02, [], [
      { id: 'local', x: 0, y: 0, z: 4, yaw: 0, carriedStoneId: null },
    ]);
    if (res.impact) {
      gwPlayerImpact = res.impact;
      break;
    }
  }
  assert.equal(gwPlayerImpact?.hit, 'player');
  assert.equal(gwPlayerImpact?.targetPlayerId, 'local');

  // 3. Held Red Cube shield blocks green water shot
  const shieldCube: StoneEntity = { ...makeStone('gw-shield', 0, 0, 0), carriedBy: 'local' };
  const gwBlockedByShield: GreenWaterProjectile = {
    id: 'gw-2',
    ownerId: LOBSTER_BOSS_ID,
    x: 0,
    y: 0.72,
    z: 0,
    vx: 0,
    vy: 0.1,
    vz: GREEN_WATER_SPEED,
    age: 0,
  };
  let gwShieldImpact = null;
  for (let i = 0; i < 35; i++) {
    const res = stepGreenWaterProjectile(gwBlockedByShield, 0.02, [shieldCube], [
      // Facing -Z (yaw=0) toward incoming +Z shot so shield sits at z ≈ 4 - 0.66 = 3.34
      { id: 'local', x: 0, y: 0, z: 4, yaw: 0, carriedStoneId: shieldCube.id },
    ]);
    if (res.impact) {
      gwShieldImpact = res.impact;
      break;
    }
  }
  assert.equal(gwShieldImpact?.hit, 'stone');
});

