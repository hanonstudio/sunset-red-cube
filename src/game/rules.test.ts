import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePlacementPreview,
  computeStackMetrics,
  findPickupCandidate,
  stepPlayerPhysics,
} from './rules';
import type { PlayerState, StoneEntity } from './types';
import { createInitialStones, PLAYER_SPAWN, STONE_SIZE } from './worldLayout';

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

test('initial stones spawn cleanly and player spawns unobstructed', () => {
  const stones = createInitialStones();
  assert.equal(stones.length, 8);
  const player = makePlayer();
  const prevX = player.x;
  const prevZ = player.z;
  // Stepping with zero input should keep player stable at spawn
  for (let i = 0; i < 10; i++) {
    stepPlayerPhysics(player, 0, 0, false, false, 0.016, stones);
  }
  assert.equal(player.grounded, true);
  assert.ok(Math.abs(player.x - prevX) < 0.01);
  assert.ok(Math.abs(player.z - prevZ) < 0.01);
  assert.equal(player.y, 0);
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
