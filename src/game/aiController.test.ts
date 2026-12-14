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

test('AI teammate uses fixed Boy/Girl labels, spawns beside player, and navigates toward nearest duck', () => {
  const defaultBot = createBotAgentState('girl', 'bot-default');
  assert.equal(defaultBot.name, 'AI Girl');
  assert.equal(createBotAgentState('boy', 'bot-boy').name, 'AI Boy');

  const bot = createBotAgentState('girl', 'bot-test', { x: 0, y: 0, z: 4, yaw: 0 });
  const duck = makeDuck('d-near', 0, -2.5);
  // Place a red stone directly in front of the bot along z=1.5 so straight path is blocked
  const obstacleStone = makeStone('obs-1', 0, 0, 1.5);
  const teammate: BotTargetInfo = {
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
    stepBotAgent(bot, teammate, [duck], [obstacleStone], 0.02, {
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

test('AI teammate never attacks human teammate and throws ducks at Evil Lobster Kid when visible', () => {
  const teammate: BotTargetInfo = {
    id: 'local',
    x: 0,
    y: 0,
    z: 6,
    vx: 0,
    vz: 0,
    hp: 10,
    totalDucks: 0,
  };

  // 1. When boss has not appeared yet, AI teammate never throws at human teammate
  const waitingBot = createBotAgentState('girl', 'bot-wait', { x: 0, y: 0, z: 8, yaw: 0 });
  waitingBot.leftHandDucks = 3;
  waitingBot.throwCooldown = 0;
  waitingBot.aimDelayTimer = 0;
  for (let i = 0; i < 80; i++) {
    stepBotAgent(
      waitingBot,
      teammate,
      [],
      [],
      0.02,
      {
        onGrabDuck: () => {},
        onThrowDuck: () => {
          assert.fail('AI teammate must not throw ducks at the human teammate');
        },
        onPickupStone: () => {},
        onPlaceStone: () => {},
      },
      null,
    );
  }

  // 2. Boss behind watchtower cover -> AI strafes for line of sight before throwing
  const bot = createBotAgentState('girl', 'bot-test', { x: 12.2, y: 0, z: -12.0, yaw: 0 });
  bot.leftHandDucks = 1;
  bot.throwCooldown = 0;
  bot.aimDelayTimer = 0;
  const bossBehindTower: BotTargetInfo = {
    id: 'evil-lobster',
    x: 12.2,
    y: 0,
    z: -22.0,
    vx: 0,
    vz: 0,
    hp: 20,
    totalDucks: 0,
  };

  stepBotAgent(
    bot,
    teammate,
    [],
    [],
    0.02,
    {
      onGrabDuck: () => {},
      onThrowDuck: () => {
        assert.fail('Bot should not throw through watchtower cover');
      },
      onPickupStone: () => {},
      onPlaceStone: () => {},
    },
    bossBehindTower,
  );
  assert.equal(bot.aiState, 'seek_los');

  // 3. Boss in open courtyard with clear LOS -> AI turns, waits aim delay, and throws at Evil Lobster Kid
  const openBot = createBotAgentState('girl', 'bot-open', { x: 0, y: 0, z: 0, yaw: 0 });
  openBot.leftHandDucks = 1;
  openBot.throwCooldown = 0;
  const openBoss: BotTargetInfo = {
    id: 'evil-lobster',
    x: 0,
    y: 0,
    z: 8,
    vx: 0,
    vz: 0,
    hp: 20,
    totalDucks: 0,
  };

  let threwImmediately = false;
  stepBotAgent(
    openBot,
    teammate,
    [],
    [],
    0.02,
    {
      onGrabDuck: () => {},
      onThrowDuck: () => {
        threwImmediately = true;
      },
      onPickupStone: () => {},
      onPlaceStone: () => {},
    },
    openBoss,
  );
  assert.equal(openBot.aiState, 'aim_and_throw');
  assert.equal(threwImmediately, false, 'Bot must respect realistic aim delay before throwing');

  let threwDuck = false;
  let throwDirZ = 0;
  for (let i = 0; i < 80; i++) {
    stepBotAgent(
      openBot,
      teammate,
      [],
      [],
      0.02,
      {
        onGrabDuck: () => {},
        onThrowDuck: (_dirX, _dirY, dirZ) => {
          openBot.leftHandDucks = 0;
          threwDuck = true;
          throwDirZ = dirZ;
        },
        onPickupStone: () => {},
        onPlaceStone: () => {},
      },
      openBoss,
    );
    if (threwDuck) break;
  }

  assert.equal(threwDuck, true, 'Bot should throw duck at Evil Lobster Kid after turning and aim delay');
  assert.ok(throwDirZ > 0.5, `Expected throw toward +Z boss, got dirZ=${throwDirZ}`);
  const expectedYaw = Math.atan2(0, -1); // facing +Z => yaw = PI
  assert.ok(Math.abs(normalizeAngle(expectedYaw - openBot.yaw)) < 0.35);

  // 4. Knocked-out AI teammate (hp = 0) does not grab or throw
  const koBot = createBotAgentState('boy', 'bot-ko', { x: 0, y: 0, z: 0, yaw: 0 });
  koBot.hp = 0;
  koBot.leftHandDucks = 2;
  koBot.throwCooldown = 0;
  koBot.aimDelayTimer = 0;
  for (let i = 0; i < 30; i++) {
    stepBotAgent(
      koBot,
      teammate,
      [makeDuck('d-ko', 0, 0.5)],
      [],
      0.02,
      {
        onGrabDuck: () => assert.fail('Knocked-out bot must not grab'),
        onThrowDuck: () => assert.fail('Knocked-out bot must not throw'),
        onPickupStone: () => {},
        onPlaceStone: () => {},
      },
      openBoss,
    );
  }
});
