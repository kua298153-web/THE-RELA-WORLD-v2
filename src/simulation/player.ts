import * as THREE from 'three';
import type { ProceduralTextureBundle } from '../world/proceduralAssets';
import { computePlayerLocomotionState, computeSecondaryMotion } from './controller';

export interface PlayerRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  foreArmL: THREE.Group;
  foreArmR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  shinL: THREE.Group;
  shinR: THREE.Group;
  scarfTail: THREE.Group;
  gliderWing: THREE.Group;
  heldStone: THREE.Mesh;
  torchGroup: THREE.Group;
  torchLight: THREE.PointLight;
  contactShadow: THREE.Mesh;
  updateAnimation: (params: {
    dt: number;
    time: number;
    speed: number;
    isSprinting: boolean;
    isCrouching: boolean;
    isGrounded: boolean;
    isSwimming: boolean;
    isGliding?: boolean;
    holdingStone: boolean;
    torchActive: boolean;
    verticalVel?: number;
    yawVel?: number;
    lookYawOffset?: number;
    lookPitch?: number;
    nearLitCampfire?: boolean;
    landingImpulse?: number;
    windStrength?: number;
    sunDir?: THREE.Vector3;
  }) => void;
  dispose: () => void;
}

function applySubsurfaceSkinShader(
  mat: THREE.MeshPhysicalMaterial,
  sunDirUniform: { value: THREE.Vector3 },
  sssColorHex = 0xe85a38
): void {
  const sssColor = new THREE.Color(sssColorHex);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDirSSS = sunDirUniform;
    shader.uniforms.uSSSColor = { value: sssColor };
    shader.vertexShader =
      `varying vec3 vSssNormalW;\nvarying vec3 vSssPosW;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vSssNormalW = normalize(mat3(modelMatrix) * objectNormal);
      vSssPosW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `
    );
    shader.fragmentShader =
      `uniform vec3 uSunDirSSS;\nuniform vec3 uSSSColor;\nvarying vec3 vSssNormalW;\nvarying vec3 vSssPosW;\n` +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      vec3 sssN = normalize(vSssNormalW);
      vec3 sssV = normalize(cameraPosition - vSssPosW);
      float wrapNdotL = clamp(dot(sssN, normalize(uSunDirSSS)) * 0.5 + 0.5, 0.0, 1.0);
      float terminator = pow(1.0 - abs(dot(sssN, normalize(uSunDirSSS))), 2.2) * wrapNdotL;
      float rimBack = pow(1.0 - max(dot(sssN, sssV), 0.0), 2.5) * max(dot(-sssV, normalize(uSunDirSSS)), 0.0);
      totalEmissiveRadiance += uSSSColor * (terminator * 0.14 + rimBack * 0.22);
      `
    );
  };
  mat.customProgramCacheKey = () => 'skin_sss_wrap_v1';
}

function buildSculptedTorsoGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.02),
    new THREE.Vector2(0.23, 0.14),
    new THREE.Vector2(0.185, 0.28),
    new THREE.Vector2(0.215, 0.44),
    new THREE.Vector2(0.245, 0.60),
    new THREE.Vector2(0.14, 0.70),
    new THREE.Vector2(0.08, 0.73),
    new THREE.Vector2(0.0, 0.73),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, p.getZ(i) * 0.66);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedBootGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CapsuleGeometry(0.068, 0.14, 6, 12);
  geo.rotateX(Math.PI / 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const z = p.getZ(i);
    if (y < -0.02) p.setY(i, -0.02);
    if (z < 0) p.setX(i, p.getX(i) * 1.12);
    else p.setX(i, p.getX(i) * 0.85);
  }
  geo.translate(0, 0.02, -0.04);
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.142, 20, 16);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    y *= 1.14;
    z *= 1.04;
    if (y < 0) {
      const jawT = Math.min(1, -y / 0.16);
      x *= 1 - jawT * 0.32;
      if (z < 0) z *= 1 + jawT * 0.12;
      else z *= 1 - jawT * 0.25;
    }
    if (z < -0.08 && y > 0.01 && y < 0.07) z -= 0.012;
    p.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createPlayerRig(textures: ProceduralTextureBundle, castShadows: boolean): PlayerRig {
  const root = new THREE.Group();
  root.name = 'PlayerCharacter';
  const disposables: Array<{ dispose: () => void }> = [];
  const sunDirUniform = { value: new THREE.Vector3(0.4, 0.7, -0.45).normalize() };

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a786,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.06,
    clearcoatRoughness: 0.7,
  });
  applySubsurfaceSkinShader(skinMat, sunDirUniform, 0xe05535);

  const jacketMat = new THREE.MeshPhysicalMaterial({
    color: 0x364f3d,
    roughness: 0.88,
    metalness: 0.02,
    sheen: 0.75,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0x708c74),
  });
  const trimMat = new THREE.MeshPhysicalMaterial({
    color: 0x9c5e31,
    roughness: 0.42,
    metalness: 0.06,
    clearcoat: 0.22,
    clearcoatRoughness: 0.45,
  });
  const scarfMat = new THREE.MeshPhysicalMaterial({
    color: 0xb84a32,
    roughness: 0.9,
    sheen: 0.85,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xe6886e),
    side: THREE.DoubleSide,
  });
  const pantsMat = new THREE.MeshPhysicalMaterial({
    color: 0x34312d,
    roughness: 0.9,
    sheen: 0.4,
    sheenRoughness: 0.8,
    sheenColor: new THREE.Color(0x5b554e),
  });
  const bootMat = new THREE.MeshPhysicalMaterial({
    color: 0x261c15,
    roughness: 0.36,
    metalness: 0.08,
    clearcoat: 0.35,
    clearcoatRoughness: 0.38,
  });
  const packMat = new THREE.MeshStandardMaterial({
    map: textures.woodPlankMap,
    color: 0x6e543b,
    roughness: 0.86,
    metalness: 0.02,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd6b064,
    roughness: 0.24,
    metalness: 0.92,
  });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x291e16, roughness: 0.78 });
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.22 });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: 0x3c5f4b,
    roughness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0b0c0d });
  const gliderFabricMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6d9be,
    roughness: 0.72,
    sheen: 0.6,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.94,
  });

  disposables.push(
    skinMat, jacketMat, trimMat, scarfMat, pantsMat, bootMat,
    packMat, brassMat, hairMat, scleraMat, irisMat, pupilMat, gliderFabricMat
  );

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const torsoGeo = buildSculptedTorsoGeometry();
  const beltGeo = new THREE.TorusGeometry(0.185, 0.026, 8, 22);
  beltGeo.rotateX(Math.PI / 2);
  const buckleGeo = new THREE.BoxGeometry(0.065, 0.055, 0.022);
  const canteenGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.12, 10);
  disposables.push(torsoGeo, beltGeo, buckleGeo, canteenGeo);

  const coat = new THREE.Mesh(torsoGeo, jacketMat);
  coat.position.y = 0.76;
  coat.castShadow = castShadows;
  coat.receiveShadow = true;

  const belt = new THREE.Mesh(beltGeo, bootMat);
  belt.scale.set(1.04, 1, 0.74);
  belt.position.y = 1.03;
  const buckle = new THREE.Mesh(buckleGeo, brassMat);
  buckle.position.set(0, 1.03, -0.14);
  const canteen = new THREE.Mesh(canteenGeo, brassMat);
  canteen.position.set(0.21, 0.96, 0.03);
  canteen.rotation.z = -0.18;

  const packBodyGeo = new THREE.CapsuleGeometry(0.14, 0.28, 6, 10);
  const strapGeo = new THREE.TorusGeometry(0.16, 0.018, 6, 14, Math.PI * 1.15);
  const bedrollGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.42, 12);
  bedrollGeo.rotateZ(Math.PI / 2);
  disposables.push(packBodyGeo, strapGeo, bedrollGeo);

  const backpack = new THREE.Mesh(packBodyGeo, packMat);
  backpack.scale.set(1.18, 1.0, 0.75);
  backpack.position.set(0, 1.21, 0.21);
  backpack.castShadow = castShadows;
  const bedroll = new THREE.Mesh(bedrollGeo, trimMat);
  bedroll.position.set(0, 1.48, 0.21);
  bedroll.castShadow = castShadows;

  for (const sx of [-0.11, 0.11]) {
    const strap = new THREE.Mesh(strapGeo, trimMat);
    strap.rotation.y = Math.PI / 2;
    strap.position.set(sx, 1.23, 0.04);
    bodyPivot.add(strap);
  }

  const scarfCollarGeo = new THREE.TorusGeometry(0.125, 0.042, 8, 18);
  scarfCollarGeo.rotateX(Math.PI / 2);
  const scarfTailGeo = new THREE.PlaneGeometry(0.14, 0.56, 2, 5);
  scarfTailGeo.translate(0, -0.28, 0);
  disposables.push(scarfCollarGeo, scarfTailGeo);

  const scarfCollar = new THREE.Mesh(scarfCollarGeo, scarfMat);
  scarfCollar.position.set(0, 1.48, -0.01);
  const scarfTail = new THREE.Group();
  scarfTail.position.set(0.06, 1.46, 0.12);
  scarfTail.rotation.x = 0.28;
  scarfTail.add(new THREE.Mesh(scarfTailGeo, scarfMat));

  // Deployable Thermal Wing-Glider
  const gliderWing = new THREE.Group();
  gliderWing.position.set(0, 1.54, 0.2);
  gliderWing.visible = false;
  const sparGeo = new THREE.CylinderGeometry(0.024, 0.024, 2.7, 6);
  sparGeo.rotateZ(Math.PI / 2);
  const sailGeo = new THREE.BufferGeometry();
  sailGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        0, 0, -0.28,
        -1.35, 0.1, 0.35,
        0, 0.06, 0.58,
        0, 0, -0.28,
        0, 0.06, 0.58,
        1.35, 0.1, 0.35,
      ]),
      3
    )
  );
  sailGeo.computeVertexNormals();
  disposables.push(sparGeo, sailGeo);
  gliderWing.add(new THREE.Mesh(sparGeo, trimMat), new THREE.Mesh(sailGeo, gliderFabricMat));

  bodyPivot.add(coat, belt, buckle, canteen, backpack, bedroll, scarfCollar, scarfTail, gliderWing);

  // Sculpted Head & Facial Anatomy
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.49, 0);

  const neckGeo = new THREE.CylinderGeometry(0.058, 0.074, 0.12, 12);
  const headGeo = buildSculptedHeadGeometry();
  const noseGeo = new THREE.ConeGeometry(0.022, 0.058, 6);
  noseGeo.rotateX(-Math.PI * 0.44);
  const earGeo = new THREE.SphereGeometry(0.028, 8, 6);
  earGeo.scale(0.45, 1.15, 0.75);
  const eyeBallGeo = new THREE.SphereGeometry(0.021, 10, 8);
  const irisGeo = new THREE.SphereGeometry(0.013, 8, 6);
  const pupilGeo = new THREE.SphereGeometry(0.007, 6, 6);
  const browGeo = new THREE.CapsuleGeometry(0.009, 0.036, 4, 6);
  browGeo.rotateZ(Math.PI / 2);
  const hoodGeo = new THREE.SphereGeometry(0.156, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const rimGeo = new THREE.TorusGeometry(0.146, 0.026, 8, 20);
  rimGeo.rotateX(Math.PI / 2);
  disposables.push(neckGeo, headGeo, noseGeo, earGeo, eyeBallGeo, irisGeo, pupilGeo, browGeo, hoodGeo, rimGeo);

  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 0.04;
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 0.18;
  head.castShadow = castShadows;
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, 0.165, -0.148);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.135, 0.175, 0.01);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.135, 0.175, 0.01);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeBallGeo, scleraMat);
    eye.position.set(side * 0.048, 0.195, -0.122);
    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.position.set(side * 0.048, 0.195, -0.135);
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 0.048, 0.195, -0.142);
    const brow = new THREE.Mesh(browGeo, hairMat);
    brow.position.set(side * 0.048, 0.224, -0.13);
    brow.rotation.z = side * -0.1;
    headPivot.add(eye, iris, pupil, brow);
  }
  const beanie = new THREE.Mesh(hoodGeo, scarfMat);
  beanie.position.set(0, 0.20, 0.01);
  beanie.rotation.x = 0.18;
  const beanieRim = new THREE.Mesh(rimGeo, trimMat);
  beanieRim.position.set(0, 0.215, 0.005);
  beanieRim.rotation.x = 0.18;
  headPivot.add(neck, head, nose, earL, earR, beanie, beanieRim);
  bodyPivot.add(headPivot);

  // Two-Segment Articulated Arms
  const shoulderGeo = new THREE.SphereGeometry(0.068, 10, 8);
  const upperArmGeo = new THREE.CapsuleGeometry(0.056, 0.22, 6, 10);
  const elbowGeo = new THREE.SphereGeometry(0.052, 8, 8);
  const foreArmGeo = new THREE.CapsuleGeometry(0.046, 0.21, 6, 10);
  const handGeo = new THREE.SphereGeometry(0.046, 10, 8);
  handGeo.scale(0.85, 1.1, 0.72);
  disposables.push(shoulderGeo, upperArmGeo, elbowGeo, foreArmGeo, handGeo);

  const makeArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.26, 1.40, 0);
    const sJoint = new THREE.Mesh(shoulderGeo, jacketMat);
    const upper = new THREE.Mesh(upperArmGeo, jacketMat);
    upper.position.y = -0.14;
    upper.castShadow = castShadows;
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    const eJoint = new THREE.Mesh(elbowGeo, trimMat);
    const fore = new THREE.Mesh(foreArmGeo, trimMat);
    fore.position.y = -0.13;
    fore.castShadow = castShadows;
    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.set(0, -0.28, -0.01);
    elbow.add(eJoint, fore, hand);
    shoulder.add(sJoint, upper, elbow);
    return { shoulder, elbow };
  };
  const left = makeArm(-1);
  const right = makeArm(1);
  const armL = left.shoulder;
  const foreArmL = left.elbow;
  const armR = right.shoulder;
  const foreArmR = right.elbow;
  bodyPivot.add(armL, armR);

  // Held stone & torch
  const stoneGeo = new THREE.DodecahedronGeometry(0.085, 1);
  const stoneMat = new THREE.MeshStandardMaterial({ map: textures.strataRockMap, roughness: 0.85 });
  const heldStone = new THREE.Mesh(stoneGeo, stoneMat);
  heldStone.position.set(0, -0.29, -0.06);
  heldStone.visible = false;
  foreArmR.add(heldStone);
  disposables.push(stoneGeo, stoneMat);

  const torchGroup = new THREE.Group();
  torchGroup.position.set(0, -0.27, -0.07);
  torchGroup.rotation.x = 0.45;
  const torchStickGeo = new THREE.CylinderGeometry(0.022, 0.018, 0.52, 8);
  const torchHeadGeo = new THREE.SphereGeometry(0.052, 8, 6);
  const torchFlameGeo = new THREE.ConeGeometry(0.068, 0.24, 8);
  const torchFlameMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  const stick = new THREE.Mesh(torchStickGeo, packMat);
  stick.position.y = 0.2;
  const tHead = new THREE.Mesh(torchHeadGeo, bootMat);
  tHead.position.y = 0.44;
  const flame = new THREE.Mesh(torchFlameGeo, torchFlameMat);
  flame.position.y = 0.54;
  const torchLight = new THREE.PointLight(0xff9c3e, 0, 16, 1.5);
  torchLight.position.y = 0.56;
  torchGroup.add(stick, tHead, flame, torchLight);
  torchGroup.visible = false;
  foreArmL.add(torchGroup);
  disposables.push(torchStickGeo, torchHeadGeo, torchFlameGeo, torchFlameMat);

  // Two-Segment Articulated Legs
  const thighGeo = new THREE.CapsuleGeometry(0.084, 0.26, 6, 10);
  const kneeGeo = new THREE.SphereGeometry(0.072, 8, 8);
  const shinGeo = new THREE.CapsuleGeometry(0.068, 0.25, 6, 10);
  const bootGeo = buildSculptedBootGeometry();
  const cuffGeo = new THREE.CylinderGeometry(0.074, 0.07, 0.09, 10);
  disposables.push(thighGeo, kneeGeo, shinGeo, bootGeo, cuffGeo);

  const makeLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.115, 0.80, 0);
    const thigh = new THREE.Mesh(thighGeo, pantsMat);
    thigh.position.y = -0.18;
    thigh.castShadow = castShadows;
    const knee = new THREE.Group();
    knee.position.set(0, -0.37, 0);
    const kJoint = new THREE.Mesh(kneeGeo, pantsMat);
    const shin = new THREE.Mesh(shinGeo, pantsMat);
    shin.position.y = -0.18;
    shin.castShadow = castShadows;
    const cuff = new THREE.Mesh(cuffGeo, bootMat);
    cuff.position.y = -0.33;
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.y = -0.39;
    boot.castShadow = castShadows;
    knee.add(kJoint, shin, cuff, boot);
    hip.add(thigh, knee);
    return { hip, knee };
  };
  const lLeg = makeLeg(-1);
  const rLeg = makeLeg(1);
  const legL = lLeg.hip;
  const shinL = lLeg.knee;
  const legR = rLeg.hip;
  const shinR = rLeg.knee;
  bodyPivot.add(legL, legR);

  // Soft radial contact shadow
  const shadowGeo = new THREE.CircleGeometry(0.62, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.y = 0.025;
  root.add(contactShadow);
  disposables.push(shadowGeo, shadowMat);

  let gaitPhase = 0;

  const updateAnimation: PlayerRig['updateAnimation'] = ({
    dt,
    time,
    speed,
    isSprinting,
    isCrouching,
    isGrounded,
    isSwimming,
    isGliding = false,
    holdingStone,
    torchActive,
    verticalVel = 0,
    yawVel = 0,
    lookYawOffset = 0,
    lookPitch = 0,
    nearLitCampfire = false,
    landingImpulse = 0,
    windStrength = 0.5,
    sunDir,
  }) => {
    if (sunDir) sunDirUniform.value.copy(sunDir);
    heldStone.visible = holdingStone;
    torchGroup.visible = torchActive;
    gliderWing.visible = isGliding;
    torchLight.intensity = torchActive ? 3.5 + Math.sin(time * 14) * 0.4 : 0;

    if (speed > 0.15) {
      gaitPhase += speed * dt * (isSwimming ? 1.45 : isSprinting ? 1.55 : 1.75);
    }

    const state = computePlayerLocomotionState({
      speed,
      verticalVel,
      isGrounded,
      isSprinting,
      isCrouching,
      isSwimming,
      nearLitCampfire,
    });
    const motion = computeSecondaryMotion({
      state,
      speed,
      yawVel,
      lookYawOffset,
      lookPitch,
      landingImpulse,
      time,
    });

    const crouchTargetY = isCrouching ? -0.34 : isSwimming ? -0.52 : 0;
    const damp = 1 - Math.exp(-13 * dt);

    bodyPivot.rotation.x += ((isGliding ? 0.48 : motion.torsoPitch) - bodyPivot.rotation.x) * damp;
    bodyPivot.rotation.z += (motion.torsoRoll - bodyPivot.rotation.z) * damp;
    bodyPivot.position.x += (motion.idleShiftX - bodyPivot.position.x) * damp;
    bodyPivot.scale.set(
      bodyPivot.scale.x + (motion.scaleXZ - bodyPivot.scale.x) * damp,
      bodyPivot.scale.y + (motion.scaleY - bodyPivot.scale.y) * damp,
      bodyPivot.scale.z + (motion.scaleXZ - bodyPivot.scale.z) * damp
    );

    const flutterSpeed = 4.2 + speed * 1.1 + windStrength * 3.0;
    scarfTail.rotation.x = 0.25 + Math.min(0.95, speed * 0.1 + windStrength * 0.2) + Math.sin(time * flutterSpeed) * 0.14;
    scarfTail.rotation.z = Math.cos(time * flutterSpeed * 0.8) * 0.12;

    if (isGliding) {
      contactShadow.visible = false;
      armL.rotation.set(-1.25, 0, -0.75);
      foreArmL.rotation.x = -0.35;
      armR.rotation.set(-1.25, 0, 0.75);
      foreArmR.rotation.x = -0.35;
      legL.rotation.x = -0.25;
      shinL.rotation.x = 0.35;
      legR.rotation.x = -0.32;
      shinR.rotation.x = 0.42;
    } else if (isSwimming) {
      const swimStroke = Math.sin(gaitPhase);
      bodyPivot.position.y += (crouchTargetY + Math.sin(time * 2.5) * 0.06 - bodyPivot.position.y) * damp;
      armL.rotation.set(-1.2 + swimStroke * 0.85, 0, -0.25);
      armR.rotation.set(-1.2 - swimStroke * 0.85, 0, 0.25);
      foreArmL.rotation.x = -0.4;
      foreArmR.rotation.x = -0.4;
      legL.rotation.x = swimStroke * 0.42;
      legR.rotation.x = -swimStroke * 0.42;
      shinL.rotation.x = Math.max(0, -swimStroke) * 0.5;
      shinR.rotation.x = Math.max(0, swimStroke) * 0.5;
      contactShadow.visible = false;
    } else {
      contactShadow.visible = isGrounded;
      const swingAmp = Math.min(1, speed / 5.5) * (isSprinting ? 0.82 : isCrouching ? 0.4 : 0.58);
      const bob = Math.abs(Math.sin(gaitPhase)) * swingAmp * 0.1;
      const breath = Math.sin(time * 2.1) * 0.012;
      bodyPivot.position.y += (crouchTargetY + bob + breath - bodyPivot.position.y) * damp;

      if (!isGrounded) {
        legL.rotation.x = verticalVel > 0 ? 0.42 : 0.18;
        shinL.rotation.x = 0.55;
        legR.rotation.x = verticalVel > 0 ? -0.24 : -0.32;
        shinR.rotation.x = 0.42;
        armL.rotation.set(-0.42, 0, -0.2);
        armR.rotation.set(0.28, 0, 0.2);
        foreArmL.rotation.x = -0.5;
        foreArmR.rotation.x = -0.5;
      } else {
        const s = Math.sin(gaitPhase);
        const c = Math.cos(gaitPhase);
        legL.rotation.x = s * swingAmp;
        legR.rotation.x = -s * swingAmp;
        shinL.rotation.x = isCrouching ? 0.85 : Math.max(0.06, -c * swingAmp * 0.95);
        shinR.rotation.x = isCrouching ? 0.85 : Math.max(0.06, c * swingAmp * 0.95);

        const warmArm = motion.warmGesture * (-0.75 + Math.sin(time * 3.1) * 0.08);
        armL.rotation.set(
          torchActive ? -0.55 + s * 0.08 : motion.warmGesture > 0.5 ? warmArm : -s * swingAmp * 0.78,
          0,
          -0.06
        );
        foreArmL.rotation.x = torchActive ? -0.65 : -0.28 - Math.max(0, -s) * 0.35;

        armR.rotation.set(
          holdingStone ? -0.45 + s * 0.06 : motion.warmGesture > 0.5 ? warmArm : s * swingAmp * 0.78,
          0,
          0.06
        );
        foreArmR.rotation.x = holdingStone ? -0.55 : -0.28 - Math.max(0, s) * 0.35;
      }
    }

    headPivot.rotation.x += (motion.headPitch - headPivot.rotation.x) * damp;
    headPivot.rotation.y += (motion.headYaw - headPivot.rotation.y) * damp;
  };

  return {
    root,
    bodyPivot,
    headPivot,
    armL,
    armR,
    foreArmL,
    foreArmR,
    legL,
    legR,
    shinL,
    shinR,
    scarfTail,
    gliderWing,
    heldStone,
    torchGroup,
    torchLight,
    contactShadow,
    updateAnimation,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
