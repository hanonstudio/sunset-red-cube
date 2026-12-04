import * as THREE from 'three';
import { createStylizedWhiteEyes, updateStylizedWhiteEyes } from './boyCharacter';
import { createProceduralOudModel } from './oudModel';
import { applyPainterlyToonStyle } from './shaders';

export interface OudMusicianNpc {
  root: THREE.Group;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

function createCheckeredFleeceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cells = 8;
    const size = 256 / cells;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const isLav = (x + y) % 2 === 0;
        ctx.fillStyle = isLav ? '#937bc2' : '#f1ead7';
        ctx.fillRect(x * size, y * size, size, size);
      }
    }
    // Subtle soft fleece brush speckles
    for (let i = 0; i < 900; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ry = (Math.sin(i * 78.233) * 29431.1234) % 1;
      const px = Math.abs(rx) * 256;
      const py = Math.abs(ry) * 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(92,70,130,0.08)';
      ctx.fillRect(px, py, 3, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSittingBoulderGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(0.60, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const crag = 0.92 + Math.sin(x * 4.5 + 1.1) * Math.cos(z * 4.1 - 0.7) * 0.10;
    x *= 1.30 * crag;
    z *= 0.72 * crag;
    // Flatten top seat slightly and ground base solidly
    if (y > 0.22) y = 0.22 + (y - 0.22) * 0.32;
    if (y < -0.26) y = -0.26 + (y + 0.26) * 0.18;
    y = (y + 0.30) * 0.72;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sitting young boy musician wearing a crimson tarboosh with yellow duck emblem,
 * honey-blonde tousled hair, cream-and-lavender checkered fleece jacket over dusty-blue tee,
 * dark-brown shorts, and bright yellow rain boots, seated on a mossy boulder playing Syrian oud.
 */
export function createOudMusicianNpc(): OudMusicianNpc {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const toonOpts = {
    coolShadowStrength: 0.48,
    rimStrength: 0.26,
    groundAoHeight: 0.55,
    celBlend: 0.56,
    painterlyVariation: 0.04,
  };

  const fleeceTex = track(createCheckeredFleeceTexture());
  const skinMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf4c4a1, roughness: 0.68 }), toonOpts),
  );
  const teeMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x7c9cb5, roughness: 0.78 }), toonOpts),
  );
  const jacketMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ map: fleeceTex, roughness: 0.85 }), toonOpts),
  );
  const cuffMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x7a62a6, roughness: 0.76 }), toonOpts),
  );
  const shortsMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x5d3522, roughness: 0.74 }), toonOpts),
  );
  const pocketMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x8d9096, roughness: 0.76 }), toonOpts),
  );
  const bootMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf2c532, roughness: 0.42 }), toonOpts),
  );
  const bootSoleMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xdca01b, roughness: 0.58 }), toonOpts),
  );
  const hairMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xb5864c, roughness: 0.82 }), toonOpts),
  );
  const tarbooshMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xb92b2e, roughness: 0.64 }), toonOpts),
  );
  const duckYellowMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf6cf3b, roughness: 0.44 }), toonOpts),
  );
  const duckBeakMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xe67328, roughness: 0.46 }), toonOpts),
  );
  const inkMat = track(new THREE.MeshBasicMaterial({ color: 0x261610 }));
  const boulderMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0x867e72, roughness: 0.9 }),
      { ...toonOpts, mossTopStrength: 0.42, painterlyVariation: 0.1 },
    ),
  );

  // 1. Natural Weathered Mossy Boulder Seat (ground y=0, top seat y ~ 0.44, tucked behind shins)
  const boulderGeo = track(createSittingBoulderGeometry());
  const boulder = new THREE.Mesh(boulderGeo, boulderMat);
  boulder.position.set(0, -0.02, -0.14);
  boulder.castShadow = true;
  boulder.receiveShadow = true;
  root.add(boulder);

  // 2. Seated Boy Hips & Legs (planted yellow rain boots in front of boulder)
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, 0.43, 0.05);
  root.add(pelvisGroup);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), shortsMat);
  pelvis.scale.set(1.12, 0.72, 0.96);
  pelvis.position.set(0, 0.04, 0);
  pelvisGroup.add(pelvis);

  // Gray angled back pockets on brown shorts
  for (const side of [-1, 1] as const) {
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.11, 0.025), pocketMat);
    pocket.position.set(side * 0.095, 0.03, -0.155);
    pocket.rotation.y = side * 0.2;
    pelvisGroup.add(pocket);
  }

  // Left & Right Seated Legs -> Knees -> Shins -> Tall Yellow Wellies resting cleanly in front of boulder at y=0
  for (const side of [-1, 1] as const) {
    const hipX = side * 0.125;
    // Thigh extending forward & slightly outward clear of rock face
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.32, 14), shortsMat);
    thigh.position.set(hipX * 1.18, 0.02, 0.18);
    thigh.rotation.x = Math.PI * 0.48;
    thigh.rotation.z = -side * 0.18;
    pelvisGroup.add(thigh);

    // Knee cap (bare skin)
    const kneeX = side * 0.175;
    const kneeY = 0.01;
    const kneeZ = 0.335;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skinMat);
    knee.position.set(kneeX, kneeY, kneeZ);
    pelvisGroup.add(knee);

    // Lower leg shin dropping vertically toward boot
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.048, 0.16, 12), skinMat);
    shin.position.set(kneeX, kneeY - 0.08, kneeZ + 0.01);
    pelvisGroup.add(shin);

    // Tall Yellow Rain Boot (planted flush at world y=0, well in front of boulder)
    const bootGroup = new THREE.Group();
    bootGroup.position.set(kneeX, -0.43, kneeZ + 0.02); // world y = 0
    bootGroup.rotation.y = side * 0.14;
    pelvisGroup.add(bootGroup);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.060, 0.22, 14), bootMat);
    shaft.position.y = 0.15;
    bootGroup.add(shaft);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.011, 8, 16), bootMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 0.26;
    bootGroup.add(collar);

    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.10, 8, 12), bootMat);
    foot.rotation.x = Math.PI * 0.5;
    foot.scale.set(1.0, 1.0, 0.78);
    foot.position.set(0, 0.046, 0.045);
    bootGroup.add(foot);

    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.105, 6, 12), bootSoleMat);
    sole.rotation.x = Math.PI * 0.5;
    sole.scale.set(1.02, 1.0, 0.24);
    sole.position.set(0, 0.015, 0.045);
    bootGroup.add(sole);
  }

  // 3. Upper Body (Dusty-Blue Crewneck Tee + Open Checkered Fleece Jacket)
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.10, -0.01);
  upperBody.rotation.x = 0.07; // Gentle focused musician lean
  pelvisGroup.add(upperBody);

  // Inner dusty-blue shirt visible down the jacket's open front
  const innerShirt = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.165, 0.36, 16), teeMat);
  innerShirt.scale.set(1.04, 1.0, 0.84);
  innerShirt.position.set(0, 0.18, 0.01);
  upperBody.add(innerShirt);

  // Open fleece jacket panels (left & right front + curved back)
  const jacketBack = new THREE.Mesh(
    new THREE.CylinderGeometry(0.165, 0.185, 0.38, 18, 1, false, Math.PI * 0.26, Math.PI * 1.48),
    jacketMat,
  );
  jacketBack.scale.set(1.06, 1.0, 0.88);
  jacketBack.position.set(0, 0.18, 0.0);
  jacketBack.rotation.y = Math.PI; // Open front facing +Z
  upperBody.add(jacketBack);

  for (const side of [-1, 1] as const) {
    const frontPanel = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.36, 0.045), jacketMat);
    frontPanel.position.set(side * 0.105, 0.18, 0.135);
    frontPanel.rotation.y = side * 0.22;
    upperBody.add(frontPanel);

    // Fleece collar lapel
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.055, 0.065), jacketMat);
    collar.position.set(side * 0.082, 0.37, 0.075);
    collar.rotation.set(0.28, side * 0.22, -side * 0.25);
    upperBody.add(collar);
  }
  // Back collar rim
  const backCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.088, 0.022, 8, 16, Math.PI * 1.2),
    jacketMat,
  );
  backCollar.rotation.x = Math.PI * 0.5;
  backCollar.rotation.z = -Math.PI * 0.1;
  backCollar.position.set(0, 0.375, -0.01);
  upperBody.add(backCollar);

  // 4. Neck, Head, Honey-Blonde Tousled Hair, Expressive Eyes & Crimson Tarboosh with Yellow Duck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.11, 14), skinMat);
  neck.position.set(0, 0.40, 0.01);
  upperBody.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56, 0.02);
  upperBody.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.20, 24, 18), skinMat);
  head.scale.set(1.04, 0.98, 0.96);
  headGroup.add(head);

  // Ears & Nose & Subtle Serious Mouth
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), skinMat);
    ear.scale.set(0.75, 1.05, 0.85);
    ear.position.set(side * 0.205, -0.01, -0.005);
    headGroup.add(ear);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), skinMat);
  nose.position.set(0, -0.032, 0.198);
  headGroup.add(nose);

  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0045, 6, 12, Math.PI * 0.55), inkMat);
  mouth.position.set(0, -0.088, 0.190);
  mouth.rotation.z = Math.PI * 0.22;
  headGroup.add(mouth);

  // Expressive pure-white oval eyes with blink/focused emotion
  const eyeRig = track(
    createStylizedWhiteEyes(headGroup, { facingPositiveZ: true, zOffset: 0.208, eyeScale: 1.04 }),
  );

  // Honey-blonde tousled hair skull + bangs + side & nape locks
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.206, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat,
  );
  hairCap.scale.set(1.04, 0.96, 0.98);
  hairCap.position.set(0, 0.038, -0.006);
  headGroup.add(hairCap);

  const hairLockSpecs: Array<[number, number, number, number, number, number]> = [
    // Tousled front bangs peeking from beneath crimson tarboosh
    [-0.10, 0.085, 0.165, 0.046, 0.3, 0.25],
    [-0.03, 0.095, 0.180, 0.050, 0.25, 0.08],
    [0.045, 0.092, 0.178, 0.048, 0.25, -0.15],
    [0.115, 0.080, 0.158, 0.045, 0.3, -0.28],
    // Side hair wisps over ears
    [-0.19, 0.04, 0.055, 0.052, 0.0, 0.45],
    [0.19, 0.04, 0.055, 0.052, 0.0, -0.45],
    [-0.185, -0.04, -0.06, 0.056, -0.2, 0.35],
    [0.185, -0.04, -0.06, 0.056, -0.2, -0.35],
    // Layered back locks
    [0, 0.02, -0.185, 0.082, 0, 0],
    [-0.10, -0.02, -0.17, 0.072, 0, 0.2],
    [0.10, -0.02, -0.17, 0.072, 0, -0.2],
    [0, -0.07, -0.18, 0.070, 0, 0],
  ];
  for (const [hx, hy, hz, hr, rx, rz] of hairLockSpecs) {
    const lock = new THREE.Mesh(new THREE.SphereGeometry(hr, 12, 10), hairMat);
    lock.scale.set(1.0, 1.25, 0.85);
    lock.position.set(hx, hy, hz);
    lock.rotation.set(rx, 0, rz);
    headGroup.add(lock);
  }

  // Crimson Red Tarboosh / Fez Hat + Tiny Crown Stem + Yellow Rubber Duck Emblem
  const tarbooshGroup = new THREE.Group();
  tarbooshGroup.position.set(0, 0.145, -0.012);
  tarbooshGroup.rotation.x = -0.08;
  headGroup.add(tarbooshGroup);

  const fezBody = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.162, 0.145, 24), tarbooshMat);
  fezBody.position.y = 0.065;
  tarbooshGroup.add(fezBody);

  const fezCrown = new THREE.Mesh(new THREE.SphereGeometry(0.142, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), tarbooshMat);
  fezCrown.scale.set(1, 0.16, 1);
  fezCrown.position.y = 0.136;
  tarbooshGroup.add(fezCrown);

  const fezStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.024, 10), tarbooshMat);
  fezStem.position.y = 0.162;
  tarbooshGroup.add(fezStem);

  // Cute Yellow Rubber-Duck Badge on Front of Tarboosh
  const duckBadge = new THREE.Group();
  duckBadge.position.set(0, 0.072, 0.158);
  tarbooshGroup.add(duckBadge);

  const duckBody = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 10), duckYellowMat);
  duckBody.scale.set(1.32, 0.88, 0.42);
  duckBadge.add(duckBody);

  const duckHead = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), duckYellowMat);
  duckHead.scale.set(1.0, 1.0, 0.5);
  duckHead.position.set(-0.016, 0.022, 0.004);
  duckBadge.add(duckHead);

  const duckBeak = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.016, 8), duckBeakMat);
  duckBeak.rotation.z = Math.PI * 0.5;
  duckBeak.position.set(-0.036, 0.021, 0.004);
  duckBadge.add(duckBeak);

  const duckEye = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 8, 6), inkMat);
  duckEye.position.set(-0.020, 0.026, 0.012);
  duckBadge.add(duckEye);

  // 5. Syrian Oud Cradled Across Lap + Articulated Arms & Hands
  const oud = createProceduralOudModel();
  // Positioned across lap/chest: bowl on character-right (-X), neck angling upward to character-left (+X)
  oud.position.set(-0.04, 0.14, 0.21);
  oud.rotation.set(-0.18, 0.12, 1.18);
  upperBody.add(oud);

  // Character-Left Arm (+X): reaches out & bends up to fret the oud neck
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(0.18, 0.31, 0.01);
  leftShoulder.rotation.set(-0.42, 0.15, -0.35);
  upperBody.add(leftShoulder);

  const leftSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.16, 8, 14), jacketMat);
  leftSleeve.position.y = -0.09;
  leftShoulder.add(leftSleeve);

  const leftCuff = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.015, 8, 14), cuffMat);
  leftCuff.rotation.x = Math.PI * 0.5;
  leftCuff.position.y = -0.18;
  leftShoulder.add(leftCuff);

  const leftElbow = new THREE.Group();
  leftElbow.position.set(0, -0.19, 0);
  leftElbow.rotation.set(-1.12, -0.25, 0.15);
  leftShoulder.add(leftElbow);

  const leftForearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.15, 8, 12), skinMat);
  leftForearm.position.y = -0.08;
  leftElbow.add(leftForearm);

  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 10), skinMat);
  leftHand.scale.set(0.95, 1.15, 0.68);
  leftHand.position.set(0, -0.17, 0.01);
  leftElbow.add(leftHand);

  // Character-Right Arm (-X): drapes over oud body to pluck strings near rosette
  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(-0.18, 0.31, 0.01);
  rightShoulder.rotation.set(-0.28, -0.1, 0.42);
  upperBody.add(rightShoulder);

  const rightSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.16, 8, 14), jacketMat);
  rightSleeve.position.y = -0.09;
  rightShoulder.add(rightSleeve);

  const rightCuff = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.015, 8, 14), cuffMat);
  rightCuff.rotation.x = Math.PI * 0.5;
  rightCuff.position.y = -0.18;
  rightShoulder.add(rightCuff);

  const rightElbow = new THREE.Group();
  rightElbow.position.set(0, -0.19, 0);
  rightElbow.rotation.set(-1.32, 0.65, -0.2);
  rightShoulder.add(rightElbow);

  const rightForearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.034, 0.15, 8, 12), skinMat);
  rightForearm.position.y = -0.08;
  rightElbow.add(rightForearm);

  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 10), skinMat);
  rightHand.scale.set(0.95, 1.15, 0.68);
  rightHand.position.set(0, -0.17, 0.01);
  rightElbow.add(rightHand);

  root.scale.setScalar(1.12);

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      if (mesh.geometry) track(mesh.geometry);
    }
  });

  return {
    root,
    update(dt: number, elapsed: number) {
      // Gentle meditative sway & breathing while playing Syrian oud
      upperBody.rotation.z = Math.sin(elapsed * 1.65) * 0.035;
      upperBody.rotation.x = 0.07 + Math.sin(elapsed * 3.3) * 0.015;
      headGroup.rotation.y = Math.sin(elapsed * 1.15) * 0.075;
      headGroup.rotation.x = 0.06 + Math.sin(elapsed * 2.4) * 0.025;

      // Rhythmic right-hand plucking (risha) & left-hand fretting vibrato
      const strumWave = Math.sin(elapsed * 6.8) * 0.07 + Math.sin(elapsed * 13.6) * 0.025;
      rightElbow.rotation.x = -1.32 + strumWave;
      rightElbow.rotation.z = -0.2 + strumWave * 0.55;
      leftElbow.rotation.y = -0.25 + Math.sin(elapsed * 2.7) * 0.055;

      updateStylizedWhiteEyes(eyeRig, {
        dt: Math.min(dt, 0.05),
        speed: 0,
        isGrounded: true,
        velocityY: 0,
        isNearCube: false,
        isPushingOrLifting: false,
      });
    },
    dispose() {
      root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh) {
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) mat?.dispose();
        }
      });
      for (const item of disposables) item.dispose();
    },
  };
}
