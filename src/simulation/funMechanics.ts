import { getLakeDistance, WORLD_LANDMARKS } from '../world/biomes';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface SkippingStoneBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  skipsRemaining: number;
  totalSkips: number;
  age: number;
  active: boolean;
}

/**
 * Pure gliding aerodynamics: gentle sink + rising warm thermal updrafts
 * over lit campfires and swirling waterfall mist.
 */
export function stepGliderPhysics(params: {
  vel: Vec3Like;
  pos: Vec3Like;
  camYaw: number;
  campfirePos: Vec3Like;
  campfireLit: boolean;
  solarStride: boolean;
  dt: number;
}): { updraftStrength: number } {
  const { vel, pos, camYaw, campfirePos, campfireLit, solarStride, dt } = params;
  const forwardX = -Math.sin(camYaw);
  const forwardZ = -Math.cos(camYaw);

  const glideSpeed = solarStride ? 13.0 : 10.6;
  const blend = Math.min(1, dt * 3.4);
  vel.x += (forwardX * glideSpeed - vel.x) * blend;
  vel.z += (forwardZ * glideSpeed - vel.z) * blend;

  const dFire = Math.hypot(pos.x - campfirePos.x, pos.z - campfirePos.z);
  const dFalls = Math.hypot(pos.x - WORLD_LANDMARKS.waterfallPool.x, pos.z - WORLD_LANDMARKS.waterfallPool.z);
  let updraft = 0;
  if (campfireLit && dFire < 9.5) updraft += (1 - dFire / 9.5) * 5.2;
  if (dFalls < 14.5) updraft += (1 - dFalls / 14.5) * 4.1;
  if (solarStride && updraft > 0) updraft *= 1.25;

  const targetVy = -1.65 + updraft;
  vel.y += (targetVy - vel.y) * Math.min(1, dt * 4.5);
  return { updraftStrength: updraft };
}

/**
 * Checks whether a thrown stone contacts Mirror Lake at a shallow grazing angle
 * and bounces it smoothly across the water surface.
 */
export function trySkipStoneOnWater(
  body: SkippingStoneBody,
  waterLevel: number
): { skipped: boolean; skipsLeft: number } {
  const isOverLake = getLakeDistance(body.x, body.z) < 0.99;
  const horizSpeed = Math.hypot(body.vx, body.vz);
  if (!isOverLake || body.y > waterLevel + 0.22 || body.vy >= 0) {
    return { skipped: false, skipsLeft: body.skipsRemaining };
  }

  if (body.skipsRemaining > 0 && horizSpeed > 4.2 && Math.abs(body.vy) < horizSpeed * 0.65) {
    body.y = waterLevel + 0.23;
    body.vy = Math.max(2.7, Math.abs(body.vy) * 0.7 + 1.65);
    body.vx *= 0.85;
    body.vz *= 0.85;
    body.skipsRemaining -= 1;
    body.totalSkips += 1;
    return { skipped: true, skipsLeft: body.skipsRemaining };
  }
  return { skipped: false, skipsLeft: 0 };
}

/**
 * Computes relative compass bearing in degrees (0 = North/-Z, 90 = East/+X).
 */
export function computeCompassHeadingDeg(camYaw: number): number {
  const raw = ((-camYaw * 180) / Math.PI) % 360;
  return (raw + 360) % 360;
}

export function computeBearingDeg(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return (deg + 360) % 360;
}
