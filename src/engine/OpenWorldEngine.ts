import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { WildernessAudio } from '../simulation/audio';
import { WorldSimulationBridge } from '../simulation/bridge/WorldSimulationBridge';
import {
  computeBearingDeg,
  computeCompassHeadingDeg,
  stepGliderPhysics,
  trySkipStoneOnWater,
  type SkippingStoneBody,
} from '../simulation/funMechanics';
import { createNpcRenderer, type NpcRendererSystem } from '../simulation/npcRenderer';
import { createPlayerRig, type PlayerRig } from '../simulation/player';
import { SeededRNG } from '../simulation/rng';
import { createWildlifeSystem, type WildlifeSystem } from '../simulation/wildlife';
import {
  DEFAULT_WORLD_CONFIG,
  QUALITY_PRESETS,
  type ActiveBuffs,
  type CameraMode,
  type GamePhase,
  type GraphicsSettings,
  type HudSnapshot,
  type LandmarkMarker,
  type PlayerInventory,
  type PlayerVitals,
  type SaveGameData,
  type SeasonType,
  type WeatherType,
  type WorldConfig,
} from '../types/world';
import { createArchitectureSystem, type ArchitectureSystem } from '../world/architecture';
import { getBiomeLabel, getLakeDistance, groundHeightAt, sampleTerrain, WORLD_LANDMARKS } from '../world/biomes';
import { buildHorizonRing, buildTerrainChunkGeometry, segmentsForLod, type TerrainChunk } from '../world/chunks';
import { ColorGradingShader } from '../world/colorGrading';
import { createFloraSystem, type FloraSystem } from '../world/flora';
import { GodRaysShader } from '../world/godRaysPass';
import { createHeightFogUniforms, injectHeightFogIntoShader, type HeightFogUniforms } from '../world/heightFog';
import { createLandmarksSystem, type LandmarksSystem } from '../world/landmarks';
import { createProceduralTextures, type ProceduralTextureBundle } from '../world/proceduralAssets';
import { createSdfLandformSystem, type ObstacleCollider, type SdfLandformSystem } from '../world/sdfLandforms';
import { VerdantSSAOShader } from '../world/ssaoPass';
import { createPlayerStructuresSystem, type PlayerStructuresSystem } from '../world/structures';
import { createWaterAndSkySystem, type WaterAndSkySystem } from '../world/waterAndSky';
import { createWeatherAndParticlesSystem, type WeatherAndParticlesSystem } from '../world/weatherAndParticles';

const SAVE_KEY = 'verdant_reach_save_v2';

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class OpenWorldEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private config: WorldConfig = { ...DEFAULT_WORLD_CONFIG };
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envTexture: THREE.Texture | null = null;

  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private depthPreTarget: THREE.WebGLRenderTarget | null = null;
  private depthOverrideMat = new THREE.MeshBasicMaterial();
  private ssaoPass: ShaderPass | null = null;
  private godRaysPass: ShaderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private colorGradingPass: ShaderPass | null = null;
  private heightFog: HeightFogUniforms = createHeightFogUniforms();

  private textures: ProceduralTextureBundle;
  private terrainMat: THREE.MeshStandardMaterial;
  private terrainNormalMat = new THREE.MeshNormalMaterial();
  private terrainBiomeMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  private terrainWetnessUniform = { value: 0.0 };
  private terrainWaterLevelUniform = { value: DEFAULT_WORLD_CONFIG.waterLevel };
  private terrainGroup = new THREE.Group();
  private chunks = new Map<string, TerrainChunk>();
  private horizonMesh: THREE.Mesh | null = null;

  private waterSky: WaterAndSkySystem;
  private sdfLandforms: SdfLandformSystem;
  private architecture: ArchitectureSystem;
  private landmarks: LandmarksSystem;
  private flora: FloraSystem;
  private weatherParticles: WeatherAndParticlesSystem;
  private playerRig: PlayerRig;
  private wildlife: WildlifeSystem;
  private npcRenderer: NpcRendererSystem;
  private structuresSys: PlayerStructuresSystem;
  private placedStructures: import('../types/world').PlacedStructure[] = [];
  private bridge: WorldSimulationBridge;
  private audio = new WildernessAudio();
  private colliders: ObstacleCollider[] = [];

  // Thrown skipping stones
  private stoneMeshes: Array<{ mesh: THREE.Mesh; body: SkippingStoneBody }> = [];
  private stoneGeo = new THREE.DodecahedronGeometry(0.11, 0);
  private stoneMat: THREE.MeshStandardMaterial;

  // State
  private simRng = new SeededRNG(DEFAULT_WORLD_CONFIG.seed + 404);
  private phase: GamePhase = 'title';
  private outcome: HudSnapshot['outcome'] = 'none';
  private cameraMode: CameraMode = 'third';
  private settings: GraphicsSettings;
  private season: SeasonType = 'summer';
  private weather: WeatherType = 'clear';
  private timeOfDay = 9.4; // Crisp morning light illuminating the valley
  private dayCount = 1;
  private campfireLit = true;
  private torchActive = false;
  private isGliding = false;
  private auroraActive = false;
  private elapsedSeconds = 0;
  private stonesSkippedBest = 0;

  private playerPos = new THREE.Vector3(WORLD_LANDMARKS.spawn.x, 2.35, WORLD_LANDMARKS.spawn.z);
  private playerVel = new THREE.Vector3();
  private camYaw = 0.05; // Facing North (-Z) straight toward Hearth Clearing, Lake, Waterfall & Sanctuary/Tower
  private camPitch = -0.14;
  private grounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private landingImpulse = 0;
  private cameraShake = 0;
  private hitstopTimer = 0;
  private noiseLevel = 0;
  private stepAccum = 0;
  private simTime = 0;

  private vitals: PlayerVitals = {
    health: 100,
    maxHealth: 100,
    stamina: 100,
    maxStamina: 100,
    warmth: 92,
    maxWarmth: 100,
    hunger: 94,
    maxHunger: 100,
  };
  private inventory: PlayerInventory = {
    stones: 8,
    berries: 3,
    mushrooms: 1,
    herbs: 1,
    wood: 2,
  };
  private buffs: ActiveBuffs = {
    featherLeapTimer: 0,
    coldImmunityTimer: 0,
    solarStrideUnlocked: false,
  };

  private statusMessage: string | null = null;
  private statusTimer = 0;
  private npcDialogue: HudSnapshot['npcDialogue'] = null;
  private dialogueTimer = 0;
  private lastBridgeStats = { activeHighNpcs: 0, activeMediumNpcs: 0, totalWorldPopulation: 0, lastStepMs: 0 };

  // Input tracking
  private heldKeys = new Set<string>();
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Frame loop & telemetry
  private frameId = 0;
  private isTimeoutFrame = false;
  private disposed = false;
  private lastFrameTs = 0;
  private hudEmitAccum = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private frameTimesMs: number[] = [];
  private avgFrameMs = 16.7;
  private p99FrameMs = 16.7;
  private thunderTimer = 4.5;

  // Scratch objects (zero GC in loop)
  private readonly _camDesired = new THREE.Vector3();
  private readonly _camLook = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _camForward = new THREE.Vector3();
  private readonly _sunProj = new THREE.Vector3();

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareGl();

    this.settings = {
      preset: this.isSoftwareGl ? 'low' : 'high',
      enableShadows: !this.isSoftwareGl,
      enablePostProcessing: !this.isSoftwareGl,
      enableSSAO: !this.isSoftwareGl,
      enableVolumetricClouds: true,
      fov: 62,
      shaderDebug: 'none',
      masterVolume: 0.75,
      ambientVolume: 0.65,
      sfxVolume: 0.85,
      muted: false,
    };

    const w = Math.max(320, container.clientWidth || window.innerWidth);
    const h = Math.max(240, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.settings.enableShadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x9cbcd6, 0.0044);

    this.camera = new THREE.PerspectiveCamera(this.settings.fov, w / h, 0.2, 650);

    // Bootstrap procedural PMREM immediately, then swap to local outdoor HDR environment (/hdr/sky.hdr)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    new HDRLoader().load(
      '/hdr/sky.hdr',
      (hdr) => {
        if (this.disposed) {
          hdr.dispose();
          pmrem.dispose();
          return;
        }
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const prev = this.envTexture;
        this.envTexture = pmrem.fromEquirectangular(hdr).texture;
        this.scene.environment = this.envTexture;
        // Rotate until the HDR's sun roughly matches the sun in waterAndSky.ts
        this.scene.environmentRotation.y = 0;
        prev?.dispose();
        hdr.dispose();
        pmrem.dispose();
      },
      undefined,
      (err) => {
        pmrem.dispose();
        console.warn('HDR environment failed to load, continuing without it', err);
      }
    );

    // Procedural PBR textures
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.stoneMat = new THREE.MeshStandardMaterial({
      map: this.textures.strataRockMap,
      normalMap: this.textures.rockNormalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.84,
      envMapIntensity: 0.45,
    });

    // Triplanar cliff strata + anti-tiled meadow detail + gravel shoreline + rain-slick puddle terrain shader
    this.terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.textures.grassDetailMap,
      normalMap: this.textures.terrainNormalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.34,
    });
    this.terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uRockTex = { value: this.textures.strataRockMap };
      shader.uniforms.uTerrainWetness = this.terrainWetnessUniform;
      shader.uniforms.uWaterLevel = this.terrainWaterLevelUniform;
      shader.vertexShader =
        `varying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `
        #include <worldpos_vertex>
        vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
        `
      );
      shader.fragmentShader =
        `uniform sampler2D uRockTex;\nuniform float uTerrainWetness;\nuniform float uWaterLevel;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNormal;\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #include <map_fragment>
        // Dual-scale rotated overlay breaks repeating tiles across wide meadows
        vec2 uvRot = vec2(
          vTerrainWorldPos.x * 0.031 - vTerrainWorldPos.z * 0.024,
          vTerrainWorldPos.x * 0.024 + vTerrainWorldPos.z * 0.031
        );
        vec4 macroGrass = texture2D(map, uvRot);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.76 + macroGrass.rgb * 0.46), 0.55);
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec3 wn = normalize(vTerrainWorldNormal);
        float slopeRock = (1.0 - smoothstep(0.58, 0.84, wn.y)) * smoothstep(4.8, 7.8, vTerrainWorldPos.y);
        vec3 bw = pow(abs(wn), vec3(4.0));
        bw /= max(bw.x + bw.y + bw.z, 0.001);
        vec3 rockFine = texture2D(uRockTex, vTerrainWorldPos.zy * 0.052).rgb * bw.x
                      + texture2D(uRockTex, vTerrainWorldPos.xz * 0.052).rgb * bw.y
                      + texture2D(uRockTex, vTerrainWorldPos.xy * 0.052).rgb * bw.z;
        vec3 rockMacro = texture2D(uRockTex, vTerrainWorldPos.zy * 0.017 + 0.31).rgb * bw.x
                       + texture2D(uRockTex, vTerrainWorldPos.xz * 0.017 + 0.31).rgb * bw.y
                       + texture2D(uRockTex, vTerrainWorldPos.xy * 0.017 + 0.31).rgb * bw.z;
        vec3 rockCol = mix(rockFine, rockMacro, 0.42);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockCol * 0.90, slopeRock * 0.88);

        float gravelBand = (1.0 - smoothstep(uWaterLevel + 0.08, uWaterLevel + 1.4, vTerrainWorldPos.y)) * smoothstep(0.76, 0.96, wn.y);
        float pebble = fract(sin(dot(floor(vTerrainWorldPos.xz * 6.5), vec2(12.9898, 78.233))) * 43758.5453);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.29, 0.25) * (0.8 + pebble * 0.36), gravelBand * 0.55);

        float puddleMask = smoothstep(0.94, 0.995, wn.y) * smoothstep(uWaterLevel + 0.45, uWaterLevel + 4.0, vTerrainWorldPos.y);
        diffuseColor.rgb *= mix(1.0, 0.78, puddleMask * uTerrainWetness * 0.55);
        `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        float flatPuddle = smoothstep(0.94, 0.995, normalize(vTerrainWorldNormal).y);
        float shoreWet = 1.0 - smoothstep(uWaterLevel - 0.1, uWaterLevel + 1.25, vTerrainWorldPos.y);
        roughnessFactor = mix(roughnessFactor, 0.26, clamp(shoreWet * 0.72 + flatPuddle * uTerrainWetness * 0.65, 0.0, 0.8));
        `
      );
      injectHeightFogIntoShader(shader, this.heightFog, 'vTerrainWorldPos', false);
    };
    this.terrainMat.customProgramCacheKey = () => 'terrain_triplanar_wet_hf_v4';

    const castShadows = !this.isSoftwareGl && this.settings.enableShadows;
    this.terrainGroup.name = 'TerrainGroup';
    this.scene.add(this.terrainGroup);

    // Core world subsystems sharing heightFog uniforms and flowMap texture
    this.waterSky = createWaterAndSkySystem(this.config, castShadows, this.textures.waterfallFlowMap);
    this.sdfLandforms = createSdfLandformSystem(this.config, this.textures, castShadows, this.heightFog);
    this.architecture = createArchitectureSystem(this.config, this.textures, castShadows, this.heightFog);
    this.landmarks = createLandmarksSystem(this.config, this.textures, castShadows);
    this.flora = createFloraSystem(this.config, this.season, this.textures, castShadows, this.heightFog);
    this.weatherParticles = createWeatherAndParticlesSystem(this.config.seed, this.textures);
    this.playerRig = createPlayerRig(this.textures, castShadows);
    this.wildlife = createWildlifeSystem(this.config, this.textures, castShadows);
    this.npcRenderer = createNpcRenderer(this.textures, castShadows);
    this.structuresSys = createPlayerStructuresSystem(this.textures, castShadows);

    this.bridge = new WorldSimulationBridge(this.config.seed, {
      sampleTerrain: (x, z) => sampleTerrain(x, z, this.config, this.season),
      groundHeightAt: (x, z) => groundHeightAt(x, z, this.config),
      getWaterLevel: () => this.config.waterLevel,
    });

    this.scene.add(
      this.waterSky.group,
      this.sdfLandforms.group,
      this.architecture.group,
      this.landmarks.group,
      this.flora.group,
      this.weatherParticles.group,
      this.playerRig.root,
      this.wildlife.group,
      this.npcRenderer.group,
      this.structuresSys.group
    );

    this.rebuildTerrain();
    this.rebuildColliders();
    this.playerPos.y = groundHeightAt(this.playerPos.x, this.playerPos.z, this.config);
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.camYaw;

    // Post-processing only on hardware GPUs
    if (!this.isSoftwareGl && this.settings.enablePostProcessing) {
      this.setupPostProcessing(w, h);
    }

    this.waterSky.update(0, this.timeOfDay, this.weather, this.scene.fog as THREE.FogExp2, this._camForward, this.heightFog);
    this.npcRenderer.sync(this.bridge.getNpcs(), 0);
    this.updateCamera(1.0);

    // Pre-compile shaders on hardware GPUs to prevent first-move stutter
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.lastFrameTs = performance.now();
    this.scheduleNextFrame();
  }

  private rebuildColliders(): void {
    this.colliders = [
      ...this.sdfLandforms.colliders,
      ...this.architecture.colliders,
      ...this.landmarks.colliders,
      ...this.flora.colliders,
      ...this.structuresSys.colliders,
    ];
  }

  private rebuildTerrain(): void {
    for (const ch of this.chunks.values()) {
      this.terrainGroup.remove(ch.mesh);
      ch.mesh.geometry.dispose();
    }
    this.chunks.clear();
    if (this.horizonMesh) {
      this.terrainGroup.remove(this.horizonMesh);
      this.horizonMesh.geometry.dispose();
      this.horizonMesh = null;
    }

    const preset = this.settings.preset;
    const res = QUALITY_PRESETS[preset].chunkResolution;
    const mat = this.activeTerrainMaterial();
    const r = this.config.chunkViewRadius;
    for (let cz = -r; cz <= r; cz++) {
      for (let cx = -r; cx <= r; cx++) {
        const dist = Math.hypot(cx, cz);
        const lod: 0 | 1 | 2 = dist <= 1.5 ? 0 : dist <= 2.6 ? 1 : 2;
        const baseSegs = segmentsForLod(lod);
        const segs =
          preset === 'high' || preset === 'ultra'
            ? baseSegs
            : Math.min(baseSegs, lod === 0 ? res : lod === 1 ? Math.max(12, Math.floor(res * 0.65)) : 10);
        const geo = buildTerrainChunkGeometry(cx, cz, this.config.chunkSize, segs, this.config, this.season);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(cx * this.config.chunkSize, 0, cz * this.config.chunkSize);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        this.terrainGroup.add(mesh);
        this.chunks.set(`${cx},${cz}`, { key: `${cx},${cz}`, cx, cz, lod: segs, mesh });
      }
    }

    this.horizonMesh = buildHorizonRing(this.config, this.season, mat);
    this.terrainGroup.add(this.horizonMesh);
  }

  private activeTerrainMaterial(): THREE.Material {
    if (this.settings.shaderDebug === 'normals') return this.terrainNormalMat;
    if (this.settings.shaderDebug === 'biomes') return this.terrainBiomeMat;
    this.terrainMat.wireframe = this.settings.shaderDebug === 'wireframe';
    return this.terrainMat;
  }

  private setupPostProcessing(w: number, h: number): void {
    this.disposePostProcessing();
    // 4x multisampled HDR buffer restores antialiasing inside EffectComposer on hardware WebGL2
    this.composerTarget = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    const depthTex = new THREE.DepthTexture(Math.max(160, Math.floor(w * 0.5)), Math.max(120, Math.floor(h * 0.5)));
    depthTex.type = THREE.UnsignedIntType;
    this.depthPreTarget = new THREE.WebGLRenderTarget(depthTex.image.width, depthTex.image.height, {
      depthBuffer: true,
      depthTexture: depthTex,
    });

    const presetCfg = QUALITY_PRESETS[this.settings.preset];
    this.composer = new EffectComposer(this.renderer, this.composerTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.ssaoPass = new ShaderPass(VerdantSSAOShader);
    this.ssaoPass.uniforms.tDepth.value = this.depthPreTarget.depthTexture;
    this.ssaoPass.uniforms.uResolution.value.set(w, h);
    this.ssaoPass.enabled = !this.isSoftwareGl && presetCfg.enableSSAO && this.settings.enableSSAO;
    this.composer.addPass(this.ssaoPass);

    // Volumetric screen-space sun shafts / God Rays before bloom & tone mapping
    this.godRaysPass = new ShaderPass(GodRaysShader);
    this.godRaysPass.enabled = !this.isSoftwareGl && presetCfg.enablePostProcessing;
    this.composer.addPass(this.godRaysPass);

    // Half-resolution HDR bloom keeps 60 fps while blooming lanterns, campfire, crystals & beacons crisply
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(160, Math.floor(w * 0.5)), Math.max(120, Math.floor(h * 0.5))),
      0.34,
      0.52,
      0.98
    );
    this.composer.addPass(this.bloomPass);
    // Tone mapping and sRGB encoding happen here before display-space cinematic grading
    this.composer.addPass(new OutputPass());

    this.colorGradingPass = new ShaderPass(ColorGradingShader);
    this.composer.addPass(this.colorGradingPass);
  }

  private disposePostProcessing(): void {
    this.composer?.dispose();
    this.composerTarget?.dispose();
    this.depthPreTarget?.dispose();
    this.composer = null;
    this.composerTarget = null;
    this.depthPreTarget = null;
    this.ssaoPass = null;
    this.godRaysPass = null;
    this.bloomPass = null;
    this.colorGradingPass = null;
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => {
        if (!this.disposed) {
          this.isTimeoutFrame = false;
          this.frameId = requestAnimationFrame(this.tick);
        }
      });
    } else {
      this.isTimeoutFrame = false;
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.isTimeoutFrame = true;
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.isTimeoutFrame = true;
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimeoutFrame = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimeoutFrame = true;
    this.frameId = window.setTimeout(poll, 6);
  }

  private tick = (now: number): void => {
    if (this.disposed) return;
    const rawDt = Math.max(0.001, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;
    const dt = Math.min(rawDt, 0.05);

    this.fpsSamples++;
    this.fpsTimer += rawDt;
    this.frameTimesMs.push(rawDt * 1000);
    if (this.frameTimesMs.length > 90) this.frameTimesMs.shift();
    if (this.fpsTimer >= 0.5) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsTimer);
      if (this.frameTimesMs.length > 0) {
        const sum = this.frameTimesMs.reduce((a, b) => a + b, 0);
        this.avgFrameMs = sum / this.frameTimesMs.length;
        const sorted = [...this.frameTimesMs].sort((a, b) => a - b);
        this.p99FrameMs = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
      }
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    if (this.phase === 'title') {
      this.simTime += dt;
      this.camera.getWorldDirection(this._camForward);
      this.waterSky.update(this.simTime, this.timeOfDay, this.weather, this.scene.fog as THREE.FogExp2, this._camForward, this.heightFog);
      this.landmarks.update(this.simTime, dt);
      this.architecture.update(this.simTime, this.waterSky.nightFactor);
      this.sdfLandforms.update(this.simTime, this.waterSky.sunDir);
      this.flora.update(this.simTime, this.waterSky.sunDir, this.weather === 'storm' ? 1.5 : 0.65);
      this.weatherParticles.update(dt, this.simTime, this.playerPos, this.weather, this.season, this.campfireLit);
      this.playerRig.updateAnimation({
        dt,
        time: this.simTime,
        speed: 0,
        isSprinting: false,
        isCrouching: false,
        isGrounded: true,
        isSwimming: false,
        holdingStone: false,
        torchActive: this.torchActive,
        windStrength: 0.5,
        sunDir: this.waterSky.sunDir,
      });
      this.updateTitleCamera(this.simTime);
    } else if (this.phase === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.stepSimulation(dt);
      }
      this.updateCamera(dt);
    }

    this.renderFrame();

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.12) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  };

  private renderFrame(): void {
    if (this.composer && !this.isSoftwareGl && this.settings.enablePostProcessing) {
      if (this.godRaysPass?.enabled) {
        this._sunProj.copy(this.waterSky.sunDir).multiplyScalar(320).project(this.camera);
        const forwardDot = this._camForward.dot(this.waterSky.sunDir);
        const sunVis = Math.max(0, Math.min(1, (forwardDot + 0.15) * 1.4));
        const stormDamp = this.weather === 'storm' ? 0.15 : this.weather === 'rain' ? 0.35 : this.weather === 'fog' ? 0.45 : 1.0;
        this.godRaysPass.uniforms.uSunScreenPos.value.set(this._sunProj.x * 0.5 + 0.5, this._sunProj.y * 0.5 + 0.5);
        this.godRaysPass.uniforms.uSunColor.value.copy(this.waterSky.sunColor);
        this.godRaysPass.uniforms.uStrength.value = sunVis * stormDamp * (1 - this.waterSky.nightFactor) * 0.92;
      }
      if (this.colorGradingPass) {
        this.colorGradingPass.uniforms.uTime.value = this.simTime;
      }
      if (this.ssaoPass?.enabled && this.depthPreTarget) {
        const prevOverride = this.scene.overrideMaterial;
        this.scene.overrideMaterial = this.depthOverrideMat;
        this.renderer.setRenderTarget(this.depthPreTarget);
        this.renderer.clear();
        this.renderer.render(this.scene, this.camera);
        this.renderer.setRenderTarget(null);
        this.scene.overrideMaterial = prevOverride;
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;
    this.elapsedSeconds += dt;
    this.noiseLevel = Math.max(0, this.noiseLevel - dt * 0.4);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.4);
    this.landingImpulse = Math.max(0, this.landingImpulse - dt * 3.8);

    // Gentle dynamic daylight progression (1 full day ~ 24 real minutes)
    this.timeOfDay += dt * (1 / 60);
    if (this.timeOfDay >= 24) {
      this.timeOfDay -= 24;
      this.dayCount += 1;
    }

    if (this.statusTimer > 0) {
      this.statusTimer -= dt;
      if (this.statusTimer <= 0) this.statusMessage = null;
    }
    if (this.dialogueTimer > 0) {
      this.dialogueTimer -= dt;
      if (this.dialogueTimer <= 0) this.npcDialogue = null;
    }
    if (this.buffs.featherLeapTimer > 0) this.buffs.featherLeapTimer = Math.max(0, this.buffs.featherLeapTimer - dt);
    if (this.buffs.coldImmunityTimer > 0) this.buffs.coldImmunityTimer = Math.max(0, this.buffs.coldImmunityTimer - dt);

    // Player movement input
    const moveZ = (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp') ? 1 : 0) -
                  (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown') ? 1 : 0);
    const moveX = (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight') ? 1 : 0) -
                  (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft') ? 1 : 0);
    const isSprinting = (this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight')) && this.vitals.stamina > 8;
    const isCrouching = this.heldKeys.has('KeyC');

    this._fwd.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
    this._right.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));

    const terrainY = groundHeightAt(this.playerPos.x, this.playerPos.z, this.config);
    const isOverLake = getLakeDistance(this.playerPos.x, this.playerPos.z) < 0.99;
    const isSwimming = isOverLake && this.playerPos.y <= this.config.waterLevel + 0.05 && terrainY < this.config.waterLevel - 0.35;

    const maxSpeed = isSwimming ? 3.8 : isCrouching ? 2.6 : isSprinting ? 7.8 : 4.8;
    let wishX = 0, wishZ = 0;
    if (moveX !== 0 || moveZ !== 0) {
      wishX = this._fwd.x * moveZ + this._right.x * moveX;
      wishZ = this._fwd.z * moveZ + this._right.z * moveX;
      const len = Math.hypot(wishX, wishZ) || 1;
      wishX = (wishX / len) * maxSpeed;
      wishZ = (wishZ / len) * maxSpeed;
    }

    if (this.isGliding && !this.grounded && !isSwimming) {
      const { updraftStrength } = stepGliderPhysics({
        vel: this.playerVel,
        pos: this.playerPos,
        camYaw: this.camYaw,
        campfirePos: this.landmarks.campfirePos,
        campfireLit: this.campfireLit,
        solarStride: this.buffs.solarStrideUnlocked,
        dt,
      });
      if (updraftStrength > 1.2) this.vitals.stamina = Math.min(100, this.vitals.stamina + dt * 12);
    } else {
      const accel = this.grounded ? 14 : 6;
      this.playerVel.x += (wishX - this.playerVel.x) * Math.min(1, dt * accel);
      this.playerVel.z += (wishZ - this.playerVel.z) * Math.min(1, dt * accel);

      if (isSwimming) {
        this.isGliding = false;
        this.playerVel.y += ((this.config.waterLevel - 0.35 - this.playerPos.y) * 8 - this.playerVel.y) * Math.min(1, dt * 8);
      } else {
        this.playerVel.y -= 21.5 * dt;
      }
    }

    // Coyote time & buffered jump
    if (this.grounded || isSwimming) this.coyoteTimer = 0.12;
    else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
      if (this.coyoteTimer > 0) {
        this.playerVel.y = this.buffs.featherLeapTimer > 0 ? 11.4 : 8.8;
        this.grounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.isGliding = false;
        this.audio.playFootstep('grass', true);
      }
    }

    this.playerPos.x += this.playerVel.x * dt;
    this.playerPos.y += this.playerVel.y * dt;
    this.playerPos.z += this.playerVel.z * dt;

    // Gentle valley radius perimeter clamp
    const rFromCenter = Math.hypot(this.playerPos.x, this.playerPos.z + 4);
    if (rFromCenter > 96) {
      const s = 96 / rFromCenter;
      this.playerPos.x *= s;
      this.playerPos.z = (this.playerPos.z + 4) * s - 4;
    }

    // Circle obstacle collision resolution
    const pRadius = 0.42;
    for (let i = 0; i < this.colliders.length; i++) {
      const col = this.colliders[i];
      if (this.playerPos.y > col.baseY + col.height) continue;
      const dx = this.playerPos.x - col.x;
      const dz = this.playerPos.z - col.z;
      const dist = Math.hypot(dx, dz);
      const minD = col.radius + pRadius;
      if (dist < minD && dist > 0.001) {
        const push = minD - dist;
        this.playerPos.x += (dx / dist) * push;
        this.playerPos.z += (dz / dist) * push;
      }
    }

    // Ground snap & landing squash
    const floorY = groundHeightAt(this.playerPos.x, this.playerPos.z, this.config);
    if (!isSwimming && this.playerPos.y <= floorY) {
      if (!this.grounded && this.playerVel.y < -6.0) {
        this.landingImpulse = Math.min(1, Math.abs(this.playerVel.y) / 14);
        this.cameraShake = Math.min(0.4, this.landingImpulse * 0.35);
        this.audio.playFootstep('grass', true);
      }
      this.playerPos.y = floorY;
      this.playerVel.y = 0;
      this.grounded = true;
      this.isGliding = false;
    } else if (!isSwimming && this.playerPos.y > floorY + 0.14) {
      this.grounded = false;
    }

    const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
    if (horizSpeed > 0.45 && (this.grounded || isSwimming)) {
      this.stepAccum += horizSpeed * dt;
      if (this.stepAccum >= 1.95) {
        this.stepAccum = 0;
        this.audio.playFootstep(isSwimming ? 'water' : Math.hypot(this.playerPos.x - WORLD_LANDMARKS.sanctuary.x, this.playerPos.z - WORLD_LANDMARKS.sanctuary.z) < 8 ? 'stone' : 'grass', isSprinting);
      }
      if (isSwimming) this.waterSky.setWakeTarget(this.playerPos.x, this.playerPos.z, 0.85);
    }

    // Survival vitals & thermal balance
    const staminaDrain = isSprinting && horizSpeed > 2 ? 15 : 0;
    const staminaRegen = this.buffs.solarStrideUnlocked ? 21 : 17;
    this.vitals.stamina = Math.max(0, Math.min(100, this.vitals.stamina + (staminaDrain > 0 ? -staminaDrain : staminaRegen) * dt));

    const nearFire = this.campfireLit && this.playerPos.distanceTo(this.landmarks.campfirePos) < 8.5;
    const chillRate =
      this.buffs.coldImmunityTimer > 0
        ? 0
        : (this.season === 'winter' ? 1.8 : 0) + (this.weather === 'storm' ? 1.4 : this.weather === 'rain' ? 0.6 : 0) + (this.waterSky.nightFactor > 0.6 ? 0.5 : 0);
    if (nearFire || this.torchActive) {
      this.vitals.warmth = Math.min(100, this.vitals.warmth + dt * (nearFire ? 9.5 : 2.2));
    } else {
      this.vitals.warmth = Math.max(0, this.vitals.warmth - dt * Math.max(0.1, chillRate));
    }
    this.vitals.hunger = Math.max(0, this.vitals.hunger - dt * 0.14);

    if (this.vitals.warmth <= 1 || this.vitals.hunger <= 1) {
      this.vitals.health = Math.max(0, this.vitals.health - dt * 2.2);
    } else if (nearFire && this.vitals.hunger > 45) {
      this.vitals.health = Math.min(100, this.vitals.health + dt * 2.5);
    }

    // Thrown skipping stones physics
    for (let i = this.stoneMeshes.length - 1; i >= 0; i--) {
      const entry = this.stoneMeshes[i];
      const b = entry.body;
      b.age += dt;
      b.vy -= 14.5 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;

      const skipRes = trySkipStoneOnWater(b, this.config.waterLevel);
      if (skipRes.skipped) {
        this.waterSky.setWakeTarget(b.x, b.z, 1.0);
        this.weatherParticles.emitBurst(b.x, this.config.waterLevel + 0.1, b.z, 10, 0xcce8f6);
        this.audio.playSplash(b.totalSkips);
        this.noiseLevel = 0.85;
        if (b.totalSkips > this.stonesSkippedBest) this.stonesSkippedBest = b.totalSkips;
        this.showStatus(`Stone skipped ${b.totalSkips}× across Mirror Lake`);
      }

      const gy = groundHeightAt(b.x, b.z, this.config);
      if (b.y < Math.max(gy, this.config.waterLevel - 0.5) || b.age > 5.0) {
        this.scene.remove(entry.mesh);
        this.stoneMeshes.splice(i, 1);
      } else {
        entry.mesh.position.set(b.x, b.y, b.z);
        entry.mesh.rotation.y += dt * 10;
      }
    }

    // Subsystems update
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.camYaw;
    this.playerRig.updateAnimation({
      dt,
      time: this.simTime,
      speed: horizSpeed,
      isSprinting,
      isCrouching,
      isGrounded: this.grounded,
      isSwimming,
      isGliding: this.isGliding,
      holdingStone: this.inventory.stones > 0 && !this.torchActive,
      torchActive: this.torchActive,
      verticalVel: this.playerVel.y,
      yawVel: 0,
      lookPitch: this.camPitch,
      nearLitCampfire: nearFire && horizSpeed < 0.25,
      landingImpulse: this.landingImpulse,
      windStrength: this.weather === 'storm' ? 1.6 : 0.6,
      sunDir: this.waterSky.sunDir,
    });

    const wRes = this.wildlife.update(
      dt,
      this.simTime,
      this.playerPos,
      isCrouching,
      isSprinting,
      this.landmarks.campfirePos,
      this.campfireLit,
      this.noiseLevel
    );
    if (wRes.bearStrikeDamage > 0) {
      this.vitals.health = Math.max(0, this.vitals.health - wRes.bearStrikeDamage);
      this.cameraShake = 0.72;
      this.hitstopTimer = 0.055;
      this.showStatus('Timber Bear strike! Retreat to firelight.');
    }

    if (this.vitals.health <= 0) {
      this.vitals.health = 0;
      this.outcome = 'fallen';
      this.phase = 'gameover';
      document.body.dataset.state = 'gameover';
      document.exitPointerLock?.();
      this.emitHud();
      return;
    }

    this.lastBridgeStats = this.bridge.step(dt, this.playerPos, {
      timeOfDay: this.timeOfDay,
      dayCount: this.dayCount,
      season: this.season,
      weather: this.weather,
    });
    this.npcRenderer.sync(this.bridge.getNpcs(), this.simTime);

    this.camera.getWorldDirection(this._camForward);
    this.waterSky.update(this.simTime, this.timeOfDay, this.weather, this.scene.fog as THREE.FogExp2, this._camForward, this.heightFog);
    this.landmarks.update(this.simTime, dt);
    this.architecture.update(this.simTime, this.waterSky.nightFactor);
    this.sdfLandforms.update(this.simTime, this.waterSky.sunDir);
    this.flora.update(this.simTime, this.waterSky.sunDir, this.weather === 'storm' ? 1.55 : 0.65);
    this.weatherParticles.update(dt, this.simTime, this.playerPos, this.weather, this.season, this.campfireLit);
    this.audio.updateAtmosphere(this.weather, this.playerPos.distanceTo(new THREE.Vector3(WORLD_LANDMARKS.waterfallPool.x, 1, WORLD_LANDMARKS.waterfallPool.z)));

    if (this.weather === 'storm') {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 6.5 + this.simRng.next() * 7.5;
        this.audio.playThunder();
      }
    }

    // Dynamic ground wetness linked to active rain/storm weather & saturated soil hydrology
    const moisture = this.bridge.getSoilMoisture();
    const isWetWeather = this.weather === 'rain' || this.weather === 'storm';
    this.terrainWetnessUniform.value = isWetWeather
      ? Math.max(0.28, (moisture - 0.3) * 1.4)
      : 0.0;
  }

  private updateTitleCamera(t: number): void {
    // Sweeping golden showcase vista framing Sanctuary (L), Hearth + Lake + Waterfall (C), and Lookout Tower (R)
    const ang = t * 0.09;
    const tx = Math.sin(ang) * 14.0;
    const tz = 38.5 + Math.cos(ang * 0.7) * 4.5;
    const ty = groundHeightAt(tx, tz, this.config) + 6.8;
    this.camera.position.set(tx, Math.max(8.2, ty), tz);
    this.camera.lookAt(0, 4.4, -10.0);
  }

  private updateCamera(dt: number): void {
    const shakeX = (this.simRng.next() - 0.5) * this.cameraShake * this.cameraShake * 0.45;
    const shakeY = (this.simRng.next() - 0.5) * this.cameraShake * this.cameraShake * 0.45;
    const damp = 1 - Math.exp(-12 * dt);

    if (this.cameraMode === 'first') {
      this._camDesired.set(this.playerPos.x + shakeX, this.playerPos.y + 1.62 + shakeY, this.playerPos.z);
      this.camera.position.lerp(this._camDesired, damp);
      this._camLook.set(
        this.camera.position.x - Math.sin(this.camYaw) * Math.cos(this.camPitch) * 10,
        this.camera.position.y + Math.sin(this.camPitch) * 10,
        this.camera.position.z - Math.cos(this.camYaw) * Math.cos(this.camPitch) * 10
      );
      this.camera.lookAt(this._camLook);
      this.playerRig.root.visible = false;
    } else {
      const dist = this.isGliding ? 8.2 : 6.4;
      const ox = Math.sin(this.camYaw) * dist * Math.cos(this.camPitch);
      const oz = Math.cos(this.camYaw) * dist * Math.cos(this.camPitch);
      const oy = 2.6 - Math.sin(this.camPitch) * dist * 0.72;
      const cx = this.playerPos.x + ox + shakeX;
      const cz = this.playerPos.z + oz;
      const minY = groundHeightAt(cx, cz, this.config) + 0.9;
      this._camDesired.set(cx, Math.max(minY, this.playerPos.y + oy + shakeY), cz);
      this.camera.position.lerp(this._camDesired, damp);
      this._camLook.set(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
      this.camera.lookAt(this._camLook);
      this.playerRig.root.visible = true;
    }
  }

  private getNearestInteractable(): { label: string; run: () => void } | null {
    // 1. Collectibles
    for (const c of this.flora.collectibles) {
      if (c.collected) continue;
      if (c.position.distanceTo(this.playerPos) < 3.4) {
        return {
          label: `Gather ${c.label}`,
          run: () => {
            c.collected = true;
            c.mesh.visible = false;
            if (c.kind === 'berries') this.inventory.berries += 2;
            else if (c.kind === 'mushrooms') this.inventory.mushrooms += 1;
            else if (c.kind === 'herbs') this.inventory.herbs += 1;
            else this.inventory.stones += 3;
            this.bridge.recordHarvestedNode(`${Math.floor(c.position.x / this.config.chunkSize)},${Math.floor(c.position.z / this.config.chunkSize)}`, c.id);
            this.weatherParticles.emitBurst(c.position.x, c.position.y + 0.2, c.position.z, 12, 0xf2d178);
            this.audio.playChime(659.25, 0.35);
            this.showStatus(`Collected ${c.label}`);
          },
        };
      }
    }

    // 2. Sun-Dial Beacon Obelisks
    for (const ob of this.landmarks.obelisks) {
      if (ob.lit) continue;
      if (ob.position.distanceTo(this.playerPos) < 4.5) {
        return {
          label: this.torchActive ? `Ignite ${ob.name}` : `Equip Torch [T] to ignite ${ob.name}`,
          run: () => {
            if (!this.torchActive) {
              this.torchActive = true;
            }
            this.landmarks.setObeliskLit(ob.id, true);
            this.weatherParticles.emitBurst(ob.position.x, ob.position.y + 2.4, ob.position.z, 24, 0xffbe55);
            this.cameraShake = 0.45;
            this.audio.playChime(440, 0.85);
            const litCount = this.landmarks.obelisks.filter((o) => o.lit).length;
            if (litCount === this.landmarks.obelisks.length) {
              this.auroraActive = true;
              this.buffs.solarStrideUnlocked = true;
              this.waterSky.setAuroraActive(true);
              this.audio.playAuroraFanfare();
              this.outcome = 'aurora';
              this.showStatus('All beacons lit! Aurora Borealis awakens & Solar Stride unlocked.');
            } else {
              this.showStatus(`${ob.name} ignited (${litCount}/${this.landmarks.obelisks.length})`);
            }
            this.emitHud();
          },
        };
      }
    }

    // 3. Campfire toggle / warmth
    if (this.playerPos.distanceTo(this.landmarks.campfirePos) < 3.8) {
      return {
        label: this.campfireLit ? 'Bank Campfire' : 'Light Campfire',
        run: () => {
          this.campfireLit = !this.campfireLit;
          this.landmarks.setCampfireLit(this.campfireLit);
          this.audio.playChime(this.campfireLit ? 392 : 246, 0.35);
          this.showStatus(this.campfireLit ? 'Campfire blazes bright.' : 'Campfire banked to embers.');
        },
      };
    }

    // 4. Fox / Wolf Companion feeding
    for (const a of this.wildlife.agents) {
      if (a.species !== 'fox' && a.species !== 'wolf') continue;
      if (a.position.distanceTo(this.playerPos) < 4.2 && !a.brain.bonded) {
        return {
          label: this.inventory.berries > 0 ? `Offer Berry to ${a.name}` : `Need Berries to befriend ${a.name}`,
          run: () => {
            if (this.inventory.berries <= 0) {
              this.showStatus('Gather wild berries nearby first.');
              return;
            }
            this.inventory.berries -= 1;
            const res = this.wildlife.tryOfferFood(this.playerPos, this.heldKeys.has('KeyC'));
            if (res.target) {
              this.weatherParticles.emitBurst(res.target.position.x, res.target.position.y + 0.8, res.target.position.z, 12, 0xffa6b8);
              this.audio.playChime(587.33, 0.45);
              this.showStatus(
                res.bondedNow
                  ? `${res.target.name} bonded with you and will follow!`
                  : `${res.target.name} trusts you more (${Math.round(res.target.brain.trust * 100)}%).`
              );
            }
          },
        };
      }
    }

    // 5. Living NPCs with episodic memory & knowledge sharing
    for (const npc of this.bridge.getNpcs()) {
      if (!npc.alive || npc.lodTier === 'cohort') continue;
      const d = Math.hypot(npc.position.x - this.playerPos.x, npc.position.z - this.playerPos.z);
      if (d < 4.2) {
        return {
          label: `Speak with ${npc.name}`,
          run: () => {
            const res = this.bridge.interactWithNpc(npc.id, this.dayCount);
            const line = res ? res.line : npc.greetingLines[0];
            this.npcDialogue = { speaker: npc.name, role: npc.role, text: res?.learned ? `${line} (Shared ${res.learned.replace('_', ' ')}!)` : line };
            this.dialogueTimer = 7.5;
            this.audio.playChime(349.23, 0.28);
            this.emitHud();
          },
        };
      }
    }

    return null;
  }

  public triggerStart(): void {
    this.audio.unlock();
    this.heldKeys.clear();
    this.outcome = 'none';
    this.phase = 'playing';
    document.body.dataset.state = 'playing';
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.showStatus('Follow the trail to the three Sun-Dial Beacons or glide from the Lookout Tower.');
    this.emitHud();
  }

  public triggerPause(paused: boolean): void {
    if (this.phase === 'title' || this.phase === 'gameover') return;
    this.phase = paused ? 'paused' : 'playing';
    document.body.dataset.state = this.phase;
    this.heldKeys.clear();
    if (paused) document.exitPointerLock?.();
    this.emitHud();
  }

  public triggerReturnToTitle(): void {
    this.phase = 'title';
    document.body.dataset.state = 'title';
    this.heldKeys.clear();
    document.exitPointerLock?.();
    this.emitHud();
  }

  public triggerRestart(): void {
    this.playerPos.set(WORLD_LANDMARKS.spawn.x, groundHeightAt(WORLD_LANDMARKS.spawn.x, WORLD_LANDMARKS.spawn.z, this.config), WORLD_LANDMARKS.spawn.z);
    this.playerVel.set(0, 0, 0);
    this.camYaw = 0.05;
    this.camPitch = -0.14;
    this.vitals = { health: 100, maxHealth: 100, stamina: 100, maxStamina: 100, warmth: 92, maxWarmth: 100, hunger: 94, maxHunger: 100 };
    this.inventory = { stones: 8, berries: 3, mushrooms: 1, herbs: 1, wood: 2 };
    this.buffs = { featherLeapTimer: 0, coldImmunityTimer: 0, solarStrideUnlocked: false };
    this.auroraActive = false;
    this.waterSky.setAuroraActive(false);
    this.landmarks.obelisks.forEach((o) => this.landmarks.setObeliskLit(o.id, false));
    this.flora.setCollectedIds([]);
    this.placedStructures = [];
    this.structuresSys.sync(this.placedStructures);
    this.rebuildColliders();
    this.wildlife.applyBondState(null, {});
    this.campfireLit = true;
    this.landmarks.setCampfireLit(true);
    this.outcome = 'none';
    this.elapsedSeconds = 0;
    this.phase = 'playing';
    document.body.dataset.state = 'playing';
    this.emitHud();
  }

  public triggerJumpOrGlide(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    const floorY = groundHeightAt(this.playerPos.x, this.playerPos.z, this.config);
    if (!this.grounded && this.playerPos.y - floorY > 1.8) {
      this.isGliding = !this.isGliding;
      this.showStatus(this.isGliding ? 'Thermal Wing-Glider deployed!' : 'Glider stowed.');
    } else {
      this.jumpBufferTimer = 0.14;
    }
  }

  public triggerInteract(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    const target = this.getNearestInteractable();
    if (target) target.run();
  }

  public triggerToggleTorch(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    this.torchActive = !this.torchActive;
    this.audio.playChime(this.torchActive ? 493.88 : 220, 0.25);
    this.showStatus(this.torchActive ? 'Resin Torch lit.' : 'Torch doused.');
    this.emitHud();
  }

  public triggerThrowStone(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    if (this.inventory.stones <= 0) {
      this.showStatus('Gather flat river stones along Mirror Lake shore.');
      return;
    }
    this.inventory.stones -= 1;
    const mesh = new THREE.Mesh(this.stoneGeo, this.stoneMat);
    const sx = this.playerPos.x - Math.sin(this.camYaw) * 0.8;
    const sy = this.playerPos.y + 1.45;
    const sz = this.playerPos.z - Math.cos(this.camYaw) * 0.8;
    mesh.position.set(sx, sy, sz);
    this.scene.add(mesh);
    const spd = 17.5;
    this.stoneMeshes.push({
      mesh,
      body: {
        x: sx,
        y: sy,
        z: sz,
        vx: -Math.sin(this.camYaw) * spd,
        vy: Math.max(-1.2, this.camPitch * 8 + 2.2),
        vz: -Math.cos(this.camYaw) * spd,
        skipsRemaining: 5,
        totalSkips: 0,
        age: 0,
        active: true,
      },
    });
    this.audio.playFootstep('stone', false);
    this.emitHud();
  }

  public triggerConsumeAlchemy(): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    if (this.inventory.mushrooms > 0) {
      this.inventory.mushrooms -= 1;
      this.buffs.featherLeapTimer = 60;
      this.audio.playChime(659.25, 0.5);
      this.showStatus('Mooncap Elixir active: Feather Leap (+35% jump) for 60s!');
    } else if (this.inventory.herbs > 0) {
      this.inventory.herbs -= 1;
      this.buffs.coldImmunityTimer = 90;
      this.vitals.warmth = 100;
      this.audio.playChime(587.33, 0.5);
      this.showStatus('Yarrow Tea active: Storm & Cold Immunity for 90s!');
    } else if (this.inventory.berries > 0) {
      this.inventory.berries -= 1;
      this.vitals.hunger = Math.min(100, this.vitals.hunger + 32);
      this.vitals.health = Math.min(100, this.vitals.health + 18);
      this.audio.playChime(523.25, 0.35);
      this.showStatus('Ate wild berries (+Health & Warmth).');
    } else {
      this.showStatus('Gather berries, mushrooms, or yarrow herbs to craft.');
    }
    this.emitHud();
  }

  public triggerToggleCamera(): void {
    this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third';
    this.emitHud();
  }

  public setVirtualKey(code: string, down: boolean): void {
    if (down) this.heldKeys.add(code);
    else this.heldKeys.delete(code);
  }

  public triggerCraftRecipe(recipeId: string): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    if (recipeId === 'elixir' && this.inventory.mushrooms >= 1) {
      this.inventory.mushrooms -= 1;
      this.buffs.featherLeapTimer = 60;
      this.audio.playChime(659.25, 0.5);
      this.showStatus('Crafted Mooncap Elixir: Feather Leap for 60s.');
    } else if (recipeId === 'tea' && this.inventory.herbs >= 1) {
      this.inventory.herbs -= 1;
      this.buffs.coldImmunityTimer = 90;
      this.vitals.warmth = 100;
      this.audio.playChime(587.33, 0.5);
      this.showStatus('Brewed Yarrow Tea: Cold & Storm Immunity for 90s.');
    } else if (recipeId === 'meal' && this.inventory.berries >= 2) {
      this.inventory.berries -= 2;
      this.vitals.health = Math.min(100, this.vitals.health + 35);
      this.vitals.warmth = Math.min(100, this.vitals.warmth + 25);
      this.audio.playChime(523.25, 0.4);
      this.showStatus('Prepared Trail Ration (+35 HP, +25 Warmth).');
    } else if (recipeId === 'bundle' && this.inventory.wood >= 1) {
      this.inventory.wood -= 1;
      this.inventory.stones += 4;
      this.audio.playBuildSound();
      this.showStatus('Carved +4 skipping river stones.');
    }
    this.emitHud();
  }

  public triggerBuildStructure(kind: 'shelter' | 'lantern'): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    if (kind === 'shelter' && this.inventory.wood < 2) {
      this.showStatus('Need 2 Wood to raise a Timber Shelter.');
      return;
    }
    if (kind === 'lantern' && this.inventory.stones < 2) {
      this.showStatus('Need 2 Stone to place a Waystone Lantern.');
      return;
    }
    const bx = this.playerPos.x - Math.sin(this.camYaw) * 3.4;
    const bz = this.playerPos.z - Math.cos(this.camYaw) * 3.4;
    if (getLakeDistance(bx, bz) < 1.02) {
      this.showStatus('Cannot build in deep water.');
      return;
    }
    const by = groundHeightAt(bx, bz, this.config);
    if (kind === 'shelter') this.inventory.wood -= 2;
    else this.inventory.stones -= 2;
    const st = { id: `st_${this.placedStructures.length + 1}_${Math.round(this.simTime)}`, kind, x: bx, y: by, z: bz, yaw: this.camYaw };
    this.placedStructures.push(st);
    this.structuresSys.sync(this.placedStructures);
    this.rebuildColliders();
    this.bridge.recordStructureBuilt('trail_camp', this.dayCount);
    this.weatherParticles.emitBurst(bx, by + 1.0, bz, 16, 0xffe082);
    this.audio.playBuildSound();
    this.showStatus(kind === 'shelter' ? 'Timber Shelter constructed!' : 'Waystone Lantern placed!');
    this.emitHud();
  }

  public setTimeOfDay(hour: number): void {
    this.timeOfDay = ((hour % 24) + 24) % 24;
    this.camera.getWorldDirection(this._camForward);
    this.waterSky.update(this.simTime, this.timeOfDay, this.weather, this.scene.fog as THREE.FogExp2, this._camForward, this.heightFog);
    this.emitHud();
  }

  public setWeather(w: WeatherType): void {
    this.weather = w;
    this.camera.getWorldDirection(this._camForward);
    this.waterSky.update(this.simTime, this.timeOfDay, this.weather, this.scene.fog as THREE.FogExp2, this._camForward, this.heightFog);
    this.emitHud();
  }

  public setSeason(s: SeasonType): void {
    this.season = s;
    this.rebuildTerrain();
    const castShadows = !this.isSoftwareGl && this.settings.enableShadows;
    const prevCollected = this.flora.collectibles.filter((c) => c.collected).map((c) => c.id);
    this.scene.remove(this.flora.group);
    this.flora.dispose();
    this.flora = createFloraSystem(this.config, s, this.textures, castShadows, this.heightFog);
    this.flora.setCollectedIds(prevCollected);
    this.scene.add(this.flora.group);
    this.rebuildColliders();
    this.emitHud();
  }

  /**
   * Captures a true ultra-sharp square PNG up to 4056×4056 without slowing down
   * the live 60 fps viewport loop (clamped safely to GPU MAX_TEXTURE_SIZE).
   */
  public captureUltraRes4056(): void {
    try {
      const gl = this.renderer.getContext();
      const maxDim = Math.min(4056, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 2048);
      const targetSize = this.isSoftwareGl ? Math.min(1024, maxDim) : maxDim;
      const prevW = Math.max(320, this.container.clientWidth || window.innerWidth);
      const prevH = Math.max(240, this.container.clientHeight || window.innerHeight);
      const prevRatio = this.renderer.getPixelRatio();
      const prevAspect = this.camera.aspect;

      this.renderer.setPixelRatio(1);
      this.renderer.setSize(targetSize, targetSize, false);
      this.camera.aspect = 1;
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);

      const url = this.renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `verdant-reach-${targetSize}x${targetSize}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      // Restore live 60 fps native viewport cleanly
      this.camera.aspect = prevAspect;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(prevRatio);
      this.renderer.setSize(prevW, prevH, true);
      if (this.composer) {
        this.composer.setSize(prevW, prevH);
        this.ssaoPass?.uniforms.uResolution.value.set(prevW, prevH);
        this.bloomPass?.resolution.set(Math.max(160, Math.floor(prevW * 0.5)), Math.max(120, Math.floor(prevH * 0.5)));
      }
      this.showStatus(`Captured ${targetSize}×${targetSize} PNG snapshot.`);
      this.emitHud();
    } catch {
      this.showStatus('High-resolution capture failed on this device.');
      this.emitHud();
    }
  }

  public updateSettings(partial: Partial<GraphicsSettings>): void {
    const prevPreset = this.settings.preset;
    const prevDebug = this.settings.shaderDebug;
    this.settings = { ...this.settings, ...partial };

    this.audio.setVolumes(this.settings.masterVolume, this.settings.ambientVolume, this.settings.sfxVolume, this.settings.muted);
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();

    const cfg = QUALITY_PRESETS[this.settings.preset];

    if (partial.preset && partial.preset !== prevPreset) {
      const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
      const shadowSize = Math.min(cfg.shadowMapSize, maxTex);
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, cfg.pixelRatioCap));
      this.flora.setDensityScale(cfg.grassDensity);
      this.waterSky.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.waterSky.sunLight.shadow.map?.dispose();
      (this.waterSky.sunLight.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
      this.rebuildTerrain();
    }

    // Immediate shadow toggle consistency
    if (partial.preset !== undefined || partial.enableShadows !== undefined) {
      const shadowsOn = !this.isSoftwareGl && cfg.enableShadows && this.settings.enableShadows;
      this.renderer.shadowMap.enabled = shadowsOn;
      this.waterSky.sunLight.castShadow = shadowsOn;
      this.renderer.shadowMap.needsUpdate = true;
    }

    // Immediate post-processing allocation / VRAM release
    if (partial.preset !== undefined || partial.enablePostProcessing !== undefined) {
      const postOn = !this.isSoftwareGl && cfg.enablePostProcessing && this.settings.enablePostProcessing;
      if (postOn && !this.composer) {
        const w = Math.max(320, this.container.clientWidth || window.innerWidth);
        const h = Math.max(240, this.container.clientHeight || window.innerHeight);
        this.setupPostProcessing(w, h);
      } else if (!postOn && this.composer) {
        this.disposePostProcessing();
      }
    }

    if (this.ssaoPass) {
      this.ssaoPass.enabled = !this.isSoftwareGl && cfg.enableSSAO && this.settings.enableSSAO;
    }
    if (partial.enableVolumetricClouds !== undefined) {
      this.waterSky.setVolumetricClouds(this.settings.enableVolumetricClouds);
    }

    if (partial.shaderDebug && partial.shaderDebug !== prevDebug) {
      const mat = this.activeTerrainMaterial();
      for (const ch of this.chunks.values()) ch.mesh.material = mat;
      if (this.horizonMesh) this.horizonMesh.material = mat;
    }

    this.emitHud();
  }

  public saveGame(): void {
    try {
      const data: SaveGameData = {
        schemaVersion: 3,
        seed: this.config.seed,
        rngState: this.simRng.getState(),
        playerPos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
        camYaw: this.camYaw,
        camPitch: this.camPitch,
        timeOfDay: this.timeOfDay,
        dayCount: this.dayCount,
        season: this.season,
        weather: this.weather,
        vitals: { ...this.vitals },
        inventory: { ...this.inventory },
        buffs: { ...this.buffs },
        campfireLit: this.campfireLit,
        torchActive: this.torchActive,
        litObeliskIds: this.landmarks.obelisks.filter((o) => o.lit).map((o) => o.id),
        collectedNodeIds: this.flora.collectibles.filter((c) => c.collected).map((c) => c.id),
        placedStructures: this.placedStructures.map((s) => ({ ...s })),
        companionAgentId: this.wildlife.getBondedCompanion()?.id ?? null,
        trustMap: this.wildlife.getTrustMap(),
        elapsedSeconds: this.elapsedSeconds,
        stonesSkippedBest: this.stonesSkippedBest,
        bridgeSnapshot: this.bridge.exportSnapshot(this.config.seed, {
          timeOfDay: this.timeOfDay,
          dayCount: this.dayCount,
          season: this.season,
          weather: this.weather,
        }),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      this.showStatus('Expedition saved.');
      this.emitHud();
    } catch {
      this.showStatus('Could not save (storage unavailable).');
    }
  }

  public loadGame(): void {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) {
        this.showStatus('No saved expedition found.');
        return;
      }
      const data = JSON.parse(raw) as SaveGameData;
      this.simRng.setState(data.rngState ?? 42);
      this.playerPos.set(data.playerPos.x, data.playerPos.y, data.playerPos.z);
      this.camYaw = data.camYaw;
      this.camPitch = data.camPitch;
      this.timeOfDay = data.timeOfDay;
      this.dayCount = data.dayCount;
      this.weather = data.weather;
      if (data.season !== this.season) this.setSeason(data.season);
      this.vitals = { ...data.vitals };
      this.inventory = { ...data.inventory };
      this.buffs = { ...data.buffs };
      this.campfireLit = data.campfireLit;
      this.landmarks.setCampfireLit(this.campfireLit);
      this.torchActive = data.torchActive;
      this.landmarks.obelisks.forEach((o) => this.landmarks.setObeliskLit(o.id, data.litObeliskIds.includes(o.id)));
      this.auroraActive = this.landmarks.obelisks.every((o) => o.lit);
      this.waterSky.setAuroraActive(this.auroraActive);
      this.flora.setCollectedIds(data.collectedNodeIds ?? []);
      this.placedStructures = Array.isArray(data.placedStructures) ? data.placedStructures.map((s) => ({ ...s })) : [];
      this.structuresSys.sync(this.placedStructures);
      this.rebuildColliders();
      this.wildlife.applyBondState(data.companionAgentId ?? null, data.trustMap ?? {});
      this.elapsedSeconds = data.elapsedSeconds ?? 0;
      this.stonesSkippedBest = data.stonesSkippedBest ?? 0;
      if (data.bridgeSnapshot) {
        this.bridge.importSnapshot(data.bridgeSnapshot as Parameters<WorldSimulationBridge['importSnapshot']>[0]);
      }
      this.showStatus('Expedition restored.');
      this.emitHud();
    } catch {
      this.showStatus('Saved file could not be read.');
    }
  }

  private showStatus(msg: string): void {
    this.statusMessage = msg;
    this.statusTimer = 4.2;
  }

  private emitHud(): void {
    const sample = sampleTerrain(this.playerPos.x, this.playerPos.z, this.config, this.season);
    const comp = this.wildlife.getBondedCompanion();
    const interact = this.phase === 'playing' ? this.getNearestInteractable() : null;

    const markers: LandmarkMarker[] = [
      ...this.landmarks.obelisks.map((o) => ({
        id: o.id,
        label: o.name,
        bearingDeg: computeBearingDeg(this.playerPos.x, this.playerPos.z, o.position.x, o.position.z),
        distance: Math.round(Math.hypot(o.position.x - this.playerPos.x, o.position.z - this.playerPos.z)),
        kind: 'obelisk' as const,
        lit: o.lit,
      })),
      {
        id: 'tower',
        label: 'Lookout',
        bearingDeg: computeBearingDeg(this.playerPos.x, this.playerPos.z, WORLD_LANDMARKS.rangerTower.x, WORLD_LANDMARKS.rangerTower.z),
        distance: Math.round(Math.hypot(WORLD_LANDMARKS.rangerTower.x - this.playerPos.x, WORLD_LANDMARKS.rangerTower.z - this.playerPos.z)),
        kind: 'tower',
      },
      {
        id: 'cave',
        label: 'Grotto',
        bearingDeg: computeBearingDeg(this.playerPos.x, this.playerPos.z, WORLD_LANDMARKS.caveCenter.x, WORLD_LANDMARKS.caveCenter.z),
        distance: Math.round(Math.hypot(WORLD_LANDMARKS.caveCenter.x - this.playerPos.x, WORLD_LANDMARKS.caveCenter.z - this.playerPos.z)),
        kind: 'cave',
      },
    ];

    let hasSave = false;
    try { hasSave = Boolean(localStorage.getItem(SAVE_KEY)); } catch { hasSave = false; }

    this.onHudUpdate({
      phase: this.phase,
      cameraMode: this.cameraMode,
      headingDeg: computeCompassHeadingDeg(this.camYaw),
      playerPos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      speed: Math.hypot(this.playerVel.x, this.playerVel.z),
      biomeName: getBiomeLabel(sample.biome),
      timeOfDay: this.timeOfDay,
      dayCount: this.dayCount,
      season: this.season,
      weather: this.weather,
      vitals: { ...this.vitals },
      inventory: { ...this.inventory },
      buffs: { ...this.buffs },
      torchActive: this.torchActive,
      isGliding: this.isGliding,
      isSwimming:
        getLakeDistance(this.playerPos.x, this.playerPos.z) < 0.99 &&
        this.playerPos.y <= this.config.waterLevel + 0.05 &&
        sample.height < this.config.waterLevel - 0.35,
      campfireLit: this.campfireLit,
      obelisksLit: this.landmarks.obelisks.filter((o) => o.lit).length,
      obelisksTotal: this.landmarks.obelisks.length,
      auroraActive: this.auroraActive,
      companionName: comp?.name ?? null,
      companionKind: comp?.species ?? null,
      interactPrompt: interact?.label ?? null,
      statusMessage: this.statusMessage,
      npcDialogue: this.npcDialogue,
      markers,
      telemetry: {
        fps: this.currentFps,
        avgFrameMs: this.avgFrameMs,
        p99FrameMs: this.p99FrameMs,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        rendererBackend: this.isSoftwareGl ? 'WebGL2 (Software)' : 'WebGL2',
        activeHighNpcs: this.lastBridgeStats.activeHighNpcs,
        activeMediumNpcs: this.lastBridgeStats.activeMediumNpcs,
        worldPopulation: this.lastBridgeStats.totalWorldPopulation,
        bridgeStepMs: Number(this.lastBridgeStats.lastStepMs.toFixed(2)),
      },
      settings: { ...this.settings },
      hasSave,
      outcome: this.outcome,
      elapsedSeconds: this.elapsedSeconds,
      stonesSkippedBest: this.stonesSkippedBest,
      collectiblesFound: this.flora.collectibles.filter((c) => c.collected).length,
      structures: this.placedStructures.map((s) => ({ ...s })),
      ecosystem: this.bridge.getEcosystem(),
      settlements: this.bridge.getSettlements().map((s) => ({ ...s, knowledgeTags: [...s.knowledgeTags] })),
      npcMinds: this.bridge.getNpcs().map((n) => ({
        id: n.id,
        name: n.name,
        role: n.role,
        lodTier: n.lodTier,
        goal: n.cognition.goal,
        mood: n.cognition.mood,
        ageYears: n.cognition.ageYears,
        lifeStage: n.cognition.lifeStage,
        knowledge: [...n.cognition.knowledge],
        recentMemory: n.cognition.memories[n.cognition.memories.length - 1]?.summary ?? null,
      })),
    });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (this.phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
      this.triggerStart();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.phase === 'playing') this.triggerPause(true);
      else if (this.phase === 'paused') this.triggerPause(false);
      return;
    }
    if (this.phase !== 'playing') return;

    this.heldKeys.add(e.code);
    if (e.repeat) return;

    if (e.code === 'Space') this.triggerJumpOrGlide();
    else if (e.code === 'KeyE') this.triggerInteract();
    else if (e.code === 'KeyT') this.triggerToggleTorch();
    else if (e.code === 'KeyQ') this.triggerThrowStone();
    else if (e.code === 'KeyF') this.triggerConsumeAlchemy();
    else if (e.code === 'KeyB') this.triggerBuildStructure(this.inventory.wood >= 2 ? 'shelter' : 'lantern');
    else if (e.code === 'KeyV') this.triggerToggleCamera();
    else if (e.code === 'KeyM') this.updateSettings({ muted: !this.settings.muted });
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing' || e.target !== this.renderer.domElement) return;
    this.audio.unlock();
    this.dragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.dragging || this.phase !== 'playing') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0055;
    this.camPitch = Math.max(-0.85, Math.min(0.65, this.camPitch - dy * 0.0045));
  };

  private onPointerUp = (): void => {
    this.dragging = false;
  };

  private onBlur = (): void => {
    this.heldKeys.clear();
    this.dragging = false;
  };

  private onResize = (): void => {
    const w = Math.max(320, this.container.clientWidth || window.innerWidth);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
      this.ssaoPass?.uniforms.uResolution.value.set(w, h);
      this.bloomPass?.resolution.set(Math.max(160, Math.floor(w * 0.5)), Math.max(120, Math.floor(h * 0.5)));
    }
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onBlur);
    window.addEventListener('resize', this.onResize);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.isTimeoutFrame) clearTimeout(this.frameId);
    else cancelAnimationFrame(this.frameId);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onBlur);
    window.removeEventListener('resize', this.onResize);

    this.disposePostProcessing();
    this.envTexture?.dispose();
    this.terrainMat.dispose();
    this.terrainNormalMat.dispose();
    this.terrainBiomeMat.dispose();
    this.depthOverrideMat.dispose();
    this.stoneGeo.dispose();
    this.stoneMat.dispose();
    for (const ch of this.chunks.values()) ch.mesh.geometry.dispose();
    this.horizonMesh?.geometry.dispose();

    this.waterSky.dispose();
    this.sdfLandforms.dispose();
    this.architecture.dispose();
    this.landmarks.dispose();
    this.flora.dispose();
    this.weatherParticles.dispose();
    this.playerRig.dispose();
    this.wildlife.dispose();
    this.npcRenderer.dispose();
    this.structuresSys.dispose();
    this.textures.dispose();
    this.audio.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
