# Third-Party Licenses & Repository Evaluation

## Active Runtime Dependencies
| Package | Version | License | Purpose |
| :--- | :--- | :--- | :--- |
| `three` | `^0.188.0` | MIT | WebGL2 3D rendering engine, PBR materials, instancing, post-processing addons |
| `react` / `react-dom` | `^19.0.1` | MIT | HUD, Title, Atlas, Pack & Craft, Settings, Pause UI shell |
| `lucide-react` | `^0.546.0` | ISC | Clean vector UI icons |
| `tailwindcss` / `@tailwindcss/vite` | `^4.3.3` | MIT | Utility-first CSS styling |
| `vite` | `^8.3.0` | MIT | Dev server and production bundler |
| `typescript` | `^7.0.2` | Apache-2.0 | Static type safety |
| `tsx` | `^4.21.0` | MIT | TypeScript execution for unit/integration test suite |

## Evaluated External Repositories (Not Added)
- `pmndrs/postprocessing` — Not added; Three.js r188 native `EffectComposer` + custom `VerdantSSAOShader` and `ColorGradingShader` already provide zero-conflict post-processing.
- `dimforge/rapier` / `recast-navigation-js` — Not added; WASM bundle overhead and headless software-WebGL complexity outweigh benefits for this compact deterministic terrain runtime.
- `meshoptimizer` / `KTX-Software` / `glTF Sample Assets` — Not added; procedural `BufferGeometry` + `CanvasTexture` PBR maps guarantee instant load and zero external network 404s.
- `THREE.Terrain` — Not added; custom seeded `noise.ts` + `biomes.ts` + `chunks.ts` + `sdfLandforms.ts` provide exact edge continuity, biome palettes, and cave overhangs.
