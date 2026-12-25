import * as THREE from 'three';
import type { WeatherType, WorldConfig } from '../types/world';
import { WORLD_LANDMARKS } from './biomes';
import type { HeightFogUniforms } from './heightFog';

export interface WaterAndSkySystem {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  bounceLight: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  nightFactor: number;
  setWakeTarget: (x: number, z: number, strength: number) => void;
  setAuroraActive: (active: boolean) => void;
  setVolumetricClouds: (enabled: boolean) => void;
  update: (
    time: number,
    timeOfDay: number,
    weather: WeatherType,
    sceneFog: THREE.FogExp2 | null,
    camForward?: THREE.Vector3,
    heightFog?: HeightFogUniforms
  ) => void;
  dispose: () => void;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform float uNightFactor;
  uniform float uCloudCoverage;
  uniform float uEnableClouds;
  uniform float uAurora;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.05 + vec2(3.1, 1.7);
      a *= 0.48;
    }
    return v;
  }

  // Henyey-Greenstein phase function for crisp volumetric cloud silver-lining scattering
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(0.001, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
  }

  void main() {
    vec3 d = normalize(vWorldDir);
    vec3 sDir = normalize(uSunDir);
    float y = max(d.y, 0.0);
    float horizonT = pow(1.0 - y, 2.35);
    vec3 sky = mix(uZenithColor, uHorizonColor, horizonT);

    // Rayleigh/Mie solar glow & crisp disc
    float sunDot = max(dot(d, sDir), 0.0);
    sky += uSunColor * pow(sunDot, 260.0) * (1.85 - uNightFactor * 1.35);
    sky += uSunColor * pow(sunDot, 12.0) * 0.34 * (1.0 - uNightFactor * 0.8);
    sky += uSunColor * pow(sunDot, 3.0) * 0.09 * (1.0 - uNightFactor * 0.75);

    // Subtle crisp stars at twilight & night
    if (uNightFactor > 0.08 && y > 0.04) {
      vec2 sp = floor(d.xz / (y + 0.35) * 140.0);
      float st = step(0.9965, hash(sp)) * smoothstep(0.04, 0.25, y);
      sky += vec3(0.88, 0.93, 1.0) * st * uNightFactor * 0.85;
    }

    // Living Aurora Borealis ribbons when all 3 Sun-Dial Beacons ignite
    if (uAurora > 0.01 && y > 0.08) {
      float wave = sin(d.x * 5.2 + uTime * 0.35 + fbm(d.xz * 2.1 + uTime * 0.08) * 3.8);
      float band = exp(-pow(abs(d.z + wave * 0.28 + 0.25) * 3.2, 2.0));
      float vert = smoothstep(0.08, 0.35, y) * (1.0 - smoothstep(0.55, 0.9, y));
      vec3 aurCol = mix(vec3(0.18, 0.92, 0.62), vec3(0.32, 0.56, 0.95), smoothstep(0.12, 0.58, y));
      sky += aurCol * band * vert * uAurora * (0.45 + 0.35 * sin(uTime * 0.8 + d.x * 4.0));
    }

    // 6-step Beer-Lambert raymarched volumetric cumulus clouds with silver-lining scattering
    if (uEnableClouds > 0.5 && y > 0.02) {
      float cloudAccum = 0.0;
      float lightAccum = 0.0;
      float phase = 0.65 + hgPhase(sunDot, 0.65) * 1.65;
      float threshold = 0.64 - uCloudCoverage * 0.25;
      for (int s = 0; s < 6; s++) {
        float hLayer = 0.13 + float(s) * 0.036;
        vec2 cuv = (d.xz / (y + hLayer)) * 1.15 + vec2(uTime * 0.012, uTime * 0.005);
        float n = fbm(cuv);
        // Sculpt flatter cloud bases and puffed cumulus tops
        float heightFrac = float(s) / 5.0;
        float shape = smoothstep(threshold, threshold + 0.22, n) * (0.58 + heightFrac * 0.56);
        float sunDens = fbm(cuv + sDir.xz * 0.14);
        float transmit = exp(-max(0.0, sunDens - (threshold - 0.08)) * 3.4);
        float powder = 1.0 - exp(-shape * 2.8);
        float alpha = shape * (1.0 - cloudAccum) * 0.42;
        cloudAccum += alpha;
        lightAccum += alpha * transmit * powder * phase;
        if (cloudAccum > 0.96) break;
      }
      cloudAccum *= smoothstep(0.03, 0.18, y);
      vec3 cShadow = mix(vec3(0.56, 0.65, 0.76), uZenithColor * 0.78, 0.28);
      vec3 cLit = mix(vec3(1.0, 0.99, 0.96), uSunColor * 1.24, pow(sunDot, 2.2) * 0.42);
      vec3 finalCloud = mix(cShadow, cLit, clamp(lightAccum * 2.65, 0.0, 1.0)) * mix(1.0, 0.24, uNightFactor);
      // Aerial perspective blends distant horizon clouds softly into sky haze
      float horizonBlend = smoothstep(0.03, 0.22, y);
      finalCloud = mix(uHorizonColor, finalCloud, 0.5 + 0.5 * horizonBlend);
      sky = mix(sky, finalCloud, clamp(cloudAccum * (0.92 + uCloudCoverage * 0.12), 0.0, 0.94));
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const WATER_VERT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uWake;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    float ripple = sin(wp.x * 0.72 + uTime * 1.8) * 0.035 + cos(wp.z * 0.85 - uTime * 1.5) * 0.028;
    float dWake = length(wp.xz - uWake.xy);
    float wakeRing = sin(dWake * 5.2 - uTime * 9.0) * exp(-dWake * 0.42) * uWake.z * 0.14;
    wp.y += ripple + wakeRing;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform float uRainIntensity;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSkyColor;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uWake;
  uniform sampler2D uFlowMap;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    // Dual-phase flow-map ripple advection across lake & plunge pool
    vec2 flowSample = texture2D(uFlowMap, vWorldPos.xz * 0.025 + vec2(0.0, uTime * 0.008)).rg * 2.0 - 1.0;
    float phase0 = fract(uTime * 0.18);
    float phase1 = fract(uTime * 0.18 + 0.5);
    float blend = abs((0.5 - phase0) / 0.5);

    vec2 p0 = vWorldPos.xz + flowSample * phase0 * 1.8;
    vec2 p1 = vWorldPos.xz + flowSample * phase1 * 1.8;

    float wA = sin(p0.x * 0.95 + uTime * 1.6 + p0.y * 0.42) + cos(p0.y * 1.15 - uTime * 1.35 - p0.x * 0.51);
    float wB = sin(p1.x * 0.95 + uTime * 1.6 + p1.y * 0.42) + cos(p1.y * 1.15 - uTime * 1.35 - p1.x * 0.51);
    float wMix = mix(wA, wB, blend);
    float w3 = sin((vWorldPos.x - vWorldPos.z) * 1.85 + uTime * 2.4);

    // Raindrop ripple perturbations during rain/storm
    vec2 cell = floor(vWorldPos.xz * 1.4);
    vec2 loc = fract(vWorldPos.xz * 1.4) - 0.5;
    float h = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    float phase = fract(uTime * 1.65 + h * 7.0);
    float dRain = length(loc);
    float rainRing = sin((dRain - phase * 0.45) * 42.0) * exp(-dRain * 7.0) * (1.0 - phase) * uRainIntensity;
    vec3 n = normalize(vec3((wMix * 0.5 + w3) * 0.055 + rainRing * 0.14, 1.0, (wMix * 0.45 - w3) * 0.055 + rainRing * 0.14));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.6);

    vec2 lakeRel = vec2(vWorldPos.x / 25.0, (vWorldPos.z + 20.0) / 21.0);
    float lakeR = length(lakeRel);
    float depthT = clamp((1.0 - lakeR) * 1.45, 0.0, 1.0);
    vec3 baseCol = mix(uShallowColor, uDeepColor, depthT);

    vec3 reflCol = uSkyColor * (0.85 + fresnel * 0.35);
    vec3 col = mix(baseCol, reflCol, clamp(fresnel * 0.78 + 0.14, 0.0, 0.92));

    // Crisp sun specular sparkle
    vec3 halfV = normalize(normalize(uSunDir) + viewDir);
    float spec = pow(max(dot(n, halfV), 0.0), 175.0);
    col += vec3(1.0, 0.95, 0.84) * spec * 1.65;

    // Animated shoreline, raindrop flecks & waterfall plunge foam
    float shoreFoam = smoothstep(0.84, 0.99, lakeR + sin(vWorldPos.x * 0.9 + uTime * 1.6) * 0.03);
    float dPool = length(vWorldPos.xz - vec2(-3.5, -43.5));
    float poolFoam = (1.0 - smoothstep(1.8, 7.6, dPool)) * (0.68 + 0.32 * sin(dPool * 3.1 - uTime * 4.8));
    float dWake = length(vWorldPos.xz - uWake.xy);
    float wakeFoam = smoothstep(0.35, 0.9, sin(dWake * 5.2 - uTime * 9.0)) * exp(-dWake * 0.5) * uWake.z;
    float foam = clamp(shoreFoam * 0.65 + poolFoam * 0.9 + wakeFoam * 0.75 + abs(rainRing) * 0.25, 0.0, 1.0);
    col = mix(col, vec3(0.92, 0.96, 0.98), foam * 0.76);

    float alpha = mix(0.68, 0.93, clamp(depthT * 0.6 + fresnel * 0.4 + foam * 0.35, 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createWaterAndSkySystem(
  config: WorldConfig,
  castShadows: boolean,
  flowMap: THREE.Texture | null = null
): WaterAndSkySystem {
  const group = new THREE.Group();
  group.name = 'WaterAndSkySystem';
  const disposables: Array<{ dispose: () => void }> = [];

  const sunDir = new THREE.Vector3(0.42, 0.68, -0.45).normalize();
  const sunColor = new THREE.Color(0xfff1d6);

  // Global Illumination multi-light rig:
  // 1) Shadow-casting directional sun with soft blurred PCFSoft penumbra
  // 2) Cool sky / warm earth HemisphereLight
  // 3) Unshadowed warm ground-bounce GI fill opposite the sun
  const hemiLight = new THREE.HemisphereLight(0x8bb6e6, 0x3b492e, 0.74);
  const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.55);
  sunLight.castShadow = castShadows;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.radius = 4.5; // Blurred soft shadow edges
  const d = 58;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 220;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.035;

  // Simulated indirect sunlight bounce off meadow/limestone into cliff undersides & column shadows
  const bounceLight = new THREE.DirectionalLight(0xb8c89c, 0.42);
  bounceLight.castShadow = false;
  bounceLight.position.set(-45, -18, 38);
  group.add(hemiLight, sunLight, sunLight.target, bounceLight);

  // Sky Dome
  const skyGeo = new THREE.SphereGeometry(380, 36, 22);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uZenithColor: { value: new THREE.Color(0x28568f) },
      uHorizonColor: { value: new THREE.Color(0xa6c4db) },
      uSunColor: { value: new THREE.Color(0xffe6b8) },
      uNightFactor: { value: 0 },
      uCloudCoverage: { value: 0.45 },
      uEnableClouds: { value: 1 },
      uAurora: { value: 0 },
    },
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.name = 'SkyDome';
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // Fallback blank flow texture if none supplied
  const fallbackFlow = flowMap ? null : new THREE.DataTexture(new Uint8Array([128, 24, 128, 255]), 1, 1);
  if (fallbackFlow) {
    fallbackFlow.needsUpdate = true;
    disposables.push(fallbackFlow);
  }
  const activeFlowTex = flowMap ?? fallbackFlow!;

  // Mirror Lake Water Plane
  const lakeGeo = new THREE.PlaneGeometry(58, 50, 52, 46);
  lakeGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uRainIntensity: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uSkyColor: { value: new THREE.Color(0x88b4da) },
      uDeepColor: { value: new THREE.Color(0x0d2e3a) },
      uShallowColor: { value: new THREE.Color(0x246268) },
      uWake: { value: new THREE.Vector3(0, -20, 0) },
      uFlowMap: { value: activeFlowTex },
    },
  });
  const lakeMesh = new THREE.Mesh(lakeGeo, waterMat);
  lakeMesh.position.set(WORLD_LANDMARKS.lakeCenter.x, config.waterLevel, WORLD_LANDMARKS.lakeCenter.z);
  lakeMesh.name = 'MirrorLakeWater';
  group.add(lakeMesh);
  disposables.push(lakeGeo, waterMat);

  // Dual-Layer Flow-Map Waterfall Curtain (inner dense sheet + outer aerated veil)
  const fallsGeo = new THREE.PlaneGeometry(7.4, 20.0, 14, 22);
  const posAttr = fallsGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const py = posAttr.getY(i);
    const px = posAttr.getX(i);
    const t = (10.0 - py) / 20.0;
    const billow = Math.sin(px * 0.9) * 0.25 * t;
    posAttr.setZ(i, t * t * 4.1 + billow);
  }
  fallsGeo.computeVertexNormals();

  const makeFallsMaterial = (opacityBoost: number, flowSpeed: number) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uFlowMap: { value: activeFlowTex },
        uOpacityBoost: { value: opacityBoost },
        uFlowSpeed: { value: flowSpeed },
        uSunColor: { value: new THREE.Color(0xfff0d0) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uFlowMap;
        uniform float uOpacityBoost;
        uniform float uFlowSpeed;
        uniform vec3 uSunColor;
        varying vec2 vUv;

        float ribbonNoise(vec2 uv) {
          float s1 = sin(uv.x * 34.0 + sin(uv.y * 10.0) * 1.6) * 0.5 + 0.5;
          float s2 = cos(uv.x * 19.0 - uv.y * 15.0) * 0.5 + 0.5;
          float s3 = sin(uv.x * 52.0 + uv.y * 22.0) * 0.5 + 0.5;
          return s1 * 0.48 + s2 * 0.34 + s3 * 0.18;
        }

        void main() {
          // True dual-phase flow map advection (zero seam reset!)
          vec2 flow = texture2D(uFlowMap, vUv).rg * 2.0 - 1.0;
          float cycle = uTime * uFlowSpeed;
          float f0 = fract(cycle);
          float f1 = fract(cycle + 0.5);
          float blend = abs((0.5 - f0) / 0.5);

          vec2 uv0 = vUv + flow * f0 * 0.58 + vec2(0.0, f0 * 0.92);
          vec2 uv1 = vUv + flow * f1 * 0.58 + vec2(0.0, f1 * 0.92);
          float n0 = ribbonNoise(uv0);
          float n1 = ribbonNoise(uv1);
          float sheet = mix(n0, n1, blend);

          float edgeFade = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
          float crestFoam = smoothstep(0.84, 0.99, vUv.y) * 0.72;
          float plungeMist = smoothstep(0.32, 0.0, vUv.y) * 0.95;

          vec3 waterTint = vec3(0.32, 0.60, 0.74);
          vec3 foamTint = mix(vec3(0.95, 0.98, 1.0), uSunColor, 0.18);
          vec3 col = mix(waterTint, foamTint, clamp(sheet * 0.78 + crestFoam + plungeMist, 0.0, 1.0));
          float alpha = edgeFade * clamp((0.42 + sheet * 0.42 + plungeMist * 0.32 + crestFoam * 0.25) * uOpacityBoost, 0.0, 0.92);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

  const fallsMat = makeFallsMaterial(1.0, 0.62);
  const fallsVeilMat = makeFallsMaterial(0.45, 0.42);
  const fallsMesh = new THREE.Mesh(fallsGeo, fallsMat);
  fallsMesh.position.set(WORLD_LANDMARKS.waterfallTop.x, config.waterLevel + 9.4, WORLD_LANDMARKS.waterfallTop.z + 6.4);
  const fallsVeil = new THREE.Mesh(fallsGeo, fallsVeilMat);
  fallsVeil.position.set(WORLD_LANDMARKS.waterfallTop.x, config.waterLevel + 9.5, WORLD_LANDMARKS.waterfallTop.z + 6.95);
  fallsVeil.scale.set(1.08, 1.0, 1.0);
  group.add(fallsMesh, fallsVeil);
  disposables.push(fallsGeo, fallsMat, fallsVeilMat);

  // Subtle 3D volumetric sunbeam shafts slanting through the valley toward Mirror Lake & Sanctuary
  const shaftGeo = new THREE.ConeGeometry(4.2, 24, 16, 1, true);
  shaftGeo.translate(0, -12, 0);
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0xffe6b0) },
      uOpacity: { value: 0.026 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormalV = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        float rim = abs(dot(normalize(vNormalV), normalize(vViewPos)));
        float edge = pow(rim, 2.2);
        float vertical = smoothstep(0.0, 0.45, vUv.y) * (1.0 - smoothstep(0.65, 0.96, vUv.y));
        float a = edge * vertical * uOpacity;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });
  const shaftSpots: Array<[number, number, number]> = [
    [-22.0, 20.0, 10.0], // Sanctuary arch sunbeam
    [-3.5, 21.0, -39.0], // Waterfall mist sunbeam
    [16.0, 20.0, -10.0], // Mirror Lake footbridge beam
  ];
  const shafts: THREE.Mesh[] = shaftSpots.map(([sx, sy, sz]) => {
    const m = new THREE.Mesh(shaftGeo, shaftMat);
    m.position.set(sx, sy, sz);
    group.add(m);
    return m;
  });
  disposables.push(shaftGeo, shaftMat);

  let wakeStrength = 0;
  let auroraTarget = 0;
  let auroraCurrent = 0;
  let nightFactor = 0;
  const warmHazeColor = new THREE.Color(0xffd9a0);
  const upVec = new THREE.Vector3(0, -1, 0);
  const shaftDir = new THREE.Vector3();

  return {
    group,
    sunLight,
    hemiLight,
    bounceLight,
    sunDir,
    sunColor,
    get nightFactor() { return nightFactor; },
    setWakeTarget: (x, z, strength) => {
      waterMat.uniforms.uWake.value.x = x;
      waterMat.uniforms.uWake.value.y = z;
      wakeStrength = Math.max(wakeStrength, strength);
    },
    setAuroraActive: (active) => {
      auroraTarget = active ? 1 : 0;
    },
    setVolumetricClouds: (enabled) => {
      skyMat.uniforms.uEnableClouds.value = enabled ? 1 : 0;
    },
    update: (time, timeOfDay, weather, sceneFog, camForward, heightFog) => {
      skyMat.uniforms.uTime.value = time;
      waterMat.uniforms.uTime.value = time;
      fallsMat.uniforms.uTime.value = time;
      fallsVeilMat.uniforms.uTime.value = time;

      wakeStrength = Math.max(0, wakeStrength - 0.015);
      waterMat.uniforms.uWake.value.z = wakeStrength;
      auroraCurrent += (auroraTarget - auroraCurrent) * 0.03;

      // Sun arc from 0..24h
      const ang = ((timeOfDay - 6) / 12) * Math.PI;
      sunDir.set(Math.cos(ang) * 0.72, Math.sin(ang), -0.45).normalize();
      if (sunDir.y < -0.25) sunDir.y = -0.25;
      skyMat.uniforms.uSunDir.value.copy(sunDir);
      waterMat.uniforms.uSunDir.value.copy(sunDir);

      sunLight.position.copy(sunDir).multiplyScalar(92);
      sunLight.target.position.set(0, 0, -4);
      bounceLight.position.set(-sunDir.x * 55, Math.max(-24, -sunDir.y * 22), -sunDir.z * 55);

      const elev = Math.max(0, Math.min(1, sunDir.y * 1.4));
      nightFactor = 1 - Math.max(0, Math.min(1, (sunDir.y + 0.12) * 3.8));
      const golden = Math.max(0, 1 - Math.abs(sunDir.y - 0.12) * 3.5) * (1 - nightFactor * 0.5);
      const stormy = weather === 'storm' ? 0.72 : weather === 'rain' ? 0.45 : weather === 'fog' ? 0.35 : 0;

      skyMat.uniforms.uAurora.value = auroraCurrent * Math.max(0.28, nightFactor * 1.0);
      skyMat.uniforms.uNightFactor.value = nightFactor;
      skyMat.uniforms.uCloudCoverage.value = weather === 'storm' ? 0.88 : weather === 'rain' ? 0.72 : weather === 'fog' ? 0.62 : 0.44;

      const zenith = skyMat.uniforms.uZenithColor.value as THREE.Color;
      const horizon = skyMat.uniforms.uHorizonColor.value as THREE.Color;
      const sunCol = skyMat.uniforms.uSunColor.value as THREE.Color;

      zenith.setRGB(
        THREE.MathUtils.lerp(0.04, 0.14, elev) * (1 - stormy * 0.38),
        THREE.MathUtils.lerp(0.07, 0.39, elev) * (1 - stormy * 0.34),
        THREE.MathUtils.lerp(0.16, 0.78, elev) * (1 - stormy * 0.24)
      );
      horizon.setRGB(
        THREE.MathUtils.lerp(0.09, 0.64, elev) + golden * 0.26 - stormy * 0.20,
        THREE.MathUtils.lerp(0.13, 0.79, elev) + golden * 0.08 - stormy * 0.20,
        THREE.MathUtils.lerp(0.24, 0.94, elev) - golden * 0.16 - stormy * 0.14
      );
      sunCol.setRGB(1.0, THREE.MathUtils.lerp(0.66, 0.92, elev), THREE.MathUtils.lerp(0.42, 0.76, elev));
      sunColor.copy(sunCol);
      fallsMat.uniforms.uSunColor.value.copy(sunCol);
      fallsVeilMat.uniforms.uSunColor.value.copy(sunCol);

      const rainLvl = weather === 'storm' ? 1.0 : weather === 'rain' ? 0.6 : 0.0;
      waterMat.uniforms.uRainIntensity.value = rainLvl;
      const lightningPulse =
        weather === 'storm' ? Math.pow(Math.max(0, Math.sin(time * 0.82) * Math.sin(time * 3.7)), 14) : 0;

      sunLight.color.copy(sunCol);
      sunLight.intensity = (0.4 + elev * 2.85) * (1 - stormy * 0.5) + lightningPulse * 4.5;
      hemiLight.intensity = 0.26 + elev * 0.36 + auroraCurrent * 0.12 + lightningPulse * 1.4;
      hemiLight.color.copy(horizon);
      hemiLight.groundColor.setRGB(0.21, 0.26, 0.15);

      // Indirect warm GI bounce scales gently with sunlight elevation
      bounceLight.intensity = (0.14 + elev * 0.38) * (1 - stormy * 0.45);
      bounceLight.color.setRGB(0.66 + golden * 0.18, 0.74 + golden * 0.06, 0.58 - golden * 0.1);

      waterMat.uniforms.uSkyColor.value.copy(horizon);

      // Orient volumetric sunbeam cones along incoming sun rays
      shaftDir.copy(sunDir).negate().normalize();
      for (const sh of shafts) {
        sh.quaternion.setFromUnitVectors(upVec, shaftDir);
      }
      shaftMat.uniforms.uColor.value.copy(sunCol);
      shaftMat.uniforms.uOpacity.value = Math.max(0, (0.022 + golden * 0.026) * (1 - nightFactor) * (1 - stormy * 0.8));

      const sunFacing = camForward ? Math.max(0, camForward.dot(sunDir)) : 0;
      if (sceneFog) {
        sceneFog.color.lerpColors(horizon, warmHazeColor, sunFacing * 0.35 * (1 - nightFactor * 0.85));
        sceneFog.density = weather === 'fog' ? 0.0085 : weather === 'storm' ? 0.0062 : weather === 'rain' ? 0.0044 : 0.0026;
      }

      if (heightFog) {
        heightFog.uHeightFogColor.value.lerpColors(horizon, warmHazeColor, (0.18 + golden * 0.35 + sunFacing * 0.22) * (1 - nightFactor * 0.85));
        heightFog.uHeightFogBaseY.value = config.waterLevel + 0.35;
        heightFog.uHeightFogFalloff.value = weather === 'fog' ? 0.085 : 0.155;
        heightFog.uHeightFogDensity.value = weather === 'fog' ? 0.028 : weather === 'storm' ? 0.017 : weather === 'rain' ? 0.013 : 0.0105;
        heightFog.uHeightFogMaxOpacity.value = weather === 'fog' ? 0.78 : 0.54;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
