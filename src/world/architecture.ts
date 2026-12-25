import * as THREE from 'three';
import type { WorldConfig } from '../types/world';
import { groundHeightAt, WORLD_LANDMARKS } from './biomes';
import { createHeightFogUniforms, injectHeightFogIntoShader, type HeightFogUniforms } from './heightFog';
import type { ProceduralTextureBundle } from './proceduralAssets';
import type { ObstacleCollider } from './sdfLandforms';

export interface ArchitectureSystem {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  lanternLights: THREE.PointLight[];
  update: (time: number, nightFactor: number) => void;
  dispose: () => void;
}

/**
 * Generates a genuinely fluted classical column shaft geometry (16 concave Doric flutes).
 */
function buildFlutedShaftGeometry(radiusBottom: number, radiusTop: number, height: number): THREE.BufferGeometry {
  const segsR = 48; // 16 flutes × 3 segments per flute
  const segsY = 6;
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segsR, segsY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.001) continue;
    const ny = (y + height * 0.5) / height;
    // Slight entasis curve + crisp concave fluting fading softly at neck & base
    const endFade = Math.sin(Math.min(1, Math.max(0, ny)) * Math.PI);
    const entasis = 1.0 + Math.sin(ny * Math.PI) * 0.035;
    const ang = Math.atan2(z, x);
    const flute = Math.pow(Math.max(0, Math.cos(ang * 8.0)), 1.6);
    const scale = entasis - flute * 0.055 * endFade;
    pos.setX(i, x * scale);
    pos.setZ(i, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Composite Classical Marble Statue (stepped plinth, draped robe, chest, shoulders,
 * turned head, laurel crown, holding a bronze orb/staff).
 */
function buildClassicalStatue(
  marbleMat: THREE.Material,
  bronzeMat: THREE.Material,
  stoneMat: THREE.Material,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();

  const plinthGeo = new THREE.BoxGeometry(1.18, 1.05, 1.18);
  const plinthCapGeo = new THREE.BoxGeometry(1.32, 0.18, 1.32);
  const robePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.38, 0.02),
    new THREE.Vector2(0.33, 0.25),
    new THREE.Vector2(0.28, 0.65),
    new THREE.Vector2(0.34, 0.96),
    new THREE.Vector2(0.24, 1.15),
    new THREE.Vector2(0.28, 1.48),
    new THREE.Vector2(0.18, 1.62),
    new THREE.Vector2(0.0, 1.64),
  ];
  const robeGeo = new THREE.LatheGeometry(robePts, 18);
  const shoulderGeo = new THREE.SphereGeometry(0.24, 12, 10);
  shoulderGeo.scale(1.42, 0.68, 0.78);
  const headGeo = new THREE.SphereGeometry(0.165, 14, 12);
  const crownGeo = new THREE.TorusGeometry(0.16, 0.024, 6, 18);
  crownGeo.rotateX(Math.PI * 0.44);
  const armGeo = new THREE.CapsuleGeometry(0.055, 0.42, 4, 8);
  const staffGeo = new THREE.CylinderGeometry(0.022, 0.026, 2.05, 8);
  const orbGeo = new THREE.OctahedronGeometry(0.12, 1);
  disposables.push(plinthGeo, plinthCapGeo, robeGeo, shoulderGeo, headGeo, crownGeo, armGeo, staffGeo, orbGeo);

  const plinth = new THREE.Mesh(plinthGeo, stoneMat);
  plinth.position.y = 0.525;
  plinth.castShadow = castShadows;
  plinth.receiveShadow = true;
  const plinthCap = new THREE.Mesh(plinthCapGeo, marbleMat);
  plinthCap.position.y = 1.14;
  plinthCap.castShadow = castShadows;
  plinthCap.receiveShadow = true;

  const figure = new THREE.Group();
  figure.position.y = 1.23;

  const robe = new THREE.Mesh(robeGeo, marbleMat);
  robe.castShadow = castShadows;
  robe.receiveShadow = true;
  const shoulders = new THREE.Mesh(shoulderGeo, marbleMat);
  shoulders.position.y = 1.46;
  shoulders.castShadow = castShadows;
  const head = new THREE.Mesh(headGeo, marbleMat);
  head.position.y = 1.82;
  head.castShadow = castShadows;
  const crown = new THREE.Mesh(crownGeo, bronzeMat);
  crown.position.y = 1.89;

  const armL = new THREE.Mesh(armGeo, marbleMat);
  armL.position.set(-0.32, 1.24, 0.08);
  armL.rotation.set(-0.4, 0, 0.25);
  const armR = new THREE.Mesh(armGeo, marbleMat);
  armR.position.set(0.32, 1.38, 0.14);
  armR.rotation.set(-1.05, 0, -0.2);

  const staff = new THREE.Mesh(staffGeo, bronzeMat);
  staff.position.set(0.41, 1.02, 0.24);
  const orb = new THREE.Mesh(orbGeo, bronzeMat);
  orb.position.set(0.41, 2.08, 0.24);

  figure.add(robe, shoulders, head, crown, armL, armR, staff, orb);
  g.add(plinth, plinthCap, figure);
  return g;
}

/**
 * Individual 13-stone tapered voussoir arch with recessed inner molding and raised keystone.
 */
function buildVoussoirArch(
  radius: number,
  depth: number,
  marbleMat: THREE.Material,
  stoneMat: THREE.Material,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();
  const count = 13;
  const blockGeo = new THREE.BoxGeometry(0.58, 0.72, depth);
  const innerTrimGeo = new THREE.TorusGeometry(radius - 0.32, 0.085, 8, 28, Math.PI);
  disposables.push(blockGeo, innerTrimGeo);

  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const angle = Math.PI * t;
    const isKey = i === Math.floor(count / 2);
    const stone = new THREE.Mesh(blockGeo, isKey ? stoneMat : marbleMat);
    stone.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
    stone.rotation.z = angle - Math.PI / 2;
    stone.scale.set(isKey ? 1.24 : 0.96, isKey ? 1.34 : 1.0, isKey ? 1.14 : 1.0);
    stone.castShadow = castShadows;
    stone.receiveShadow = true;
    g.add(stone);
  }
  const trim = new THREE.Mesh(innerTrimGeo, stoneMat);
  trim.position.z = depth * 0.4;
  g.add(trim);
  return g;
}

/**
 * Turned classical stone balustrade section (LatheGeometry balusters + cap rail).
 */
function buildStoneBalustrade(
  length: number,
  marbleMat: THREE.Material,
  stoneMat: THREE.Material,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.11, 0.04),
    new THREE.Vector2(0.06, 0.14),
    new THREE.Vector2(0.12, 0.34),
    new THREE.Vector2(0.055, 0.56),
    new THREE.Vector2(0.1, 0.68),
    new THREE.Vector2(0.0, 0.7),
  ];
  const balGeo = new THREE.LatheGeometry(pts, 12);
  const railGeo = new THREE.BoxGeometry(length, 0.13, 0.3);
  const plinthGeo = new THREE.BoxGeometry(length, 0.16, 0.32);
  disposables.push(balGeo, railGeo, plinthGeo);

  const plinth = new THREE.Mesh(plinthGeo, stoneMat);
  plinth.position.y = 0.08;
  plinth.receiveShadow = true;
  const topRail = new THREE.Mesh(railGeo, marbleMat);
  topRail.position.y = 0.92;
  topRail.castShadow = castShadows;
  topRail.receiveShadow = true;
  g.add(plinth, topRail);

  const count = Math.max(2, Math.floor(length / 0.55));
  for (let i = 0; i < count; i++) {
    const x = -length * 0.5 + 0.32 + (i / (count - 1 || 1)) * (length - 0.64);
    const b = new THREE.Mesh(balGeo, marbleMat);
    b.position.set(x, 0.16, 0);
    b.castShadow = castShadows;
    g.add(b);
  }
  return g;
}

/**
 * Iron-hooped oak barrel (LatheGeometry + TorusGeometry hoops).
 */
export function buildOakBarrel(
  woodMat: THREE.Material,
  ironMat: THREE.Material,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();
  const pts = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.24, 0.02),
    new THREE.Vector2(0.31, 0.42),
    new THREE.Vector2(0.24, 0.82),
    new THREE.Vector2(0, 0.84),
  ];
  const bodyGeo = new THREE.LatheGeometry(pts, 16);
  const hoopGeo = new THREE.TorusGeometry(0.28, 0.017, 6, 18);
  hoopGeo.rotateX(Math.PI / 2);
  disposables.push(bodyGeo, hoopGeo);

  const body = new THREE.Mesh(bodyGeo, woodMat);
  body.castShadow = castShadows;
  body.receiveShadow = true;
  g.add(body);
  for (const hy of [0.16, 0.68]) {
    const h = new THREE.Mesh(hoopGeo, ironMat);
    h.position.y = hy;
    g.add(h);
  }
  return g;
}

function buildFlutedColumn(
  height: number,
  radius: number,
  broken: boolean,
  marbleMat: THREE.Material,
  stoneMat: THREE.Material,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const g = new THREE.Group();
  const baseGeo = new THREE.BoxGeometry(radius * 2.65, 0.36, radius * 2.65);
  const torusGeo = new THREE.TorusGeometry(radius * 1.08, 0.085, 8, 22);
  torusGeo.rotateX(Math.PI / 2);
  const shaftGeo = buildFlutedShaftGeometry(radius, radius * 0.86, height);
  const bellGeo = new THREE.CylinderGeometry(radius * 1.18, radius * 0.88, 0.28, 16);
  const capGeo = new THREE.BoxGeometry(radius * 2.7, 0.32, radius * 2.7);
  disposables.push(baseGeo, torusGeo, shaftGeo, bellGeo, capGeo);

  const base = new THREE.Mesh(baseGeo, stoneMat);
  base.position.y = 0.18;
  base.receiveShadow = true;
  const collar = new THREE.Mesh(torusGeo, marbleMat);
  collar.position.y = 0.38;
  const shaft = new THREE.Mesh(shaftGeo, marbleMat);
  shaft.position.y = 0.36 + height * 0.5;
  shaft.castShadow = castShadows;
  shaft.receiveShadow = true;
  g.add(base, collar, shaft);

  if (!broken) {
    const bell = new THREE.Mesh(bellGeo, marbleMat);
    bell.position.y = 0.36 + height + 0.1;
    const cap = new THREE.Mesh(capGeo, stoneMat);
    cap.position.y = 0.36 + height + 0.34;
    cap.castShadow = castShadows;
    g.add(bell, cap);
  } else {
    shaft.rotation.z = 0.045;
  }
  return g;
}

/**
 * Trailside wrought-iron & brass post lantern with HDR emissive amber glass core for bloom.
 */
function buildPostLantern(
  ironMat: THREE.Material,
  brassMat: THREE.Material,
  glowMat: THREE.Material,
  castShadows: boolean,
  disposables: Array<{ dispose: () => void }>,
  addPointLight: boolean
): { group: THREE.Group; light: THREE.PointLight | null } {
  const g = new THREE.Group();
  const baseGeo = new THREE.CylinderGeometry(0.14, 0.24, 0.45, 6);
  const postGeo = new THREE.CylinderGeometry(0.055, 0.085, 2.75, 8);
  const armGeo = new THREE.BoxGeometry(0.58, 0.06, 0.06);
  const capGeo = new THREE.ConeGeometry(0.24, 0.22, 6);
  const bulbGeo = new THREE.OctahedronGeometry(0.14, 1);
  disposables.push(baseGeo, postGeo, armGeo, capGeo, bulbGeo);

  const base = new THREE.Mesh(baseGeo, ironMat);
  base.position.y = 0.225;
  base.castShadow = castShadows;
  const post = new THREE.Mesh(postGeo, ironMat);
  post.position.y = 1.6;
  post.castShadow = castShadows;
  const arm = new THREE.Mesh(armGeo, brassMat);
  arm.position.set(0.26, 2.86, 0);
  const cap = new THREE.Mesh(capGeo, ironMat);
  cap.position.set(0.48, 2.76, 0);
  const bulb = new THREE.Mesh(bulbGeo, glowMat);
  bulb.position.set(0.48, 2.55, 0);
  g.add(base, post, arm, cap, bulb);

  let light: THREE.PointLight | null = null;
  if (addPointLight) {
    light = new THREE.PointLight(0xffb452, 2.6, 15, 1.5);
    light.position.set(0.48, 2.55, 0);
    g.add(light);
  }
  return { group: g, light };
}

export function createArchitectureSystem(
  config: WorldConfig,
  textures: ProceduralTextureBundle,
  castShadows: boolean,
  heightFog: HeightFogUniforms = createHeightFogUniforms()
): ArchitectureSystem {
  const group = new THREE.Group();
  group.name = 'ModularArchitecture';
  const colliders: ObstacleCollider[] = [];
  const lanternLights: THREE.PointLight[] = [];
  const disposables: Array<{ dispose: () => void }> = [];

  const waveTimeUniform = { value: 0 };

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneBlockMap,
    normalMap: textures.stoneBlockNormalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    color: 0xd0c6b4,
    roughness: 0.88,
    metalness: 0.03,
    envMapIntensity: 0.42,
  });
  stoneMat.onBeforeCompile = (shader) => {
    injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
  };
  stoneMat.customProgramCacheKey = () => 'arch_stone_hf_v1';

  // Polished veined Carrara marble with subtle clearcoat sheen for classical columns, arches & statues
  const marbleMat = new THREE.MeshPhysicalMaterial({
    map: textures.marbleMap,
    normalMap: textures.marbleNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.marbleRoughnessMap,
    color: 0xffffff,
    roughness: 0.65,
    metalness: 0.03,
    clearcoat: 0.35,
    clearcoatRoughness: 0.28,
    envMapIntensity: 0.72,
  });
  marbleMat.onBeforeCompile = (shader) => {
    injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
  };
  marbleMat.customProgramCacheKey = () => 'arch_marble_hf_v1';

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlankMap,
    normalMap: textures.woodNormalMap,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.03,
    envMapIntensity: 0.45,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x303336,
    roughness: 0.42,
    metalness: 0.88,
  });
  const canvasMat = new THREE.MeshPhysicalMaterial({
    color: 0xcab898,
    roughness: 0.9,
    sheen: 0.65,
    sheenColor: new THREE.Color(0xe6dcc8),
    side: THREE.DoubleSide,
  });

  // Animated waving cloth shader with natural gravity droop & billow creases
  const attachClothWave = (mat: THREE.MeshPhysicalMaterial, key: string, isHorizontalFlag = false) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFlagTime = waveTimeUniform;
      shader.vertexShader = `uniform float uFlagTime;\nvarying float vClothWave;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float pin = clamp(uv.x, 0.0, 1.0);
        float droop = clamp(1.0 - uv.y, 0.0, 1.0);
        float wave = sin(uFlagTime * 3.8 - uv.x * 6.5 + uv.y * 2.2) * 0.22
                   + sin(uFlagTime * 6.4 - uv.x * 11.0) * 0.06;
        ${isHorizontalFlag ? 'transformed.y -= pin * pin * 0.42;' : ''}
        transformed.z += wave * ${isHorizontalFlag ? 'pin' : '(pin * 0.4 + droop * 0.85)'};
        vClothWave = wave;
        `
      );
      shader.fragmentShader = `varying float vClothWave;\n` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        diffuseColor.rgb *= (0.9 + vClothWave * 0.72);
        `
      );
      injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
    };
    mat.customProgramCacheKey = () => key;
  };

  const bannerMat = new THREE.MeshPhysicalMaterial({
    color: 0x993024,
    roughness: 0.82,
    sheen: 0.82,
    side: THREE.DoubleSide,
  });
  attachClothWave(bannerMat, 'banner_wave_v2', false);

  const flagGoldMat = new THREE.MeshPhysicalMaterial({
    color: 0xc98a2e,
    roughness: 0.78,
    sheen: 0.75,
    side: THREE.DoubleSide,
  });
  attachClothWave(flagGoldMat, 'flag_gold_wave_v2', true);

  const flagRedMat = new THREE.MeshPhysicalMaterial({
    color: 0x9c2e24,
    roughness: 0.82,
    sheen: 0.82,
    side: THREE.DoubleSide,
  });
  attachClothWave(flagRedMat, 'flag_red_wave_v2', true);
  disposables.push(flagRedMat);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a44e,
    roughness: 0.24,
    metalness: 0.94,
    envMapIntensity: 0.95,
  });

  // HDR emissive amber glass (values > 1.0 with toneMapped:false trigger crisp selective bloom!)
  const lanternGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.4, 1.55, 0.62),
    toneMapped: false,
  });

  disposables.push(
    stoneMat,
    marbleMat,
    woodMat,
    ironMat,
    canvasMat,
    bannerMat,
    flagGoldMat,
    brassMat,
    lanternGlowMat
  );

  // 1. Classical Sanctuary Terrace (-24.5, 11.5) with Voussoir Arch, Fluted Columns, Statues & Balustrades
  const sancX = WORLD_LANDMARKS.sanctuary.x;
  const sancZ = WORLD_LANDMARKS.sanctuary.z;
  const sancY = groundHeightAt(sancX, sancZ, config);
  const sancGroup = new THREE.Group();
  sancGroup.position.set(sancX, sancY - 0.12, sancZ);

  const terraceGeo = new THREE.CylinderGeometry(8.2, 8.8, 0.72, 24);
  const innerFloorGeo = new THREE.CylinderGeometry(6.8, 6.8, 0.76, 24);
  disposables.push(terraceGeo, innerFloorGeo);
  const terrace = new THREE.Mesh(terraceGeo, stoneMat);
  terrace.position.y = 0.2;
  terrace.receiveShadow = true;
  const innerFloor = new THREE.Mesh(innerFloorGeo, marbleMat);
  innerFloor.position.y = 0.21;
  innerFloor.receiveShadow = true;
  sancGroup.add(terrace, innerFloor);

  // Grand Voussoir Arch facing east toward the Hearth Clearing
  const archFrame = new THREE.Group();
  archFrame.rotation.y = Math.PI * 0.48;
  const leftCol = buildFlutedColumn(4.8, 0.48, false, marbleMat, stoneMat, castShadows, disposables);
  leftCol.position.set(-3.1, 0.56, 0);
  const rightCol = buildFlutedColumn(4.8, 0.48, false, marbleMat, stoneMat, castShadows, disposables);
  rightCol.position.set(3.1, 0.56, 0);
  const arch = buildVoussoirArch(3.1, 1.05, marbleMat, stoneMat, castShadows, disposables);
  arch.position.set(0, 5.88, 0);
  archFrame.add(leftCol, rightCol, arch);
  sancGroup.add(archFrame);

  // Twin Classical Marble Statues flanking the Sanctuary entrance arch
  for (const side of [-1, 1]) {
    const statue = buildClassicalStatue(marbleMat, brassMat, stoneMat, castShadows, disposables);
    statue.position.set(side * 4.95, 0.55, 2.2);
    statue.rotation.y = -side * 0.24;
    archFrame.add(statue);
  }

  // Ring of alternating intact & weathered broken fluted columns + balustrades
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.55;
    if (Math.abs(Math.cos(ang - Math.PI * 0.48)) < 0.42 && Math.sin(ang) > 0) continue;
    const cx = Math.cos(ang) * 6.4;
    const cz = Math.sin(ang) * 6.4;
    const broken = i % 2 === 1;
    const col = buildFlutedColumn(
      broken ? 2.4 + (i % 3) * 0.7 : 4.3,
      0.38,
      broken,
      marbleMat,
      stoneMat,
      castShadows,
      disposables
    );
    col.position.set(cx, 0.55, cz);
    sancGroup.add(col);
    colliders.push({ x: sancX + cx, z: sancZ + cz, radius: 0.65, height: 5, baseY: sancY });
  }

  // Sculpted Astrolabe Pedestal centerpiece
  const pedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.15, 1.1, 8), stoneMat);
  pedBase.position.y = 1.1;
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.045, 8, 28), brassMat);
  ring1.position.y = 2.6;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 8, 24), brassMat);
  ring2.position.y = 2.6;
  ring2.rotation.x = Math.PI * 0.35;
  const sphereCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), lanternGlowMat);
  sphereCore.position.y = 2.6;
  disposables.push(pedBase.geometry, ring1.geometry, ring2.geometry, sphereCore.geometry);
  sancGroup.add(pedBase, ring1, ring2, sphereCore);

  // Turned balustrades framing the back arc
  for (const ang of [Math.PI * 0.85, Math.PI * 1.18, Math.PI * 1.5]) {
    const rail = buildStoneBalustrade(3.4, marbleMat, stoneMat, castShadows, disposables);
    rail.position.set(Math.cos(ang) * 7.2, 0.55, Math.sin(ang) * 7.2);
    rail.rotation.y = -ang + Math.PI * 0.5;
    sancGroup.add(rail);
  }

  // Sanctuary waving banners
  const bannerGeo = new THREE.PlaneGeometry(0.72, 2.35, 4, 8);
  bannerGeo.translate(0, -1.18, 0);
  disposables.push(bannerGeo);
  for (const side of [-1, 1]) {
    const b = new THREE.Mesh(bannerGeo, bannerMat);
    b.position.set(side * 3.1, 5.2, 0.65);
    archFrame.add(b);
  }

  // Instanced hanging ivy draping over the Sanctuary arch & colonnade
  const ivyGeo = new THREE.PlaneGeometry(0.95, 2.8, 1, 4);
  ivyGeo.translate(0, -1.4, 0);
  const ivyMat = new THREE.MeshStandardMaterial({
    map: textures.vineLeafMap,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  ivyMat.onBeforeCompile = (shader) => {
    shader.uniforms.uVineTime = waveTimeUniform;
    shader.vertexShader = `uniform float uVineTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float d = clamp(-transformed.y / 2.8, 0.0, 1.0);
      transformed.x += sin(uVineTime * 1.6 + transformed.y * 0.8) * 0.12 * d * d;
      `
    );
    injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
  };
  ivyMat.customProgramCacheKey = () => 'arch_ivy_sway_v1';
  disposables.push(ivyGeo, ivyMat);

  const ivySpots: Array<[number, number, number, number, number]> = [
    [-2.8, 7.6, 0.58, 0.1, 0.95],
    [-1.4, 8.6, 0.58, -0.05, 0.72],
    [1.2, 8.7, 0.58, 0.12, 0.82],
    [2.9, 7.4, 0.58, -0.15, 1.05],
    [-5.8, 4.9, 2.6, 0.8, 0.85],
    [5.8, 4.9, -2.1, -0.6, 0.9],
  ];
  const ivyInst = new THREE.InstancedMesh(ivyGeo, ivyMat, ivySpots.length);
  const dummy = new THREE.Object3D();
  ivySpots.forEach(([x, y, z, ry, sc], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    ivyInst.setMatrixAt(idx, dummy.matrix);
  });
  ivyInst.instanceMatrix.needsUpdate = true;
  ivyInst.computeBoundingSphere();
  archFrame.add(ivyInst);

  group.add(sancGroup);

  // 2. Trailhead Ranger Supply Stall (Canvas Awning, Counter, Barrels, HDR Blooming Lantern)
  const stX = WORLD_LANDMARKS.supplyStall.x;
  const stZ = WORLD_LANDMARKS.supplyStall.z;
  const stY = groundHeightAt(stX, stZ, config);
  const stall = new THREE.Group();
  stall.position.set(stX, stY - 0.08, stZ);
  stall.rotation.y = -0.58;

  const postGeo = new THREE.CylinderGeometry(0.09, 0.1, 2.55, 8);
  const counterGeo = new THREE.BoxGeometry(3.2, 0.92, 0.9);
  const awningGeo = new THREE.BoxGeometry(3.65, 0.1, 2.15);
  const crateGeo = new THREE.BoxGeometry(0.75, 0.68, 0.75);
  disposables.push(postGeo, counterGeo, awningGeo, crateGeo);

  for (const px of [-1.5, 1.5]) {
    for (const pz of [-0.75, 0.75]) {
      const p = new THREE.Mesh(postGeo, woodMat);
      p.position.set(px, 1.25, pz);
      p.castShadow = castShadows;
      stall.add(p);
    }
  }
  const counter = new THREE.Mesh(counterGeo, woodMat);
  counter.position.set(0, 0.46, 0.18);
  counter.castShadow = castShadows;
  counter.receiveShadow = true;
  const awning = new THREE.Mesh(awningGeo, canvasMat);
  awning.position.set(0, 2.52, 0);
  awning.rotation.x = 0.22;
  awning.castShadow = castShadows;
  stall.add(counter, awning);

  const b1 = buildOakBarrel(woodMat, ironMat, castShadows, disposables);
  b1.position.set(-2.05, 0, 0.45);
  const b2 = buildOakBarrel(woodMat, ironMat, castShadows, disposables);
  b2.position.set(2.08, 0, -0.35);
  const crate = new THREE.Mesh(crateGeo, woodMat);
  crate.position.set(2.08, 0.34, 0.55);
  crate.rotation.y = 0.3;
  crate.castShadow = castShadows;
  stall.add(b1, b2, crate);

  // Hanging HDR blooming lantern on stall front beam
  const lanternBulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.125, 0), lanternGlowMat);
  lanternBulb.position.set(0, 2.05, 0.78);
  disposables.push(lanternBulb.geometry);
  const stallLight = new THREE.PointLight(0xffb454, 1.65, 11, 1.7);
  stallLight.position.set(0, 1.98, 1.05);
  lanternLights.push(stallLight);
  stall.add(lanternBulb, stallLight);

  group.add(stall);
  colliders.push({ x: stX, z: stZ, radius: 1.9, height: 2.8, baseY: stY });

  // 3. World Dressing: Wrought-Iron & Brass Trailside Post Lanterns (HDR Bloom + selective real PointLights)
  const lampSpecs: Array<{ x: number; z: number; rot: number; realLight: boolean }> = [
    { x: -3.2, z: 18.6, rot: 0.45, realLight: true },
    { x: 4.1, z: 14.2, rot: -2.6, realLight: true },
    { x: -16.2, z: 13.5, rot: 0.15, realLight: true },
    { x: 16.4, z: 12.6, rot: -0.4, realLight: false },
    { x: 10.2, z: 1.2, rot: 0.9, realLight: false },
    { x: 20.6, z: -6.8, rot: -1.4, realLight: false },
  ];
  for (const sp of lampSpecs) {
    const ly = groundHeightAt(sp.x, sp.z, config);
    const { group: lamp, light } = buildPostLantern(
      ironMat,
      brassMat,
      lanternGlowMat,
      castShadows,
      disposables,
      sp.realLight
    );
    lamp.position.set(sp.x, ly - 0.08, sp.z);
    lamp.rotation.y = sp.rot;
    group.add(lamp);
    if (light) lanternLights.push(light);
    colliders.push({ x: sp.x, z: sp.z, radius: 0.25, height: 3.0, baseY: ly });
  }

  // 4. World Dressing: Tall Heraldic Timber Flagpoles with Tapered Swallowtail Cloth Pennants
  const flagPoleGeo = new THREE.CylinderGeometry(0.055, 0.095, 5.8, 8);
  const flagFinialGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const flagGeo = new THREE.PlaneGeometry(2.05, 0.96, 12, 4);
  flagGeo.translate(1.025, 0, 0);
  // Sculpt natural pennant taper + shallow swallowtail fork along outer edge
  const fPos = flagGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    const fx = fPos.getX(i);
    const fy = fPos.getY(i);
    const t = Math.max(0, Math.min(1, fx / 2.05));
    const taper = 1.0 - t * 0.42;
    const ny = fy * taper;
    const notch = t > 0.78 ? (1.0 - Math.min(1, Math.abs(fy) / 0.42)) * 0.36 * ((t - 0.78) / 0.22) : 0;
    fPos.setX(i, fx - notch);
    fPos.setY(i, ny);
  }
  flagGeo.computeVertexNormals();
  disposables.push(flagPoleGeo, flagFinialGeo, flagGeo);

  const flagSpots: Array<{ x: number; z: number; rot: number; gold: boolean }> = [
    { x: -5.4, z: 16.8, rot: 0.4, gold: false },
    { x: 8.6, z: 18.2, rot: -0.3, gold: true },
    { x: -17.5, z: 9.8, rot: 0.65, gold: false },
    { x: 21.8, z: 11.4, rot: -0.5, gold: true },
    { x: 10.6, z: -1.4, rot: 0.15, gold: false },
  ];
  for (const fp of flagSpots) {
    const fy = groundHeightAt(fp.x, fp.z, config);
    const poleGroup = new THREE.Group();
    poleGroup.position.set(fp.x, fy - 0.08, fp.z);
    poleGroup.rotation.y = fp.rot;
    const pole = new THREE.Mesh(flagPoleGeo, woodMat);
    pole.position.y = 2.9;
    pole.castShadow = castShadows;
    const finial = new THREE.Mesh(flagFinialGeo, brassMat);
    finial.position.y = 5.88;
    const cloth = new THREE.Mesh(flagGeo, fp.gold ? flagGoldMat : flagRedMat);
    cloth.position.set(0.05, 5.22, 0);
    poleGroup.add(pole, finial, cloth);
    group.add(poleGroup);
  }

  // 5. Weathered dry-stone trail markers with deep-seated bases and capstones
  const wallGeo = new THREE.BoxGeometry(2.6, 0.95, 0.58);
  const capGeo = new THREE.BoxGeometry(2.74, 0.14, 0.68);
  disposables.push(wallGeo, capGeo);
  const wallSpots = [
    { x: -6.4, z: 18.2, rot: 0.36 },
    { x: 10.6, z: 15.8, rot: -0.28 },
  ];
  for (const w of wallSpots) {
    const wy = groundHeightAt(w.x, w.z, config);
    const holder = new THREE.Group();
    holder.position.set(w.x, wy - 0.16, w.z);
    holder.rotation.y = w.rot;
    const base = new THREE.Mesh(wallGeo, stoneMat);
    base.position.y = 0.42;
    base.castShadow = castShadows;
    base.receiveShadow = true;
    const cap = new THREE.Mesh(capGeo, stoneMat);
    cap.position.y = 0.92;
    cap.castShadow = castShadows;
    cap.receiveShadow = true;
    holder.add(base, cap);
    group.add(holder);
  }

  return {
    group,
    colliders,
    lanternLights,
    update: (time, nightFactor) => {
      waveTimeUniform.value = time;
      ring1.rotation.y = time * 0.35;
      ring2.rotation.z = -time * 0.5;
      const intensity = 1.15 + nightFactor * 2.9 + Math.sin(time * 7.2) * 0.18;
      for (const l of lanternLights) l.intensity = intensity;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
