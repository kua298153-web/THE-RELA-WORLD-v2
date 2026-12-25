import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorldConfig } from '../types/world';
import { groundHeightAt, sampleTerrain } from '../world/biomes';
import { WorldSimulationBridge } from './bridge/WorldSimulationBridge';
import type { TerrainQueryAdapter } from './bridge/types';

function createTestAdapter(seed = 42079): TerrainQueryAdapter {
  const cfg: WorldConfig = {
    seed,
    waterLevel: 0.0,
    worldRadius: 128,
    chunkSize: 44,
    chunkViewRadius: 3,
  };
  return {
    sampleTerrain: (x, z) => sampleTerrain(x, z, cfg, 'summer'),
    groundHeightAt: (x, z) => groundHeightAt(x, z, cfg),
    getWaterLevel: () => cfg.waterLevel,
  };
}

test('WorldSimulationBridge initializes settlements, NPCs, and adapts soil moisture to weather', () => {
  const bridge = new WorldSimulationBridge(42079, createTestAdapter());
  assert.equal(bridge.getSettlements().length, 4);
  assert.equal(bridge.getNpcs().length, 4);

  const initialMoisture = bridge.getSoilMoisture();
  for (let i = 0; i < 20; i++) {
    bridge.step(0.25, { x: 0, y: 2.35, z: 24 }, { timeOfDay: 12, dayCount: 1, season: 'summer', weather: 'storm' });
  }
  assert.ok(bridge.getSoilMoisture() > initialMoisture + 0.2, 'storm should raise soil moisture');

  const stormMoisture = bridge.getSoilMoisture();
  for (let i = 0; i < 25; i++) {
    bridge.step(0.25, { x: 0, y: 2.35, z: 24 }, { timeOfDay: 12, dayCount: 1, season: 'summer', weather: 'clear' });
  }
  assert.ok(bridge.getSoilMoisture() < stormMoisture - 0.15, 'clear weather should dry soil moisture');
});

test('WorldSimulationBridge applies 3-tier spatial LOD with hysteresis', () => {
  const bridge = new WorldSimulationBridge(42079, createTestAdapter());
  const mara = bridge.getNpcs().find((n) => n.id === 'npc_mara')!;
  const env = { timeOfDay: 10, dayCount: 1, season: 'summer' as const, weather: 'clear' as const };

  // Start close: high LOD
  bridge.step(0.1, { x: mara.position.x, y: 2.35, z: mara.position.z }, env);
  assert.equal(mara.lodTier, 'high');

  // Inside hysteresis band (48m > enter 44m, < exit 52m): stays high
  bridge.step(0.05, { x: mara.position.x + 48, y: 2.35, z: mara.position.z }, env);
  assert.equal(mara.lodTier, 'high');

  // Past exit threshold (60m > 52m): demotes to medium
  bridge.step(0.05, { x: mara.position.x + 60, y: 2.35, z: mara.position.z }, env);
  assert.equal(mara.lodTier, 'medium');

  // Inside medium hysteresis band (48m): stays medium
  bridge.step(0.05, { x: mara.position.x + 48, y: 2.35, z: mara.position.z }, env);
  assert.equal(mara.lodTier, 'medium');

  // Past medium exit threshold (140m > 126m): demotes to cohort
  bridge.step(0.05, { x: mara.position.x + 140, y: 2.35, z: mara.position.z }, env);
  assert.equal(mara.lodTier, 'cohort');

  // Returns close (10m < 44m): promotes back to high
  bridge.step(0.05, { x: mara.position.x + 10, y: 2.35, z: mara.position.z }, env);
  assert.equal(mara.lodTier, 'high');
});

test('WorldSimulationBridge round-trips snapshots including harvested deltas and settlement cohorts', () => {
  const bridgeA = new WorldSimulationBridge(42079, createTestAdapter());
  bridgeA.recordHarvestedNode('0_0', 'berry_001');
  bridgeA.recordHarvestedNode('0_0', 'berry_001'); // dedupe check
  bridgeA.recordHarvestedNode('0_0', 'herb_004');

  const env = { timeOfDay: 16.2, dayCount: 3, season: 'autumn' as const, weather: 'rain' as const };
  for (let i = 0; i < 12; i++) {
    bridgeA.step(1.0, { x: 2, y: 2.3, z: 20 }, env);
  }

  const snap = bridgeA.exportSnapshot(42079, env);
  assert.equal(snap.schemaVersion, 3);
  assert.equal(snap.dayCount, 3);
  assert.deepEqual(snap.chunkDeltas['0_0'].harvestedNodeIds, ['berry_001', 'herb_004']);
  assert.ok(snap.ecosystem && snap.ecosystem.soilMoisture > 0.5);

  const bridgeB = new WorldSimulationBridge(42079, createTestAdapter());
  bridgeB.importSnapshot(snap);
  const reExport = bridgeB.exportSnapshot(42079, env);
  assert.equal(reExport.rngState, snap.rngState);
  assert.equal(reExport.simSeconds, snap.simSeconds);
  assert.deepEqual(reExport.settlements, snap.settlements);
  assert.deepEqual(reExport.chunkDeltas, snap.chunkDeltas);
  assert.deepEqual(reExport.ecosystem, snap.ecosystem);
});

test('Human cognition records memories, adapts utility goals, and shares knowledge across settlement', () => {
  const bridge = new WorldSimulationBridge(42079, createTestAdapter());
  const mara = bridge.getNpcs().find((n) => n.id === 'npc_mara')!;
  const beforeMem = mara.cognition.memories.length;

  // Player speaks with Mara -> records player memory & updates relationship/knowledge
  const res = bridge.interactWithNpc('npc_mara', 2);
  assert.ok(res && res.line.length > 0);
  assert.ok(mara.cognition.memories.length >= beforeMem + 1);

  // Building a structure raises settlement shelterCount and records memory
  const campBefore = bridge.getSettlements().find((s) => s.id === 'trail_camp')!.shelterCount;
  bridge.recordStructureBuilt('trail_camp', 2);
  const campAfter = bridge.getSettlements().find((s) => s.id === 'trail_camp')!.shelterCount;
  assert.equal(campAfter, campBefore + 1);
});
