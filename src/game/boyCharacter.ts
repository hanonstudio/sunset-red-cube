import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildBoyAnimationClips } from './autoRig';
import { createRubberDuckFactory, type DuckAssetFactory } from './duckModel';
import { applyPainterlyToonStyle } from './shaders';
import type { CharacterKind } from './types';

function easeInOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

const THROW_ANIM_DURATION = 0.44;

export interface StylizedEyeRig {
  leftEye: THREE.Mesh;
  rightEye: THREE.Mesh;
  leftMat: THREE.ShaderMaterial;
  rightMat: THREE.ShaderMaterial;
  blinkTimer: number;
  isBlinking: boolean;
  blinkTime: number;
  currentEmotion: {
    blink: number;
    happy: number;
    focus: number;
    wide: number;
    gazeX: number;
    gazeY: number;
  };
  dispose: () => void;
}

export interface OrganicBoyMaterials {
  skin: THREE.Material;
  shirt: THREE.Material;
  shorts: THREE.Material;
  boots: THREE.Material;
  bootAccent: THREE.Material;
  pocket: THREE.Material;
}

export interface BoyCharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  satchelGroup: THREE.Group;
  capGroup: THREE.Group;
  eyeRig: StylizedEyeRig;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  carryAnchor: THREE.Group;
  updateHeldDucks: (leftCount: number, rightCount: number) => void;
  triggerThrowAnim: (hand: 'left' | 'right') => void;
  setTargetHighlight: (amount: number) => void;
  updateAnimation: (params: {
    dt: number;
    elapsed: number;
    speed: number;
    walkDistance: number;
    grounded: boolean;
    carrying: boolean;
    squashY: number;
    squashXZ: number;
    vy?: number;
    turnRate?: number;
    justLanded?: boolean;
    isNearCube?: boolean;
    lookTargetPos?: THREE.Vector3 | null;
    aimTargetPos?: THREE.Vector3 | null;
  }) => void;
  dispose: () => void;
}

const _lookLocal = new THREE.Vector3();

/**
 * Custom shader for soft-edged, glowing pure-white storybook eyes that deform smoothly
 * across blink, happy squint (^_^), focused brow (>_<), and wide surprised (O_O) states.
 */
export function createStylizedWhiteEyes(
  headGroup: THREE.Object3D,
  options: { facingPositiveZ?: boolean; zOffset?: number; eyeScale?: number; withEyelashes?: boolean } = {},
): StylizedEyeRig {
  const { facingPositiveZ = false, zOffset = 0.249, eyeScale = 1.0, withEyelashes = false } = options;
  const eyeMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#fffef9') },
      uGlowColor: { value: new THREE.Color('#ffe8b3') },
      uBlink: { value: 0.0 },
      uHappy: { value: 0.0 },
      uFocus: { value: 0.0 },
      uWide: { value: 0.0 },
      uGaze: { value: new THREE.Vector2(0, 0) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uGlowColor;
      uniform float uBlink;
      uniform float uHappy;
      uniform float uFocus;
      uniform float uWide;
      uniform vec2 uGaze;
      varying vec2 vUv;

      void main() {
        // Normalize UVs to -1.0 .. 1.0 and apply subtle eye-dart gaze shift
        vec2 p = (vUv - 0.5) * 2.0 - uGaze;

        // 1. Wide / Surprised scale adjustment
        p /= (1.0 + uWide * 0.22);

        // 2. Determined / Focused brow slant (angles inner top edge downward)
        float browCut = p.y - (0.58 - uFocus * 0.45 + p.x * uFocus * 0.35);

        // 3. Happy squint curve (pushes bottom eyelid upward in an arc)
        float happyArch = -0.88 + uHappy * (1.15 - p.x * p.x * 0.65);

        // 4. Blink compression (squashes vertical opening to a thin line)
        float openHeight = mix(1.0, 0.06, uBlink);
        vec2 ovalP = vec2(p.x * 1.15, p.y / openHeight);

        float dist = length(ovalP);

        // Base soft oval mask + crisp dark ink outline matching character turnaround
        float alpha = 1.0 - smoothstep(0.80, 0.93, dist);

        // Apply happy lower-lid cut & focused brow cut
        alpha *= smoothstep(happyArch - 0.08, happyArch + 0.08, p.y);
        alpha *= 1.0 - smoothstep(-0.08, 0.08, browCut);

        if (alpha < 0.02) discard;

        // Subtle warm storybook glow near center + crisp dark ink border around oval
        vec3 fillCol = mix(uGlowColor, uColor, smoothstep(0.8, 0.2, dist));
        float outlineMask = smoothstep(0.68, 0.78, dist);
        vec3 inkCol = vec3(0.14, 0.09, 0.07);
        vec3 finalCol = mix(fillCol, inkCol, outlineMask * 0.94);
        gl_FragColor = vec4(finalCol, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const leftMat = eyeMaterial.clone();
  const rightMat = eyeMaterial.clone();
  eyeMaterial.dispose();

  // Sized and curved cleanly for the sculpted chubby-cheek head
  const planeGeo = new THREE.PlaneGeometry(0.114 * eyeScale, 0.132 * eyeScale);

  const leftEye = new THREE.Mesh(planeGeo, leftMat);
  const rightEye = new THREE.Mesh(planeGeo, rightMat);

  if (facingPositiveZ) {
    leftEye.position.set(0.070, -0.004, zOffset);
    leftEye.rotation.y = 0.24;

    rightEye.position.set(-0.070, -0.004, zOffset);
    rightEye.rotation.y = -0.24;
    rightEye.scale.x = -1;
  } else {
    leftEye.position.set(-0.082, 0.028, -zOffset);
    leftEye.rotation.y = Math.PI + 0.24;

    rightEye.position.set(0.082, 0.028, -zOffset);
    rightEye.rotation.y = Math.PI - 0.24;
    rightEye.scale.x = -1;
  }

  leftEye.frustumCulled = false;
  rightEye.frustumCulled = false;

  const extraDisposables: Array<{ dispose: () => void }> = [];
  if (withEyelashes) {
    const lashMat = new THREE.MeshBasicMaterial({
      color: 0x221612,
      side: THREE.DoubleSide,
    });
    const upperLashGeo = new THREE.BoxGeometry(0.032 * eyeScale, 0.0085 * eyeScale, 0.005);
    const lowerLashGeo = new THREE.BoxGeometry(0.024 * eyeScale, 0.007 * eyeScale, 0.005);
    extraDisposables.push(lashMat, upperLashGeo, lowerLashGeo);

    for (const eyeMesh of [leftEye, rightEye]) {
      const upperWing = new THREE.Mesh(upperLashGeo, lashMat);
      upperWing.position.set(0.038 * eyeScale, 0.043 * eyeScale, 0.004);
      upperWing.rotation.z = 0.42;
      upperWing.frustumCulled = false;
      eyeMesh.add(upperWing);

      const lowerWing = new THREE.Mesh(lowerLashGeo, lashMat);
      lowerWing.position.set(0.043 * eyeScale, 0.025 * eyeScale, 0.004);
      lowerWing.rotation.z = 0.16;
      lowerWing.frustumCulled = false;
      eyeMesh.add(lowerWing);
    }
  }

  headGroup.add(leftEye, rightEye);

  return {
    leftEye,
    rightEye,
    leftMat,
    rightMat,
    blinkTimer: 2.5,
    isBlinking: false,
    blinkTime: 0,
    currentEmotion: { blink: 0, happy: 0, focus: 0, wide: 0, gazeX: 0, gazeY: 0 },
    dispose: () => {
      planeGeo.dispose();
      leftMat.dispose();
      rightMat.dispose();
      for (const item of extraDisposables) item.dispose();
    },
  };
}

export function updateStylizedWhiteEyes(
  eyeRig: StylizedEyeRig,
  {
    dt,
    speed,
    isGrounded,
    velocityY,
    justLanded = false,
    isNearCube = false,
    isPushingOrLifting = false,
    gazeTargetX = 0,
    gazeTargetY = 0,
  }: {
    dt: number;
    speed: number;
    isGrounded: boolean;
    velocityY: number;
    justLanded?: boolean;
    isNearCube?: boolean;
    isPushingOrLifting?: boolean;
    gazeTargetX?: number;
    gazeTargetY?: number;
  },
): void {
  // 1. Determine target emotion from gameplay state
  let targetHappy = 0.0;
  let targetFocus = 0.0;
  let targetWide = 0.0;

  if (justLanded) {
    targetHappy = 0.85;
  } else if (!isGrounded && velocityY > 2.0) {
    targetWide = 0.9;
  } else if (isPushingOrLifting) {
    targetFocus = 0.95;
  } else if (isNearCube) {
    targetWide = 0.45;
  } else if (speed < 0.2) {
    targetHappy = 0.25;
  }

  // 2. Smoothly blend emotion weights & eye dart gaze
  const e = eyeRig.currentEmotion;
  const blendSpeed = justLanded ? 18.0 : 7.0;
  const blendT = Math.min(1, dt * blendSpeed);
  e.happy = THREE.MathUtils.lerp(e.happy, targetHappy, blendT);
  e.focus = THREE.MathUtils.lerp(e.focus, targetFocus, blendT);
  e.wide = THREE.MathUtils.lerp(e.wide, targetWide, blendT);
  e.gazeX = THREE.MathUtils.lerp(e.gazeX, gazeTargetX, Math.min(1, dt * 10.0));
  e.gazeY = THREE.MathUtils.lerp(e.gazeY, gazeTargetY, Math.min(1, dt * 10.0));

  // 3. Natural Blinking Cycle
  eyeRig.blinkTimer -= dt;
  if (eyeRig.blinkTimer <= 0 && !eyeRig.isBlinking) {
    eyeRig.isBlinking = true;
    eyeRig.blinkTime = 0;
  }

  if (eyeRig.isBlinking) {
    eyeRig.blinkTime += dt * 11.0;
    e.blink = Math.sin(Math.min(eyeRig.blinkTime, Math.PI));
    if (eyeRig.blinkTime >= Math.PI) {
      eyeRig.isBlinking = false;
      e.blink = 0;
      eyeRig.blinkTimer = 2.2 + Math.random() * 2.8;
    }
  }

  // 4. Push uniforms to both eyes (mirror X gaze between leftEye and UV-mirrored rightEye)
  eyeRig.leftMat.uniforms.uBlink.value = e.blink;
  eyeRig.leftMat.uniforms.uHappy.value = e.happy;
  eyeRig.leftMat.uniforms.uFocus.value = e.focus;
  eyeRig.leftMat.uniforms.uWide.value = e.wide;
  eyeRig.leftMat.uniforms.uGaze.value.set(e.gazeX, e.gazeY);

  eyeRig.rightMat.uniforms.uBlink.value = e.blink;
  eyeRig.rightMat.uniforms.uHappy.value = e.happy;
  eyeRig.rightMat.uniforms.uFocus.value = e.focus;
  eyeRig.rightMat.uniforms.uWide.value = e.wide;
  eyeRig.rightMat.uniforms.uGaze.value.set(-e.gazeX, e.gazeY);
}

/**
 * Applies secondary life animation: breathing sway, forward lean & banking,
 * jump/land squash & stretch, satchel/cap spring bounce, and head/eye tracking.
 */
export function updateBoyLife({
  dt,
  elapsedTime,
  boyRoot,
  boyVisuals,
  upperBodyPivot,
  headGroup,
  capGroup,
  satchelGroup,
  eyeRig,
  speed,
  velocityY,
  turnRate,
  isGrounded,
  justLanded,
  isNearCube,
  isPushingOrLifting,
  squashY,
  squashXZ,
  lookTargetPos,
}: {
  dt: number;
  elapsedTime: number;
  boyRoot: THREE.Group;
  boyVisuals: THREE.Group;
  upperBodyPivot: THREE.Group;
  headGroup: THREE.Group;
  capGroup?: THREE.Group;
  satchelGroup?: THREE.Group;
  eyeRig: StylizedEyeRig;
  speed: number;
  velocityY: number;
  turnRate: number;
  isGrounded: boolean;
  justLanded: boolean;
  isNearCube: boolean;
  isPushingOrLifting: boolean;
  squashY: number;
  squashXZ: number;
  lookTargetPos?: THREE.Vector3 | null;
}): void {
  const safeDt = Math.min(dt, 0.05);
  const normalizedMove = Math.min(1, speed / 4.8);
  const runBlend = THREE.MathUtils.smoothstep(speed, 1.8, 4.6);
  const damp = 1 - Math.exp(-12 * safeDt);

  // 1. Subtle Breathing & Jump/Land Squash & Stretch
  const breath = Math.sin(elapsedTime * 3.0) * 0.022 * (1 - normalizedMove * 0.4);
  if (justLanded) {
    boyVisuals.scale.set(Math.max(squashXZ, 1.12), Math.min(squashY, 0.86), Math.max(squashXZ, 1.12));
  } else if (!isGrounded && velocityY > 1.0) {
    boyVisuals.scale.set(Math.min(squashXZ, 0.94), Math.max(squashY, 1.08), Math.min(squashXZ, 0.94));
  } else {
    boyVisuals.scale.set(squashXZ, squashY * (1 + breath), squashXZ);
  }

  // 2. Cap / Hat tuft secondary bounce
  if (capGroup) {
    const capBounce =
      (isGrounded ? Math.sin(elapsedTime * 10.5) * Math.min(speed * 0.014, 0.06) : THREE.MathUtils.clamp(-velocityY * 0.015, -0.08, 0.08)) +
      breath * 0.45;
    capGroup.rotation.x = THREE.MathUtils.lerp(capGroup.rotation.x, 0.08 + capBounce, damp);
    capGroup.rotation.z = THREE.MathUtils.lerp(
      capGroup.rotation.z,
      THREE.MathUtils.clamp(-turnRate * 0.025, -0.08, 0.08),
      damp,
    );
  }

  // 3. Optional extra satchel micro-sway when moving (primary spring runs in updateAnimation)
  if (satchelGroup && normalizedMove > 0.05) {
    satchelGroup.rotation.z += Math.sin(elapsedTime * 10.0) * Math.min(speed * 0.008, 0.04);
  }

  // 4. Head & Eye Tracking toward nearest puzzle stone (-Z forward coordinate frame)
  let gazeTargetX = 0;
  let gazeTargetY = 0;

  if (lookTargetPos) {
    _lookLocal.copy(lookTargetPos);
    boyRoot.worldToLocal(_lookLocal);
    const forwardDist = -_lookLocal.z;
    const dist = Math.hypot(_lookLocal.x, _lookLocal.z);

    if (dist < 6.2 && forwardDist > -0.75) {
      const denomZ = Math.max(0.45, forwardDist);
      const yaw = THREE.MathUtils.clamp(Math.atan2(-_lookLocal.x, denomZ), -0.58, 0.58);
      const pitch = THREE.MathUtils.clamp(Math.atan2(_lookLocal.y - 0.85, denomZ), -0.32, 0.32);

      headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, yaw * 0.65, Math.min(1, safeDt * 5.0));
      headGroup.rotation.x = THREE.MathUtils.lerp(
        headGroup.rotation.x,
        pitch * 0.5 - upperBodyPivot.rotation.x * 0.55,
        Math.min(1, safeDt * 5.0),
      );

      // Eyes dart slightly faster & further than head rotation
      gazeTargetX = THREE.MathUtils.clamp(yaw * 0.24, -0.14, 0.14);
      gazeTargetY = THREE.MathUtils.clamp(pitch * 0.22, -0.12, 0.12);
    } else {
      const idleWeight = 1 - normalizedMove * 0.85;
      const idleY =
        (Math.sin(elapsedTime * 0.65) * 0.08 + Math.sin(elapsedTime * 1.45) * 0.03) * idleWeight +
        THREE.MathUtils.clamp(turnRate * 0.05, -0.14, 0.14);
      const idleX =
        Math.sin(elapsedTime * 1.35) * 0.028 * idleWeight -
        upperBodyPivot.rotation.x * (0.55 + runBlend * 0.1);
      headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, idleY, damp);
      headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, idleX, damp);
    }
  } else {
    const idleWeight = 1 - normalizedMove * 0.85;
    const idleY =
      (Math.sin(elapsedTime * 0.65) * 0.08 + Math.sin(elapsedTime * 1.45) * 0.03) * idleWeight +
      THREE.MathUtils.clamp(turnRate * 0.05, -0.14, 0.14);
    const idleX = Math.sin(elapsedTime * 1.35) * 0.028 * idleWeight - upperBodyPivot.rotation.x * 0.55;
    headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, idleY, damp);
    headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, idleX, damp);
  }

  // 5. Expressive blinking & emotional white eye shader updates
  updateStylizedWhiteEyes(eyeRig, {
    dt: safeDt,
    speed,
    isGrounded,
    velocityY,
    justLanded,
    isNearCube,
    isPushingOrLifting,
    gazeTargetX,
    gazeTargetY,
  });
}

function createLathePart(
  points: Array<[number, number]>,
  material: THREE.Material,
  segments = 20,
  track?: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Mesh {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const rawGeo = new THREE.LatheGeometry(vecs, segments);
  rawGeo.computeVertexNormals();
  const geo = track ? track(rawGeo) : rawGeo;
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds an articulated organic boy mesh using LatheGeometry silhouettes
 * with neck separation, chubby-cheek head, rolled sleeve cuffs, bent elbows,
 * relaxed A-stance shoulders, shorts cuffs, and sculpted rain boots (-Z forward).
 */
export function buildOrganicBoyMesh(
  materials: OrganicBoyMaterials,
  track?: <T extends { dispose: () => void }>(item: T) => T,
) {
  const root = new THREE.Group();
  const visuals = new THREE.Group();
  // Match PLAYER_HEIGHT (~1.42m including duck cap) while keeping soles planted at y = 0
  visuals.scale.setScalar(0.93);
  root.add(visuals);

  // Upper body pivot at waist (y = 0.44) enables natural run lean & turn banking
  const upperBodyPivot = new THREE.Group();
  upperBodyPivot.position.set(0, 0.44, 0);
  visuals.add(upperBodyPivot);

  // 1. Torso with soft shoulder slope & subtle belly curve (local to waist y = 0.44)
  const torso = createLathePart(
    [
      [0.0, -0.02],
      [0.24, 0.0],
      [0.26, 0.18],
      [0.24, 0.41],
      [0.18, 0.52],
      [0.09, 0.56],
      [0.0, 0.56],
    ],
    materials.shirt,
    20,
    track,
  );
  torso.scale.set(1.0, 1.0, 0.88);
  upperBodyPivot.add(torso);

  // Neck separating head from sweater
  const neckGeoRaw = new THREE.CylinderGeometry(0.08, 0.095, 0.12, 16);
  const neck = new THREE.Mesh(track ? track(neckGeoRaw) : neckGeoRaw, materials.skin);
  neck.position.y = 0.58;
  neck.castShadow = true;
  upperBodyPivot.add(neck);

  // 2. Head Group (chubby cheeks, soft chin)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.84, -0.01);
  const head = createLathePart(
    [
      [0.0, -0.22],
      [0.16, -0.2],
      [0.25, -0.08],
      [0.26, 0.08],
      [0.2, 0.22],
      [0.0, 0.26],
    ],
    materials.skin,
    24,
    track,
  );
  head.scale.set(1.02, 1.0, 0.98);
  headGroup.add(head);
  upperBodyPivot.add(headGroup);

  // 3. Articulated Arms with Rolled Bell Sleeves & Bent Elbows (facing -Z)
  const buildArm = (side: -1 | 1) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(side * 0.25, 0.46, 0);

    // Rolled T-shirt sleeve cuff (hollow-looking flared bell)
    const sleeve = createLathePart(
      [
        [0.075, -0.16],
        [0.105, -0.16],
        [0.1, -0.02],
        [0.065, 0.05],
        [0.0, 0.05],
      ],
      materials.shirt,
      16,
      track,
    );
    shoulderPivot.add(sleeve);

    // Upper arm
    const upperArmGeoRaw = new THREE.CapsuleGeometry(0.052, 0.14, 8, 12);
    const upperArm = new THREE.Mesh(track ? track(upperArmGeoRaw) : upperArmGeoRaw, materials.skin);
    upperArm.position.y = -0.16;
    upperArm.castShadow = true;
    shoulderPivot.add(upperArm);

    // Elbow pivot (natural slight forward bend toward -Z)
    const elbowPivot = new THREE.Group();
    elbowPivot.position.y = -0.25;
    elbowPivot.rotation.x = 0.22;
    shoulderPivot.add(elbowPivot);

    const forearmGeoRaw = new THREE.CapsuleGeometry(0.046, 0.14, 8, 12);
    const forearm = new THREE.Mesh(track ? track(forearmGeoRaw) : forearmGeoRaw, materials.skin);
    forearm.position.y = -0.09;
    forearm.castShadow = true;
    elbowPivot.add(forearm);

    // Soft mitten/hand
    const handGeoRaw = new THREE.SphereGeometry(0.058, 12, 12);
    const hand = new THREE.Mesh(track ? track(handGeoRaw) : handGeoRaw, materials.skin);
    hand.scale.set(0.9, 1.15, 0.85);
    hand.position.y = -0.19;
    hand.castShadow = true;
    elbowPivot.add(hand);

    // Relaxed A-stance angle
    shoulderPivot.rotation.z = side * 0.18;
    shoulderPivot.rotation.x = -0.06;

    return { shoulderPivot, elbowPivot };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  upperBodyPivot.add(leftArm.shoulderPivot, rightArm.shoulderPivot);

  // 4. Shorts + Sculpted Legs + Sculpted Rain Boots
  const pelvis = createLathePart(
    [
      [0.0, -0.1],
      [0.23, -0.08],
      [0.25, 0.04],
      [0.0, 0.04],
    ],
    materials.shorts,
    20,
    track,
  );
  pelvis.scale.set(1.0, 1.0, 0.88);
  upperBodyPivot.add(pelvis);

  // Back taupe pockets on shorts
  const backPocketGeoRaw = new THREE.CapsuleGeometry(0.046, 0.05, 4, 8);
  const backPocketGeo = track ? track(backPocketGeoRaw) : backPocketGeoRaw;
  [-0.095, 0.095].forEach((px) => {
    const bp = new THREE.Mesh(backPocketGeo, materials.pocket);
    bp.scale.set(1.05, 1.0, 0.42);
    bp.position.set(px, -0.02, 0.21);
    upperBodyPivot.add(bp);
  });

  const pocketFlapGeoRaw = new THREE.CapsuleGeometry(0.038, 0.058, 4, 8);
  const pocketFlapGeo = track ? track(pocketFlapGeoRaw) : pocketFlapGeoRaw;
  const legSkinGeoRaw = new THREE.CapsuleGeometry(0.058, 0.16, 8, 12);
  const legSkinGeo = track ? track(legSkinGeoRaw) : legSkinGeoRaw;
  const toeGeoRaw = new THREE.SphereGeometry(0.078, 12, 12);
  const toeGeo = track ? track(toeGeoRaw) : toeGeoRaw;
  const bootCuffRingGeoRaw = new THREE.TorusGeometry(0.082, 0.013, 8, 16);
  const bootCuffRingGeo = track ? track(bootCuffRingGeoRaw) : bootCuffRingGeoRaw;
  const soleDiscGeoRaw = new THREE.CylinderGeometry(0.086, 0.088, 0.03, 16);
  const soleDiscGeo = track ? track(soleDiscGeoRaw) : soleDiscGeoRaw;

  const buildLeg = (side: -1 | 1) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(side * 0.12, 0.42, 0);

    // Shorts leg cuff
    const shortLeg = createLathePart(
      [
        [0.08, -0.16],
        [0.115, -0.16],
        [0.11, 0.02],
        [0.0, 0.02],
      ],
      materials.shorts,
      16,
      track,
    );
    hipPivot.add(shortLeg);

    // Side cargo pocket flap
    const sidePocket = new THREE.Mesh(pocketFlapGeo, materials.pocket);
    sidePocket.scale.set(0.45, 1.0, 1.15);
    sidePocket.position.set(side * 0.115, -0.08, 0.01);
    hipPivot.add(sidePocket);

    // Knee / Leg
    const leg = new THREE.Mesh(legSkinGeo, materials.skin);
    leg.position.y = -0.18;
    leg.castShadow = true;
    hipPivot.add(leg);

    // Sculpted rain boot with flared top cuff
    const boot = createLathePart(
      [
        [0.0, -0.4],
        [0.085, -0.4],
        [0.082, -0.37],
        [0.072, -0.22],
        [0.088, -0.2],
        [0.065, -0.2],
      ],
      materials.boots,
      16,
      track,
    );
    hipPivot.add(boot);

    // Signature orange boot cuff & rubber sole matching Ref 2
    const bootCuffRing = new THREE.Mesh(bootCuffRingGeo, materials.bootAccent);
    bootCuffRing.rotation.x = Math.PI / 2;
    bootCuffRing.position.y = -0.2;
    hipPivot.add(bootCuffRing);

    const bootSole = new THREE.Mesh(soleDiscGeo, materials.bootAccent);
    bootSole.position.set(0, -0.405, -0.015);
    bootSole.scale.set(1.0, 1.0, 1.32);
    bootSole.castShadow = true;
    hipPivot.add(bootSole);

    // Foot toe cap (facing -Z)
    const toe = new THREE.Mesh(toeGeo, materials.boots);
    toe.scale.set(0.95, 0.65, 1.35);
    toe.position.set(0, -0.37, -0.045);
    toe.castShadow = true;
    hipPivot.add(toe);

    // Slight natural outward foot turn
    hipPivot.rotation.y = side * -0.08;
    return hipPivot;
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  visuals.add(leftLeg, rightLeg);

  return { root, visuals, upperBodyPivot, headGroup, leftArm, rightArm, leftLeg, rightLeg };
}

/**
 * Composite stylized 3D character faithfully matching the user's character sheet (Ref 2 & Ref 3):
 * - Tailored LatheGeometry organic silhouettes (torso, chubby-cheek head, rolled sleeves, shorts, boots)
 * - Articulated bent elbows, relaxed A-stance shoulders, and outward natural foot turn
 * - Mustard-yellow duck cap with pom-pom, dark dot eyes, curved brim & orange duck bill
 * - Dark curly chocolate-brown hair + luminous animated glowing white eyes
 * - Diagonal orange strap & pink-magenta dragonfruit satchel with green leafy tips + spring swing
 */
export function createBoyCharacter(): BoyCharacterRig {
  return createCharacterRig('boy');
}

export function createCharacterRig(
  characterType: CharacterKind = 'boy',
  sharedDuckFactory?: DuckAssetFactory,
): BoyCharacterRig {
  const isGirl = characterType === 'girl';
  const ownsDuckFactory = !sharedDuckFactory;
  const duckFactory = sharedDuckFactory ?? createRubberDuckFactory();
  const disposables: Array<{ dispose: () => void }> = [];
  if (ownsDuckFactory) {
    disposables.push(duckFactory);
  }
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Curated materials matching character turnarounds with painterly Ghibli cel-shading & sunlit rim light
  const toonOpts = { coolShadowStrength: 0.36, rimStrength: 0.38, groundAoHeight: 0, celBlend: 0.58 };
  const skinMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xf1c2a0 : 0xe4b292, roughness: 0.72, metalness: 0.0 }), toonOpts));
  const hairMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0x7a4e30 : 0x36221a, roughness: 0.88, metalness: 0.0 }), toonOpts));
  const capYellowMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xf38f3c : 0xe6b844, roughness: 0.78, metalness: 0.0 }), toonOpts));
  const billOrangeMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xf38f3c : 0xe2702c, roughness: 0.52, metalness: 0.0 }), toonOpts));
  const sweaterMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xf6cf3e : 0x9c82b8, roughness: 0.84, metalness: 0.0 }), toonOpts));
  const shortsMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0x266a6e : 0xcb6634, roughness: 0.8, metalness: 0.0 }), toonOpts));
  const pocketMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xd9a838 : 0x8e8279, roughness: 0.85, metalness: 0.0 }), toonOpts));
  const bootMintMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xf1eee8 : 0x82ae95, roughness: 0.36, metalness: 0.04 }), toonOpts));
  const bootOrangeMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: isGirl ? 0xe5dfd4 : 0xdb6c2e, roughness: 0.48, metalness: 0.02 }), toonOpts));
  const strapMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xcc5f2c, roughness: 0.72, metalness: 0.0 }), toonOpts));
  const dragonPinkMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xd94775, roughness: 0.65, metalness: 0.0 }), toonOpts));
  const dragonGreenMat = track(applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x7da942, roughness: 0.68, metalness: 0.0 }), toonOpts));
  const darkInkMat = track(new THREE.MeshStandardMaterial({ color: 0x261a16, roughness: 0.5 }));

  const {
    root,
    visuals: bodyGroup,
    upperBodyPivot,
    headGroup,
    leftArm,
    rightArm,
    leftLeg: leftLegPivot,
    rightLeg: rightLegPivot,
  } = buildOrganicBoyMesh(
    {
      skin: skinMat,
      shirt: sweaterMat,
      shorts: shortsMat,
      boots: bootMintMat,
      bootAccent: bootOrangeMat,
      pocket: pocketMat,
    },
    track,
  );

  // Diagonal orange crossbody strap fitted around tailored torso
  const strap = new THREE.Mesh(track(new THREE.TorusGeometry(0.285, 0.018, 8, 28)), strapMat);
  strap.position.set(-0.02, 0.24, 0.0);
  strap.rotation.set(0.18, 0.15, -0.72);
  strap.scale.set(0.95, 1.15, 0.82);
  upperBodyPivot.add(strap);

  // Dragonfruit-shaped pink-magenta hip satchel hanging from top strap pivot
  const satchelBaseRotX = 0.18;
  const satchelBaseRotY = 0.35;
  const satchelBaseRotZ = 0.24;
  const satchelGroup = new THREE.Group();
  satchelGroup.position.set(-0.26, 0.12, 0.085);
  satchelGroup.rotation.set(satchelBaseRotX, satchelBaseRotY, satchelBaseRotZ);

  const satchelBody = new THREE.Mesh(track(new THREE.SphereGeometry(0.102, 14, 12)), dragonPinkMat);
  satchelBody.position.set(0, -0.07, 0);
  satchelBody.scale.set(0.86, 1.24, 0.82);
  satchelBody.castShadow = true;
  satchelGroup.add(satchelBody);

  const leafGeo = track(new THREE.ConeGeometry(0.027, 0.07, 5));
  const leafOffsets: Array<[number, number, number, number, number]> = [
    [0, 0.048, 0, 0, 0],
    [0.058, -0.005, 0.032, 0.4, -0.7],
    [-0.058, -0.025, 0.042, 0.4, 0.7],
    [0.022, -0.088, 0.068, 1.0, -0.2],
    [-0.032, -0.118, -0.052, -0.9, 0.3],
  ];
  for (const [lx, ly, lz, rx, rz] of leafOffsets) {
    const leaf = new THREE.Mesh(leafGeo, dragonGreenMat);
    leaf.position.set(lx, ly, lz);
    leaf.rotation.set(rx, 0, rz);
    satchelGroup.add(leaf);
  }
  upperBodyPivot.add(satchelGroup);
  if (isGirl) {
    strap.visible = false;
    satchelGroup.visible = false;
  }

  // Fallback face details, curls, duck cap, and expressive eyes (hidden once GLB finishes loading)
  const earGeo = track(new THREE.SphereGeometry(0.056, 10, 10));
  [-0.24, 0.24].forEach((ex) => {
    const ear = new THREE.Mesh(earGeo, skinMat);
    ear.position.set(ex, -0.01, 0.01);
    ear.scale.set(0.6, 1.0, 0.85);
    headGroup.add(ear);
  });

  const noseGeo = track(new THREE.SphereGeometry(0.024, 8, 8));
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, -0.045, -0.242);
  headGroup.add(nose);

  const mouthCurve = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.025, 0.006, 6, 12, Math.PI * 0.65)),
    darkInkMat,
  );
  mouthCurve.position.set(0, -0.105, -0.228);
  mouthCurve.rotation.z = Math.PI * 0.175;
  headGroup.add(mouthCurve);

  const eyeRig = track(createStylizedWhiteEyes(headGroup, { facingPositiveZ: false, zOffset: 0.249, withEyelashes: isGirl }));

  const backHairCap = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.265, 18, 16, 0, Math.PI * 2, 0, Math.PI * 0.68)),
    hairMat,
  );
  backHairCap.position.set(0, 0.01, 0.03);
  backHairCap.rotation.x = 0.22;
  headGroup.add(backHairCap);

  const curlGeo = track(new THREE.SphereGeometry(0.088, 10, 10));
  const hairCurls: Array<[number, number, number, number]> = [
    [-0.19, 0.06, -0.09, 0.95],
    [0.19, 0.06, -0.09, 0.95],
    [-0.22, -0.04, 0.01, 1.05],
    [0.22, -0.04, 0.01, 1.05],
    [-0.16, -0.08, 0.14, 1.1],
    [0.16, -0.08, 0.14, 1.1],
    [0, -0.09, 0.2, 1.2],
    [-0.08, 0.14, -0.21, 0.85],
    [0.08, 0.14, -0.21, 0.85],
    [0, 0.15, -0.22, 0.85],
  ];
  for (const [cx, cy, cz, cs] of hairCurls) {
    const curl = new THREE.Mesh(curlGeo, hairMat);
    curl.position.set(cx, cy, cz);
    curl.scale.setScalar(cs);
    curl.castShadow = true;
    headGroup.add(curl);
  }

  const capGroup = new THREE.Group();
  capGroup.position.set(0, 0.095, 0);
  capGroup.rotation.x = 0.08;

  const capDome = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.275, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.54)),
    capYellowMat,
  );
  capDome.scale.set(1.03, 0.94, 1.06);
  capDome.castShadow = true;
  capGroup.add(capDome);

  const pom = new THREE.Mesh(track(new THREE.SphereGeometry(0.052, 12, 10)), capYellowMat);
  pom.position.set(0, 0.275, 0.02);
  pom.castShadow = true;
  capGroup.add(pom);

  const brim = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.24, 0.265, 0.022, 18, 1, false, -Math.PI * 0.42, Math.PI * 0.84)),
    capYellowMat,
  );
  brim.position.set(0, 0.02, -0.11);
  brim.rotation.y = Math.PI;
  brim.rotation.x = 0.18;
  brim.scale.set(1.02, 1, 1.18);
  brim.castShadow = true;
  capGroup.add(brim);

  const duckEyeGeo = track(new THREE.SphereGeometry(0.021, 8, 8));
  [-0.088, 0.088].forEach((dex) => {
    const dEye = new THREE.Mesh(duckEyeGeo, darkInkMat);
    dEye.position.set(dex, 0.13, -0.245);
    capGroup.add(dEye);
  });

  const duckBill = new THREE.Mesh(track(new THREE.SphereGeometry(0.068, 12, 10)), billOrangeMat);
  duckBill.position.set(0, 0.065, -0.275);
  duckBill.scale.set(1.25, 0.44, 0.95);
  duckBill.rotation.x = 0.18;
  duckBill.castShadow = true;
  capGroup.add(duckBill);
  headGroup.add(capGroup);

  // Keep carryAnchor on boy root so carried stones always align upright in front of chest (-Z)
  const carryAnchor = new THREE.Group();
  carryAnchor.position.set(0, 0.88, -0.66);
  root.add(carryAnchor);

  bodyGroup.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.frustumCulled = false;
      mesh.castShadow = false; // Dynamic boyShadow contact shadow tracks movement cleanly with cached sun shadow maps
    }
  });

  const leftArmPivot = leftArm.shoulderPivot;
  const rightArmPivot = rightArm.shoulderPivot;
  const leftElbowPivot = leftArm.elbowPivot;
  const rightElbowPivot = rightArm.elbowPivot;

  let satchelSwingX = 0;
  let satchelVelX = 0;
  let satchelSwingZ = 0;
  let satchelVelZ = 0;

  let leftDuckCount = 0;
  let rightDuckCount = 0;
  let leftThrowTimer = 0;
  let rightThrowTimer = 0;

  const fallbackLeftDucks: THREE.Group[] = [];
  const fallbackRightDucks: THREE.Group[] = [];
  for (let i = 0; i < 2; i++) {
    const ld = duckFactory.createDuckMesh(0.46);
    ld.position.set(0.02, -0.22 + i * 0.04, i === 0 ? -0.05 : -0.14);
    ld.rotation.set(0.15, i === 0 ? 0.2 : -0.25, i * 0.15);
    ld.visible = false;
    leftElbowPivot.add(ld);
    fallbackLeftDucks.push(ld);

    const rd = duckFactory.createDuckMesh(0.46);
    rd.position.set(-0.02, -0.22 + i * 0.04, i === 0 ? -0.05 : -0.14);
    rd.rotation.set(0.15, i === 0 ? -0.2 : 0.25, -i * 0.15);
    rd.visible = false;
    rightElbowPivot.add(rd);
    fallbackRightDucks.push(rd);
  }

  // Rigged GLB state (replaces procedural fallback seamlessly once loaded from /assets/models/boy_character.glb)
  interface RiggedGlbState {
    wrapper: THREE.Group;
    scene: THREE.Object3D;
    mixer: THREE.AnimationMixer;
    actions: {
      idle?: THREE.AnimationAction;
      walk?: THREE.AnimationAction;
      run?: THREE.AnimationAction;
      jump?: THREE.AnimationAction;
    };
    bones: {
      hips?: THREE.Bone;
      spine?: THREE.Bone;
      chest?: THREE.Bone;
      neck?: THREE.Bone;
      head?: THREE.Bone;
      cap?: THREE.Bone;
      satchel?: THREE.Bone;
      leftUpperArm?: THREE.Bone;
      leftForearm?: THREE.Bone;
      leftHand?: THREE.Bone;
      rightUpperArm?: THREE.Bone;
      rightForearm?: THREE.Bone;
      rightHand?: THREE.Bone;
    };
    eyeRig: StylizedEyeRig | null;
    leftHandDucks: THREE.Group[];
    rightHandDucks: THREE.Group[];
    headLookYaw: number;
    headLookPitch: number;
    carryBlend: number;
    leftHoldBlend: number;
    rightHoldBlend: number;
  }

  let glbState: RiggedGlbState | null = null;
  let disposed = false;

  const syncHeldDuckMeshes = () => {
    for (let i = 0; i < 2; i++) {
      if (fallbackLeftDucks[i]) fallbackLeftDucks[i].visible = i < leftDuckCount;
      if (fallbackRightDucks[i]) fallbackRightDucks[i].visible = i < rightDuckCount;
      if (glbState) {
        if (glbState.leftHandDucks[i]) glbState.leftHandDucks[i].visible = i < leftDuckCount;
        if (glbState.rightHandDucks[i]) glbState.rightHandDucks[i].visible = i < rightDuckCount;
      }
    }
  };

  const qCarryLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.98, -0.34, 0.24, 'XYZ'));
  const qCarryLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22, -0.08, 0, 'XYZ'));
  const qCarryRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.98, 0.34, -0.24, 'XYZ'));
  const qCarryRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.22, 0.08, 0, 'XYZ'));

  const qHoldDuckLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.34, -0.14, -0.14, 'XYZ'));
  const qHoldDuckLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.56, -0.06, 0, 'XYZ'));
  const qHoldDuckRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.34, 0.14, 0.14, 'XYZ'));
  const qHoldDuckRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.56, 0.06, 0, 'XYZ'));

  // 3-part Throw Keyframe Quaternions (Anticipation wind-up -> Whip release -> Cross-body follow-through)
  const qWindupLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.76, -0.34, -0.32, 'XYZ'));
  const qWindupLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.16, -0.12, 0, 'XYZ'));
  const qWindupRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.76, 0.34, 0.32, 'XYZ'));
  const qWindupRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.16, 0.12, 0, 'XYZ'));

  const qWhipLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.56, 0.28, 0.22, 'XYZ'));
  const qWhipLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, 0.06, 0, 'XYZ'));
  const qWhipRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.56, -0.28, -0.22, 'XYZ'));
  const qWhipRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, -0.06, 0, 'XYZ'));

  const qFollowLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.54, 0.22, 0.16, 'XYZ'));
  const qFollowLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.28, 0.05, 0, 'XYZ'));
  const qFollowRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.54, -0.22, -0.16, 'XYZ'));
  const qFollowRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.28, -0.05, 0, 'XYZ'));

  const qThrowScratchUpper = new THREE.Quaternion();
  const qThrowScratchFore = new THREE.Quaternion();
  const highlightMaterials: THREE.MeshStandardMaterial[] = [
    skinMat as THREE.MeshStandardMaterial,
    sweaterMat as THREE.MeshStandardMaterial,
    shortsMat as THREE.MeshStandardMaterial,
    capYellowMat as THREE.MeshStandardMaterial,
    billOrangeMat as THREE.MeshStandardMaterial,
    bootMintMat as THREE.MeshStandardMaterial,
    bootOrangeMat as THREE.MeshStandardMaterial,
  ];
  let currentHighlightWeight = 0;

  const gltfLoader = new GLTFLoader();
  const glbUrl = isGirl ? './assets/models/girl_character.glb' : './assets/models/boy_character.glb';
  gltfLoader.load(
    glbUrl,
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.geometry?.dispose();
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) m?.dispose();
          }
        });
        return;
      }

      const wrapper = new THREE.Group();
      wrapper.rotation.y = Math.PI; // Convert glTF +Z forward into game -Z forward
      wrapper.add(gltf.scene);

      const boneByName = new Map<string, THREE.Bone>();
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) {
          boneByName.set(obj.name, obj as THREE.Bone);
        }
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          if (mesh.name.startsWith('BoyStaticEye')) {
            // Hide static GLB eye ovals & static outlines in-game so animated blinking/emotion eyes take over
            mesh.visible = false;
            return;
          }
          mesh.castShadow = false; // Dynamic boyShadow contact shadow tracks movement cleanly with cached sun shadow maps
          mesh.receiveShadow = true;
          // 1. Prevent parts of the head/hat from disappearing during animation
          mesh.frustumCulled = false;

          // 2. Render both sides of thin shells (hat brim, sleeves, hair)
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (!m) continue;
            m.side = THREE.DoubleSide;
            m.needsUpdate = true;
            if (m instanceof THREE.MeshStandardMaterial) {
              applyPainterlyToonStyle(m, toonOpts);
              highlightMaterials.push(m);
              if (m.map) track(m.map);
            }
            track(m);
          }
          if (mesh.geometry) track(mesh.geometry);
        }
      });

      const mixer = new THREE.AnimationMixer(gltf.scene);
      const smoothClips = buildBoyAnimationClips();
      const findAction = (clipName: string) => {
        const clip =
          THREE.AnimationClip.findByName(smoothClips, clipName) ??
          THREE.AnimationClip.findByName(gltf.animations, clipName);
        if (!clip) return undefined;
        const action = mixer.clipAction(clip);
        action.play();
        action.setEffectiveWeight(clipName === 'Idle' ? 1 : 0);
        return action;
      };

      const headBone = boneByName.get('Head');
      const glbEyeRig = headBone
        ? track(
            createStylizedWhiteEyes(headBone, {
              facingPositiveZ: true,
              zOffset: 0.215,
              eyeScale: 0.94,
              withEyelashes: isGirl,
            }),
          )
        : null;

      const leftHandBone = boneByName.get('LeftHand') ?? boneByName.get('LeftForearm');
      const rightHandBone = boneByName.get('RightHand') ?? boneByName.get('RightForearm');
      const glbLeftHandDucks: THREE.Group[] = [];
      const glbRightHandDucks: THREE.Group[] = [];

      for (let i = 0; i < 2; i++) {
        if (leftHandBone) {
          const d = duckFactory.createDuckMesh(0.44);
          d.position.set(0.025 + i * 0.025, -0.055 + i * 0.045, 0.05 + i * 0.095);
          d.rotation.set(0.18, Math.PI + (i === 0 ? -0.25 : 0.28), i * 0.14);
          d.visible = i < leftDuckCount;
          leftHandBone.add(d);
          glbLeftHandDucks.push(d);
        }
        if (rightHandBone) {
          const d = duckFactory.createDuckMesh(0.44);
          d.position.set(-0.025 - i * 0.025, -0.055 + i * 0.045, 0.05 + i * 0.095);
          d.rotation.set(0.18, Math.PI + (i === 0 ? 0.25 : -0.28), -i * 0.14);
          d.visible = i < rightDuckCount;
          rightHandBone.add(d);
          glbRightHandDucks.push(d);
        }
      }

      glbState = {
        wrapper,
        scene: gltf.scene,
        mixer,
        actions: {
          idle: findAction('Idle'),
          walk: findAction('Walk'),
          run: findAction('Run'),
          jump: findAction('Jump'),
        },
        bones: {
          hips: boneByName.get('Hips'),
          spine: boneByName.get('Spine'),
          chest: boneByName.get('Chest'),
          neck: boneByName.get('Neck'),
          head: headBone,
          cap: boneByName.get('Cap'),
          satchel: boneByName.get('Satchel'),
          leftUpperArm: boneByName.get('LeftUpperArm'),
          leftForearm: boneByName.get('LeftForearm'),
          leftHand: boneByName.get('LeftHand'),
          rightUpperArm: boneByName.get('RightUpperArm'),
          rightForearm: boneByName.get('RightForearm'),
          rightHand: boneByName.get('RightHand'),
        },
        eyeRig: glbEyeRig,
        leftHandDucks: glbLeftHandDucks,
        rightHandDucks: glbRightHandDucks,
        headLookYaw: 0,
        headLookPitch: 0,
        carryBlend: 0,
        leftHoldBlend: 0,
        rightHoldBlend: 0,
      };

      // Hide procedural fallback once rigged GLB is mounted
      bodyGroup.visible = false;
      root.add(wrapper);
      syncHeldDuckMeshes();
    },
    undefined,
    (err) => {
      console.warn('Could not load rigged boy GLB, keeping procedural fallback:', err);
    },
  );

  const computeThreePhaseThrow = (
    timer: number,
    isLeft: boolean,
  ): { blend: number; torsoYaw: number; torsoPitch: number; upperQ: THREE.Quaternion; foreQ: THREE.Quaternion } => {
    const p = THREE.MathUtils.clamp(1 - timer / THROW_ANIM_DURATION, 0, 1);
    const side = isLeft ? 1 : -1;
    const qWindU = isLeft ? qWindupLeftUpper : qWindupRightUpper;
    const qWindF = isLeft ? qWindupLeftFore : qWindupRightFore;
    const qWhipU = isLeft ? qWhipLeftUpper : qWhipRightUpper;
    const qWhipF = isLeft ? qWhipLeftFore : qWhipRightFore;
    const qFolU = isLeft ? qFollowLeftUpper : qFollowRightUpper;
    const qFolF = isLeft ? qFollowLeftFore : qFollowRightFore;

    if (p < 0.24) {
      // Phase 1: Anticipation (pull arm back + coil torso)
      const u = easeInOutCubic(p / 0.24);
      qThrowScratchUpper.copy(qWindU);
      qThrowScratchFore.copy(qWindF);
      return {
        blend: u,
        torsoYaw: side * 0.24 * u,
        torsoPitch: -0.09 * u,
        upperQ: qThrowScratchUpper,
        foreQ: qThrowScratchFore,
      };
    }
    if (p < 0.54) {
      // Phase 2: Whip forward release
      const u = easeOutCubic((p - 0.24) / 0.30);
      qThrowScratchUpper.copy(qWindU).slerp(qWhipU, u);
      qThrowScratchFore.copy(qWindF).slerp(qWhipF, u);
      return {
        blend: 1,
        torsoYaw: THREE.MathUtils.lerp(side * 0.24, -side * 0.28, u),
        torsoPitch: THREE.MathUtils.lerp(-0.09, 0.16, u),
        upperQ: qThrowScratchUpper,
        foreQ: qThrowScratchFore,
      };
    }
    // Phase 3: Cross-body follow-through & smooth relax back to idle/run
    const u = easeInOutCubic((p - 0.54) / 0.46);
    qThrowScratchUpper.copy(qWhipU).slerp(qFolU, Math.min(1, u * 1.35));
    qThrowScratchFore.copy(qWhipF).slerp(qFolF, Math.min(1, u * 1.35));
    return {
      blend: 1 - u,
      torsoYaw: -side * 0.28 * (1 - u),
      torsoPitch: 0.16 * (1 - u),
      upperQ: qThrowScratchUpper,
      foreQ: qThrowScratchFore,
    };
  };

  const updateAnimation: BoyCharacterRig['updateAnimation'] = ({
    dt,
    elapsed,
    speed,
    walkDistance,
    grounded,
    carrying,
    squashY,
    squashXZ,
    vy = 0,
    turnRate = 0,
    justLanded = false,
    isNearCube = false,
    lookTargetPos = null,
    aimTargetPos = null,
  }) => {
    const safeDt = Math.min(dt, 0.04);
    const normalizedMove = Math.min(1, speed / 4.8);
    const runBlend = THREE.MathUtils.smoothstep(speed, 1.8, 4.6);
    const phase = walkDistance * 3.8;
    const damp = 1 - Math.exp(-14 * dt);

    // Satchel spring dynamics (shared between GLB Satchel bone & fallback rig)
    const targetSwingX =
      normalizedMove * 0.34 +
      Math.cos(phase) * 0.14 * normalizedMove +
      THREE.MathUtils.clamp(-vy * 0.04, -0.25, 0.25);
    const targetSwingZ =
      0.16 * normalizedMove +
      Math.sin(phase) * 0.11 * normalizedMove +
      THREE.MathUtils.clamp(turnRate * 0.08, -0.35, 0.35);

    const springK = 38;
    const springDamp = 7.2;
    satchelVelX += ((targetSwingX - satchelSwingX) * springK - satchelVelX * springDamp) * safeDt;
    satchelVelZ += ((targetSwingZ - satchelSwingZ) * springK - satchelVelZ * springDamp) * safeDt;
    satchelSwingX = THREE.MathUtils.clamp(satchelSwingX + satchelVelX * safeDt, -0.45, 0.65);
    satchelSwingZ = THREE.MathUtils.clamp(satchelSwingZ + satchelVelZ * safeDt, -0.45, 0.55);

    if (glbState) {
      const { wrapper, mixer, actions, bones, eyeRig: glbEyes } = glbState;

      // 1. Cross-blend rigged skeletal AnimationMixer clips (Idle / Walk / Run / Jump)
      const jumpWeight = grounded ? 0 : 1;
      const groundWeight = 1 - jumpWeight;
      const moveWeight = THREE.MathUtils.smoothstep(speed, 0.15, 1.4);
      const idleWeight = groundWeight * (1 - moveWeight);
      const walkWeight = groundWeight * moveWeight * (1 - runBlend);
      const runWeight = groundWeight * moveWeight * runBlend;

      const weightDamp = 1 - Math.exp(-12 * safeDt);
      if (actions.idle) {
        actions.idle.setEffectiveWeight(
          THREE.MathUtils.lerp(actions.idle.getEffectiveWeight(), idleWeight, weightDamp),
        );
      }
      if (actions.walk) {
        actions.walk.setEffectiveWeight(
          THREE.MathUtils.lerp(actions.walk.getEffectiveWeight(), walkWeight, weightDamp),
        );
        actions.walk.timeScale = 0.85 + normalizedMove * 0.65;
      }
      if (actions.run) {
        actions.run.setEffectiveWeight(
          THREE.MathUtils.lerp(actions.run.getEffectiveWeight(), runWeight, weightDamp),
        );
        actions.run.timeScale = 0.9 + normalizedMove * 0.4;
      }
      if (actions.jump) {
        actions.jump.setEffectiveWeight(
          THREE.MathUtils.lerp(actions.jump.getEffectiveWeight(), jumpWeight, weightDamp),
        );
      }

      // Reset procedural/unkeyed bones before mixer.update() so additive offsets never accumulate across frames
      bones.hips?.rotation.set(0, 0, 0);
      bones.hips?.position.set(0, 0.56, 0);
      bones.spine?.rotation.set(0, 0, 0);
      bones.chest?.rotation.set(0, 0, 0);
      bones.neck?.rotation.set(0, 0, 0);
      bones.head?.rotation.set(0, 0, 0);
      bones.cap?.rotation.set(0, 0, 0);
      bones.satchel?.rotation.set(0, 0, 0);

      mixer.update(safeDt);

      leftThrowTimer = Math.max(0, leftThrowTimer - safeDt);
      rightThrowTimer = Math.max(0, rightThrowTimer - safeDt);

      // 2. Smooth cubic-eased upper-body holding / carrying / throwing arm blends
      glbState.carryBlend = THREE.MathUtils.lerp(
        glbState.carryBlend,
        carrying ? 1 : 0,
        1 - Math.exp(-12 * safeDt),
      );
      glbState.leftHoldBlend = THREE.MathUtils.lerp(
        glbState.leftHoldBlend,
        !carrying && leftDuckCount > 0 ? 1 : 0,
        1 - Math.exp(-10 * safeDt),
      );
      glbState.rightHoldBlend = THREE.MathUtils.lerp(
        glbState.rightHoldBlend,
        !carrying && rightDuckCount > 0 ? 1 : 0,
        1 - Math.exp(-10 * safeDt),
      );

      const carryEased = easeInOutCubic(glbState.carryBlend);
      // Let held-duck arms blend naturally with walk/run swing (stronger at idle, gentler while running)
      const swingRetention = 1 - normalizedMove * 0.38;
      const leftHoldEased = easeInOutCubic(glbState.leftHoldBlend) * 0.72 * swingRetention;
      const rightHoldEased = easeInOutCubic(glbState.rightHoldBlend) * 0.72 * swingRetention;

      if (carryEased > 0.01) {
        bones.leftUpperArm?.quaternion.slerp(qCarryLeftUpper, carryEased);
        bones.leftForearm?.quaternion.slerp(qCarryLeftFore, carryEased);
        bones.rightUpperArm?.quaternion.slerp(qCarryRightUpper, carryEased);
        bones.rightForearm?.quaternion.slerp(qCarryRightFore, carryEased);
      } else {
        if (leftHoldEased > 0.01) {
          bones.leftUpperArm?.quaternion.slerp(qHoldDuckLeftUpper, leftHoldEased);
          bones.leftForearm?.quaternion.slerp(qHoldDuckLeftFore, leftHoldEased);
        }
        if (rightHoldEased > 0.01) {
          bones.rightUpperArm?.quaternion.slerp(qHoldDuckRightUpper, rightHoldEased);
          bones.rightForearm?.quaternion.slerp(qHoldDuckRightFore, rightHoldEased);
        }
      }

      let throwTorsoYaw = 0;
      let throwTorsoPitch = 0;
      if (leftThrowTimer > 0) {
        const res = computeThreePhaseThrow(leftThrowTimer, true);
        if (res.blend > 0.005) {
          bones.leftUpperArm?.quaternion.slerp(res.upperQ, res.blend);
          bones.leftForearm?.quaternion.slerp(res.foreQ, res.blend);
          throwTorsoYaw += res.torsoYaw;
          throwTorsoPitch += res.torsoPitch;
        }
      }
      if (rightThrowTimer > 0) {
        const res = computeThreePhaseThrow(rightThrowTimer, false);
        if (res.blend > 0.005) {
          bones.rightUpperArm?.quaternion.slerp(res.upperQ, res.blend);
          bones.rightForearm?.quaternion.slerp(res.foreQ, res.blend);
          throwTorsoYaw += res.torsoYaw;
          throwTorsoPitch += res.torsoPitch;
        }
      }

      // 3. Head & Upper-Torso Aim Tracking (toward locked opponent when holding a duck, else nearby stone)
      let targetYaw = 0;
      let targetPitch = 0;
      let torsoLookYaw = 0;
      let gazeTargetX = 0;
      let gazeTargetY = 0;

      const activeLookPos = aimTargetPos ?? lookTargetPos;
      if (activeLookPos) {
        _lookLocal.copy(activeLookPos);
        root.worldToLocal(_lookLocal);
        const forwardDist = -_lookLocal.z;
        const dist = Math.hypot(_lookLocal.x, _lookLocal.z);
        const maxLookDist = aimTargetPos ? 30.0 : 6.2;
        if (dist < maxLookDist && (aimTargetPos ? forwardDist > -3.5 : forwardDist > -0.75)) {
          const denomZ = Math.max(0.55, Math.abs(forwardDist));
          const rawYaw = Math.atan2(-_lookLocal.x, denomZ);
          const yaw = THREE.MathUtils.clamp(rawYaw, -0.82, 0.82);
          const pitch = THREE.MathUtils.clamp(Math.atan2(_lookLocal.y - 0.90, denomZ), -0.28, 0.28);
          targetYaw = aimTargetPos ? yaw * 0.56 : yaw * 0.45;
          targetPitch = -pitch * 0.34;
          torsoLookYaw = aimTargetPos ? THREE.MathUtils.clamp(yaw * 0.34, -0.32, 0.32) : 0;
          gazeTargetX = THREE.MathUtils.clamp(yaw * 0.24, -0.14, 0.14);
          gazeTargetY = THREE.MathUtils.clamp(pitch * 0.22, -0.12, 0.12);
        }
      }
      const headLerp = easeOutCubic(Math.min(1, safeDt * 7.5));
      glbState.headLookYaw = THREE.MathUtils.lerp(glbState.headLookYaw, targetYaw, headLerp);
      glbState.headLookPitch = THREE.MathUtils.lerp(glbState.headLookPitch, targetPitch, headLerp);

      // 4. Turn banking + subtle forward lean + throw/aim torso twist on Spine & Chest
      const leanSign = grounded ? 0.04 * runBlend + (carrying ? 0.02 : 0) : THREE.MathUtils.clamp(vy * 0.012, -0.08, 0.08);
      const bankZ = THREE.MathUtils.clamp(turnRate * 0.035, -0.10, 0.10);
      if (bones.spine) {
        bones.spine.rotation.x += leanSign + throwTorsoPitch * 0.45;
        bones.spine.rotation.y += throwTorsoYaw * 0.42 + torsoLookYaw * 0.45;
        bones.spine.rotation.z += bankZ;
      }
      if (bones.chest) {
        bones.chest.rotation.x += throwTorsoPitch * 0.55;
        bones.chest.rotation.y += throwTorsoYaw * 0.58 + torsoLookYaw * 0.55;
      }

      if (bones.head) {
        bones.head.rotation.y += glbState.headLookYaw;
        bones.head.rotation.x += glbState.headLookPitch;
      }

      // 5. Secondary spring bounce on Satchel; keep Boy Cap seated with tiny nod, and Girl bucket hat rigid
      if (bones.satchel) {
        bones.satchel.rotation.x = satchelSwingX * 0.55;
        bones.satchel.rotation.z = satchelSwingZ * 0.45;
      }
      if (bones.cap && !isGirl) {
        const capBounce = grounded
          ? Math.sin(elapsed * 10.5) * Math.min(speed * 0.004, 0.015)
          : THREE.MathUtils.clamp(-vy * 0.005, -0.02, 0.02);
        bones.cap.rotation.set(capBounce, 0, 0);
      }

      // 6. Squash & stretch + breathing on GLB wrapper
      const breath = Math.sin(elapsed * 3.0) * 0.018 * (1 - normalizedMove * 0.4);
      if (justLanded) {
        wrapper.scale.set(Math.max(squashXZ, 1.1), Math.min(squashY, 0.88), Math.max(squashXZ, 1.1));
      } else if (!grounded && vy > 1.0) {
        wrapper.scale.set(Math.min(squashXZ, 0.94), Math.max(squashY, 1.07), Math.min(squashXZ, 0.94));
      } else {
        wrapper.scale.set(squashXZ, squashY * (1 + breath), squashXZ);
      }

      // 7. Expressive animated eyes on the GLB Head bone
      if (glbEyes) {
        updateStylizedWhiteEyes(glbEyes, {
          dt: safeDt,
          speed,
          isGrounded: grounded,
          velocityY: vy,
          justLanded,
          isNearCube,
          isPushingOrLifting: carrying,
          gazeTargetX,
          gazeTargetY,
        });
      }
      return;
    }

    // Fallback procedural animation (eased interpolation + 3-part throw + torso look)
    leftThrowTimer = Math.max(0, leftThrowTimer - safeDt);
    rightThrowTimer = Math.max(0, rightThrowTimer - safeDt);

    let procTorsoYaw = 0;
    let procTorsoPitch = 0;
    if (aimTargetPos) {
      _lookLocal.copy(aimTargetPos);
      root.worldToLocal(_lookLocal);
      const yaw = THREE.MathUtils.clamp(Math.atan2(-_lookLocal.x, Math.max(0.55, -_lookLocal.z)), -0.7, 0.7);
      procTorsoYaw += yaw * 0.28;
    }
    if (leftThrowTimer > 0) {
      const p = THREE.MathUtils.clamp(1 - leftThrowTimer / THROW_ANIM_DURATION, 0, 1);
      procTorsoYaw += p < 0.24 ? 0.22 * easeInOutCubic(p / 0.24) : p < 0.54 ? THREE.MathUtils.lerp(0.22, -0.26, easeOutCubic((p - 0.24) / 0.30)) : -0.26 * (1 - easeInOutCubic((p - 0.54) / 0.46));
      procTorsoPitch += p < 0.24 ? 0.08 * easeInOutCubic(p / 0.24) : p < 0.54 ? THREE.MathUtils.lerp(0.08, -0.14, easeOutCubic((p - 0.24) / 0.30)) : -0.14 * (1 - easeInOutCubic((p - 0.54) / 0.46));
    }
    if (rightThrowTimer > 0) {
      const p = THREE.MathUtils.clamp(1 - rightThrowTimer / THROW_ANIM_DURATION, 0, 1);
      procTorsoYaw += p < 0.24 ? -0.22 * easeInOutCubic(p / 0.24) : p < 0.54 ? THREE.MathUtils.lerp(-0.22, 0.26, easeOutCubic((p - 0.24) / 0.30)) : 0.26 * (1 - easeInOutCubic((p - 0.54) / 0.46));
      procTorsoPitch += p < 0.24 ? 0.08 * easeInOutCubic(p / 0.24) : p < 0.54 ? THREE.MathUtils.lerp(0.08, -0.14, easeOutCubic((p - 0.24) / 0.30)) : -0.14 * (1 - easeInOutCubic((p - 0.54) / 0.46));
    }

    const targetLeanX = (grounded ? -0.12 * runBlend - (carrying ? 0.04 : 0) : THREE.MathUtils.clamp(-vy * 0.025, -0.16, 0.14)) + procTorsoPitch;
    const targetBankZ = THREE.MathUtils.clamp(-turnRate * 0.045, -0.16, 0.16);
    upperBodyPivot.rotation.x += (targetLeanX - upperBodyPivot.rotation.x) * damp;
    upperBodyPivot.rotation.y += (procTorsoYaw - upperBodyPivot.rotation.y) * damp;
    upperBodyPivot.rotation.z += (targetBankZ - upperBodyPivot.rotation.z) * damp;

    if (grounded) {
      const strideAmp = THREE.MathUtils.lerp(0.46, 0.82, runBlend) * normalizedMove;
      const stride = Math.sin(phase) * strideAmp;
      const bob =
        Math.abs(Math.cos(phase)) * THREE.MathUtils.lerp(0.024, 0.048, runBlend) * normalizedMove +
        Math.sin(elapsed * 2.0) * 0.008 * (1 - normalizedMove * 0.5);

      bodyGroup.position.y += (bob - bodyGroup.position.y) * damp;
      leftLegPivot.rotation.x += (stride - leftLegPivot.rotation.x) * damp;
      rightLegPivot.rotation.x += (-stride - rightLegPivot.rotation.x) * damp;

      if (carrying) {
        leftArmPivot.rotation.x += (1.14 - leftArmPivot.rotation.x) * damp;
        rightArmPivot.rotation.x += (1.14 - rightArmPivot.rotation.x) * damp;
        leftArmPivot.rotation.z += (-0.28 - leftArmPivot.rotation.z) * damp;
        rightArmPivot.rotation.z += (0.28 - rightArmPivot.rotation.z) * damp;
        leftElbowPivot.rotation.x += (0.42 - leftElbowPivot.rotation.x) * damp;
        rightElbowPivot.rotation.x += (0.42 - rightElbowPivot.rotation.x) * damp;
      } else {
        const armAmp = THREE.MathUtils.lerp(0.68, 0.96, runBlend);
        let targetLeftArmX = -0.06 - stride * armAmp;
        let targetRightArmX = -0.06 + stride * armAmp;
        let targetLeftElbowX = 0.24 + runBlend * 0.34 * normalizedMove;
        let targetRightElbowX = 0.24 + runBlend * 0.34 * normalizedMove;

        if (leftThrowTimer > 0) {
          const p = THREE.MathUtils.clamp(1 - leftThrowTimer / THROW_ANIM_DURATION, 0, 1);
          const blend = p < 0.24 ? easeInOutCubic(p / 0.24) : p < 0.54 ? 1 : 1 - easeInOutCubic((p - 0.54) / 0.46);
          const swingX = p < 0.24 ? -0.75 : p < 0.54 ? THREE.MathUtils.lerp(-0.75, 1.55, easeOutCubic((p - 0.24) / 0.30)) : THREE.MathUtils.lerp(1.55, 0.45, easeInOutCubic((p - 0.54) / 0.46));
          const elbowX = p < 0.24 ? 1.05 : p < 0.54 ? THREE.MathUtils.lerp(1.05, 0.14, easeOutCubic((p - 0.24) / 0.30)) : 0.24;
          targetLeftArmX = THREE.MathUtils.lerp(targetLeftArmX, swingX, blend);
          targetLeftElbowX = THREE.MathUtils.lerp(targetLeftElbowX, elbowX, blend);
        }
        if (rightThrowTimer > 0) {
          const p = THREE.MathUtils.clamp(1 - rightThrowTimer / THROW_ANIM_DURATION, 0, 1);
          const blend = p < 0.24 ? easeInOutCubic(p / 0.24) : p < 0.54 ? 1 : 1 - easeInOutCubic((p - 0.54) / 0.46);
          const swingX = p < 0.24 ? -0.75 : p < 0.54 ? THREE.MathUtils.lerp(-0.75, 1.55, easeOutCubic((p - 0.24) / 0.30)) : THREE.MathUtils.lerp(1.55, 0.45, easeInOutCubic((p - 0.54) / 0.46));
          const elbowX = p < 0.24 ? 1.05 : p < 0.54 ? THREE.MathUtils.lerp(1.05, 0.14, easeOutCubic((p - 0.24) / 0.30)) : 0.24;
          targetRightArmX = THREE.MathUtils.lerp(targetRightArmX, swingX, blend);
          targetRightElbowX = THREE.MathUtils.lerp(targetRightElbowX, elbowX, blend);
        }

        leftArmPivot.rotation.x += (targetLeftArmX - leftArmPivot.rotation.x) * damp;
        rightArmPivot.rotation.x += (targetRightArmX - rightArmPivot.rotation.x) * damp;
        leftArmPivot.rotation.z += (-(0.18 + runBlend * 0.06) - leftArmPivot.rotation.z) * damp;
        rightArmPivot.rotation.z += ((0.18 + runBlend * 0.06) - rightArmPivot.rotation.z) * damp;
        leftElbowPivot.rotation.x += (targetLeftElbowX - leftElbowPivot.rotation.x) * damp;
        rightElbowPivot.rotation.x += (targetRightElbowX - rightElbowPivot.rotation.x) * damp;
      }
    } else {
      bodyGroup.position.y += (0 - bodyGroup.position.y) * damp;
      leftLegPivot.rotation.x += (0.42 - leftLegPivot.rotation.x) * damp;
      rightLegPivot.rotation.x += (-0.34 - rightLegPivot.rotation.x) * damp;
      if (carrying) {
        leftArmPivot.rotation.x += (1.24 - leftArmPivot.rotation.x) * damp;
        rightArmPivot.rotation.x += (1.24 - rightArmPivot.rotation.x) * damp;
        leftElbowPivot.rotation.x += (0.42 - leftElbowPivot.rotation.x) * damp;
        rightElbowPivot.rotation.x += (0.42 - rightElbowPivot.rotation.x) * damp;
      } else {
        leftArmPivot.rotation.x += (0.64 - leftArmPivot.rotation.x) * damp;
        rightArmPivot.rotation.x += (0.64 - rightArmPivot.rotation.x) * damp;
        leftArmPivot.rotation.z += (-0.32 - leftArmPivot.rotation.z) * damp;
        rightArmPivot.rotation.z += (0.32 - rightArmPivot.rotation.z) * damp;
        leftElbowPivot.rotation.x += (0.36 - leftElbowPivot.rotation.x) * damp;
        rightElbowPivot.rotation.x += (0.36 - rightElbowPivot.rotation.x) * damp;
      }
    }

    satchelGroup.rotation.x = satchelBaseRotX + satchelSwingX;
    satchelGroup.rotation.z = satchelBaseRotZ + satchelSwingZ;

    updateBoyLife({
      dt,
      elapsedTime: elapsed,
      boyRoot: root,
      boyVisuals: bodyGroup,
      upperBodyPivot,
      headGroup,
      capGroup,
      satchelGroup,
      eyeRig,
      speed,
      velocityY: vy,
      turnRate,
      isGrounded: grounded,
      justLanded,
      isNearCube,
      isPushingOrLifting: carrying,
      squashY: squashY * 0.93,
      squashXZ: squashXZ * 0.93,
      lookTargetPos: aimTargetPos ?? lookTargetPos,
    });
  };

  return {
    root,
    bodyGroup,
    headGroup,
    satchelGroup,
    capGroup,
    eyeRig,
    leftArmPivot,
    rightArmPivot,
    leftElbowPivot,
    rightElbowPivot,
    leftLegPivot,
    rightLegPivot,
    carryAnchor,
    updateHeldDucks: (leftCount: number, rightCount: number) => {
      leftDuckCount = Math.max(0, Math.min(2, leftCount));
      rightDuckCount = Math.max(0, Math.min(2, rightCount));
      syncHeldDuckMeshes();
    },
    triggerThrowAnim: (hand: 'left' | 'right') => {
      if (hand === 'left') leftThrowTimer = THROW_ANIM_DURATION;
      else rightThrowTimer = THROW_ANIM_DURATION;
    },
    setTargetHighlight: (amount: number) => {
      const clamped = THREE.MathUtils.clamp(amount, 0, 1);
      if (Math.abs(clamped - currentHighlightWeight) < 0.005) return;
      currentHighlightWeight = clamped;
      for (const m of highlightMaterials) {
        if (clamped > 0.01) {
          m.emissive.setHex(0xffcb45);
          m.emissiveIntensity = clamped * 0.22;
        } else {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      }
    },
    updateAnimation,
    dispose: () => {
      disposed = true;
      if (glbState) {
        glbState.mixer.stopAllAction();
      }
      for (const item of disposables) item.dispose();
    },
  };
}
