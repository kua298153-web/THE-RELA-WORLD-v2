import * as THREE from 'three';
import type { SeasonType, WorldConfig } from '../types/world';
import { sampleTerrain } from './biomes';

export interface TerrainChunk {
  key: string;
  cx: number;
  cz: number;
  lod: number;
  mesh: THREE.Mesh;
}

export function segmentsForLod(lod: 0 | 1 | 2): number {
  if (lod === 0) return 56; // was 36
  if (lod === 1) return 20;
  return 10;
}

export function buildTerrainChunkGeometry(
  cx: number,
  cz: number,
  size: number,
  segments: number,
  config: WorldConfig,
  season: SeasonType
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const originX = cx * size;
  const originZ = cz * size;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + originX;
    const wz = pos.getZ(i) + originZ;
    const s = sampleTerrain(wx, wz, config, season);
    pos.setY(i, s.height);
    colors[i * 3] = s.r;
    colors[i * 3 + 1] = s.g;
    colors[i * 3 + 2] = s.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export function buildHorizonRing(
  config: WorldConfig,
  season: SeasonType,
  material: THREE.Material
): THREE.Mesh {
  const size = 560;
  const segs = 48;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wz = pos.getZ(i);
    const d = Math.hypot(wx, wz);
    const s = sampleTerrain(wx, wz, config, season);
    // Drop slightly beneath active inner chunks to guarantee zero Z-fighting
    const skirtDrop = d < 120 ? -1.4 : -0.45;
    pos.setY(i, s.height + skirtDrop);
    colors[i * 3] = s.r * 0.92;
    colors[i * 3 + 1] = s.g * 0.92;
    colors[i * 3 + 2] = s.b * 0.95;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'HorizonTerrainRing';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}
