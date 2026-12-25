import * as THREE from 'three';
import type { ProceduralTextureBundle } from '../world/proceduralAssets';
import type { SimNpcRecord } from './bridge/types';

export interface NpcRendererSystem {
  group: THREE.Group;
  sync: (npcs: readonly SimNpcRecord[], time: number) => void;
  dispose: () => void;
}

interface NpcVisual {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
}

export function createNpcRenderer(
  textures: ProceduralTextureBundle,
  castShadows: boolean
): NpcRendererSystem {
  const group = new THREE.Group();
  group.name = 'LivingNpcRenderer';
  const visuals = new Map<string, NpcVisual>();
  const disposables: Array<{ dispose: () => void }> = [];

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a786, roughness: 0.65 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x2c221a, roughness: 0.48 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x4e3624, roughness: 0.72 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99c48, roughness: 0.28, metalness: 0.88 });
  const scarfMat = new THREE.MeshPhysicalMaterial({ color: 0xd8cdb8, roughness: 0.9, sheen: 0.6 });

  const torsoGeo = new THREE.CapsuleGeometry(0.19, 0.42, 6, 10);
  const hemGeo = new THREE.CylinderGeometry(0.18, 0.25, 0.34, 10);
  const beltGeo = new THREE.TorusGeometry(0.195, 0.025, 6, 14);
  beltGeo.rotateX(Math.PI / 2);
  const buckleGeo = new THREE.BoxGeometry(0.06, 0.055, 0.02);
  const scarfGeo = new THREE.TorusGeometry(0.155, 0.042, 6, 14);
  scarfGeo.rotateX(Math.PI / 2);
  const packGeo = new THREE.BoxGeometry(0.24, 0.32, 0.14);
  const headGeo = new THREE.SphereGeometry(0.135, 12, 10);
  const limbGeo = new THREE.CapsuleGeometry(0.055, 0.34, 4, 8);
  const legGeo = new THREE.CapsuleGeometry(0.062, 0.48, 4, 8);
  const hatGeo = new THREE.ConeGeometry(0.19, 0.17, 10);
  const brimGeo = new THREE.CylinderGeometry(0.24, 0.25, 0.025, 12);
  const shadowGeo = new THREE.CircleGeometry(0.58, 16);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  disposables.push(
    skinMat, bootMat, leatherMat, brassMat, scarfMat,
    torsoGeo, hemGeo, beltGeo, buckleGeo, scarfGeo, packGeo,
    headGeo, limbGeo, legGeo, hatGeo, brimGeo, shadowGeo, shadowMat
  );

  const ensureVisual = (npc: SimNpcRecord): NpcVisual => {
    let v = visuals.get(npc.id);
    if (v) return v;

    const root = new THREE.Group();
    const body = new THREE.Group();
    const cloakMat = new THREE.MeshPhysicalMaterial({
      color: npc.cloakColor,
      roughness: 0.86,
      sheen: 0.72,
    });
    disposables.push(cloakMat);

    const torso = new THREE.Mesh(torsoGeo, cloakMat);
    torso.position.y = 0.94;
    torso.castShadow = castShadows;
    torso.receiveShadow = true;

    const hem = new THREE.Mesh(hemGeo, cloakMat);
    hem.position.y = 0.66;
    hem.castShadow = castShadows;

    const belt = new THREE.Mesh(beltGeo, leatherMat);
    belt.position.y = 0.88;
    const buckle = new THREE.Mesh(buckleGeo, brassMat);
    buckle.position.set(0, 0.88, -0.2);

    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.position.y = 1.29;

    const pack = new THREE.Mesh(packGeo, leatherMat);
    pack.position.set(0, 1.04, 0.2);
    pack.castShadow = castShadows;

    const headGroup = new THREE.Group();
    headGroup.position.y = 1.46;
    const head = new THREE.Mesh(headGeo, skinMat);
    head.castShadow = castShadows;
    const brim = new THREE.Mesh(brimGeo, bootMat);
    brim.position.y = 0.08;
    const hat = new THREE.Mesh(hatGeo, bootMat);
    hat.position.y = 0.17;
    hat.castShadow = castShadows;
    headGroup.add(head, brim, hat);

    const makeLimb = (
      x: number,
      y: number,
      mat: THREE.Material,
      geo: THREE.BufferGeometry = limbGeo,
      offsetY = -0.22
    ) => {
      const p = new THREE.Group();
      p.position.set(x, y, 0);
      const m = new THREE.Mesh(geo, mat);
      m.position.y = offsetY;
      m.castShadow = castShadows;
      p.add(m);
      return p;
    };

    const armL = makeLimb(-0.24, 1.2, cloakMat);
    const armR = makeLimb(0.24, 1.2, cloakMat);
    const legL = makeLimb(-0.1, 0.6, bootMat, legGeo, -0.3);
    const legR = makeLimb(0.1, 0.6, bootMat, legGeo, -0.3);

    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.04;

    body.add(torso, hem, belt, buckle, scarf, pack, headGroup, armL, armR, legL, legR);
    root.add(body, shadow);
    group.add(root);
    v = { root, body, head: headGroup, armL, armR, legL, legR };
    visuals.set(npc.id, v);
    return v;
  };

  return {
    group,
    sync: (npcs, time) => {
      for (const npc of npcs) {
        const v = ensureVisual(npc);
        v.root.visible = npc.alive && npc.lodTier !== 'cohort';
        if (!v.root.visible) continue;
        v.root.position.set(npc.position.x, npc.position.y, npc.position.z);
        v.root.rotation.y = npc.heading + Math.PI;
        const speed = Math.hypot(npc.velocity.x, npc.velocity.z);
        const phase = npc.id.length * 1.3;
        const swing = speed > 0.1 ? Math.sin(time * 5.2 + phase) * 0.42 : Math.sin(time * 1.4 + phase) * 0.04;
        v.legL.rotation.x = swing;
        v.legR.rotation.x = -swing;
        v.armL.rotation.x = -swing * 0.72;
        v.armR.rotation.x = swing * 0.72;
        // Subtle living breath & attentive idle glance
        v.body.position.y = speed > 0.1 ? Math.abs(Math.sin(time * 5.2 + phase)) * 0.035 : Math.sin(time * 1.9 + phase) * 0.012;
        v.head.rotation.y = speed > 0.1 ? 0 : Math.sin(time * 0.7 + phase) * 0.22;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
