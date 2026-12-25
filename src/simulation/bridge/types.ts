import type { SeasonType, WeatherType } from '../../types/world';
import type { TerrainSample } from '../../world/biomes';
import type { KnowledgeTag, NpcCognitionState } from './cognition';
import type { EcosystemState } from './ecology';

export interface TerrainQueryAdapter {
  sampleTerrain: (x: number, z: number) => TerrainSample;
  groundHeightAt: (x: number, z: number) => number;
  getWaterLevel: () => number;
}

export type NpcLodTier = 'high' | 'medium' | 'cohort';

export interface SimNpcRecord {
  id: string;
  name: string;
  role: 'warden' | 'herbalist' | 'cartographer' | 'mason' | 'scout';
  settlementId: string;
  lodTier: NpcLodTier;
  position: { x: number; y: number; z: number };
  heading: number;
  velocity: { x: number; z: number };
  homeX: number;
  homeZ: number;
  patrolRadius: number;
  hunger: number;
  thirst: number;
  warmth: number;
  currentAction: string;
  cloakColor: number;
  greetingLines: string[];
  alive: boolean;
  cognition: NpcCognitionState;
}

export interface SettlementSummary {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  population: number;
  foodSecurity: number;
  healthIndex: number;
  toolTier: number;
  shelterCount: number;
  culturalPractice: string;
  knowledgeTags: KnowledgeTag[];
  tradeSurplus: number;
}

export interface PersistentChunkDelta {
  chunkKey: string;
  harvestedNodeIds: string[];
}

export interface WorldSimulationSnapshot {
  schemaVersion: number;
  seed: number;
  rngState: number;
  simSeconds: number;
  timeOfDay: number;
  dayCount: number;
  season: SeasonType;
  weather: WeatherType;
  npcs: SimNpcRecord[];
  settlements: SettlementSummary[];
  ecosystem?: EcosystemState;
  chunkDeltas: Record<string, PersistentChunkDelta>;
}

export interface BridgeStepStats {
  activeHighNpcs: number;
  activeMediumNpcs: number;
  totalWorldPopulation: number;
  lastStepMs: number;
}
