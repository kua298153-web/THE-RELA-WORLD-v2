import * as THREE from 'three';
import type { WorldConfig } from '../types/world';
import { getWorldNoise, WORLD_LANDMARKS } from './biomes';
import { createHeightFogUniforms, injectHeightFogIntoShader, type HeightFogUniforms } from './heightFog';
import type { ProceduralTextureBundle } from './proceduralAssets';

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
  height: number;
  baseY: number;
}

export interface SdfLandformSystem {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  caveCenter: THREE.Vector3;
  update: (time: number, sunDir: THREE.Vector3) => void;
  dispose: () => void;
}

function sdCapsule(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r: number
): number {
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const denom = bax * bax + bay * bay + baz * baz || 1;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / denom));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

/**
 * True 3D Signed Distance Field generating overhanging stratified cliff shelves
 * and a walkable cavern grotto flanking Mirror Lake's northern waterfall.
 */
function evaluateGrottoSdf(wx: number, wy: number, wz: number, config: WorldConfig): number {
  const noise = getWorldNoise(config.seed);
  const cx = WORLD_LANDMARKS.caveCenter.x - 1.6;
  const cy = config.waterLevel + 4.4;
  const cz = WORLD_LANDMARKS.caveCenter.z - 0.8;

  // Taper slightly wider at the base so cliffs sit firmly rooted in the lakebed/cliff wall
  const baseFlare = 1.0 + Math.max(0, 1.0 - (wy - config.waterLevel) / 9.5) * 0.36;
  const dx = (wx - cx) / (10.6 * baseFlare);
  const dy = (wy - cy) / 8.8;
  const dz = (wz - cz) / (9.2 * baseFlare);
  let d = (Math.hypot(dx, dy, dz) - 1.0) * 7.8;

  // Subtle recessed sandstone overhang integrated tightly into the cliff body
  const shelfDx = (wx - (cx + 1.8)) / 7.8;
  const shelfDy = (wy - (cy + 3.9)) / 2.3;
  const shelfDz = (wz - (cz + 1.6)) / 5.8;
  const shelf = (Math.hypot(shelfDx, shelfDy, shelfDz) - 1.0) * 4.2;
  d = smin(d, shelf, 1.6);

  // Rugged vertical granite ribs with subtle sedimentary bedding
  const strata = Math.sin(wy * 1.15 + noise.simplex2D(wx * 0.11, wz * 0.11) * 2.4) * 0.24;
  const vertRibs = (1.0 - Math.abs(noise.simplex3D(wx * 0.22, wy * 0.08, wz * 0.22))) * 1.65 - 0.82;
  const microCracks = Math.abs(noise.simplex3D(wx * 0.36, wy * 0.28, wz * 0.36)) * 0.48;
  d += strata + vertRibs + microCracks;

  // Carve walkable cave chamber facing southeast toward the lake shore
  const caveTunnel = sdCapsule(
    wx, wy, wz,
    cx + 4.4, config.waterLevel + 2.3, cz + 6.0,
    cx - 2.6, config.waterLevel + 2.6, cz - 2.2,
    3.4
  );
  d = smax(d, -caveTunnel, 1.15);

  if (wy < config.waterLevel - 0.8) {
    d = Math.min(d, wy - (config.waterLevel - 0.8));
  }
  return d;
}

/**
 * Secondary SDF eastern cliff buttress framing the northern waterfall cascade
 * cleanly to the right so the falls and plunge pool remain unobstructed.
 */
function evaluateEastButtressSdf(wx: number, wy: number, wz: number, config: WorldConfig): number {
  const noise = getWorldNoise(config.seed);
  const cx = WORLD_LANDMARKS.waterfallTop.x + 13.8;
  const cy = config.waterLevel + 6.2;
  const cz = WORLD_LANDMARKS.waterfallTop.z + 3.4;

  const baseFlare = 1.0 + Math.max(0, 1.0 - (wy - config.waterLevel) / 11.0) * 0.42;
  const dx = (wx - cx) / (8.4 * baseFlare);
  const dy = (wy - cy) / 10.6;
  const dz = (wz - cz) / (8.0 * baseFlare);
  let d = (Math.hypot(dx, dy, dz) - 1.0) * 6.8;

  const ledgeDx = (wx - (cx - 2.8)) / 5.0;
  const ledgeDy = (wy - (cy + 3.6)) / 2.6;
  const ledgeDz = (wz - (cz + 1.0)) / 4.6;
  const ledge = (Math.hypot(ledgeDx, ledgeDy, ledgeDz) - 1.0) * 3.8;
  d = smin(d, ledge, 1.5);

  const strata = Math.sin(wy * 1.18 + noise.simplex2D(wx * 0.11, wz * 0.11) * 2.2) * 0.24;
  const vertRibs = (1.0 - Math.abs(noise.simplex3D(wx * 0.21, wy * 0.08, wz * 0.21))) * 1.75 - 0.86;
  d += strata + vertRibs;

  if (wy < config.waterLevel - 0.8) {
    d = Math.min(d, wy - (config.waterLevel - 0.8));
  }
  return d;
}

/**
 * Surface-Nets dual-cell extraction yielding clean smooth/hard rock topology
 * with analytical central-difference SDF gradient normals.
 */
function buildSurfaceNetMesh(
  boundsMin: THREE.Vector3,
  boundsMax: THREE.Vector3,
  nx: number,
  ny: number,
  nz: number,
  sdf: (x: number, y: number, z: number) => number
): THREE.BufferGeometry {
  const sx = (boundsMax.x - boundsMin.x) / nx;
  const sy = (boundsMax.y - boundsMin.y) / ny;
  const sz = (boundsMax.z - boundsMin.z) / nz;

  const strideY = nx + 1;
  const strideZ = (nx + 1) * (ny + 1);
  const field = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));

  for (let z = 0; z <= nz; z++) {
    const wz = boundsMin.z + z * sz;
    for (let y = 0; y <= ny; y++) {
      const wy = boundsMin.y + y * sy;
      for (let x = 0; x <= nx; x++) {
        const wx = boundsMin.x + x * sx;
        field[x + y * strideY + z * strideZ] = sdf(wx, wy, wz);
      }
    }
  }

  const cellVertIndex = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const corners = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
    [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ];
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];

  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        let mask = 0;
        const vals = new Float32Array(8);
        for (let c = 0; c < 8; c++) {
          const [cx, cy, cz] = corners[c];
          const v = field[(x + cx) + (y + cy) * strideY + (z + cz) * strideZ];
          vals[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let ax = 0, ay = 0, az = 0, crossCount = 0;
        for (const [a, b] of edges) {
          const va = vals[a];
          const vb = vals[b];
          if ((va < 0) === (vb < 0)) continue;
          const t = va / (va - vb || 1e-6);
          const ca = corners[a];
          const cb = corners[b];
          ax += ca[0] + (cb[0] - ca[0]) * t;
          ay += ca[1] + (cb[1] - ca[1]) * t;
          az += ca[2] + (cb[2] - ca[2]) * t;
          crossCount++;
        }
        if (crossCount === 0) continue;

        const vx = boundsMin.x + (x + ax / crossCount) * sx;
        const vy = boundsMin.y + (y + ay / crossCount) * sy;
        const vz = boundsMin.z + (z + az / crossCount) * sz;

        const eps = 0.22;
        const gx = sdf(vx + eps, vy, vz) - sdf(vx - eps, vy, vz);
        const gy = sdf(vx, vy + eps, vz) - sdf(vx, vy - eps, vz);
        const gz = sdf(vx, vy, vz + eps) - sdf(vx, vy, vz - eps);
        const len = Math.hypot(gx, gy, gz) || 1;

        cellVertIndex[x + y * nx + z * nx * ny] = positions.length / 3;
        positions.push(vx, vy, vz);
        normals.push(gx / len, gy / len, gz / len);
      }
    }
  }

  const cellAt = (x: number, y: number, z: number) => cellVertIndex[x + y * nx + z * nx * ny];
  for (let z = 1; z < nz; z++) {
    for (let y = 1; y < ny; y++) {
      for (let x = 1; x < nx; x++) {
        const v0 = field[x + y * strideY + z * strideZ];

        const vX = field[(x + 1) + y * strideY + z * strideZ];
        if (x < nx && (v0 < 0) !== (vX < 0)) {
          const q0 = cellAt(x, y - 1, z - 1);
          const q1 = cellAt(x, y, z - 1);
          const q2 = cellAt(x, y, z);
          const q3 = cellAt(x, y - 1, z);
          if (q0 >= 0 && q1 >= 0 && q2 >= 0 && q3 >= 0) {
            if (v0 < 0) indices.push(q0, q1, q2, q0, q2, q3);
            else indices.push(q0, q2, q1, q0, q3, q2);
          }
        }
        const vY = field[x + (y + 1) * strideY + z * strideZ];
        if (y < ny && (v0 < 0) !== (vY < 0)) {
          const q0 = cellAt(x - 1, y, z - 1);
          const q1 = cellAt(x - 1, y, z);
          const q2 = cellAt(x, y, z);
          const q3 = cellAt(x, y, z - 1);
          if (q0 >= 0 && q1 >= 0 && q2 >= 0 && q3 >= 0) {
            if (v0 < 0) indices.push(q0, q1, q2, q0, q2, q3);
            else indices.push(q0, q2, q1, q0, q3, q2);
          }
        }
        const vZ = field[x + y * strideY + (z + 1) * strideZ];
        if (z < nz && (v0 < 0) !== (vZ < 0)) {
          const q0 = cellAt(x - 1, y - 1, z);
          const q1 = cellAt(x, y - 1, z);
          const q2 = cellAt(x, y, z);
          const q3 = cellAt(x - 1, y, z);
          if (q0 >= 0 && q1 >= 0 && q2 >= 0 && q3 >= 0) {
            if (v0 < 0) indices.push(q0, q1, q2, q0, q2, q3);
            else indices.push(q0, q2, q1, q0, q3, q2);
          }
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function createSdfLandformSystem(
  config: WorldConfig,
  textures: ProceduralTextureBundle,
  castShadows: boolean,
  heightFog: HeightFogUniforms = createHeightFogUniforms()
): SdfLandformSystem {
  const group = new THREE.Group();
  group.name = 'SdfCliffAndCaveSystem';
  const disposables: Array<{ dispose: () => void }> = [];

  const cx = WORLD_LANDMARKS.caveCenter.x - 1.6;
  const cz = WORLD_LANDMARKS.caveCenter.z - 0.8;
  const minB = new THREE.Vector3(cx - 15.0, config.waterLevel - 1.6, cz - 13.0);
  const maxB = new THREE.Vector3(cx + 15.0, config.waterLevel + 17.0, cz + 13.5);

  const cliffGeo = buildSurfaceNetMesh(minB, maxB, 34, 24, 30, (x, y, z) =>
    evaluateGrottoSdf(x, y, z, config)
  );
  disposables.push(cliffGeo);

  // Eastern waterfall cliff buttress
  const ex = WORLD_LANDMARKS.waterfallTop.x + 13.8;
  const ez = WORLD_LANDMARKS.waterfallTop.z + 3.4;
  const eastMin = new THREE.Vector3(ex - 11.5, config.waterLevel - 1.6, ez - 10.0);
  const eastMax = new THREE.Vector3(ex + 11.5, config.waterLevel + 19.5, ez + 10.0);
  const eastGeo = buildSurfaceNetMesh(eastMin, eastMax, 24, 20, 22, (x, y, z) =>
    evaluateEastButtressSdf(x, y, z, config)
  );
  disposables.push(eastGeo);

  const sunUniform = { value: new THREE.Vector3(0.4, 0.7, -0.45).normalize() };
  const vineTimeUniform = { value: 0 };

  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.34,
    side: THREE.DoubleSide,
  });

  cliffMat.onBeforeCompile = (shader) => {
    shader.uniforms.uStrataTex = { value: textures.strataRockMap };
    shader.uniforms.uRockDispTex = { value: textures.rockDisplacementMap };
    shader.uniforms.uWaterLvl = { value: config.waterLevel };
    shader.uniforms.uSunDir = sunUniform;

    shader.vertexShader =
      `uniform sampler2D uRockDispTex;\nvarying vec3 vSdfWorldPos;\nvarying vec3 vSdfWorldNormal;\nvarying float vSdfDisp;\n` +
      shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      // True triplanar displacement mapping for physical rock bumps along SDF gradient normals
      vec3 wpRaw = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vec3 wnRaw = normalize(mat3(modelMatrix) * objectNormal);
      vec3 dbw = pow(abs(wnRaw), vec3(4.0));
      dbw /= max(dbw.x + dbw.y + dbw.z, 0.001);
      float hDisp = texture2D(uRockDispTex, wpRaw.zy * 0.14).r * dbw.x
                  + texture2D(uRockDispTex, wpRaw.xz * 0.14).r * dbw.y
                  + texture2D(uRockDispTex, wpRaw.xy * 0.14).r * dbw.z;
      float dispAmt = (hDisp - 0.48) * 0.44;
      transformed += normalize(objectNormal) * dispAmt;
      vSdfDisp = hDisp;
      `
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vSdfWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vSdfWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
      `
    );

    shader.fragmentShader =
      `uniform sampler2D uStrataTex;\nuniform float uWaterLvl;\nuniform vec3 uSunDir;\nvarying vec3 vSdfWorldPos;\nvarying vec3 vSdfWorldNormal;\nvarying float vSdfDisp;\n` +
      shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec3 wn = normalize(vSdfWorldNormal);
      vec3 bw = pow(abs(wn), vec3(4.0));
      bw /= max(bw.x + bw.y + bw.z, 0.001);

      vec3 sx = texture2D(uStrataTex, vSdfWorldPos.zy * 0.11).rgb;
      vec3 sy = texture2D(uStrataTex, vSdfWorldPos.xz * 0.11).rgb;
      vec3 sz = texture2D(uStrataTex, vSdfWorldPos.xy * 0.11).rgb;
      vec3 macro = texture2D(uStrataTex, vSdfWorldPos.xy * 0.035 + 0.27).rgb;
      vec3 triCol = mix(sx * bw.x + sy * bw.y + sz * bw.z, macro, 0.28);

      // Crevice darkening driven by displacement height & overhang normal
      float creviceAo = mix(0.62, 1.08, smoothstep(0.22, 0.72, vSdfDisp));
      float damp = 1.0 - smoothstep(uWaterLvl - 0.1, uWaterLvl + 2.8, vSdfWorldPos.y);
      triCol *= mix(1.0, 0.52, damp * 0.88);
      float topMoss = smoothstep(0.62, 0.9, wn.y) * smoothstep(uWaterLvl + 3.0, uWaterLvl + 9.0, vSdfWorldPos.y);
      triCol = mix(triCol, vec3(0.14, 0.25, 0.11), topMoss * 0.42);

      float overhangAo = mix(0.42, 1.0, smoothstep(-0.85, 0.25, wn.y));
      diffuseColor.rgb = triCol * overhangAo * creviceAo;
      `
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      float wetRock = 1.0 - smoothstep(uWaterLvl - 0.1, uWaterLvl + 2.4, vSdfWorldPos.y);
      roughnessFactor = mix(roughnessFactor, 0.28, wetRock * 0.78);
      `
    );

    injectHeightFogIntoShader(shader, heightFog, 'vSdfWorldPos', false);
  };
  cliffMat.customProgramCacheKey = () => 'sdf_triplanar_disp_hf_v3';
  disposables.push(cliffMat);

  const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
  cliffMesh.castShadow = castShadows;
  cliffMesh.receiveShadow = true;
  const eastMesh = new THREE.Mesh(eastGeo, cliffMat);
  eastMesh.castShadow = castShadows;
  eastMesh.receiveShadow = true;
  group.add(cliffMesh, eastMesh);

  // Glowing HDR crystal cluster tucked inside the walkable cavern alcove (triggers crisp bloom!)
  const caveCenter = new THREE.Vector3(cx + 1.5, config.waterLevel + 1.4, cz + 2.2);
  const caveLight = new THREE.PointLight(0x52e0cf, 3.6, 18, 1.5);
  caveLight.position.copy(caveCenter).add(new THREE.Vector3(-0.6, 1.5, -1.0));
  const crystalGeo = new THREE.OctahedronGeometry(0.36, 0);
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x8ef5e7,
    emissive: 0x2fd9c1,
    emissiveIntensity: 2.2,
    roughness: 0.16,
    metalness: 0.22,
    toneMapped: false,
  });
  disposables.push(crystalGeo, crystalMat);

  for (let i = 0; i < 6; i++) {
    const cr = new THREE.Mesh(crystalGeo, crystalMat);
    cr.position.set(
      caveCenter.x - 1.7 + i * 0.44,
      config.waterLevel + 0.82 + (i % 2) * 0.25,
      caveCenter.z - 2.2 + (i % 2) * 0.45
    );
    cr.scale.set(0.68, 1.7 + (i % 3) * 0.72, 0.68);
    cr.rotation.set((i - 2) * 0.2, i * 0.8, (i % 2 === 0 ? 1 : -1) * 0.16);
    group.add(cr);
  }
  group.add(caveLight);

  // Instanced wind-swaying hanging moss & ivy curtains draping over cave lip & waterfall buttress
  const vineGeo = new THREE.PlaneGeometry(1.35, 4.4, 1, 5);
  vineGeo.translate(0, -2.2, 0);
  const vineMat = new THREE.MeshStandardMaterial({
    map: textures.vineLeafMap,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.86,
    color: 0xffffff,
  });
  vineMat.onBeforeCompile = (shader) => {
    shader.uniforms.uVineTime = vineTimeUniform;
    shader.vertexShader = `uniform float uVineTime;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float droop = clamp(-transformed.y / 4.4, 0.0, 1.0);
      vec4 iwp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        iwp = instanceMatrix * iwp;
      #endif
      float breeze = sin(uVineTime * 1.4 + iwp.x * 0.4 + iwp.z * 0.3) * 0.35
                   + cos(uVineTime * 2.5 + iwp.x * 0.9) * 0.14;
      transformed.x += breeze * droop * droop;
      transformed.z += breeze * 0.55 * droop * droop;
      `
    );
    injectHeightFogIntoShader(shader, heightFog, 'vHfWorldPos', true);
  };
  vineMat.customProgramCacheKey = () => 'hanging_ivy_sway_v2';
  disposables.push(vineGeo, vineMat);

  const vineSpots: Array<[number, number, number, number, number]> = [];
  for (let i = 0; i < 12; i++) {
    vineSpots.push([
      cx - 1.2 + i * 0.98,
      config.waterLevel + 7.4 + (i % 3) * 0.85,
      cz + 6.9 - (i % 3) * 0.45,
      (i - 5) * 0.2,
      0.85 + (i % 3) * 0.26,
    ]);
  }
  for (let i = 0; i < 8; i++) {
    vineSpots.push([
      ex - 5.2 + i * 1.15,
      config.waterLevel + 10.2 + (i % 2) * 1.2,
      ez + 5.8 - (i % 3) * 0.7,
      (i - 3) * 0.26,
      0.95 + (i % 2) * 0.32,
    ]);
  }
  const vineInst = new THREE.InstancedMesh(vineGeo, vineMat, vineSpots.length);
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  vineSpots.forEach(([x, y, z, ry, sc], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sc, sc * (0.85 + (idx % 3) * 0.22), sc);
    dummy.updateMatrix();
    vineInst.setMatrixAt(idx, dummy.matrix);
    const t = 0.78 + (idx % 4) * 0.1;
    tint.setRGB(t * 0.88, t * 1.05, t * 0.82);
    vineInst.setColorAt(idx, tint);
  });
  vineInst.instanceMatrix.needsUpdate = true;
  if (vineInst.instanceColor) vineInst.instanceColor.needsUpdate = true;
  vineInst.computeBoundingSphere();
  group.add(vineInst);

  // Keep cave entrance cleanly walkable!
  const colliders: ObstacleCollider[] = [
    { x: cx - 5.8, z: cz - 1.2, radius: 3.4, height: 12, baseY: config.waterLevel },
    { x: cx + 7.2, z: cz - 3.6, radius: 2.8, height: 11, baseY: config.waterLevel },
    { x: ex, z: ez, radius: 6.2, height: 14, baseY: config.waterLevel },
  ];

  return {
    group,
    colliders,
    caveCenter,
    update: (time, sunDir) => {
      sunUniform.value.copy(sunDir);
      vineTimeUniform.value = time;
      caveLight.intensity = 3.0 + Math.sin(time * 2.1) * 0.55;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
