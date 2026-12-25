import type { SeasonType, WorldConfig } from '../types/world';
import { createNoiseField, type NoiseField } from './noise';

export type BiomeType = 'lake' | 'shore' | 'meadow' | 'forest' | 'sanctuary' | 'highland' | 'cliff';

export interface TerrainSample {
  height: number;
  slope: number;
  biome: BiomeType;
  trailFactor: number;
  lakeFactor: number;
  moisture: number;
  r: number;
  g: number;
  b: number;
}

export const WORLD_LANDMARKS = {
  playableRadius: 128,
  spawn: { x: 0.0, z: 24.0 },
  campfire: { x: 0.0, z: 16.5 },
  supplyStall: { x: 6.2, z: 19.2 },
  lakeCenter: { x: 0.0, z: -20.0 },
  lakeRadiusX: 25.0,
  lakeRadiusZ: 21.0,
  waterfallPool: { x: -3.5, z: -43.5 },
  waterfallTop: { x: -3.5, z: -55.0 },
  caveCenter: { x: -13.5, z: -42.0 },
  rangerTower: { x: 24.5, z: 8.5 },
  sanctuary: { x: -24.5, z: 11.5 },
  bridgeStart: { x: 10.0, z: -2.0 },
  bridgeEnd: { x: 21.0, z: -8.5 },
  obelisks: [
    { id: 'obelisk_grotto', name: 'Grotto Beacon', x: -11.5, z: -34.5 },
    { id: 'obelisk_ridge', name: 'Highland Beacon', x: 29.5, z: 14.5 },
    { id: 'obelisk_sanctuary', name: 'Sanctuary Beacon', x: -28.0, z: 18.0 },
  ],
};

const noiseCache = new Map<number, NoiseField>();

export function getWorldNoise(seed: number): NoiseField {
  let n = noiseCache.get(seed);
  if (!n) {
    n = createNoiseField(seed);
    noiseCache.set(seed, n);
  }
  return n;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1e-6)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz || 1;
  const t = clamp01(((px - ax) * abx + (pz - az) * abz) / lenSq);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export function getLakeDistance(x: number, z: number): number {
  const dx = (x - WORLD_LANDMARKS.lakeCenter.x) / WORLD_LANDMARKS.lakeRadiusX;
  const dz = (z - WORLD_LANDMARKS.lakeCenter.z) / WORLD_LANDMARKS.lakeRadiusZ;
  // Slightly organic coastline warp
  const angle = Math.atan2(dz, dx);
  const wobble = Math.sin(angle * 3.0 + 0.4) * 0.08 + Math.cos(angle * 5.0 - 0.7) * 0.04;
  return Math.hypot(dx, dz) + wobble;
}

export function getTrailFactor(x: number, z: number): number {
  // Curved dirt footpaths linking Spawn -> Campfire -> Ranger Tower, Sanctuary, and Lakefront
  const dCampToTower = distToSegment(x, z, 0, 16.5, 13.5, 14.5);
  const dMidToTower = distToSegment(x, z, 13.5, 14.5, 24.5, 8.5);
  const dCampToSanctuary = distToSegment(x, z, 0, 16.5, -13.0, 14.0);
  const dMidToSanctuary = distToSegment(x, z, -13.0, 14.0, -24.5, 11.5);
  const dCampToShore = distToSegment(x, z, 0, 16.5, 1.5, 2.0);
  const dTowerToBridge = distToSegment(x, z, 24.5, 8.5, 17.0, -4.5);
  const dSanctuaryToGrotto = distToSegment(x, z, -24.5, 11.5, -19.0, -18.0);
  const dGrottoEnd = distToSegment(x, z, -19.0, -18.0, -11.5, -34.5);

  const minD = Math.min(
    dCampToTower,
    dMidToTower,
    dCampToSanctuary,
    dMidToSanctuary,
    dCampToShore,
    dTowerToBridge,
    dSanctuaryToGrotto,
    dGrottoEnd
  );
  return 1 - smoothstep(1.3, 3.3, minD);
}

export function groundHeightAt(x: number, z: number, config: WorldConfig): number {
  const noise = getWorldNoise(config.seed);

  // Base rolling alpine valley
  const macro = noise.warpedFbm2D(x * 0.014, z * 0.014, 4, 0.7) * 5.2;
  const ridge = noise.ridged2D(x * 0.018 + 4.2, z * 0.018 - 1.9, 4) * 5.8;
  const detail = noise.fbm2D(x * 0.085, z * 0.085, 3) * 0.45;
  const fine = noise.fbm2D(x * 0.16 + 17.3, z * 0.16 - 5.9, 3, 2.0, 0.5) * 0.24;
  let h = 2.6 + macro * 0.55 + ridge * 0.3 + detail;

  // Natural mountain ring encircling the valley basin so player never hits an invisible wall
  const distFromCenter = Math.hypot(x, z + 4);
  const ringFactor = smoothstep(56, 142, distFromCenter);
  const mountainWalls = (noise.ridged2D(x * 0.021, z * 0.021, 4) * 26.0 + 18.0) * ringFactor;
  h += mountainWalls;

  // Carve northern cliff shelf for dramatic cascading waterfall (-3.5, -55..-43)
  const cliffBack = smoothstep(-40, -56, z) * (1 - smoothstep(22, 46, Math.abs(x + 3.5)));
  h += cliffBack * 17.5;

  // Smooth plunge pool carved directly under waterfall
  const dPool = Math.hypot(x - WORLD_LANDMARKS.waterfallPool.x, z - WORLD_LANDMARKS.waterfallPool.z);
  const poolMask = 1 - smoothstep(4.5, 11.5, dPool);
  h = h * (1 - poolMask) + (config.waterLevel - 2.6) * poolMask;

  // Lake depression
  const lakeD = getLakeDistance(x, z);
  const lakeMask = 1 - smoothstep(0.62, 1.09, lakeD);
  const lakeBed = config.waterLevel - 3.6 + noise.fbm2D(x * 0.09, z * 0.09, 2) * 0.45;
  h = h * (1 - lakeMask) + lakeBed * lakeMask;

  // Surface roughness only on dry land, so lake beds and shallows stay clean
  const dryness = smoothstep(config.waterLevel + 0.6, config.waterLevel + 2.5, h);
  h += fine * dryness;

  // Flatten welcoming meadow terraces around key landmarks so nothing floats or clips
  const flatten = (tx: number, tz: number, innerR: number, outerR: number, targetY: number) => {
    const d = Math.hypot(x - tx, z - tz);
    const w = 1 - smoothstep(innerR, outerR, d);
    h = h * (1 - w) + targetY * w;
  };

  flatten(WORLD_LANDMARKS.spawn.x, WORLD_LANDMARKS.spawn.z, 5.5, 16.5, 2.35);
  flatten(WORLD_LANDMARKS.campfire.x, WORLD_LANDMARKS.campfire.z, 5.0, 12.0, 2.15);
  flatten(WORLD_LANDMARKS.supplyStall.x, WORLD_LANDMARKS.supplyStall.z, 3.8, 9.2, 2.25);
  flatten(WORLD_LANDMARKS.rangerTower.x, WORLD_LANDMARKS.rangerTower.z, 5.8, 11.2, 5.85);
  flatten(WORLD_LANDMARKS.sanctuary.x, WORLD_LANDMARKS.sanctuary.z, 8.2, 15.5, 3.1);
  flatten(WORLD_LANDMARKS.caveCenter.x + 2.5, WORLD_LANDMARKS.caveCenter.z + 2.5, 4.2, 8.5, 0.72);
  flatten(WORLD_LANDMARKS.obelisks[0].x, WORLD_LANDMARKS.obelisks[0].z, 2.8, 6.5, 1.45);
  flatten(WORLD_LANDMARKS.obelisks[1].x, WORLD_LANDMARKS.obelisks[1].z, 3.0, 7.0, 6.0);
  flatten(WORLD_LANDMARKS.obelisks[2].x, WORLD_LANDMARKS.obelisks[2].z, 3.0, 7.0, 3.15);

  // Smooth northern stream channel flowing out of the plunge pool into Mirror Lake (hydraulic carving)
  if (z > -44 && z < -28) {
    const streamX = -3.5 + Math.sin((z + 44) * 0.25) * 1.4;
    const dStream = Math.abs(x - streamX);
    const streamMask = (1 - smoothstep(1.2, 4.2, dStream)) * smoothstep(-44, -40, z) * (1 - smoothstep(-32, -28, z));
    h -= streamMask * 0.95;
  }

  // Subtle sunken groove along footpaths
  const trail = getTrailFactor(x, z);
  h -= trail * 0.08 * (1 - lakeMask);

  return h;
}

export function sampleTerrain(
  x: number,
  z: number,
  config: WorldConfig,
  season: SeasonType = 'summer'
): TerrainSample {
  const height = groundHeightAt(x, z, config);
  const eps = 0.7;
  const hx = groundHeightAt(x + eps, z, config) - groundHeightAt(x - eps, z, config);
  const hz = groundHeightAt(x, z + eps, config) - groundHeightAt(x, z - eps, config);
  const slope = Math.hypot(hx, hz) / (eps * 2);

  const lakeD = getLakeDistance(x, z);
  const lakeFactor = 1 - smoothstep(0.92, 1.08, lakeD);
  const trailFactor = getTrailFactor(x, z) * (1 - lakeFactor);
  const noise = getWorldNoise(config.seed);
  const moisture = clamp01(0.45 + lakeFactor * 0.55 + noise.fbm2D(x * 0.03, z * 0.03, 2) * 0.35);

  const dSanctuary = Math.hypot(x - WORLD_LANDMARKS.sanctuary.x, z - WORLD_LANDMARKS.sanctuary.z);

  let biome: BiomeType = 'meadow';
  if (height < config.waterLevel + 0.05) biome = 'lake';
  else if (height < config.waterLevel + 1.05 && lakeD < 1.25) biome = 'shore';
  else if (dSanctuary < 10.5) biome = 'sanctuary';
  else if (slope > 0.58 || height > 18.0) biome = 'cliff';
  else if (height > 8.5) biome = 'highland';
  else if (noise.fbm2D(x * 0.045, z * 0.045, 2) > 0.08) biome = 'forest';

  // Rich naturalistic vertex color palettes adapted by season
  let r = 0.19, g = 0.31, b = 0.12; // meadow
  if (season === 'spring') {
    r = 0.23; g = 0.38; b = 0.14;
  } else if (season === 'autumn') {
    r = 0.42; g = 0.30; b = 0.13;
  } else if (season === 'winter') {
    r = 0.68; g = 0.72; b = 0.76;
  }

  if (biome === 'forest') {
    r *= 0.76; g *= 0.82; b *= 0.72;
  } else if (biome === 'highland') {
    r = season === 'winter' ? 0.78 : 0.28;
    g = season === 'winter' ? 0.81 : 0.30;
    b = season === 'winter' ? 0.86 : 0.19;
  } else if (biome === 'shore') {
    r = 0.40; g = 0.35; b = 0.26;
  } else if (biome === 'lake') {
    r = 0.11; g = 0.18; b = 0.20;
  } else if (biome === 'sanctuary') {
    r = 0.40; g = 0.37; b = 0.31;
  } else if (biome === 'cliff') {
    r = 0.28; g = 0.27; b = 0.25;
  }

  // Blend gravel/dirt footpath
  if (trailFactor > 0.01) {
    r = r * (1 - trailFactor) + 0.36 * trailFactor;
    g = g * (1 - trailFactor) + 0.28 * trailFactor;
    b = b * (1 - trailFactor) + 0.18 * trailFactor;
  }

  // High snow caps above elevation 19
  const snowMask = season === 'winter'
    ? smoothstep(config.waterLevel + 1.2, 6.5, height) * (1 - smoothstep(0.55, 0.85, slope))
    : smoothstep(19.0, 27.5, height) * (1 - smoothstep(0.52, 0.82, slope));
  if (snowMask > 0.01) {
    r = r * (1 - snowMask) + 0.86 * snowMask;
    g = g * (1 - snowMask) + 0.89 * snowMask;
    b = b * (1 - snowMask) + 0.93 * snowMask;
  }

  // Micro tonal variation for organic breaks
  const micro = 0.9 + noise.fbm2D(x * 0.18, z * 0.18, 2) * 0.18;
  return {
    height,
    slope,
    biome,
    trailFactor,
    lakeFactor,
    moisture,
    r: clamp01(r * micro),
    g: clamp01(g * micro),
    b: clamp01(b * micro),
  };
}

export function getBiomeLabel(biome: BiomeType): string {
  switch (biome) {
    case 'lake': return 'Mirror Lake';
    case 'shore': return 'Shingle Shore';
    case 'meadow': return 'Sunlit Meadow';
    case 'forest': return 'Emerald Pinewood';
    case 'sanctuary': return 'Sanctuary Terrace';
    case 'highland': return 'Ranger Ridge';
    case 'cliff': return 'Stratified Cliffs';
  }
}
