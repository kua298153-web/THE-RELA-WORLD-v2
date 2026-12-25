import { SeededRNG } from '../simulation/rng';

export interface NoiseField {
  seed: number;
  value2D: (x: number, y: number) => number;
  value3D: (x: number, y: number, z: number) => number;
  simplex2D: (x: number, y: number) => number;
  simplex3D: (x: number, y: number, z: number) => number;
  fbm2D: (x: number, y: number, octaves?: number, lacunarity?: number, gain?: number) => number;
  ridged2D: (x: number, y: number, octaves?: number) => number;
  warpedFbm2D: (x: number, y: number, octaves?: number, warpStrength?: number) => number;
}

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1442695041;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function createNoiseField(seed: number): NoiseField {
  const rng = new SeededRNG(seed);
  const offsetX = rng.range(-1000, 1000);
  const offsetY = rng.range(-1000, 1000);
  const offsetZ = rng.range(-1000, 1000);

  const value2D = (x: number, y: number): number => {
    const px = x + offsetX;
    const py = y + offsetY;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = smooth(px - ix);
    const fy = smooth(py - iy);

    const v00 = hash3(ix, iy, 0, seed);
    const v10 = hash3(ix + 1, iy, 0, seed);
    const v01 = hash3(ix, iy + 1, 0, seed);
    const v11 = hash3(ix + 1, iy + 1, 0, seed);

    return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fy) * 2 - 1;
  };

  const value3D = (x: number, y: number, z: number): number => {
    const px = x + offsetX;
    const py = y + offsetY;
    const pz = z + offsetZ;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const iz = Math.floor(pz);
    const fx = smooth(px - ix);
    const fy = smooth(py - iy);
    const fz = smooth(pz - iz);

    const c000 = hash3(ix, iy, iz, seed);
    const c100 = hash3(ix + 1, iy, iz, seed);
    const c010 = hash3(ix, iy + 1, iz, seed);
    const c110 = hash3(ix + 1, iy + 1, iz, seed);
    const c001 = hash3(ix, iy, iz + 1, seed);
    const c101 = hash3(ix + 1, iy, iz + 1, seed);
    const c011 = hash3(ix, iy + 1, iz + 1, seed);
    const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

    const x00 = lerp(c000, c100, fx);
    const x10 = lerp(c010, c110, fx);
    const x01 = lerp(c001, c101, fx);
    const x11 = lerp(c011, c111, fx);
    return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz) * 2 - 1;
  };

  const fbm2D = (
    x: number,
    y: number,
    octaves = 5,
    lacunarity = 2.02,
    gain = 0.5
  ): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * value2D(x * freq, y * freq);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return norm > 0 ? sum / norm : 0;
  };

  const ridged2D = (x: number, y: number, octaves = 4): number => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(value2D(x * freq, y * freq));
      sum += amp * n * n;
      norm += amp;
      freq *= 2.1;
      amp *= 0.5;
    }
    return norm > 0 ? sum / norm : 0;
  };

  const warpedFbm2D = (x: number, y: number, octaves = 4, warpStrength = 0.8): number => {
    const qx = fbm2D(x + 3.1, y + 1.7, 3) * warpStrength;
    const qy = fbm2D(x + 8.3, y + 4.9, 3) * warpStrength;
    return fbm2D(x + qx, y + qy, octaves);
  };

  return {
    seed,
    value2D,
    value3D,
    simplex2D: value2D,
    simplex3D: value3D,
    fbm2D,
    ridged2D,
    warpedFbm2D,
  };
}
