import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorldConfig } from '../types/world';
import { getLakeDistance, groundHeightAt, sampleTerrain, WORLD_LANDMARKS } from '../world/biomes';
import { computePlayerLocomotionState, computeSecondaryMotion } from './controller';
import {
  computeBearingDeg,
  computeCompassHeadingDeg,
  stepGliderPhysics,
  trySkipStoneOnWater,
} from './funMechanics';
import { SeededRNG } from './rng';
import { evaluateWildlifeState, type WildlifeBrain } from './wildlifeAI';

const BASE_CONFIG: WorldConfig = {
  seed: 42079,
  waterLevel: 0.0,
  worldRadius: 128,
  chunkSize: 44,
  chunkViewRadius: 3,
};

test('SeededRNG produces deterministic sequences and preserves state across snapshots', () => {
  const a = new SeededRNG(99123);
  const b = new SeededRNG(99123);
  const seqA = Array.from({ length: 12 }, () => a.next());
  const seqB = Array.from({ length: 12 }, () => b.next());
  assert.deepEqual(seqA, seqB);

  const saved = a.getState();
  const future = [a.next(), a.next(), a.range(-5, 5), a.int(1, 6)];
  a.setState(saved);
  const replayed = [a.next(), a.next(), a.range(-5, 5), a.int(1, 6)];
  assert.deepEqual(future, replayed);
});

test('Terrain generation is deterministic, depresses Mirror Lake, and flattens landmarks', () => {
  const h1 = groundHeightAt(WORLD_LANDMARKS.spawn.x, WORLD_LANDMARKS.spawn.z, BASE_CONFIG);
  const h2 = groundHeightAt(WORLD_LANDMARKS.spawn.x, WORLD_LANDMARKS.spawn.z, BASE_CONFIG);
  assert.equal(h1, h2);
  assert.ok(Math.abs(h1 - 2.35) < 0.15, `expected spawn terrace near 2.35, got ${h1}`);

  const lakeH = groundHeightAt(WORLD_LANDMARKS.lakeCenter.x, WORLD_LANDMARKS.lakeCenter.z, BASE_CONFIG);
  assert.ok(lakeH < BASE_CONFIG.waterLevel - 1.5, `expected submerged lake bed, got ${lakeH}`);
  assert.ok(getLakeDistance(WORLD_LANDMARKS.lakeCenter.x, WORLD_LANDMARKS.lakeCenter.z) < 0.1);

  const towerH = groundHeightAt(WORLD_LANDMARKS.rangerTower.x, WORLD_LANDMARKS.rangerTower.z, BASE_CONFIG);
  assert.ok(Math.abs(towerH - 5.85) < 0.2, `expected ranger tower terrace near 5.85, got ${towerH}`);

  const lakeSample = sampleTerrain(WORLD_LANDMARKS.lakeCenter.x, WORLD_LANDMARKS.lakeCenter.z, BASE_CONFIG, 'summer');
  assert.equal(lakeSample.biome, 'lake');

  const summerSample = sampleTerrain(2.0, 24.0, BASE_CONFIG, 'summer');
  const winterSample = sampleTerrain(2.0, 24.0, BASE_CONFIG, 'winter');
  assert.ok(winterSample.b > summerSample.b, 'winter snow palette should be cooler/brighter than summer meadow');
});

test('Player locomotion state machine and secondary motion respond cleanly to inputs', () => {
  assert.equal(
    computePlayerLocomotionState({
      speed: 2,
      verticalVel: 0,
      isGrounded: false,
      isSprinting: false,
      isCrouching: false,
      isSwimming: true,
      nearLitCampfire: false,
    }),
    'swim'
  );
  assert.equal(
    computePlayerLocomotionState({
      speed: 0,
      verticalVel: 4.5,
      isGrounded: false,
      isSprinting: false,
      isCrouching: false,
      isSwimming: false,
      nearLitCampfire: false,
    }),
    'jump'
  );
  assert.equal(
    computePlayerLocomotionState({
      speed: 0,
      verticalVel: -3.2,
      isGrounded: false,
      isSprinting: false,
      isCrouching: false,
      isSwimming: false,
      nearLitCampfire: false,
    }),
    'fall'
  );
  assert.equal(
    computePlayerLocomotionState({
      speed: 6.8,
      verticalVel: 0,
      isGrounded: true,
      isSprinting: true,
      isCrouching: false,
      isSwimming: false,
      nearLitCampfire: false,
    }),
    'run'
  );
  assert.equal(
    computePlayerLocomotionState({
      speed: 0,
      verticalVel: 0,
      isGrounded: true,
      isSprinting: false,
      isCrouching: false,
      isSwimming: false,
      nearLitCampfire: true,
    }),
    'warm'
  );

  const jumpMotion = computeSecondaryMotion({
    state: 'jump',
    speed: 4,
    yawVel: 1.5,
    lookYawOffset: 0.4,
    lookPitch: -0.2,
    landingImpulse: 0,
    time: 1.0,
  });
  assert.ok(jumpMotion.scaleY > 1.05 && jumpMotion.scaleXZ < 0.98);
});

test('Wildlife utility AI is deterministic, wards off predators near fire, and bonds gently', () => {
  const mkBrain = (species: WildlifeBrain['species']): WildlifeBrain => ({
    species,
    state: 'idle',
    stateTimer: 0,
    alertness: 0,
    trust: 0,
    bonded: false,
  });

  const bear = mkBrain('bear');
  assert.equal(
    evaluateWildlifeState(
      bear,
      { distToPlayer: 7, playerCrouching: false, playerSprinting: false, nearCampfire: true, noiseLevel: 0 },
      0.2,
      () => 0.1
    ),
    'flee'
  );

  const stalkingBear = mkBrain('bear');
  assert.equal(
    evaluateWildlifeState(
      stalkingBear,
      { distToPlayer: 8, playerCrouching: false, playerSprinting: false, nearCampfire: false, noiseLevel: 0 },
      0.2,
      () => 0.1
    ),
    'stalk'
  );

  const bondedFox = mkBrain('fox');
  bondedFox.bonded = true;
  assert.equal(
    evaluateWildlifeState(
      bondedFox,
      { distToPlayer: 20, playerCrouching: false, playerSprinting: true, nearCampfire: false, noiseLevel: 1.0 },
      0.2,
      () => 0.9
    ),
    'follow'
  );

  const rng1 = new SeededRNG(77);
  const rng2 = new SeededRNG(77);
  const deer1 = mkBrain('deer');
  const deer2 = mkBrain('deer');
  const ctx = { distToPlayer: 40, playerCrouching: false, playerSprinting: false, nearCampfire: false, noiseLevel: 0 };
  assert.equal(evaluateWildlifeState(deer1, ctx, 0.2, () => rng1.next()), evaluateWildlifeState(deer2, ctx, 0.2, () => rng2.next()));
  assert.equal(deer1.stateTimer, deer2.stateTimer);
});

test('Glider thermal updrafts lift over campfire/waterfall and stones skip cleanly on water', () => {
  const calmVel = { x: 0, y: -3, z: -5 };
  const calm = stepGliderPhysics({
    vel: calmVel,
    pos: { x: 50, y: 20, z: 50 },
    camYaw: 0,
    campfirePos: { x: WORLD_LANDMARKS.campfire.x, y: 2.2, z: WORLD_LANDMARKS.campfire.z },
    campfireLit: true,
    solarStride: false,
    dt: 0.25,
  });
  assert.equal(calm.updraftStrength, 0);

  const fireVel = { x: 0, y: -1, z: -5 };
  const overFire = stepGliderPhysics({
    vel: fireVel,
    pos: { x: WORLD_LANDMARKS.campfire.x, y: 12, z: WORLD_LANDMARKS.campfire.z },
    camYaw: 0,
    campfirePos: { x: WORLD_LANDMARKS.campfire.x, y: 2.2, z: WORLD_LANDMARKS.campfire.z },
    campfireLit: true,
    solarStride: true,
    dt: 0.25,
  });
  assert.ok(overFire.updraftStrength > 4.0, 'lit campfire should produce strong updraft');
  assert.ok(fireVel.y > calmVel.y, 'updraft should lift vertical velocity');

  const stone = {
    x: WORLD_LANDMARKS.lakeCenter.x,
    y: 0.08,
    z: WORLD_LANDMARKS.lakeCenter.z,
    vx: 0,
    vy: -2.0,
    vz: -9.5,
    skipsRemaining: 4,
    totalSkips: 0,
    age: 0.2,
    active: true,
  };
  const skip = trySkipStoneOnWater(stone, 0.0);
  assert.equal(skip.skipped, true);
  assert.equal(skip.skipsLeft, 3);
  assert.equal(stone.totalSkips, 1);
  assert.ok(stone.vy > 2.5);

  const steepStone = { ...stone, y: 0.05, vy: -12.0, vz: -5.0, skipsRemaining: 3 };
  assert.equal(trySkipStoneOnWater(steepStone, 0.0).skipped, false);
});

test('Compass heading and landmark bearing math wrap cleanly to [0, 360)', () => {
  assert.equal(computeCompassHeadingDeg(0), 0);
  assert.equal(Math.round(computeCompassHeadingDeg(-Math.PI / 2)), 90);
  assert.equal(Math.round(computeCompassHeadingDeg(Math.PI)), 180);
  assert.equal(Math.round(computeCompassHeadingDeg(Math.PI / 2)), 270);

  assert.equal(Math.round(computeBearingDeg(0, 0, 0, -10)), 0);
  assert.equal(Math.round(computeBearingDeg(0, 0, 10, 0)), 90);
  assert.equal(Math.round(computeBearingDeg(0, 0, 0, 10)), 180);
  assert.equal(Math.round(computeBearingDeg(0, 0, -10, 0)), 270);
});

test('Terrain chunk edges share exact continuous elevation without seams', () => {
  const edgeX = BASE_CONFIG.chunkSize * 0.5;
  for (let z = -22; z <= 22; z += 4) {
    const left = groundHeightAt(edgeX - 1e-6, z, BASE_CONFIG);
    const right = groundHeightAt(edgeX + 1e-6, z, BASE_CONFIG);
    assert.ok(Math.abs(left - right) < 0.001, `seam mismatch at z=${z}: ${left} vs ${right}`);
  }
  const streamCenter = groundHeightAt(-3.5 + Math.sin(8 * 0.25) * 1.4, -36, BASE_CONFIG);
  const streamBank = groundHeightAt(3.5, -36, BASE_CONFIG);
  assert.ok(streamCenter < streamBank, 'hydraulic stream bed should sit lower than surrounding bank');
});
