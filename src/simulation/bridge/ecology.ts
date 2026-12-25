import type { SeasonType, WeatherType } from '../../types/world';

export interface EcosystemState {
  soilMoisture: number; // 0..1
  soilFertility: number; // 0..1
  floraBiomass: number; // 0..1
  herbivoreIndex: number; // 0..1
  predatorIndex: number; // 0..1
  insectActivity: number; // 0..1
  riverFlow: number; // 0..1.5
  droughtStress: number; // 0..1
  fireRisk: number; // 0..1
  recentHarvestPressure: number; // 0..1
}

export function createInitialEcosystemState(): EcosystemState {
  return {
    soilMoisture: 0.54,
    soilFertility: 0.78,
    floraBiomass: 0.76,
    herbivoreIndex: 0.68,
    predatorIndex: 0.34,
    insectActivity: 0.62,
    riverFlow: 0.85,
    droughtStress: 0.08,
    fireRisk: 0.12,
    recentHarvestPressure: 0.0,
  };
}

function clamp(v: number, min = 0, max = 1): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Steps interconnected food web, hydrology, drought stress, and ecological recovery.
 * Deterministic and decoupled from per-frame rendering.
 */
export function stepEcosystem(
  eco: EcosystemState,
  dtSec: number,
  weather: WeatherType,
  season: SeasonType
): void {
  const dt = Math.min(2.0, dtSec);
  const rainRate =
    weather === 'storm' ? 0.095 : weather === 'rain' ? 0.055 : weather === 'fog' ? 0.012 : -0.032;
  const seasonTempMod =
    season === 'summer' ? 1.25 : season === 'spring' ? 1.0 : season === 'autumn' ? 0.75 : 0.35;

  // Hydrology & moisture
  eco.soilMoisture = clamp(eco.soilMoisture + rainRate * dt);
  const targetFlow = clamp(0.45 + eco.soilMoisture * 0.85 + (season === 'spring' ? 0.18 : 0), 0.25, 1.45);
  eco.riverFlow += (targetFlow - eco.riverFlow) * Math.min(1, dt * 0.08);

  // Drought & wildfire causality
  const drying = eco.soilMoisture < 0.34 ? 0.03 * seasonTempMod : -0.04;
  eco.droughtStress = clamp(eco.droughtStress + drying * dt);
  eco.fireRisk = clamp((1 - eco.soilMoisture) * 0.65 * seasonTempMod + eco.droughtStress * 0.45 - (weather === 'rain' || weather === 'storm' ? 0.45 : 0));

  // Harvest pressure decays naturally as flora recovers
  eco.recentHarvestPressure = clamp(eco.recentHarvestPressure - 0.008 * dt);

  // Flora growth driven by soil moisture, fertility, season, minus grazing & harvest pressure
  const seasonGrowth =
    season === 'spring' ? 0.028 : season === 'summer' ? 0.022 : season === 'autumn' ? 0.004 : -0.012;
  const grazingDrain = eco.herbivoreIndex * 0.016;
  const floraDelta =
    (seasonGrowth * eco.soilMoisture * eco.soilFertility - grazingDrain - eco.recentHarvestPressure * 0.015 - eco.droughtStress * 0.02) *
    dt;
  eco.floraBiomass = clamp(eco.floraBiomass + floraDelta, 0.12, 1.0);

  // Soil fertility replenished by flora decay & insect decomposers
  eco.insectActivity = clamp(
    (season === 'winter' ? 0.15 : 0.45 + eco.floraBiomass * 0.45) * (weather === 'storm' ? 0.65 : 1.0)
  );
  eco.soilFertility = clamp(eco.soilFertility + (eco.insectActivity * 0.006 - eco.recentHarvestPressure * 0.005) * dt, 0.25, 1.0);

  // Lotka-Volterra-inspired herbivore <-> predator balance
  const herbTarget = clamp(eco.floraBiomass * 0.95 - eco.predatorIndex * 0.35, 0.12, 0.98);
  eco.herbivoreIndex = clamp(eco.herbivoreIndex + (herbTarget - eco.herbivoreIndex) * Math.min(1, dt * 0.02));

  const predTarget = clamp(eco.herbivoreIndex * 0.52, 0.08, 0.82);
  eco.predatorIndex = clamp(eco.predatorIndex + (predTarget - eco.predatorIndex) * Math.min(1, dt * 0.015));
}

export function registerHarvestImpact(eco: EcosystemState, amount = 0.12): void {
  eco.recentHarvestPressure = clamp(eco.recentHarvestPressure + amount);
  eco.floraBiomass = clamp(eco.floraBiomass - amount * 0.15, 0.12, 1.0);
}
