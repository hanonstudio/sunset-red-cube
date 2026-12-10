import test from 'node:test';
import assert from 'node:assert/strict';
import { createBotAgentState, stepBotAgent, type BotTargetInfo } from './aiController.ts';
import { generateFourCharRoomCode, normalizeFourCharCode } from './peerMultiplayer.ts';
import { normalizeAngle } from './rules.ts';
import type { DuckEntity, StoneEntity } from './types.ts';

function makeDuck(id: string, x: number, z: number): DuckEntity {
  return {
    id,
    pondId: 'pond-west',
    x,
    y: 0.08,
    z,
    yaw: 0,
    active: true,
    respawnTimer: 0,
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

test('4-character room code generator and normalizer format cleanly', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateFourCharRoomCode();
    assert.equal(code.length, 4);
    assert.match(code, /^[A-Z0-9]{4}$/);
  }
  assert.equal(normalizeFourCharCode(' ab-9*z1 '), 'AB9Z');
  assert.equal(normalizeFourCharCode('k7m2'), 'K7M2');
});

test('AI bot navigates toward nearest duck while avoiding obstacles', () => {
  const bot = createBotAgentState('girl', 'bot-test', { x: 0, y: 0, z: 4, yaw: 0 });
  const duck = makeDuck('d-near', 0, -2.5);
  // Place a red stone directly in front of the bot along z=1.5 so straight path is blocked
  const obstacleStone = makeStone('obs-1', 0, 0, 1.5);
  const target: BotTargetInfo = {
    id: 'local',
    x: 10,
    y: 0,
    z: -10,
    vx: 0,
    vz: 0,
    hp: 10,
    totalDucks: 0,
  };

  let grabbedDuckId: string | null = null;
  for (let i = 0; i < 260; i++) {
    stepBotAgent(bot, target, [duck], [obstacleStone], 0.02, {
      onGrabDuck: (d) => {
        d.active = false;
        bot.leftHandDucks = 1;
        grabbedDuckId = d.id;
      },
      onThrowDuck: () => {},
      onPickupStone: () => {},
      onPlaceStone: () => {},
    });
    if (grabbedDuckId) break;
  }

  assert.equal(bot.aiState, 'seek_duck');
  assert.equal(grabbedDuckId, 'd-near');
});

test('AI bot holding duck strafes out from behind cover, faces player, waits briefly, and throws', () => {
  const bot = createBotAgentState('girl', 'bot-test', { x: 12.2, y: 0, z: -12.0, yaw: 0 });
  bot.leftHandDucks = 1;
  bot.throwCooldown = 0;
  bot.aimDelayTimer = 0;

  // Target is on the far side of the watchtower (z=-22) so watchtower blocks direct LOS initially
  const targetBehindTower: BotTargetInfo = {
    id: 'local',
    x: 12.2,
    y: 0,
    z: -22.0,
    vx: 0,
    vz: 0,
    hp: 10,
    totalDucks: 0,
  };

  stepBotAgent(bot, targetBehindTower, [], [], 0.02, {
    onGrabDuck: () => {},
    onThrowDuck: () => {
      assert.fail('Bot should not throw through watchtower cover');
    },
    onPickupStone: () => {},
    onPlaceStone: () => {},
  });
  assert.equal(bot.aiState, 'seek_los');

  // Now move bot and target into open courtyard with clear LOS, facing away initially
  const openBot = createBotAgentState('girl', 'bot-open', { x: 0, y: 0, z: 0, yaw: 0 });
  openBot.leftHandDucks = 1;
  openBot.throwCooldown = 0;
  const openTarget: BotTargetInfo = {
    id: 'local',
    x: 0,
    y: 0,
    z: 8,
    vx: 0,
    vz: 0,
    hp: 10,
    totalDucks: 0,
  };

  let threwImmediately = false;
  stepBotAgent(openBot, openTarget, [], [], 0.02, {
    onGrabDuck: () => {},
    onThrowDuck: () => {
      threwImmediately = true;
    },
    onPickupStone: () => {},
    onPlaceStone: () => {},
  });
  assert.equal(openBot.aiState, 'aim_and_throw');
  assert.equal(threwImmediately, false, 'Bot must respect realistic aim delay before throwing');

  let threwDuck = false;
  let throwDirZ = 0;
  for (let i = 0; i < 80; i++) {
    stepBotAgent(openBot, openTarget, [], [], 0.02, {
      onGrabDuck: () => {},
      onThrowDuck: (_dirX, _dirY, dirZ) => {
        openBot.leftHandDucks = 0;
        threwDuck = true;
        throwDirZ = dirZ;
      },
      onPickupStone: () => {},
      onPlaceStone: () => {},
    });
    if (threwDuck) break;
  }

  assert.equal(threwDuck, true, 'Bot should throw duck after turning and aim delay');
  assert.ok(throwDirZ > 0.5, `Expected throw toward +Z target, got dirZ=${throwDirZ}`);
  const expectedYaw = Math.atan2(0, -1); // facing +Z => yaw = PI
  assert.ok(Math.abs(normalizeAngle(expectedYaw - openBot.yaw)) < 0.35);
});
