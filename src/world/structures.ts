import * as THREE from 'three';
import type { PlacedStructure } from '../types/world';
import type { ProceduralTextureBundle } from './proceduralAssets';
import type { ObstacleCollider } from './sdfLandforms';

export interface PlayerStructuresSystem {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  sync: (structures: readonly PlacedStructure[]) => void;
  dispose: () => void;
}

/**
 * Renders persistent player-constructed Timber Lean-To Shelters and Waystone Lanterns.
 */
export function createPlayerStructuresSystem(
  textures: ProceduralTextureBundle,
  castShadows: boolean
): PlayerStructuresSystem {
  const group = new THREE.Group();
  group.name = 'PlayerStructures';
  const colliders: ObstacleCollider[] = [];
  const meshes = new Map<string, THREE.Group>();
  const disposables: Array<{ dispose: () => void }> = [];

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlankMap,
    normalMap: textures.woodNormalMap,
    color: 0xd9c2a2,
    roughness: 0.85,
  });
  const canvasMat = new THREE.MeshPhysicalMaterial({
    color: 0xc9b58d,
    roughness: 0.92,
    sheen: 0.55,
    side: THREE.DoubleSide,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneBlockMap,
    normalMap: textures.stoneBlockNormalMap,
    color: 0xbcb6a8,
    roughness: 0.88,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.58, 0.65), toneMapped: false });
  const postGeo = new THREE.CylinderGeometry(0.08, 0.095, 1.0, 7);
  const roofGeo = new THREE.BoxGeometry(3.2, 0.12, 2.5);
  const floorGeo = new THREE.BoxGeometry(2.9, 0.14, 2.2);
  const pillarGeo = new THREE.CylinderGeometry(0.18, 0.24, 1.45, 6);
  const lampGeo = new THREE.OctahedronGeometry(0.19, 0);
  disposables.push(woodMat, canvasMat, stoneMat, glowMat, postGeo, roofGeo, floorGeo, pillarGeo, lampGeo);

  const buildMesh = (s: PlacedStructure): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(s.x, s.y - 0.06, s.z);
    g.rotation.y = s.yaw;

    if (s.kind === 'shelter') {
      const floor = new THREE.Mesh(floorGeo, woodMat);
      floor.position.y = 0.07;
      floor.receiveShadow = true;
      const roof = new THREE.Mesh(roofGeo, canvasMat);
      roof.position.set(0, 1.9, 0);
      roof.rotation.x = -0.22;
      roof.castShadow = castShadows;
      g.add(floor, roof);
      // Match post tops flush to the underside of the sloped roof plane (y = 1.9 + z * tan(0.22) - 0.06 / cos(0.22))
      for (const px of [-1.28, 1.28]) {
        for (const pz of [-0.88, 0.88]) {
          const postHeight = pz > 0 ? 1.88 : 1.5;
          const p = new THREE.Mesh(postGeo, woodMat);
          p.scale.y = postHeight;
          p.position.set(px, 0.14 + postHeight * 0.5, pz);
          p.castShadow = castShadows;
          g.add(p);
        }
      }
      const lantern = new THREE.Mesh(lampGeo, glowMat);
      lantern.position.set(0, 1.78, 0.72);
      g.add(lantern);
    } else {
      const pillar = new THREE.Mesh(pillarGeo, stoneMat);
      pillar.position.y = 0.72;
      pillar.castShadow = castShadows;
      pillar.receiveShadow = true;
      const lamp = new THREE.Mesh(lampGeo, glowMat);
      lamp.position.y = 1.72;
      const light = new THREE.PointLight(0xffb44c, 3.2, 16, 1.6);
      light.position.y = 1.78;
      g.add(pillar, lamp, light);
    }
    return g;
  };

  return {
    group,
    colliders,
    sync: (structures) => {
      const activeIds = new Set(structures.map((s) => s.id));
      for (const [id, mesh] of meshes.entries()) {
        if (!activeIds.has(id)) {
          group.remove(mesh);
          meshes.delete(id);
        }
      }
      colliders.length = 0;
      for (const s of structures) {
        if (!meshes.has(s.id)) {
          const mesh = buildMesh(s);
          meshes.set(s.id, mesh);
          group.add(mesh);
        }
        colliders.push({ x: s.x, z: s.z, radius: s.kind === 'shelter' ? 1.25 : 0.45, height: 2.2, baseY: s.y });
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
