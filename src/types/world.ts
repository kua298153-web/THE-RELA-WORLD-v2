export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';
export type WeatherType = 'clear' | 'rain' | 'storm' | 'fog';
export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';
export type ShaderDebugMode = 'none' | 'normals' | 'biomes' | 'wireframe';
export type CameraMode = 'third' | 'first';
export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface GraphicsSettings {
  preset: QualityPreset;
  enableShadows: boolean;
  enablePostProcessing: boolean;
  enableSSAO: boolean;
  enableVolumetricClouds: boolean;
  fov: number;
  shaderDebug: ShaderDebugMode;
  masterVolume: number;
  ambientVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface QualityPresetConfig {
  pixelRatioCap: number;
  shadowMapSize: number;
  enableShadows: boolean;
  enablePostProcessing: boolean;
  enableSSAO: boolean;
  enableVolumetricClouds: boolean;
  grassDensity: number;
  chunkResolution: number;
  drawDistance: number;
}

export const QUALITY_PRESETS: Record<QualityPreset, QualityPresetConfig> = {
  low: {
    pixelRatioCap: 1,
    shadowMapSize: 512,
    enableShadows: false,
    enablePostProcessing: false,
    enableSSAO: false,
    enableVolumetricClouds: false,
    grassDensity: 0.35,
    chunkResolution: 18,
    drawDistance: 190,
  },
  medium: {
    pixelRatioCap: 1.5,
    shadowMapSize: 1024,
    enableShadows: true,
    enablePostProcessing: false,
    enableSSAO: false,
    enableVolumetricClouds: true,
    grassDensity: 0.65,
    chunkResolution: 24,
    drawDistance: 240,
  },
  high: {
    pixelRatioCap: 2,
    shadowMapSize: 2048,
    enableShadows: true,
    enablePostProcessing: true,
    enableSSAO: true,
    enableVolumetricClouds: true,
    grassDensity: 1.0,
    chunkResolution: 32,
    drawDistance: 300,
  },
  ultra: {
    pixelRatioCap: 2,
    shadowMapSize: 4096,
    enableShadows: true,
    enablePostProcessing: true,
    enableSSAO: true,
    enableVolumetricClouds: true,
    grassDensity: 1.25,
    chunkResolution: 40,
    drawDistance: 340,
  },
};

export interface WorldConfig {
  seed: number;
  waterLevel: number;
  worldRadius: number;
  chunkSize: number;
  chunkViewRadius: number;
}

export const DEFAULT_WORLD_CONFIG: WorldConfig = {
  seed: 42079,
  waterLevel: 0.0,
  worldRadius: 128,
  chunkSize: 44,
  chunkViewRadius: 3,
};

export interface PlayerVitals {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  warmth: number;
  maxWarmth: number;
  hunger: number;
  maxHunger: number;
}

export interface PlayerInventory {
  stones: number;
  berries: number;
  mushrooms: number;
  herbs: number;
  wood: number;
}

export interface ActiveBuffs {
  featherLeapTimer: number;
  coldImmunityTimer: number;
  solarStrideUnlocked: boolean;
}

export interface LandmarkMarker {
  id: string;
  label: string;
  bearingDeg: number;
  distance: number;
  kind: 'obelisk' | 'tower' | 'camp' | 'cave' | 'companion' | 'sanctuary';
  lit?: boolean;
}

export interface PlacedStructure {
  id: string;
  kind: 'shelter' | 'lantern';
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface EcosystemSummary {
  soilMoisture: number;
  soilFertility: number;
  floraBiomass: number;
  herbivoreIndex: number;
  predatorIndex: number;
  riverFlow: number;
  droughtStress: number;
  fireRisk: number;
}

export interface SettlementSnapshot {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  population: number;
  foodSecurity: number;
  toolTier: number;
  shelterCount: number;
  culturalPractice: string;
  knowledgeTags: string[];
}

export interface NpcMindSnapshot {
  id: string;
  name: string;
  role: string;
  lodTier: 'high' | 'medium' | 'cohort';
  goal: string;
  mood: number;
  ageYears: number;
  lifeStage: string;
  knowledge: string[];
  recentMemory: string | null;
}

export interface TelemetryStats {
  fps: number;
  avgFrameMs: number;
  p99FrameMs: number;
  drawCalls: number;
  triangles: number;
  rendererBackend: 'WebGL2' | 'WebGL2 (Software)';
  activeHighNpcs: number;
  activeMediumNpcs: number;
  worldPopulation: number;
  bridgeStepMs: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  cameraMode: CameraMode;
  headingDeg: number;
  playerPos: { x: number; y: number; z: number };
  speed: number;
  biomeName: string;
  timeOfDay: number; // 0..24
  dayCount: number;
  season: SeasonType;
  weather: WeatherType;
  vitals: PlayerVitals;
  inventory: PlayerInventory;
  buffs: ActiveBuffs;
  torchActive: boolean;
  isGliding: boolean;
  isSwimming: boolean;
  campfireLit: boolean;
  obelisksLit: number;
  obelisksTotal: number;
  auroraActive: boolean;
  companionName: string | null;
  companionKind: string | null;
  interactPrompt: string | null;
  statusMessage: string | null;
  npcDialogue: { speaker: string; role: string; text: string } | null;
  markers: LandmarkMarker[];
  telemetry: TelemetryStats;
  settings: GraphicsSettings;
  hasSave: boolean;
  outcome: 'none' | 'aurora' | 'fallen';
  elapsedSeconds: number;
  stonesSkippedBest: number;
  collectiblesFound: number;
  structures: PlacedStructure[];
  ecosystem: EcosystemSummary;
  settlements: SettlementSnapshot[];
  npcMinds: NpcMindSnapshot[];
}

export interface SaveGameData {
  schemaVersion: number;
  seed: number;
  rngState: number;
  playerPos: { x: number; y: number; z: number };
  camYaw: number;
  camPitch: number;
  timeOfDay: number;
  dayCount: number;
  season: SeasonType;
  weather: WeatherType;
  vitals: PlayerVitals;
  inventory: PlayerInventory;
  buffs: ActiveBuffs;
  campfireLit: boolean;
  torchActive: boolean;
  litObeliskIds: string[];
  collectedNodeIds: string[];
  placedStructures?: PlacedStructure[];
  companionAgentId: string | null;
  trustMap: Record<string, number>;
  elapsedSeconds: number;
  stonesSkippedBest: number;
  bridgeSnapshot?: unknown;
}
