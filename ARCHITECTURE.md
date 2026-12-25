# Verdant Reach — Unified Architecture

## 1. Repository Audit Summary
This workspace contains **Verdant Reach** as the sole authoritative React + TypeScript + Vite + Three.js (`0.188.0`) runtime. No separate `Reality Engine` directory exists on disk; therefore its requested simulation subsystems (human cognition, episodic memory, personality, social relationships, trophic ecology, hydrology, knowledge sharing, and settlement civilization evolution) are implemented cleanly inside `src/simulation/bridge/` behind typed interfaces without introducing a second renderer or React app.

## 2. Single Authoritative Runtime
- **Rendering & Loop (`src/engine/OpenWorldEngine.ts`)**: Owns the single `WebGLRenderer`, `PerspectiveCamera`, `THREE.Scene`, `simTime`, `timeOfDay`, `dayCount`, `season`, `weather`, and `localStorage` save/load (`schemaVersion: 3`).
- **World Simulation Bridge (`src/simulation/bridge/`)**:
  - `WorldSimulationBridge.ts`: Coordinates 3-tier spatial NPC LOD (`high` < 44m/52m hysteresis, `medium` < 110m/126m hysteresis, `cohort` beyond) while preserving entity identities, needs, memories, knowledge, and relationships across transitions.
  - `cognition.ts`: Big-Five-inspired personality traits, emotional mood valence, episodic memory ring-buffer, lifecycle aging (`youth`/`adult`/`elder`), utility-driven goal selection (`tend_hearth`, `forage`, `socialize`, `craft`, `shelter`, `explore`, `rest`, `converse`), social knowledge transfer, and observation-based discovery.
  - `ecology.ts`: Interconnected soil moisture, soil fertility, flora biomass, Lotka-Volterra-inspired herbivore/predator balance, insect decomposition, river flow, drought stress, wildfire risk, and harvest impact/regeneration.
- **Deterministic Terrain & World (`src/world/`)**:
  - `noise.ts` + `biomes.ts`: Seeded Mulberry32 PRNG (`src/simulation/rng.ts`) + multi-octave fBM/ridged/domain-warped terrain synthesis with landmark flattening, Mirror Lake basin depression, and hydraulic stream carving.
  - `chunks.ts`: Multi-LOD chunk meshes sharing exact edge heights plus distant horizon ring.
  - `sdfLandforms.ts`: 3D Surface-Nets SDF overhanging cliff massif & walkable crystal cavern grotto.
  - `architecture.ts` + `landmarks.ts` + `structures.ts`: Classical 13-stone voussoir sanctuary arch & astrolabe, 4-tier timber lookout tower with X-bracing, arched footbridge, layered campfire flame, 3 Sun-Dial Beacons, and persistent player-built Timber Shelters & Waystone Lanterns.
  - `flora.ts` + `proceduralAssets.ts`: GPU-instanced pines, multi-cluster broadleaf oaks, curved grass blades, boulders, logs, wildflowers, and collectibles with wind sway, backlit subsurface scattering, and procedural CanvasTexture normal maps (zero external asset 404s).
  - `waterAndSky.ts` + `weatherAndParticles.ts`: Procedural sky dome with 6-step raymarched volumetric clouds, Aurora Borealis ribbons, storm lightning flashes, Mirror Lake Fresnel/depth/shoreline foam/raindrop ripples, cascading waterfall, and pooled soft-radial particles.
  - `ssaoPass.ts` + `colorGrading.ts`: Custom Three.js r188-compatible depth-aware SSAO and color grading passes (enabled on hardware GPUs; cleanly bypassed on software WebGL2).

## 3. UI Shell (`src/components/`)
- `GameTitle.tsx`: Live animated valley vista with inline SVG wordmark and `Explore Valley` entry.
- `GameHUD.tsx`: Compact vitals, 360° horizon compass tape with landmark pips, Pack/Atlas/Audio/Save/Settings/Pause controls, contextual interact prompt, quick-belt, and compact mobile touch movement pad.
- `WorldPanels.tsx`: Field Crafting & Building Drawer (`[I]`) and interactive top-down Biome Valley Atlas (`[Tab]` / `[Shift+M]`) with **Map**, **Ecology / Settlements**, and **People (NPC Minds)** tabs.
- `Overlays.tsx`: Live Graphics/World Settings drawer, Pause modal, and Game Over modal.

## 4. Technical Decisions & Constraints
- **WebGL2 (with Hardware vs Software Detection)**: `OpenWorldEngine` detects software renderers (e.g., SwiftShader) via `WEBGL_debug_renderer_info` and disables expensive shadows/post-processing while preserving IBL (`RoomEnvironment` PMREM), full world geometry, and pacing frames via `fenceSync` polling.
- **No Unnecessary WASM Bloat**: External repositories (`rapier`, `recast-navigation-js`, `meshoptimizer`, `KTX-Software`, `pmndrs/postprocessing`) were evaluated against Vite 8 + software-GL stability and omitted in favor of zero-dependency deterministic TypeScript collision/terrain math, procedural normal-mapped PBR assets, and native Three.js r188 post-processing addons.
- **No Paid External AI API**: Paid API key setup was declined; the game is 100% self-contained and offline-ready.
