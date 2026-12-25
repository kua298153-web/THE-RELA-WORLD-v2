export type WildlifeSpecies = 'deer' | 'wolf' | 'fox' | 'bear';
export type WildlifeState = 'idle' | 'explore' | 'graze' | 'flee' | 'stalk' | 'follow';

export interface WildlifeBrain {
  species: WildlifeSpecies;
  state: WildlifeState;
  stateTimer: number;
  alertness: number; // 0..1
  trust: number; // 0..1
  bonded: boolean;
}

export interface PerceptionContext {
  distToPlayer: number;
  playerCrouching: boolean;
  playerSprinting: boolean;
  nearCampfire: boolean;
  noiseLevel: number; // stone throw or horn
}

/**
 * Pure deterministic utility-based AI step for wild animals.
 * Never calls Math.random() internally — takes explicit rng() stream.
 */
export function evaluateWildlifeState(
  brain: WildlifeBrain,
  ctx: PerceptionContext,
  dt: number,
  rand: () => number
): WildlifeState {
  brain.stateTimer = Math.max(0, brain.stateTimer - dt);

  if (brain.bonded) {
    brain.state = 'follow';
    brain.alertness = 0.2;
    return brain.state;
  }

  const detectRange =
    (brain.species === 'deer' ? 16 : brain.species === 'fox' ? 13 : 18) *
    (ctx.playerCrouching ? 0.55 : ctx.playerSprinting ? 1.35 : 1.0);

  if (ctx.distToPlayer < detectRange || ctx.noiseLevel > 0.4) {
    brain.alertness = Math.min(1, brain.alertness + dt * 0.9);
  } else {
    brain.alertness = Math.max(0, brain.alertness - dt * 0.25);
  }

  // Campfire wards off predators
  if (ctx.nearCampfire && (brain.species === 'wolf' || brain.species === 'bear')) {
    brain.state = 'flee';
    brain.stateTimer = 3.5;
    return brain.state;
  }

  if ((brain.species === 'deer' || brain.species === 'fox') && ctx.distToPlayer < detectRange * 0.72 && !ctx.playerCrouching) {
    brain.state = 'flee';
    brain.stateTimer = 3.2;
    return brain.state;
  }

  if (brain.species === 'bear' && ctx.distToPlayer < 11.5 && !ctx.nearCampfire) {
    brain.state = 'stalk';
    brain.stateTimer = 2.5;
    return brain.state;
  }

  if (brain.stateTimer > 0) return brain.state;

  const r = rand();
  if (r < 0.28) {
    brain.state = 'idle';
    brain.stateTimer = 2.0 + rand() * 3.0;
  } else if (brain.species === 'deer' && r < 0.58) {
    brain.state = 'graze';
    brain.stateTimer = 4.0 + rand() * 3.5;
  } else {
    brain.state = 'explore';
    brain.stateTimer = 4.5 + rand() * 5.0;
  }
  return brain.state;
}
