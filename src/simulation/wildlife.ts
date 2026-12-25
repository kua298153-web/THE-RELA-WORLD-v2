import * as THREE from 'three';
import type { WorldConfig } from '../types/world';
import { getLakeDistance, groundHeightAt } from '../world/biomes';
import type { ProceduralTextureBundle } from '../world/proceduralAssets';
import { SeededRNG } from './rng';
import { evaluateWildlifeState, type WildlifeBrain, type WildlifeSpecies } from './wildlifeAI';

export interface WildlifeAgent {
  id: string;
  name: string;
  species: WildlifeSpecies;
  mesh: THREE.Group;
  legs: THREE.Group[];
  headGroup: THREE.Group;
  brain: WildlifeBrain;
  position: THREE.Vector3;
  target: THREE.Vector3;
  heading: number;
  speed: number;
}

export interface WildlifeSystem {
  group: THREE.Group;
  agents: WildlifeAgent[];
  tryOfferFood: (playerPos: THREE.Vector3, isCrouching: boolean) => { target: WildlifeAgent | null; bondedNow: boolean };
  getBondedCompanion: () => WildlifeAgent | null;
  getTrustMap: () => Record<string, number>;
  applyBondState: (companionId: string | null, trustMap: Record<string, number>) => void;
  update: (
    dt: number,
    time: number,
    playerPos: THREE.Vector3,
    playerCrouching: boolean,
    playerSprinting: boolean,
    campfirePos: THREE.Vector3,
    campfireLit: boolean,
    noiseLevel: number
  ) => { bearStrikeDamage: number };
  dispose: () => void;
}

function buildOrganicTorsoGeometry(
  length: number,
  chestRadius: number,
  waistRadius: number,
  hipRadius: number,
  heightRatio = 1.08
): THREE.BufferGeometry {
  const half = length * 0.5;
  const pts = [
    new THREE.Vector2(0.0, -half),
    new THREE.Vector2(chestRadius * 0.58, -half * 0.82),
    new THREE.Vector2(chestRadius, -half * 0.38),
    new THREE.Vector2(waistRadius, 0),
    new THREE.Vector2(hipRadius, half * 0.48),
    new THREE.Vector2(hipRadius * 0.62, half * 0.86),
    new THREE.Vector2(0.0, half),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.rotateX(Math.PI / 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const z = p.getZ(i);
    p.setY(i, y * heightRatio + Math.cos((z / half) * Math.PI * 0.5) * chestRadius * 0.14);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedAntlerGeometry(side: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(side * 0.14, 0.2, 0.04),
    new THREE.Vector3(side * 0.26, 0.42, -0.04),
    new THREE.Vector3(side * 0.22, 0.62, -0.18),
  ]);
  return new THREE.TubeGeometry(curve, 12, 0.02, 6, false);
}

function buildAnimalMesh(
  species: WildlifeSpecies,
  textures: ProceduralTextureBundle,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): { root: THREE.Group; legs: THREE.Group[]; headGroup: THREE.Group } {
  const root = new THREE.Group();
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0x161412, roughness: 0.06, clearcoat: 1.0 });
  const antlerMat = new THREE.MeshStandardMaterial({ color: 0xdfd5c0, roughness: 0.68 });
  disposables.push(eyeMat, antlerMat);

  const spec =
    species === 'deer'
      ? { coat: 0x8f6642, len: 1.32, ch: 0.29, w: 0.25, hip: 0.28, legH: 0.72, bodyY: 0.96, neckH: 0.42, scale: 1.0 }
      : species === 'fox'
        ? { coat: 0xc85f2c, len: 0.88, ch: 0.18, w: 0.15, hip: 0.17, legH: 0.36, bodyY: 0.48, neckH: 0.18, scale: 1.0 }
        : species === 'wolf'
          ? { coat: 0x62676b, len: 1.22, ch: 0.26, w: 0.21, hip: 0.23, legH: 0.56, bodyY: 0.74, neckH: 0.26, scale: 1.0 }
          : { coat: 0x3b2c22, len: 1.62, ch: 0.52, w: 0.46, hip: 0.49, legH: 0.54, bodyY: 0.84, neckH: 0.22, scale: 1.0 };

  const coatMat = new THREE.MeshPhysicalMaterial({
    color: spec.coat,
    roughness: 0.92,
    sheen: 0.45,
    sheenColor: new THREE.Color(spec.coat).offsetHSL(0, -0.05, 0.2),
  });
  const torsoGeo = buildOrganicTorsoGeometry(spec.len, spec.ch, spec.w, spec.hip, 1.12);
  const legGeo = new THREE.CapsuleGeometry(spec.ch * 0.22, spec.legH * 0.7, 4, 8);
  const headGeo = new THREE.SphereGeometry(spec.ch * 0.62, 12, 10);
  headGeo.scale(0.88, 0.9, 1.25);
  const snoutGeo = new THREE.ConeGeometry(spec.ch * 0.28, spec.ch * 0.95, 7);
  snoutGeo.rotateX(-Math.PI / 2);
  const tailGeo = new THREE.CapsuleGeometry(spec.ch * 0.16, spec.len * 0.28, 4, 8);
  tailGeo.rotateX(Math.PI * 0.42);
  const earGeo = new THREE.ConeGeometry(spec.ch * 0.18, spec.ch * 0.45, 5);
  const eyeGeo = new THREE.SphereGeometry(spec.ch * 0.11, 6, 6);
  const shadowGeo = new THREE.CircleGeometry(spec.len * 0.6, 16);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  disposables.push(coatMat, torsoGeo, legGeo, headGeo, snoutGeo, tailGeo, earGeo, eyeGeo, shadowGeo, shadowMat);

  const torso = new THREE.Mesh(torsoGeo, coatMat);
  torso.position.y = spec.bodyY;
  torso.castShadow = castShadows;
  torso.receiveShadow = true;
  root.add(torso);

  const tail = new THREE.Mesh(tailGeo, species === 'fox' ? antlerMat : coatMat);
  tail.position.set(0, spec.bodyY + 0.04, spec.len * 0.56);
  root.add(tail);

  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.03;
  root.add(shadow);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, spec.bodyY + spec.neckH, -spec.len * 0.44);
  const head = new THREE.Mesh(headGeo, coatMat);
  head.castShadow = castShadows;
  const snout = new THREE.Mesh(snoutGeo, coatMat);
  snout.position.set(0, -spec.ch * 0.1, -spec.ch * 0.85);
  headGroup.add(head, snout);

  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, coatMat);
    ear.position.set(side * spec.ch * 0.36, spec.ch * 0.52, spec.ch * 0.05);
    ear.rotation.z = side * -0.22;
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(side * spec.ch * 0.34, spec.ch * 0.16, -spec.ch * 0.45);
    headGroup.add(ear, eye);
    if (species === 'deer') {
      const antGeo = buildCurvedAntlerGeometry(side);
      disposables.push(antGeo);
      const ant = new THREE.Mesh(antGeo, antlerMat);
      ant.position.set(side * 0.06, 0.16, 0.04);
      headGroup.add(ant);
    }
  }
  root.add(headGroup);

  const legs: THREE.Group[] = [];
  const hipX = spec.ch * 0.62;
  const frontZ = -spec.len * 0.28;
  const backZ = spec.len * 0.28;
  for (const [lx, lz] of [[-hipX, frontZ], [hipX, frontZ], [-hipX, backZ], [hipX, backZ]]) {
    const pivot = new THREE.Group();
    pivot.position.set(lx, spec.bodyY - spec.ch * 0.2, lz);
    const legMesh = new THREE.Mesh(legGeo, coatMat);
    legMesh.position.y = -spec.legH * 0.48;
    legMesh.castShadow = castShadows;
    pivot.add(legMesh);
    root.add(pivot);
    legs.push(pivot);
  }

  return { root, legs, headGroup };
}

export function createWildlifeSystem(
  config: WorldConfig,
  textures: ProceduralTextureBundle,
  castShadows: boolean
): WildlifeSystem {
  const group = new THREE.Group();
  group.name = 'WildlifeSystem';
  const aiRng = new SeededRNG(config.seed + 9103);
  const disposables: Array<{ dispose: () => void }> = [];

  const defs: Array<{ id: string; name: string; species: WildlifeSpecies; x: number; z: number }> = [
    { id: 'fox_ember', name: 'Ember', species: 'fox', x: -7.5, z: 12.0 },
    { id: 'fox_pip', name: 'Pip', species: 'fox', x: 11.2, z: 16.5 },
    { id: 'deer_hart', name: 'Stag', species: 'deer', x: -15.5, z: 2.5 },
    { id: 'deer_doe1', name: 'Doe', species: 'deer', x: -19.0, z: -2.0 },
    { id: 'deer_doe2', name: 'Fawn', species: 'deer', x: 16.5, z: 20.5 },
    { id: 'wolf_ash', name: 'Ashfang', species: 'wolf', x: 25.0, z: -12.0 },
    { id: 'bear_ridge', name: 'Timber Bear', species: 'bear', x: -24.0, z: -24.0 },
  ];

  const agents: WildlifeAgent[] = defs.map((d) => {
    const built = buildAnimalMesh(d.species, textures, castShadows, disposables);
    const y = groundHeightAt(d.x, d.z, config);
    built.root.position.set(d.x, y, d.z);
    group.add(built.root);
    return {
      id: d.id,
      name: d.name,
      species: d.species,
      mesh: built.root,
      legs: built.legs,
      headGroup: built.headGroup,
      brain: {
        species: d.species,
        state: 'explore',
        stateTimer: aiRng.range(2.0, 5.0),
        alertness: 0,
        trust: 0,
        bonded: false,
      },
      position: new THREE.Vector3(d.x, y, d.z),
      target: new THREE.Vector3(d.x + aiRng.range(-8, 8), y, d.z + aiRng.range(-8, 8)),
      heading: aiRng.range(0, Math.PI * 2),
      speed: 0,
    };
  });

  let strikeCooldown = 0;

  return {
    group,
    agents,
    tryOfferFood: (playerPos, isCrouching) => {
      let best: WildlifeAgent | null = null;
      let bestDist = 4.6;
      for (const a of agents) {
        if (a.species !== 'fox' && a.species !== 'wolf') continue;
        const d = a.position.distanceTo(playerPos);
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      }
      if (!best) return { target: null, bondedNow: false };
      const gain = isCrouching ? 0.55 : 0.34;
      best.brain.trust = Math.min(1, best.brain.trust + gain);
      let bondedNow = false;
      if (best.brain.trust >= 1 && !best.brain.bonded) {
        for (const o of agents) o.brain.bonded = false;
        best.brain.bonded = true;
        bondedNow = true;
      }
      return { target: best, bondedNow };
    },
    getBondedCompanion: () => agents.find((a) => a.brain.bonded) ?? null,
    getTrustMap: () => Object.fromEntries(agents.map((a) => [a.id, a.brain.trust])),
    applyBondState: (companionId, trustMap) => {
      for (const a of agents) {
        a.brain.trust = trustMap[a.id] ?? 0;
        a.brain.bonded = a.id === companionId;
      }
    },
    update: (dt, time, playerPos, playerCrouching, playerSprinting, campfirePos, campfireLit, noiseLevel) => {
      strikeCooldown = Math.max(0, strikeCooldown - dt);
      let bearStrikeDamage = 0;

      for (const a of agents) {
        const distToPlayer = Math.hypot(a.position.x - playerPos.x, a.position.z - playerPos.z);
        const nearCampfire = campfireLit && Math.hypot(a.position.x - campfirePos.x, a.position.z - campfirePos.z) < 9.5;
        const state = evaluateWildlifeState(
          a.brain,
          { distToPlayer, playerCrouching, playerSprinting, nearCampfire, noiseLevel },
          dt,
          () => aiRng.next()
        );

        let moveSpeed = 0;
        if (state === 'follow') {
          if (distToPlayer > 3.2) {
            a.target.set(playerPos.x - 1.6, playerPos.y, playerPos.z - 1.2);
            moveSpeed = distToPlayer > 9 ? 6.2 : 3.4;
          }
        } else if (state === 'flee') {
          const dx = a.position.x - playerPos.x;
          const dz = a.position.z - playerPos.z;
          const d = Math.hypot(dx, dz) || 1;
          a.target.set(a.position.x + (dx / d) * 14, 0, a.position.z + (dz / d) * 14);
          moveSpeed = 5.4;
        } else if (state === 'stalk') {
          a.target.set(playerPos.x, 0, playerPos.z);
          moveSpeed = 3.6;
          if (distToPlayer < 2.2 && strikeCooldown <= 0) {
            bearStrikeDamage = 18;
            strikeCooldown = 1.6;
          }
        } else if (state === 'explore') {
          const dtg = Math.hypot(a.target.x - a.position.x, a.target.z - a.position.z);
          if (dtg < 1.8 || getLakeDistance(a.target.x, a.target.z) < 1.05) {
            const ang = aiRng.range(0, Math.PI * 2);
            const rad = aiRng.range(12, 48);
            a.target.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
          }
          moveSpeed = a.species === 'deer' ? 1.8 : 1.45;
        }

        if (moveSpeed > 0.1) {
          const dx = a.target.x - a.position.x;
          const dz = a.target.z - a.position.z;
          const dist = Math.hypot(dx, dz) || 1;
          const nx = a.position.x + (dx / dist) * moveSpeed * dt;
          const nz = a.position.z + (dz / dist) * moveSpeed * dt;
          if (getLakeDistance(nx, nz) > 1.02 && Math.hypot(nx, nz) < 88) {
            a.position.x = nx;
            a.position.z = nz;
          }
          const targetYaw = Math.atan2(-dx, -dz);
          let diff = targetYaw - a.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          a.heading += diff * Math.min(1, dt * 6);
        }

        a.speed = moveSpeed;
        a.position.y = groundHeightAt(a.position.x, a.position.z, config);
        a.mesh.position.copy(a.position);
        a.mesh.rotation.y = a.heading;

        // Articulated trot animation + grazing head nod
        const phase = time * (2.5 + moveSpeed * 2.2) + a.id.charCodeAt(0);
        const swing = Math.min(0.65, moveSpeed * 0.16);
        a.legs[0].rotation.x = Math.sin(phase) * swing;
        a.legs[3].rotation.x = Math.sin(phase) * swing;
        a.legs[1].rotation.x = -Math.sin(phase) * swing;
        a.legs[2].rotation.x = -Math.sin(phase) * swing;
        a.headGroup.rotation.x = state === 'graze' ? 0.55 + Math.sin(time * 3) * 0.08 : Math.sin(phase * 0.5) * 0.06;
      }

      return { bearStrikeDamage };
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
