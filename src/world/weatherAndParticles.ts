import * as THREE from 'three';
import type { SeasonType, WeatherType } from '../types/world';
import { SeededRNG } from '../simulation/rng';
import { WORLD_LANDMARKS } from './biomes';
import type { ProceduralTextureBundle } from './proceduralAssets';

export interface WeatherAndParticlesSystem {
  group: THREE.Group;
  emitBurst: (x: number, y: number, z: number, count: number, colorHex: number) => void;
  update: (dt: number, time: number, playerPos: THREE.Vector3, weather: WeatherType, season: SeasonType, campfireLit: boolean) => void;
  dispose: () => void;
}

export function createWeatherAndParticlesSystem(
  seed: number,
  textures: ProceduralTextureBundle
): WeatherAndParticlesSystem {
  const group = new THREE.Group();
  group.name = 'WeatherAndParticles';
  const rng = new SeededRNG(seed + 5150);
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Billowing Waterfall Mist Clouds (Soft radial alpha, layered plunge-pool plume)
  const MIST_COUNT = 120;
  const mistPos = new Float32Array(MIST_COUNT * 3);
  const mistVel = new Float32Array(MIST_COUNT * 3);
  const mistLife = new Float32Array(MIST_COUNT);
  for (let i = 0; i < MIST_COUNT; i++) {
    mistPos[i * 3] = WORLD_LANDMARKS.waterfallPool.x + rng.range(-5.5, 5.5);
    mistPos[i * 3 + 1] = rng.range(0.3, 6.4);
    mistPos[i * 3 + 2] = WORLD_LANDMARKS.waterfallPool.z + rng.range(-2.8, 4.5);
    mistVel[i * 3] = rng.range(-0.75, 0.75);
    mistVel[i * 3 + 1] = rng.range(0.55, 1.65);
    mistVel[i * 3 + 2] = rng.range(0.35, 1.65);
    mistLife[i] = rng.range(0, 1);
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
  const mistMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xecf5f8,
    size: 5.8,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  group.add(mistPoints);
  disposables.push(mistGeo, mistMat);

  // 1b. Fine high-velocity waterfall spray droplets arcing out of the plunge zone
  const SPRAY_COUNT = 75;
  const sprayPos = new Float32Array(SPRAY_COUNT * 3);
  const sprayVel = new Float32Array(SPRAY_COUNT * 3);
  const sprayLife = new Float32Array(SPRAY_COUNT);
  const resetSpray = (i: number) => {
    sprayPos[i * 3] = WORLD_LANDMARKS.waterfallPool.x + rng.range(-3.6, 3.6);
    sprayPos[i * 3 + 1] = rng.range(0.15, 0.9);
    sprayPos[i * 3 + 2] = WORLD_LANDMARKS.waterfallPool.z + rng.range(-1.4, 2.0);
    sprayVel[i * 3] = rng.range(-2.4, 2.4);
    sprayVel[i * 3 + 1] = rng.range(2.2, 5.2);
    sprayVel[i * 3 + 2] = rng.range(0.6, 3.2);
    sprayLife[i] = rng.range(0.2, 1.0);
  };
  for (let i = 0; i < SPRAY_COUNT; i++) resetSpray(i);
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const sprayMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xf4fbff,
    size: 0.62,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  group.add(sprayPoints);
  disposables.push(sprayGeo, sprayMat);

  // 1c. Low drifting lake haze wisps for atmospheric height-fog layering
  const HAZE_COUNT = 34;
  const hazePos = new Float32Array(HAZE_COUNT * 3);
  for (let i = 0; i < HAZE_COUNT; i++) {
    hazePos[i * 3] = WORLD_LANDMARKS.lakeCenter.x + rng.range(-22, 22);
    hazePos[i * 3 + 1] = rng.range(0.6, 2.8);
    hazePos[i * 3 + 2] = WORLD_LANDMARKS.lakeCenter.z + rng.range(-16, 18);
  }
  const hazeGeo = new THREE.BufferGeometry();
  hazeGeo.setAttribute('position', new THREE.BufferAttribute(hazePos, 3));
  const hazeMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xe6eff5,
    size: 13.5,
    transparent: true,
    opacity: 0.13,
    depthWrite: false,
  });
  const hazePoints = new THREE.Points(hazeGeo, hazeMat);
  group.add(hazePoints);
  disposables.push(hazeGeo, hazeMat);

  // 2. Campfire embers (HDR glow via AdditiveBlending)
  const EMBER_COUNT = 42;
  const emberPos = new Float32Array(EMBER_COUNT * 3);
  const emberAge = new Float32Array(EMBER_COUNT);
  for (let i = 0; i < EMBER_COUNT; i++) {
    emberPos[i * 3] = WORLD_LANDMARKS.campfire.x + rng.range(-0.4, 0.4);
    emberPos[i * 3 + 1] = 2.4 + rng.range(0, 3.5);
    emberPos[i * 3 + 2] = WORLD_LANDMARKS.campfire.z + rng.range(-0.4, 0.4);
    emberAge[i] = rng.range(0, 1);
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
  const emberMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xff8a2b,
    size: 0.19,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const emberPoints = new THREE.Points(emberGeo, emberMat);
  group.add(emberPoints);
  disposables.push(emberGeo, emberMat);

  // 3. Ambient floating golden pollen / forest dust motes
  const MOTE_COUNT = 96;
  const motePos = new Float32Array(MOTE_COUNT * 3);
  for (let i = 0; i < MOTE_COUNT; i++) {
    motePos[i * 3] = rng.range(-28, 28);
    motePos[i * 3 + 1] = rng.range(1.2, 8.8);
    motePos[i * 3 + 2] = rng.range(-22, 28);
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xffe9a8,
    size: 0.24,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  group.add(motePoints);
  disposables.push(moteGeo, moteMat);

  // 4. Rain / Snow field centered smoothly around player
  const PRECIP_COUNT = 420;
  const precipPos = new Float32Array(PRECIP_COUNT * 3);
  for (let i = 0; i < PRECIP_COUNT; i++) {
    precipPos[i * 3] = rng.range(-24, 24);
    precipPos[i * 3 + 1] = rng.range(0, 22);
    precipPos[i * 3 + 2] = rng.range(-24, 24);
  }
  const precipGeo = new THREE.BufferGeometry();
  precipGeo.setAttribute('position', new THREE.BufferAttribute(precipPos, 3));
  const precipMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xd0e4f2,
    size: 0.28,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const precipPoints = new THREE.Points(precipGeo, precipMat);
  group.add(precipPoints);
  disposables.push(precipGeo, precipMat);

  // 5. Pooled burst ring buffer
  const BURST_MAX = 96;
  const bPos = new Float32Array(BURST_MAX * 3);
  const bVel = new Float32Array(BURST_MAX * 3);
  const bLife = new Float32Array(BURST_MAX);
  let burstCursor = 0;
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  const burstMat = new THREE.PointsMaterial({
    map: textures.softParticleMap,
    color: 0xffd284,
    size: 0.36,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const burstPoints = new THREE.Points(burstGeo, burstMat);
  group.add(burstPoints);
  disposables.push(burstGeo, burstMat);

  const emitBurst = (x: number, y: number, z: number, count: number, colorHex: number) => {
    burstMat.color.setHex(colorHex);
    for (let i = 0; i < count; i++) {
      const idx = burstCursor % BURST_MAX;
      burstCursor++;
      bPos[idx * 3] = x + rng.range(-0.25, 0.25);
      bPos[idx * 3 + 1] = y + rng.range(0, 0.3);
      bPos[idx * 3 + 2] = z + rng.range(-0.25, 0.25);
      bVel[idx * 3] = rng.range(-3.2, 3.2);
      bVel[idx * 3 + 1] = rng.range(1.6, 4.8);
      bVel[idx * 3 + 2] = rng.range(-3.2, 3.2);
      bLife[idx] = 0.85;
    }
    burstGeo.attributes.position.needsUpdate = true;
  };

  return {
    group,
    emitBurst,
    update: (dt, time, playerPos, weather, season, campfireLit) => {
      // Waterfall billowing mist drift
      for (let i = 0; i < MIST_COUNT; i++) {
        mistLife[i] += dt * 0.26;
        if (mistLife[i] > 1) {
          mistLife[i] = 0;
          mistPos[i * 3] = WORLD_LANDMARKS.waterfallPool.x + rng.range(-5.2, 5.2);
          mistPos[i * 3 + 1] = 0.3;
          mistPos[i * 3 + 2] = WORLD_LANDMARKS.waterfallPool.z + rng.range(-2.6, 3.6);
        } else {
          mistPos[i * 3] += mistVel[i * 3] * dt;
          mistPos[i * 3 + 1] += mistVel[i * 3 + 1] * dt;
          mistPos[i * 3 + 2] += mistVel[i * 3 + 2] * dt;
        }
      }
      mistGeo.attributes.position.needsUpdate = true;

      // Fine waterfall spray droplets with ballistic arc
      for (let i = 0; i < SPRAY_COUNT; i++) {
        sprayLife[i] -= dt * 0.95;
        if (sprayLife[i] <= 0) {
          resetSpray(i);
        } else {
          sprayVel[i * 3 + 1] -= 7.8 * dt;
          sprayPos[i * 3] += sprayVel[i * 3] * dt;
          sprayPos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt;
          sprayPos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
        }
      }
      sprayGeo.attributes.position.needsUpdate = true;

      // Slow drifting valley lake haze wisps
      for (let i = 0; i < HAZE_COUNT; i++) {
        hazePos[i * 3] += Math.sin(time * 0.14 + i) * 0.35 * dt;
        hazePos[i * 3 + 1] += Math.cos(time * 0.2 + i * 1.7) * 0.08 * dt;
      }
      hazeMat.opacity = weather === 'fog' ? 0.28 : weather === 'storm' ? 0.18 : 0.12;
      hazeGeo.attributes.position.needsUpdate = true;

      // Campfire embers
      emberPoints.visible = campfireLit;
      if (campfireLit) {
        for (let i = 0; i < EMBER_COUNT; i++) {
          emberAge[i] += dt * 0.82;
          if (emberAge[i] > 1) {
            emberAge[i] = 0;
            emberPos[i * 3] = WORLD_LANDMARKS.campfire.x + rng.range(-0.32, 0.32);
            emberPos[i * 3 + 1] = 2.25;
            emberPos[i * 3 + 2] = WORLD_LANDMARKS.campfire.z + rng.range(-0.32, 0.32);
          } else {
            emberPos[i * 3] += Math.sin(time * 3.4 + i * 1.7) * 0.62 * dt;
            emberPos[i * 3 + 1] += dt * 1.45;
            emberPos[i * 3 + 2] += Math.cos(time * 2.9 + i * 1.3) * 0.55 * dt;
          }
        }
        emberGeo.attributes.position.needsUpdate = true;
      }

      // Floating motes drift near player
      motePoints.position.set(playerPos.x * 0.35, 0, playerPos.z * 0.35);
      for (let i = 0; i < MOTE_COUNT; i++) {
        motePos[i * 3 + 1] += Math.sin(time * 0.9 + i * 1.4) * 0.25 * dt;
      }
      moteGeo.attributes.position.needsUpdate = true;

      // Precipitation
      const activePrecip = weather === 'rain' || weather === 'storm' || season === 'winter';
      precipMat.opacity = activePrecip ? (weather === 'storm' ? 0.62 : 0.42) : 0;
      precipMat.size = season === 'winter' ? 0.32 : 0.19;
      precipMat.color.setHex(season === 'winter' ? 0xf2f7fa : 0xbcd8ee);
      if (activePrecip) {
        precipPoints.position.set(playerPos.x, 0, playerPos.z);
        const fallSpeed = season === 'winter' ? 2.4 : weather === 'storm' ? 19.5 : 13.5;
        for (let i = 0; i < PRECIP_COUNT; i++) {
          precipPos[i * 3 + 1] -= fallSpeed * dt;
          precipPos[i * 3] += (weather === 'storm' ? 3.5 : 0.6) * dt;
          if (precipPos[i * 3 + 1] < 0) {
            precipPos[i * 3 + 1] = 22;
            precipPos[i * 3] = rng.range(-24, 24);
            precipPos[i * 3 + 2] = rng.range(-24, 24);
          }
        }
        precipGeo.attributes.position.needsUpdate = true;
      }

      // Pooled burst particles
      for (let i = 0; i < BURST_MAX; i++) {
        if (bLife[i] <= 0) {
          bPos[i * 3 + 1] = -999;
          continue;
        }
        bLife[i] -= dt * 1.1;
        bVel[i * 3 + 1] -= 9.2 * dt;
        bPos[i * 3] += bVel[i * 3] * dt;
        bPos[i * 3 + 1] += bVel[i * 3 + 1] * dt;
        bPos[i * 3 + 2] += bVel[i * 3 + 2] * dt;
      }
      burstGeo.attributes.position.needsUpdate = true;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
