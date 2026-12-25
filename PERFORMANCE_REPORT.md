# Performance Report

## Measurement Environment
- **Automated Verification Environment**: Linux container, Node.js v22, Headless Chromium via `playwright-cli` running **WebGL2 (Software / SwiftShader)** at `1440x900` and `390x844`.
- **Automatic Hardware Guard**: `OpenWorldEngine` inspects `WEBGL_debug_renderer_info` and automatically switches software renderers to `Low` preset (`pixelRatio: 1`, shadows/post-processing off) while keeping full world geometry and `RoomEnvironment` IBL. Hardware desktop GPUs default to `High` (`pixelRatio` capped at 2, 2048² PCFSoft shadows, half-res SSAO, bloom, and color grading).

## Measured Metrics (Actual Observed Runs)
- **Unit & Simulation Bridge Benchmarks (`npm test`)**:
  - Total suite execution (11 tests across `world.test.ts` + `bridge.test.ts`): **~0.73s**
  - `WorldSimulationBridge` initialization + 45 moisture/ecology steps: **~14–19 ms**
  - 3-tier spatial LOD hysteresis pass: **< 1 ms**
  - v3 Snapshot export/import round-trip (NPCs, memories, settlements, ecology, chunk deltas): **~4–7 ms**
- **Browser Runtime (Headless Software WebGL2, `1440x900`)**:
  - Active draw calls (observed in live Settings Drawer): **~323 draw calls** (instanced trees, grass, flowers, boulders, logs, landmarks, SDF cave, wildlife, NPCs).
  - Frame pacing: Managed cleanly via `gl.fenceSync` + polling so software GL never starves the UI/input thread.
  - True hardware GPU 60 FPS / 1% low measurements require running on a GPU-accelerated desktop browser; live `FPS`, `avgFrameMs`, and `p99FrameMs` are computed from a 90-frame ring buffer directly inside the **Settings Drawer**.
