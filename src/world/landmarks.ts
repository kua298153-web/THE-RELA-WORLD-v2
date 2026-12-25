import * as THREE from 'three';
import type { WorldConfig } from '../types/world';
import { groundHeightAt, WORLD_LANDMARKS } from './biomes';
import type { ProceduralTextureBundle } from './proceduralAssets';
import type { ObstacleCollider } from './sdfLandforms';

export interface SunObelisk {
  id: string;
  name: string;
  position: THREE.Vector3;
  lit: boolean;
  beaconMesh: THREE.Mesh;
  light: THREE.PointLight;
}

export interface LandmarksSystem {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  campfirePos: THREE.Vector3;
  campfireLight: THREE.PointLight;
  campfireFlame: THREE.Mesh;
  obelisks: SunObelisk[];
  setCampfireLit: (lit: boolean) => void;
  setObeliskLit: (id: string, lit: boolean) => void;
  update: (time: number, dt: number) => void;
  dispose: () => void;
}

export function createLandmarksSystem(
  config: WorldConfig,
  textures: ProceduralTextureBundle,
  castShadows: boolean
): LandmarksSystem {
  const group = new THREE.Group();
  group.name = 'WorldLandmarks';
  const colliders: ObstacleCollider[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlankMap,
    normalMap: textures.woodNormalMap,
    color: 0xffffff,
    roughness: 0.85,
    envMapIntensity: 0.48,
  });
  const darkTimberMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    color: 0x5c422c,
    roughness: 0.9,
    envMapIntensity: 0.42,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneBlockMap,
    normalMap: textures.stoneBlockNormalMap,
    color: 0xc2bcb0,
    roughness: 0.86,
    envMapIntensity: 0.45,
  });
  const shingleMat = new THREE.MeshStandardMaterial({
    color: 0x3b4340,
    roughness: 0.72,
    metalness: 0.12,
    envMapIntensity: 0.55,
  });
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.35, 0.35), toneMapped: false });
  const beaconGlassMat = new THREE.MeshStandardMaterial({
    color: 0x5d6e78,
    emissive: 0xffaa38,
    emissiveIntensity: 0.12,
    roughness: 0.18,
    metalness: 0.35,
  });
  disposables.push(woodMat, darkTimberMat, stoneMat, shingleMat, emberMat, beaconGlassMat);

  // 1. Stepped-Shingle Ranger Lookout Tower (24.5, 8.5) — tall silhouette landmark visible from spawn!
  const tx = WORLD_LANDMARKS.rangerTower.x;
  const tz = WORLD_LANDMARKS.rangerTower.z;
  const ty = groundHeightAt(tx, tz, config);
  const tower = new THREE.Group();
  tower.position.set(tx, ty - 0.18, tz);

  // Stone foundation plinth
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.9, 5.6), stoneMat);
  plinth.position.y = 0.35;
  plinth.receiveShadow = true;
  plinth.castShadow = castShadows;
  disposables.push(plinth.geometry);
  tower.add(plinth);

  // 4 stout corner stilts + cross-bracing beams
  const stiltGeo = new THREE.CylinderGeometry(0.24, 0.3, 8.8, 8);
  const braceGeo = new THREE.BoxGeometry(5.2, 0.18, 0.18);
  disposables.push(stiltGeo, braceGeo);
  for (const sx of [-2.05, 2.05]) {
    for (const sz of [-2.05, 2.05]) {
      const stilt = new THREE.Mesh(stiltGeo, darkTimberMat);
      stilt.position.set(sx, 4.9, sz);
      stilt.castShadow = castShadows;
      stilt.receiveShadow = true;
      tower.add(stilt);
    }
  }
  for (const by of [2.6, 5.4, 7.6]) {
    const b1 = new THREE.Mesh(braceGeo, darkTimberMat);
    b1.position.set(0, by, 2.05);
    const b2 = new THREE.Mesh(braceGeo, darkTimberMat);
    b2.position.set(0, by, -2.05);
    const b3 = new THREE.Mesh(braceGeo, darkTimberMat);
    b3.position.set(2.05, by, 0);
    b3.rotation.y = Math.PI / 2;
    const b4 = new THREE.Mesh(braceGeo, darkTimberMat);
    b4.position.set(-2.05, by, 0);
    b4.rotation.y = Math.PI / 2;
    tower.add(b1, b2, b3, b4);
  }
  const diagGeo = new THREE.BoxGeometry(5.6, 0.16, 0.16);
  disposables.push(diagGeo);
  for (const zSide of [-2.05, 2.05]) {
    const d1 = new THREE.Mesh(diagGeo, darkTimberMat);
    d1.position.set(0, 4.0, zSide);
    d1.rotation.z = 0.62;
    const d2 = new THREE.Mesh(diagGeo, darkTimberMat);
    d2.position.set(0, 4.0, zSide);
    d2.rotation.z = -0.62;
    tower.add(d1, d2);
  }

  // Lookout deck, railing & cabin walls
  const deckGeo = new THREE.BoxGeometry(6.4, 0.38, 6.4);
  const cabinGeo = new THREE.BoxGeometry(3.8, 2.75, 3.8);
  const railGeo = new THREE.BoxGeometry(6.2, 0.14, 0.14);
  const windowGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.48, 0.65), toneMapped: false });
  const winGeo = new THREE.PlaneGeometry(1.15, 0.95);
  disposables.push(deckGeo, cabinGeo, railGeo, windowGlowMat, winGeo);

  const deck = new THREE.Mesh(deckGeo, woodMat);
  deck.position.y = 9.35;
  deck.castShadow = castShadows;
  deck.receiveShadow = true;
  const cabin = new THREE.Mesh(cabinGeo, woodMat);
  cabin.position.y = 10.9;
  cabin.castShadow = castShadows;
  cabin.receiveShadow = true;
  tower.add(deck, cabin);

  for (const side of [-1, 1]) {
    const winZ = new THREE.Mesh(winGeo, windowGlowMat);
    winZ.position.set(0, 11.15, side * 1.92);
    winZ.rotation.y = side > 0 ? 0 : Math.PI;
    const winX = new THREE.Mesh(winGeo, windowGlowMat);
    winX.position.set(side * 1.92, 11.15, 0);
    winX.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    tower.add(winZ, winX);
  }

  for (const offset of [-3.05, 3.05]) {
    const rx = new THREE.Mesh(railGeo, darkTimberMat);
    rx.position.set(0, 10.45, offset);
    const rz = new THREE.Mesh(railGeo, darkTimberMat);
    rz.position.set(offset, 10.45, 0);
    rz.rotation.y = Math.PI / 2;
    tower.add(rx, rz);
  }

  // 4 overlapping stepped slate-shingle roof tiers (rich craftsmanship, never a flat cone!)
  const roofTiers = [
    { r: 4.15, h: 0.95, y: 12.68 },
    { r: 3.15, h: 0.85, y: 13.38 },
    { r: 2.1, h: 0.78, y: 14.05 },
    { r: 1.05, h: 0.85, y: 14.72 },
  ];
  for (const rt of roofTiers) {
    const tierGeo = new THREE.ConeGeometry(rt.r, rt.h, 4);
    tierGeo.rotateY(Math.PI / 4);
    disposables.push(tierGeo);
    const tier = new THREE.Mesh(tierGeo, shingleMat);
    tier.position.y = rt.y;
    tier.castShadow = castShadows;
    tower.add(tier);
  }
  group.add(tower);
  colliders.push({ x: tx, z: tz, radius: 2.85, height: 14, baseY: ty });

  // 2. Campfire Hearth Clearing (0, 16.5)
  const fx = WORLD_LANDMARKS.campfire.x;
  const fz = WORLD_LANDMARKS.campfire.z;
  const fy = groundHeightAt(fx, fz, config);
  const campfirePos = new THREE.Vector3(fx, fy + 0.12, fz);
  const hearth = new THREE.Group();
  hearth.position.set(fx, fy, fz);

  const ringRockGeo = new THREE.DodecahedronGeometry(0.28, 0);
  const logGeo = new THREE.CylinderGeometry(0.08, 0.095, 1.35, 8);
  logGeo.rotateZ(Math.PI * 0.44);
  const flameGeo = new THREE.ConeGeometry(0.32, 0.92, 6);
  const innerFlameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.0, 0.85), transparent: true, opacity: 0.94, depthWrite: false, toneMapped: false });
  const outerFlameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.72, 0.16), transparent: true, opacity: 0.76, depthWrite: false, toneMapped: false });
  disposables.push(ringRockGeo, logGeo, flameGeo, innerFlameMat, outerFlameMat);

  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = new THREE.Mesh(ringRockGeo, stoneMat);
    r.position.set(Math.cos(a) * 0.92, 0.08, Math.sin(a) * 0.92);
    r.scale.set(1.15, 0.7, 0.95);
    r.rotation.y = a;
    r.receiveShadow = true;
    hearth.add(r);
  }
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(logGeo, darkTimberMat);
    l.position.y = 0.24;
    l.rotation.y = (i / 3) * Math.PI;
    l.castShadow = castShadows;
    hearth.add(l);
  }
  const campfireFlame = new THREE.Mesh(flameGeo, outerFlameMat);
  campfireFlame.position.y = 0.56;
  const innerFlame = new THREE.Mesh(flameGeo, innerFlameMat);
  innerFlame.position.set(0, -0.08, 0);
  innerFlame.scale.set(0.58, 0.72, 0.58);
  const sideFlame = new THREE.Mesh(flameGeo, emberMat);
  sideFlame.position.set(0.16, -0.1, -0.08);
  sideFlame.scale.set(0.45, 0.55, 0.45);
  sideFlame.rotation.z = -0.26;
  campfireFlame.add(innerFlame, sideFlame);
  const campfireLight = new THREE.PointLight(0xff9b3e, 5.2, 22, 1.5);
  campfireLight.position.y = 1.25;
  hearth.add(campfireFlame, campfireLight);

  // Split log benches around hearth
  const benchGeo = new THREE.CylinderGeometry(0.22, 0.24, 2.3, 8);
  benchGeo.rotateZ(Math.PI / 2);
  disposables.push(benchGeo);
  for (const ang of [Math.PI * 0.2, Math.PI * 1.15]) {
    const bench = new THREE.Mesh(benchGeo, darkTimberMat);
    bench.position.set(Math.cos(ang) * 2.8, 0.22, Math.sin(ang) * 2.8);
    bench.rotation.y = -ang + Math.PI / 2;
    bench.castShadow = castShadows;
    bench.receiveShadow = true;
    hearth.add(bench);
  }
  group.add(hearth);
  colliders.push({ x: fx, z: fz, radius: 1.0, height: 1.2, baseY: fy });

  // 3. Arched Timber Footbridge spanning eastern lake inlet
  const bs = WORLD_LANDMARKS.bridgeStart;
  const be = WORLD_LANDMARKS.bridgeEnd;
  const bLen = Math.hypot(be.x - bs.x, be.z - bs.z);
  const bYaw = Math.atan2(be.x - bs.x, be.z - bs.z);
  const bridge = new THREE.Group();
  bridge.position.set((bs.x + be.x) * 0.5, config.waterLevel + 0.55, (bs.z + be.z) * 0.5);
  bridge.rotation.y = bYaw;

  const plankGeo = new THREE.BoxGeometry(2.6, 0.14, 0.52);
  const bPostGeo = new THREE.CylinderGeometry(0.08, 0.09, 1.25, 6);
  disposables.push(plankGeo, bPostGeo);
  const steps = 18;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps - 0.5;
    const archY = Math.cos(t * Math.PI) * 1.15;
    const p = new THREE.Mesh(plankGeo, woodMat);
    p.position.set(0, archY, t * bLen);
    p.castShadow = castShadows;
    p.receiveShadow = true;
    bridge.add(p);
    if (i % 4 === 0) {
      for (const sx of [-1.18, 1.18]) {
        const post = new THREE.Mesh(bPostGeo, darkTimberMat);
        post.position.set(sx, archY + 0.55, t * bLen);
        bridge.add(post);
      }
    }
  }
  group.add(bridge);

  // 4. Three Ancient Sun-Dial Beacon Obelisks (Light with Torch [T] -> Aurora Borealis!)
  const obelisks: SunObelisk[] = [];
  const obBaseGeo = new THREE.CylinderGeometry(0.95, 1.2, 0.65, 6);
  const obShaftGeo = new THREE.CylinderGeometry(0.32, 0.55, 3.4, 6);
  const obCapGeo = new THREE.OctahedronGeometry(0.46, 0);
  disposables.push(obBaseGeo, obShaftGeo, obCapGeo);

  for (const s of WORLD_LANDMARKS.obelisks) {
    const oy = groundHeightAt(s.x, s.z, config);
    const holder = new THREE.Group();
    holder.position.set(s.x, oy - 0.08, s.z);

    const base = new THREE.Mesh(obBaseGeo, stoneMat);
    base.position.y = 0.25;
    base.castShadow = castShadows;
    base.receiveShadow = true;
    const shaft = new THREE.Mesh(obShaftGeo, stoneMat);
    shaft.position.y = 2.05;
    shaft.castShadow = castShadows;
    shaft.receiveShadow = true;

    const mat = beaconGlassMat.clone();
    disposables.push(mat);
    const beaconMesh = new THREE.Mesh(obCapGeo, mat);
    beaconMesh.position.y = 4.35;

    const light = new THREE.PointLight(0xffb44d, 0, 26, 1.4);
    light.position.y = 4.45;

    holder.add(base, shaft, beaconMesh, light);
    group.add(holder);
    colliders.push({ x: s.x, z: s.z, radius: 1.0, height: 4.5, baseY: oy });

    obelisks.push({
      id: s.id,
      name: s.name,
      position: new THREE.Vector3(s.x, oy + 1.5, s.z),
      lit: false,
      beaconMesh,
      light,
    });
  }

  let isCampfireLit = true;
  const setCampfireLit = (lit: boolean) => {
    isCampfireLit = lit;
    campfireFlame.visible = lit;
    campfireLight.intensity = lit ? 5.2 : 0;
  };

  const setObeliskLit = (id: string, lit: boolean) => {
    const ob = obelisks.find((o) => o.id === id);
    if (!ob) return;
    ob.lit = lit;
    const mat = ob.beaconMesh.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = lit ? 2.6 : 0.08;
    mat.color.setHex(lit ? 0xffe4aa : 0x5d6e78);
    ob.light.intensity = lit ? 6.5 : 0;
  };

  return {
    group,
    colliders,
    campfirePos,
    campfireLight,
    campfireFlame,
    obelisks,
    setCampfireLit,
    setObeliskLit,
    update: (time, dt) => {
      if (isCampfireLit) {
        const flick = 1 + Math.sin(time * 13.0) * 0.14 + Math.cos(time * 21.5) * 0.08;
        campfireFlame.scale.set(1, flick, 1);
        campfireFlame.rotation.y += dt * 1.4;
        campfireLight.intensity = 4.8 + Math.sin(time * 11.2) * 0.7;
      }
      for (const ob of obelisks) {
        ob.beaconMesh.rotation.y += dt * (ob.lit ? 1.8 : 0.35);
        ob.beaconMesh.position.y = 4.35 + Math.sin(time * 2.2 + ob.position.x) * (ob.lit ? 0.18 : 0.04);
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
