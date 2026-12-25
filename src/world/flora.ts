import * as THREE from 'three';
import type { SeasonType, WorldConfig } from '../types/world';
import { SeededRNG } from '../simulation/rng';
import { getLakeDistance, getTrailFactor, groundHeightAt, sampleTerrain, WORLD_LANDMARKS } from './biomes';
import { createHeightFogUniforms, injectHeightFogIntoShader, type HeightFogUniforms } from './heightFog';
import type { ProceduralTextureBundle } from './proceduralAssets';
import type { ObstacleCollider } from './sdfLandforms';

export interface CollectibleNode {
  id: string;
  kind: 'berries' | 'mushrooms' | 'herbs' | 'stone';
  label: string;
  position: THREE.Vector3;
  collected: boolean;
  mesh: THREE.Group;
}

export interface FloraSystem {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  collectibles: CollectibleNode[];
  setDensityScale: (scale: number) => void;
  setCollectedIds: (ids: string[]) => void;
  update: (time: number, sunDir: THREE.Vector3, windStrength: number) => void;
  dispose: () => void;
}

function attachFoliageWindAndSSS(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number },
  windUniform: { value: number },
  sunDirUniform: { value: THREE.Vector3 },
  swayAmp: number,
  key: string,
  heightFog?: HeightFogUniforms
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uWindAmp = windUniform;
    shader.uniforms.uSunDirF = sunDirUniform;

    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uWindAmp;\nvarying vec3 vFolPosW;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vec4 instWp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        instWp = instanceMatrix * instWp;
      #endif
      float swayMask = clamp(uv.y, 0.0, 1.0);
      float gust = sin(uWindTime * 1.45 + instWp.x * 0.23 + instWp.z * 0.19) * 0.65
                 + sin(uWindTime * 2.9 + instWp.x * 0.6 - instWp.z * 0.45) * 0.35;
      transformed.x += gust * swayMask * ${swayAmp.toFixed(3)} * uWindAmp;
      transformed.z += gust * swayMask * ${(swayAmp * 0.45).toFixed(3)} * uWindAmp;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vFolPosW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #ifdef USE_INSTANCING
        vFolPosW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #endif
      `
    );

    shader.fragmentShader =
      `uniform vec3 uSunDirF;\nvarying vec3 vFolPosW;\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      vec3 fView = normalize(cameraPosition - vFolPosW);
      float sss = pow(clamp(dot(-fView, normalize(uSunDirF)), 0.0, 1.0), 3.0);
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1.15, 1.28, 0.55) * sss * 0.42;
      `
    );
    if (heightFog) {
      injectHeightFogIntoShader(shader, heightFog, 'vFolPosW', false);
    }
  };
  mat.customProgramCacheKey = () => key;
}

export function createFloraSystem(
  config: WorldConfig,
  season: SeasonType,
  textures: ProceduralTextureBundle,
  castShadows: boolean,
  heightFog: HeightFogUniforms = createHeightFogUniforms()
): FloraSystem {
  const group = new THREE.Group();
  group.name = 'InstancedFloraSystem';
  const colliders: ObstacleCollider[] = [];
  const collectibles: CollectibleNode[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const timeUniform = { value: 0 };
  const windUniform = { value: 0.6 };
  const sunDirUniform = { value: new THREE.Vector3(0.4, 0.7, -0.45).normalize() };
  const rng = new SeededRNG(config.seed + 7711);

  const barkMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    color: 0xffffff,
    roughness: 0.93,
    envMapIntensity: 0.42,
  });
  barkMat.onBeforeCompile = (shader) => {
    injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
  };
  barkMat.customProgramCacheKey = () => 'bark_hf_v1';

  const pineMat = new THREE.MeshStandardMaterial({
    map: textures.pineNeedlesMap,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    color: season === 'winter' ? 0xc2d1d6 : 0xffffff,
    roughness: 0.86,
    envMapIntensity: 0.5,
  });
  attachFoliageWindAndSSS(pineMat, timeUniform, windUniform, sunDirUniform, 0.22, 'pine_wind_sss_hf_v2', heightFog);

  const broadMat = new THREE.MeshStandardMaterial({
    map: textures.broadLeafMap,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    color: season === 'autumn' ? 0xe08d3c : season === 'spring' ? 0xc8eb8c : season === 'winter' ? 0xaab4b8 : 0xffffff,
    roughness: 0.84,
    envMapIntensity: 0.5,
  });
  attachFoliageWindAndSSS(broadMat, timeUniform, windUniform, sunDirUniform, 0.26, 'broad_wind_sss_hf_v2', heightFog);

  const grassMat = new THREE.MeshStandardMaterial({
    color: season === 'autumn' ? 0x9b7e34 : season === 'winter' ? 0xaab4b8 : 0x4f7d2e,
    roughness: 0.86,
    envMapIntensity: 0.44,
    side: THREE.DoubleSide,
  });
  attachFoliageWindAndSSS(grassMat, timeUniform, windUniform, sunDirUniform, 0.16, 'grass_wind_sss_hf_v3', heightFog);

  const ivyMat = new THREE.MeshStandardMaterial({
    map: textures.vineLeafMap,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    color: season === 'autumn' ? 0xc47e38 : season === 'winter' ? 0x8ca098 : 0xffffff,
    roughness: 0.84,
    envMapIntensity: 0.44,
  });
  attachFoliageWindAndSSS(ivyMat, timeUniform, windUniform, sunDirUniform, 0.24, 'oak_ivy_wind_hf_v1', heightFog);

  const flowerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.65,
    envMapIntensity: 0.45,
  });
  const logMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    color: 0x5c4a38,
    roughness: 0.94,
    envMapIntensity: 0.4,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.strataRockMap,
    normalMap: textures.rockNormalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    displacementMap: textures.rockDisplacementMap,
    displacementScale: 0.22,
    displacementBias: -0.11,
    color: 0xd8d2c8,
    roughness: 0.9,
    envMapIntensity: 0.42,
  });
  rockMat.onBeforeCompile = (shader) => {
    injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
  };
  rockMat.customProgramCacheKey = () => 'boulder_disp_hf_v1';
  disposables.push(barkMat, pineMat, broadMat, grassMat, ivyMat, flowerMat, logMat, rockMat);

  // Geometries for multi-tier tree silhouettes (trunks + layered cupped canopy cards!)
  const pineTrunkGeo = new THREE.CylinderGeometry(0.11, 0.34, 8.2, 7);
  pineTrunkGeo.translate(0, 4.1, 0);
  const pineCardGeo = new THREE.ConeGeometry(2.6, 3.2, 7, 1, true);
  pineCardGeo.translate(0, 0, 0);
  const oakTrunkGeo = new THREE.CylinderGeometry(0.18, 0.42, 5.2, 7);
  oakTrunkGeo.translate(0, 2.6, 0);
  const oakCrownGeo = new THREE.IcosahedronGeometry(1.72, 1);
  oakCrownGeo.scale(1.12, 0.92, 1.05);
  // Crossed 3-blade clustered tuft (1 draw call for all 2400 meadow tufts)
  const grassPositions: number[] = [];
  const grassUvs: number[] = [];
  const grassIndices: number[] = [];
  const bladeAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
  bladeAngles.forEach((ang, bIdx) => {
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    const w = 0.08;
    const h = 0.42 + (bIdx % 2) * 0.1;
    const lean = 0.08 + bIdx * 0.015;
    const ox = Math.cos(ang + 1.57) * 0.05;
    const oz = Math.sin(ang + 1.57) * 0.05;
    const base = bIdx * 3;
    // Left base, right base, curved tip
    grassPositions.push(
      ox - cosA * w, 0, oz - sinA * w,
      ox + cosA * w, 0, oz + sinA * w,
      ox + sinA * lean, h, oz - cosA * lean
    );
    grassUvs.push(0, 0, 1, 0, 0.5, 1);
    grassIndices.push(base, base + 1, base + 2);
  });
  const grassGeo = new THREE.BufferGeometry();
  grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(grassPositions, 3));
  grassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(grassUvs, 2));
  grassGeo.setIndex(grassIndices);
  grassGeo.computeVertexNormals();
  const flowerGeo = new THREE.DodecahedronGeometry(0.08, 0);
  const oakIvyGeo = new THREE.PlaneGeometry(0.75, 2.35);
  oakIvyGeo.translate(0, -1.17, 0);
  const boulderGeo = new THREE.DodecahedronGeometry(1.15, 2);
  const logGeo = new THREE.CylinderGeometry(0.28, 0.34, 3.8, 8);
  logGeo.rotateZ(Math.PI / 2);
  disposables.push(pineTrunkGeo, pineCardGeo, oakTrunkGeo, oakCrownGeo, grassGeo, oakIvyGeo, flowerGeo, boulderGeo, logGeo);

  const isClearOfLandmarks = (x: number, z: number, minPad = 4.5) => {
    if (getLakeDistance(x, z) < 1.07) return false;
    if (getTrailFactor(x, z) > 0.25) return false;
    const spots = [
      { ...WORLD_LANDMARKS.spawn, r: 7.5 },
      { ...WORLD_LANDMARKS.campfire, r: 6.5 },
      { ...WORLD_LANDMARKS.supplyStall, r: 5.5 },
      { ...WORLD_LANDMARKS.rangerTower, r: 8.5 },
      { ...WORLD_LANDMARKS.sanctuary, r: 10.5 },
      { ...WORLD_LANDMARKS.caveCenter, r: 9.0 },
      { ...WORLD_LANDMARKS.waterfallPool, r: 10.0 },
      ...WORLD_LANDMARKS.obelisks.map((o) => ({ x: o.x, z: o.z, r: 4.5 })),
    ];
    for (const sp of spots) {
      if (Math.hypot(x - sp.x, z - sp.z) < sp.r + minPad * 0.2) return false;
    }
    return true;
  };

  // Place 110 Pine Trees (each with trunk + 3 stacked organic bough cones) & 40 Broadleaf Oaks
  const pinePositions: Array<{ x: number; y: number; z: number; s: number; ry: number; leanX: number; leanZ: number }> = [];
  const oakPositions: typeof pinePositions = [];
  const boulderPositions: typeof pinePositions = [];
  const logPositions: typeof pinePositions = [];

  for (let i = 0; i < 650 && pinePositions.length < 105; i++) {
    const r = rng.range(16, 118);
    const a = rng.range(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r - 6;
    if (!isClearOfLandmarks(x, z, 3.0)) continue;
    const t = sampleTerrain(x, z, config, season);
    if (t.height < config.waterLevel + 0.8 || t.slope > 0.45) continue;
    pinePositions.push({
      x,
      y: t.height - 0.15,
      z,
      s: rng.range(0.82, 1.38),
      ry: rng.range(0, Math.PI * 2),
      leanX: rng.range(-0.04, 0.04),
      leanZ: rng.range(-0.04, 0.04),
    });
  }

  for (let i = 0; i < 400 && oakPositions.length < 36; i++) {
    const r = rng.range(14, 78);
    const a = rng.range(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r + 4;
    if (!isClearOfLandmarks(x, z, 4.0)) continue;
    const t = sampleTerrain(x, z, config, season);
    if (t.height < config.waterLevel + 0.9 || t.height > 10.5 || t.slope > 0.34) continue;
    oakPositions.push({
      x,
      y: t.height - 0.18,
      z,
      s: rng.range(0.85, 1.28),
      ry: rng.range(0, Math.PI * 2),
      leanX: rng.range(-0.05, 0.05),
      leanZ: rng.range(-0.05, 0.05),
    });
  }

  for (let i = 0; i < 240 && boulderPositions.length < 48; i++) {
    const r = rng.range(12, 108);
    const a = rng.range(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r - 4;
    if (!isClearOfLandmarks(x, z, 2.0)) continue;
    const t = sampleTerrain(x, z, config, season);
    if (t.height < config.waterLevel - 0.25) continue;
    boulderPositions.push({
      x,
      y: t.height - 0.22,
      z,
      s: rng.range(0.65, 1.65),
      ry: rng.range(0, Math.PI * 2),
      leanX: rng.range(-0.3, 0.3),
      leanZ: rng.range(-0.3, 0.3),
    });
  }

  for (let i = 0; i < 80 && logPositions.length < 14; i++) {
    const r = rng.range(18, 72);
    const a = rng.range(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!isClearOfLandmarks(x, z, 3.0)) continue;
    const t = sampleTerrain(x, z, config, season);
    if (t.height < config.waterLevel + 0.8 || t.slope > 0.2) continue;
    logPositions.push({ x, y: t.height + 0.14, z, s: rng.range(0.85, 1.25), ry: rng.range(0, Math.PI), leanX: 0, leanZ: 0 });
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Instanced Pines (4 layered bough cones per pine for fuller alpine silhouettes)
  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, barkMat, pinePositions.length);
  const pineLayers = new THREE.InstancedMesh(pineCardGeo, pineMat, pinePositions.length * 4);
  pineTrunks.castShadow = castShadows;
  pineTrunks.receiveShadow = true;
  pineLayers.castShadow = castShadows;
  pineLayers.receiveShadow = true;

  pinePositions.forEach((p, idx) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.leanX, p.ry, p.leanZ);
    dummy.scale.set(p.s, p.s, p.s);
    dummy.updateMatrix();
    pineTrunks.setMatrixAt(idx, dummy.matrix);

    if (idx < 70) {
      colliders.push({ x: p.x, z: p.z, radius: 0.42 * p.s, height: 6 * p.s, baseY: p.y });
    }

    const tint = rng.range(0.82, 1.16);
    color.setRGB(tint * 0.82, tint * 0.96, tint * 0.8);
    for (let tier = 0; tier < 4; tier++) {
      dummy.position.set(p.x, p.y + (2.7 + tier * 1.65) * p.s, p.z);
      dummy.scale.set(p.s * (1.2 - tier * 0.22), p.s * (1.02 - tier * 0.08), p.s * (1.2 - tier * 0.22));
      dummy.rotation.set(p.leanX, p.ry + tier * 0.85, p.leanZ);
      dummy.updateMatrix();
      pineLayers.setMatrixAt(idx * 4 + tier, dummy.matrix);
      pineLayers.setColorAt(idx * 4 + tier, color);
    }
  });
  pineTrunks.instanceMatrix.needsUpdate = true;
  pineLayers.instanceMatrix.needsUpdate = true;
  if (pineLayers.instanceColor) pineLayers.instanceColor.needsUpdate = true;
  pineTrunks.computeBoundingSphere();
  pineLayers.computeBoundingSphere();
  group.add(pineTrunks, pineLayers);

  // Instanced Broadleaf Oaks (3 offset clusters per tree for natural irregular silhouettes)
  const oakTrunks = new THREE.InstancedMesh(oakTrunkGeo, barkMat, oakPositions.length);
  const oakCrowns = new THREE.InstancedMesh(oakCrownGeo, broadMat, oakPositions.length * 3);
  oakTrunks.castShadow = castShadows;
  oakCrowns.castShadow = castShadows;
  oakCrowns.receiveShadow = true;

  const crownOffsets = [
    [0, 5.2, 0, 1.05],
    [1.15, 4.4, 0.65, 0.82],
    [-1.05, 4.55, -0.58, 0.78],
  ];
  oakPositions.forEach((p, idx) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.leanX, p.ry, p.leanZ);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    oakTrunks.setMatrixAt(idx, dummy.matrix);

    for (let c = 0; c < 3; c++) {
      const [ox, oy, oz, cs] = crownOffsets[c];
      const cosR = Math.cos(p.ry);
      const sinR = Math.sin(p.ry);
      dummy.position.set(p.x + (ox * cosR - oz * sinR) * p.s, p.y + oy * p.s, p.z + (ox * sinR + oz * cosR) * p.s);
      dummy.rotation.set(c * 0.25, p.ry + c * 1.1, 0);
      dummy.scale.setScalar(p.s * cs);
      dummy.updateMatrix();
      oakCrowns.setMatrixAt(idx * 3 + c, dummy.matrix);
      const t = rng.range(0.78, 1.12);
      color.setRGB(t * 0.92, t * 1.02, t * 0.84);
      oakCrowns.setColorAt(idx * 3 + c, color);
    }
    colliders.push({ x: p.x, z: p.z, radius: 0.45 * p.s, height: 5.5, baseY: p.y });
  });
  oakTrunks.instanceMatrix.needsUpdate = true;
  oakCrowns.instanceMatrix.needsUpdate = true;
  if (oakCrowns.instanceColor) oakCrowns.instanceColor.needsUpdate = true;
  oakTrunks.computeBoundingSphere();
  oakCrowns.computeBoundingSphere();
  group.add(oakTrunks, oakCrowns);

  // Instanced Hanging Ivy drifting from mature broadleaf oak canopies (1 draw call!)
  const oakIvy = new THREE.InstancedMesh(oakIvyGeo, ivyMat, oakPositions.length * 2);
  let ivyCursor = 0;
  oakPositions.forEach((p) => {
    for (let k = 0; k < 2; k++) {
      const ang = p.ry + k * 2.6 + rng.range(-0.4, 0.4);
      const rad = 1.45 * p.s;
      dummy.position.set(p.x + Math.cos(ang) * rad, p.y + 4.35 * p.s, p.z + Math.sin(ang) * rad);
      dummy.rotation.set(0, ang + Math.PI * 0.5, 0);
      dummy.scale.set(p.s * rng.range(0.85, 1.15), p.s * rng.range(0.75, 1.25), p.s);
      dummy.updateMatrix();
      oakIvy.setMatrixAt(ivyCursor++, dummy.matrix);
    }
  });
  oakIvy.count = ivyCursor;
  oakIvy.instanceMatrix.needsUpdate = true;
  oakIvy.computeBoundingSphere();
  group.add(oakIvy);

  // Instanced Boulders & Fallen Logs
  const boulders = new THREE.InstancedMesh(boulderGeo, rockMat, boulderPositions.length);
  boulders.castShadow = castShadows;
  boulders.receiveShadow = true;
  boulderPositions.forEach((p, idx) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.leanX, p.ry, p.leanZ);
    dummy.scale.set(p.s * rng.range(0.85, 1.3), p.s * rng.range(0.55, 0.9), p.s * rng.range(0.85, 1.25));
    dummy.updateMatrix();
    boulders.setMatrixAt(idx, dummy.matrix);
  });
  boulders.instanceMatrix.needsUpdate = true;
  boulders.computeBoundingSphere();
  group.add(boulders);

  const logs = new THREE.InstancedMesh(logGeo, logMat, logPositions.length);
  logs.castShadow = castShadows;
  logs.receiveShadow = true;
  logPositions.forEach((p, idx) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.ry, 0.04);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    logs.setMatrixAt(idx, dummy.matrix);
  });
  logs.instanceMatrix.needsUpdate = true;
  logs.computeBoundingSphere();
  group.add(logs);

  // Soft contact AO discs beneath pine trunks, oak trunks, and boulders (1 draw call)
  const aoGeo = new THREE.CircleGeometry(1.0, 14);
  aoGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposables.push(aoGeo, aoMat);
  const aoTotal = pinePositions.length + oakPositions.length + boulderPositions.length;
  const aoMesh = new THREE.InstancedMesh(aoGeo, aoMat, aoTotal);
  const aoEps = 0.7;
  const upVec = new THREE.Vector3(0, 1, 0);
  const nVec = new THREE.Vector3();
  const qSlope = new THREE.Quaternion();
  let aoIdx = 0;
  const placeAo = (x: number, z: number, radius: number) => {
    const gy = groundHeightAt(x, z, config);
    const hx = groundHeightAt(x + aoEps, z, config) - groundHeightAt(x - aoEps, z, config);
    const hz = groundHeightAt(x, z + aoEps, config) - groundHeightAt(x, z - aoEps, config);
    nVec.set(-hx, aoEps * 2, -hz).normalize();
    qSlope.setFromUnitVectors(upVec, nVec);
    dummy.position.set(x, gy + 0.05, z);
    dummy.quaternion.copy(qSlope);
    dummy.scale.setScalar(radius);
    dummy.updateMatrix();
    aoMesh.setMatrixAt(aoIdx++, dummy.matrix);
  };
  for (const p of pinePositions) placeAo(p.x, p.z, 2.35 * p.s);
  for (const o of oakPositions) placeAo(o.x, o.z, 2.85 * o.s);
  for (const b of boulderPositions) placeAo(b.x, b.z, 1.55 * b.s);
  aoMesh.count = aoIdx;
  aoMesh.instanceMatrix.needsUpdate = true;
  aoMesh.computeBoundingSphere();
  group.add(aoMesh);
  dummy.quaternion.identity();

  // Instanced Grass Tufts & Wildflowers (rich 2400-tuft meadow density in 1 draw call!)
  const MAX_GRASS = 2400;
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, MAX_GRASS);
  grassMesh.receiveShadow = true;
  let grassCount = 0;
  for (let i = 0; i < MAX_GRASS * 2 && grassCount < MAX_GRASS; i++) {
    const r = rng.range(4, 72);
    const a = rng.range(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r + 4;
    if (getLakeDistance(x, z) < 1.04 || getTrailFactor(x, z) > 0.35) continue;
    const t = sampleTerrain(x, z, config, season);
    if (t.height < config.waterLevel + 0.3 || t.slope > 0.42) continue;
    dummy.position.set(x, t.height - 0.05, z);
    dummy.rotation.set(rng.range(-0.18, 0.18), rng.range(0, Math.PI * 2), rng.range(-0.18, 0.18));
    dummy.scale.set(rng.range(0.75, 1.35), rng.range(0.7, 1.45), rng.range(0.75, 1.35));
    dummy.updateMatrix();
    grassMesh.setMatrixAt(grassCount, dummy.matrix);
    const tint = rng.range(0.8, 1.2);
    color.setRGB(tint * 0.9, tint * 1.04, tint * 0.85);
    grassMesh.setColorAt(grassCount, color);
    grassCount++;
  }
  grassMesh.count = grassCount;
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  grassMesh.computeBoundingSphere();
  group.add(grassMesh);

  const flowerCountMax = 180;
  const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCountMax);
  let flowerCount = 0;
  const flowerPalette = [0xf2c94c, 0xede6d6, 0xe07a5f, 0x9b89c9];
  for (let i = 0; i < 400 && flowerCount < flowerCountMax; i++) {
    const r = rng.range(6, 52);
    const a = rng.range(0, Math.PI * 2);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r + 8;
    if (getLakeDistance(x, z) < 1.08 || getTrailFactor(x, z) > 0.3) continue;
    const t = sampleTerrain(x, z, config, season);
    if (t.height < config.waterLevel + 0.5 || t.slope > 0.32) continue;
    dummy.position.set(x, t.height + 0.25, z);
    dummy.scale.setScalar(rng.range(0.7, 1.3));
    dummy.updateMatrix();
    flowerMesh.setMatrixAt(flowerCount, dummy.matrix);
    color.setHex(rng.pick(flowerPalette));
    flowerMesh.setColorAt(flowerCount, color);
    flowerCount++;
  }
  flowerMesh.count = flowerCount;
  flowerMesh.instanceMatrix.needsUpdate = true;
  if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
  flowerMesh.computeBoundingSphere();
  group.add(flowerMesh);

  // Interactive Collectibles: Berries, Glowing Mushrooms, Alpine Yarrow Herbs, River Stones
  const berryMat = new THREE.MeshStandardMaterial({ color: 0xc93838, roughness: 0.42 });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x35572c, roughness: 0.85 });
  const mushMat = new THREE.MeshStandardMaterial({ color: 0x62e6d5, emissive: 0x26bfa8, emissiveIntensity: 0.9, roughness: 0.45 });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xded8c8, roughness: 0.85 });
  const herbMat = new THREE.MeshStandardMaterial({ color: 0xf4dc7d, roughness: 0.65 });
  const stonePickMat = new THREE.MeshStandardMaterial({ map: textures.strataRockMap, roughness: 0.85 });
  disposables.push(berryMat, bushMat, mushMat, stemMat, herbMat, stonePickMat);

  const collectibleDefs: Array<{ id: string; kind: CollectibleNode['kind']; label: string; x: number; z: number }> = [
    { id: 'berry_1', kind: 'berries', label: 'Wild Berries', x: -3.8, z: 14.2 },
    { id: 'berry_2', kind: 'berries', label: 'Wild Berries', x: 8.6, z: 11.4 },
    { id: 'berry_3', kind: 'berries', label: 'Wild Berries', x: -16.0, z: 12.6 },
    { id: 'mush_1', kind: 'mushrooms', label: 'Mooncap Mushroom', x: -11.8, z: -38.8 },
    { id: 'mush_2', kind: 'mushrooms', label: 'Mooncap Mushroom', x: -14.8, z: -36.5 },
    { id: 'mush_3', kind: 'mushrooms', label: 'Mooncap Mushroom', x: 18.0, z: -4.2 },
    { id: 'herb_1', kind: 'herbs', label: 'Alpine Yarrow', x: 20.5, z: 14.5 },
    { id: 'herb_2', kind: 'herbs', label: 'Alpine Yarrow', x: -20.5, z: 7.2 },
    { id: 'stone_1', kind: 'stone', label: 'Skipping Stones', x: 2.2, z: 3.0 },
    { id: 'stone_2', kind: 'stone', label: 'Skipping Stones', x: -4.5, z: 2.8 },
  ];

  const bushGeo = new THREE.IcosahedronGeometry(0.45, 0);
  const berryGeo = new THREE.SphereGeometry(0.08, 6, 6);
  const mushCapGeo = new THREE.ConeGeometry(0.24, 0.2, 8);
  const mushStemGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.25, 6);
  const pickStoneGeo = new THREE.DodecahedronGeometry(0.18, 0);
  disposables.push(bushGeo, berryGeo, mushCapGeo, mushStemGeo, pickStoneGeo);

  for (const def of collectibleDefs) {
    const g = new THREE.Group();
    const y = groundHeightAt(def.x, def.z, config);
    g.position.set(def.x, y, def.z);
    if (def.kind === 'berries') {
      const bush = new THREE.Mesh(bushGeo, bushMat);
      bush.position.y = 0.28;
      g.add(bush);
      for (const [bx, by, bz] of [[0.2, 0.48, 0.25], [-0.22, 0.42, 0.22], [0.05, 0.56, -0.2]]) {
        const b = new THREE.Mesh(berryGeo, berryMat);
        b.position.set(bx, by, bz);
        g.add(b);
      }
    } else if (def.kind === 'mushrooms') {
      for (const [mx, mz, sc] of [[0, 0, 1.0], [0.28, 0.14, 0.72], [-0.2, 0.22, 0.65]]) {
        const stem = new THREE.Mesh(mushStemGeo, stemMat);
        stem.position.set(mx, 0.12 * sc, mz);
        stem.scale.setScalar(sc);
        const cap = new THREE.Mesh(mushCapGeo, mushMat);
        cap.position.set(mx, 0.28 * sc, mz);
        cap.scale.setScalar(sc);
        g.add(stem, cap);
      }
    } else if (def.kind === 'herbs') {
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2;
        const blossom = new THREE.Mesh(flowerGeo, herbMat);
        blossom.position.set(Math.cos(ang) * 0.2, 0.35 + (k % 2) * 0.08, Math.sin(ang) * 0.2);
        g.add(blossom);
      }
    } else {
      for (let k = 0; k < 3; k++) {
        const st = new THREE.Mesh(pickStoneGeo, stonePickMat);
        st.position.set((k - 1) * 0.22, 0.08, k === 1 ? 0.18 : -0.05);
        st.scale.set(1.3, 0.45, 1.1);
        g.add(st);
      }
    }
    group.add(g);
    collectibles.push({
      id: def.id,
      kind: def.kind,
      label: def.label,
      position: new THREE.Vector3(def.x, y + 0.3, def.z),
      collected: false,
      mesh: g,
    });
  }

  return {
    group,
    colliders,
    collectibles,
    setDensityScale: (scale) => {
      grassMesh.count = Math.max(80, Math.min(grassCount, Math.floor(grassCount * Math.min(1, scale))));
      flowerMesh.count = Math.max(24, Math.min(flowerCount, Math.floor(flowerCount * Math.min(1, scale))));
    },
    setCollectedIds: (ids) => {
      const set = new Set(ids);
      for (const c of collectibles) {
        c.collected = set.has(c.id);
        c.mesh.visible = !c.collected;
      }
    },
    update: (time, sunDir, windStrength) => {
      timeUniform.value = time;
      windUniform.value = windStrength;
      sunDirUniform.value.copy(sunDir);
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
