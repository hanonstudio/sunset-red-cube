import * as THREE from 'three';
import { createStylizedWhiteEyes, updateStylizedWhiteEyes } from './boyCharacter';
import { createProceduralOudModel } from './oudModel';
import { applyPainterlyToonStyle } from './shaders';

export interface OudMusicianNpc {
  root: THREE.Group;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

/**
 * Purple-and-ivory checkered sherpa fleece texture with soft bouclé wool stippling.
 */
function createCheckeredSherpaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cells = 8;
    const size = 256 / cells;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const isPurple = (x + y) % 2 === 0;
        ctx.fillStyle = isPurple ? '#8a6ab8' : '#f4ede0';
        ctx.fillRect(x * size, y * size, size, size);
      }
    }

    // Soft fluffy sherpa wool curls & subtle weave highlights
    for (let i = 0; i < 1400; i++) {
      const rx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const ry = (Math.sin(i * 78.233) * 29431.1234) % 1;
      const px = Math.abs(rx) * 256;
      const py = Math.abs(ry) * 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,252,245,0.22)' : 'rgba(84,58,124,0.12)';
      ctx.beginPath();
      ctx.arc(px, py, 1.6 + (i % 3) * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Closed-back, open-front (unzipped) coat torso extruded from a thick U-shaped cross-section
 * with cylindrical+vertical UVs so the checkered sherpa pattern wraps seamlessly around back and sides.
 */
function createOpenFrontCoatGeometry(): THREE.BufferGeometry {
  const outerRx = 0.194;
  const outerRz = 0.168;
  const wall = 0.036;
  const innerRx = outerRx - wall;
  const innerRz = outerRz - wall;
  const openHalfAngle = 0.30; // Open vertical zipper gap along front chest (+Z)
  // After rotateX(-PI/2), Y_shape becomes -Z_world, so t = -PI/2 maps to front (+Z) and t = +PI/2 maps to solid back (-Z)
  const startTheta = -Math.PI * 0.5 + openHalfAngle;
  const endTheta = Math.PI * 1.5 - openHalfAngle;
  const steps = 28;

  const shape = new THREE.Shape();
  for (let i = 0; i <= steps; i++) {
    const t = startTheta + ((endTheta - startTheta) * i) / steps;
    const x = Math.cos(t) * outerRx;
    const z = Math.sin(t) * outerRz;
    if (i === 0) shape.moveTo(x, z);
    else shape.lineTo(x, z);
  }
  for (let i = steps; i >= 0; i--) {
    const t = startTheta + ((endTheta - startTheta) * i) / steps;
    const x = Math.cos(t) * innerRx;
    const z = Math.sin(t) * innerRz;
    shape.lineTo(x, z);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 20,
  });

  // Rotate extruded +Z height into +Y height (solid back at -Z, unzipped front opening at +Z)
  geo.rotateX(-Math.PI * 0.5);

  // Remap UVs smoothly around circumference & height so checks stay crisp and square
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = Math.atan2(x, z); // -PI..PI, 0 at front +Z
    const u = (angle / (Math.PI * 2) + 0.5) * 2.4;
    const v = y * 2.5;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Natural mossy boulder seat with flattened top ledge and grounded bottom base.
 */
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
    if (y > 0.22) y = 0.22 + (y - 0.22) * 0.30;
    if (y < -0.26) y = -0.26 + (y + 0.26) * 0.18;
    y = (y + 0.30) * 0.72;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solves a 2-bone arm chain (shoulder -> elbow -> handTarget) in parent space,
 * aligning shoulderPivot (-Y -> elbow) and elbowPivot (-Y -> handTarget).
 */
function solveTwoBoneArm(
  shoulderPos: THREE.Vector3,
  handTarget: THREE.Vector3,
  poleHint: THREE.Vector3,
  upperLen: number,
  lowerLen: number,
): { shoulderQuat: THREE.Quaternion; elbowQuat: THREE.Quaternion; elbowPos: THREE.Vector3 } {
  const toHand = handTarget.clone().sub(shoulderPos);
  const maxReach = (upperLen + lowerLen) * 0.992;
  const minReach = Math.abs(upperLen - lowerLen) + 0.02;
  const dist = THREE.MathUtils.clamp(toHand.length(), minReach, maxReach);
  const dir = toHand.normalize();

  // Law of cosines for elbow triangle
  const cosAngle = THREE.MathUtils.clamp(
    (upperLen * upperLen + dist * dist - lowerLen * lowerLen) / (2 * upperLen * dist),
    -1,
    1,
  );
  const alongDist = upperLen * cosAngle;
  const perpDist = Math.sqrt(Math.max(0, upperLen * upperLen - alongDist * alongDist));

  // Orthonormal pole axis perpendicular to shoulder->hand
  const bendDir = poleHint.clone().addScaledVector(dir, -poleHint.dot(dir));
  if (bendDir.lengthSq() < 1e-6) {
    bendDir.set(0, -1, 0).addScaledVector(dir, -dir.y);
  }
  bendDir.normalize();

  const elbowPos = shoulderPos
    .clone()
    .addScaledVector(dir, alongDist)
    .addScaledVector(bendDir, perpDist);

  const down = new THREE.Vector3(0, -1, 0);
  const upperDir = elbowPos.clone().sub(shoulderPos).normalize();
  const shoulderQuat = new THREE.Quaternion().setFromUnitVectors(down, upperDir);

  const lowerDirWorld = handTarget.clone().sub(elbowPos).normalize();
  const lowerDirInShoulder = lowerDirWorld.clone().applyQuaternion(shoulderQuat.clone().invert()).normalize();
  const elbowQuat = new THREE.Quaternion().setFromUnitVectors(down, lowerDirInShoulder);

  return { shoulderQuat, elbowQuat, elbowPos };
}

/**
 * Seated young boy musician wearing a closed-back, unzipped purple-and-ivory checkered
 * sherpa fleece coat over a light-blue sweatshirt, brown shorts, bright yellow rain boots,
 * wavy brown hair peeking out beneath a red Syrian tarboush hat with a black tassel,
 * cradling a teardrop-shaped wooden oud across his lap.
 */
export function createOudMusicianNpc(): OudMusicianNpc {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const toonOpts = {
    coolShadowStrength: 0.46,
    rimStrength: 0.25,
    groundAoHeight: 0.52,
    celBlend: 0.56,
    painterlyVariation: 0.04,
  };

  const sherpaTex = track(createCheckeredSherpaTexture());
  const skinMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf4c4a1, roughness: 0.66 }), toonOpts),
  );
  const sweatshirtMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x95c2e2, roughness: 0.80 }), toonOpts),
  );
  const sweatshirtTrimMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x7baad0, roughness: 0.82 }), toonOpts),
  );
  const coatMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        map: sherpaTex,
        roughness: 0.90,
        side: THREE.DoubleSide,
      }),
      toonOpts,
    ),
  );
  const coatSleeveMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        map: sherpaTex.clone(),
        roughness: 0.90,
      }),
      toonOpts,
    ),
  );
  if ((coatSleeveMat as THREE.MeshStandardMaterial).map) {
    const m = (coatSleeveMat as THREE.MeshStandardMaterial).map!;
    m.repeat.set(1.6, 1.4);
    m.needsUpdate = true;
    track(m);
  }

  const shortsMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x5c3621, roughness: 0.76 }), toonOpts),
  );
  const pocketMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0x4b2b19, roughness: 0.80 }), toonOpts),
  );
  const bootMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf6c927, roughness: 0.34, metalness: 0.04 }), toonOpts),
  );
  const bootSoleMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xd89614, roughness: 0.56 }), toonOpts),
  );
  const hairMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xb58654, roughness: 0.80 }), toonOpts),
  );
  const tarbooshMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xb82026, roughness: 0.68 }), toonOpts),
  );
  const duckYellowMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf6cf3b, roughness: 0.44 }), toonOpts),
  );
  const duckBeakMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xe67328, roughness: 0.46 }), toonOpts),
  );
  const pickMat = track(
    applyPainterlyToonStyle(new THREE.MeshStandardMaterial({ color: 0xf2dfba, roughness: 0.4 }), toonOpts),
  );
  const inkMat = track(new THREE.MeshBasicMaterial({ color: 0x261610 }));
  const boulderMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0x867e72, roughness: 0.9 }),
      { ...toonOpts, mossTopStrength: 0.42, painterlyVariation: 0.1 },
    ),
  );

  // 1. Mossy Boulder Seat (ground y=0, top seat plateau at y~0.44)
  const boulderGeo = track(createSittingBoulderGeometry());
  const boulder = new THREE.Mesh(boulderGeo, boulderMat);
  boulder.position.set(0, -0.02, -0.15);
  boulder.castShadow = true;
  boulder.receiveShadow = true;
  root.add(boulder);

  // 2. Seated Hips, Brown Shorts & Bright Yellow Rain Boots
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, 0.44, 0.02);
  root.add(pelvisGroup);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.182, 18, 14), shortsMat);
  pelvis.scale.set(1.10, 0.74, 0.94);
  pelvis.position.set(0, 0.04, 0);
  pelvisGroup.add(pelvis);

  for (const side of [-1, 1] as const) {
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.10, 0.024), pocketMat);
    pocket.position.set(side * 0.095, 0.035, -0.152);
    pocket.rotation.y = side * 0.2;
    pelvisGroup.add(pocket);
  }

  for (const side of [-1, 1] as const) {
    const thighX = side * 0.135;
    // Brown shorts leg sleeve extending forward onto lap
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.088, 0.29, 14), shortsMat);
    thigh.position.set(thighX, 0.025, 0.145);
    thigh.rotation.x = Math.PI * 0.48;
    thigh.rotation.z = -side * 0.15;
    pelvisGroup.add(thigh);

    // Rolled shorts hem cuff
    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.012, 8, 16), pocketMat);
    hem.position.set(side * 0.16, 0.018, 0.275);
    hem.rotation.y = -side * 0.15;
    pelvisGroup.add(hem);

    // Bare knee & shin descending into yellow boot shaft
    const kneeX = side * 0.165;
    const kneeY = 0.015;
    const kneeZ = 0.305;
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skinMat);
    knee.position.set(kneeX, kneeY, kneeZ);
    pelvisGroup.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.22, 12), skinMat);
    shin.position.set(kneeX, kneeY - 0.105, kneeZ + 0.008);
    pelvisGroup.add(shin);

    // Bright Yellow Rain Boot planted cleanly on ground at world y = 0
    const bootGroup = new THREE.Group();
    bootGroup.position.set(kneeX, -0.44, kneeZ + 0.018);
    bootGroup.rotation.y = side * 0.14;
    pelvisGroup.add(bootGroup);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.060, 0.24, 14), bootMat);
    shaft.position.y = 0.155;
    bootGroup.add(shaft);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.012, 8, 16), bootMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 0.275;
    bootGroup.add(collar);

    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.105, 8, 12), bootMat);
    foot.rotation.x = Math.PI * 0.5;
    foot.scale.set(1.0, 1.0, 0.78);
    foot.position.set(0, 0.048, 0.046);
    bootGroup.add(foot);

    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.11, 6, 12), bootSoleMat);
    sole.rotation.x = Math.PI * 0.5;
    sole.scale.set(1.02, 1.0, 0.24);
    sole.position.set(0, 0.015, 0.046);
    bootGroup.add(sole);
  }

  // 3. Upper Body: Light-Blue Sweatshirt + Closed-Back Unzipped Checkered Sherpa Fleece Coat
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.09, -0.01);
  upperBody.rotation.x = 0.06;
  pelvisGroup.add(upperBody);

  // Cozy light-blue sweatshirt torso & ribbed crewneck collar
  const sweatshirt = new THREE.Mesh(new THREE.CylinderGeometry(0.150, 0.168, 0.36, 18), sweatshirtMat);
  sweatshirt.scale.set(1.04, 1.0, 0.84);
  sweatshirt.position.set(0, 0.18, 0.005);
  upperBody.add(sweatshirt);

  const crewCollar = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.017, 10, 18), sweatshirtTrimMat);
  crewCollar.rotation.x = Math.PI * 0.5;
  crewCollar.position.set(0, 0.362, 0.012);
  upperBody.add(crewCollar);

  // Solid closed-back, unzipped purple-and-ivory checkered sherpa fleece coat
  const coatShellGeo = track(createOpenFrontCoatGeometry());
  const coatShell = new THREE.Mesh(coatShellGeo, coatMat);
  coatShell.position.set(0, 0.0, 0.0);
  upperBody.add(coatShell);

  // Rounded shoulder & upper-back yoke cap so top/back of shoulders are completely covered
  const yokeGeo = track(
    new THREE.SphereGeometry(0.194, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.44),
  );
  const yokePos = yokeGeo.attributes.position;
  const yokeUv = yokeGeo.attributes.uv;
  for (let i = 0; i < yokePos.count; i++) {
    const x = yokePos.getX(i);
    const z = yokePos.getZ(i);
    // Keep front throat cutout open around +Z neckline
    if (z > 0.04 && Math.abs(x) < 0.068) {
      yokePos.setY(i, yokePos.getY(i) * 0.15);
    }
    const ang = Math.atan2(x, z);
    yokeUv.setXY(i, (ang / (Math.PI * 2) + 0.5) * 2.4, yokePos.getY(i) * 2.5 + 0.85);
  }
  yokeUv.needsUpdate = true;
  yokeGeo.computeVertexNormals();

  const shoulderYoke = new THREE.Mesh(yokeGeo, coatMat);
  shoulderYoke.scale.set(1.02, 0.55, 0.88);
  shoulderYoke.position.set(0, 0.285, -0.006);
  upperBody.add(shoulderYoke);

  // Cozy turned sherpa collar framing the back & sides of the neck
  const backCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.105, 0.028, 10, 18, Math.PI * 1.32),
    coatMat,
  );
  backCollar.rotation.x = Math.PI * 0.5;
  backCollar.rotation.z = Math.PI * 0.84;
  backCollar.position.set(0, 0.362, -0.015);
  upperBody.add(backCollar);

  for (const side of [-1, 1] as const) {
    const lapel = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.11, 6, 10), coatMat);
    lapel.position.set(side * 0.088, 0.295, 0.145);
    lapel.rotation.set(0.24, side * 0.28, -side * 0.24);
    upperBody.add(lapel);

    // Subtle vertical unzipped front trim framing the light-blue inner shirt (+Z only)
    const zipTrim = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.31, 0.012), sweatshirtTrimMat);
    zipTrim.position.set(side * 0.056, 0.165, 0.162);
    upperBody.add(zipTrim);
  }

  // 4. Neck, Chubby-Cheeked Head, Expressive White Eyes, Wavy Brown Hair & Red Tarboush with Black Tassel
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.066, 0.10, 14), skinMat);
  neck.position.set(0, 0.39, 0.01);
  upperBody.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.545, 0.02);
  upperBody.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.198, 24, 18), skinMat);
  head.scale.set(1.04, 0.98, 0.96);
  headGroup.add(head);

  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.040, 12, 10), skinMat);
    ear.scale.set(0.74, 1.04, 0.84);
    ear.position.set(side * 0.202, -0.01, -0.005);
    headGroup.add(ear);
  }

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), skinMat);
  nose.position.set(0, -0.032, 0.195);
  headGroup.add(nose);

  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0045, 6, 12, Math.PI * 0.6), inkMat);
  mouth.position.set(0, -0.085, 0.186);
  mouth.rotation.z = Math.PI * 1.2; // Gentle calm smile
  headGroup.add(mouth);

  const eyeRig = track(
    createStylizedWhiteEyes(headGroup, { facingPositiveZ: true, zOffset: 0.205, eyeScale: 1.04 }),
  );

  // Wavy Brown Hair cap + scalloped wavy locks peeking out beneath tarboosh rim
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.204, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hairMat,
  );
  hairCap.scale.set(1.04, 0.96, 0.98);
  hairCap.position.set(0, 0.036, -0.006);
  headGroup.add(hairCap);

  const wavyLockSpecs: Array<[number, number, number, number, number, number]> = [
    // Wavy front curls peeking beneath tarboosh brim
    [-0.12, 0.088, 0.148, 0.046, 0.25, 0.35],
    [-0.065, 0.102, 0.168, 0.048, 0.28, 0.18],
    [0.0, 0.105, 0.175, 0.050, 0.24, -0.05],
    [0.068, 0.098, 0.166, 0.047, 0.26, -0.22],
    [0.125, 0.084, 0.145, 0.045, 0.25, -0.38],
    // Side waves over temples & behind ears
    [-0.188, 0.050, 0.075, 0.050, 0.10, 0.42],
    [0.188, 0.050, 0.075, 0.050, 0.10, -0.42],
    [-0.186, -0.025, -0.055, 0.056, -0.18, 0.32],
    [0.186, -0.025, -0.055, 0.056, -0.18, -0.32],
    // Lush back & nape wavy curls
    [-0.12, 0.03, -0.165, 0.068, -0.1, 0.22],
    [0.0, 0.03, -0.185, 0.076, -0.1, 0.0],
    [0.12, 0.03, -0.165, 0.068, -0.1, -0.22],
    [-0.08, -0.05, -0.175, 0.066, -0.15, 0.18],
    [0.0, -0.065, -0.182, 0.068, -0.15, 0.0],
    [0.08, -0.05, -0.175, 0.066, -0.15, -0.18],
  ];
  for (const [hx, hy, hz, hr, rx, rz] of wavyLockSpecs) {
    const curl = new THREE.Mesh(new THREE.SphereGeometry(hr, 12, 10), hairMat);
    curl.scale.set(1.06, 1.24, 0.88);
    curl.position.set(hx, hy, hz);
    curl.rotation.set(rx, 0, rz);
    headGroup.add(curl);
  }

  // Red Syrian Tarboush Hat with Centered 3D Yellow Duck Emblem
  const tarbooshGroup = new THREE.Group();
  tarbooshGroup.position.set(0, 0.138, -0.012);
  tarbooshGroup.rotation.x = -0.07;
  headGroup.add(tarbooshGroup);

  const fezBody = new THREE.Mesh(new THREE.CylinderGeometry(0.136, 0.164, 0.148, 28), tarbooshMat);
  fezBody.position.y = 0.068;
  tarbooshGroup.add(fezBody);

  const fezCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.136, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
    tarbooshMat,
  );
  fezCrown.scale.set(1, 0.16, 1);
  fezCrown.position.y = 0.141;
  tarbooshGroup.add(fezCrown);

  const fezButton = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 0.018, 12), tarbooshMat);
  fezButton.position.y = 0.164;
  tarbooshGroup.add(fezButton);

  // Small 3D Yellow Duck Emblem centered on the front of the red tarboush
  const duckBadge = new THREE.Group();
  duckBadge.position.set(0, 0.074, 0.156);
  tarbooshGroup.add(duckBadge);

  const duckBody = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), duckYellowMat);
  duckBody.scale.set(1.28, 0.88, 0.55);
  duckBadge.add(duckBody);

  const duckWing = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), duckYellowMat);
  duckWing.scale.set(1.25, 0.72, 0.45);
  duckWing.position.set(0.006, -0.002, 0.010);
  duckBadge.add(duckWing);

  const duckHead = new THREE.Mesh(new THREE.SphereGeometry(0.018, 14, 12), duckYellowMat);
  duckHead.scale.set(0.98, 1.0, 0.68);
  duckHead.position.set(-0.016, 0.023, 0.004);
  duckBadge.add(duckHead);

  const duckBeak = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.018, 10), duckBeakMat);
  duckBeak.rotation.z = Math.PI * 0.5;
  duckBeak.position.set(-0.036, 0.022, 0.005);
  duckBadge.add(duckBeak);

  const duckEye = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 8, 6), inkMat);
  duckEye.position.set(-0.020, 0.027, 0.014);
  duckBadge.add(duckEye);

  // 5. Slim Flat-Backed Syrian Oud Resting Cleanly on Top of Lap + IK-Aligned Arms & Hands
  const oud = createProceduralOudModel();
  // Positioned higher (+Y) and further forward (+Z) so the flat back clears the coat/chest and sits cleanly above the thighs
  oud.position.set(0.015, 0.205, 0.295);
  oud.rotation.order = 'ZYX';
  oud.rotation.set(-0.08, -0.10, -1.08);
  upperBody.add(oud);

  // Hand target markers attached in oud-local space (oud scale = 1.18)
  const leftGripMarker = new THREE.Object3D();
  // Hold the underside (+X_oud -> -Y_world) of the oud's neck near the top frets
  leftGripMarker.position.set(0.026, 0.345, -0.008);
  oud.add(leftGripMarker);

  const rightStrumMarker = new THREE.Object3D();
  // Sit cleanly in front (+Z) of the flat soundboard strings without passing inside the oud body
  rightStrumMarker.position.set(0.006, -0.015, 0.068);
  oud.add(rightStrumMarker);

  upperBody.updateMatrixWorld(true);
  const leftHandTarget = new THREE.Vector3();
  const rightHandTarget = new THREE.Vector3();
  leftGripMarker.getWorldPosition(leftHandTarget);
  rightStrumMarker.getWorldPosition(rightHandTarget);
  upperBody.worldToLocal(leftHandTarget);
  upperBody.worldToLocal(rightHandTarget);

  const upperArmLen = 0.225;
  const lowerArmLen = 0.225;
  const leftShoulderPos = new THREE.Vector3(0.188, 0.295, 0.005);
  const rightShoulderPos = new THREE.Vector3(-0.188, 0.295, 0.005);

  const leftIk = solveTwoBoneArm(
    leftShoulderPos,
    leftHandTarget,
    new THREE.Vector3(0.55, -0.80, -0.08),
    upperArmLen,
    lowerArmLen,
  );
  const rightIk = solveTwoBoneArm(
    rightShoulderPos,
    rightHandTarget,
    new THREE.Vector3(-0.78, -0.25, 0.68),
    upperArmLen,
    lowerArmLen,
  );

  // Helper to build checkered sherpa fleece sleeve + light-blue sweatshirt wrist cuff + proportioned hand
  const buildArmRig = (
    shoulderPos: THREE.Vector3,
    ik: { shoulderQuat: THREE.Quaternion; elbowQuat: THREE.Quaternion },
    isLeft: boolean,
  ) => {
    const shoulder = new THREE.Group();
    shoulder.position.copy(shoulderPos);
    shoulder.quaternion.copy(ik.shoulderQuat);
    upperBody.add(shoulder);

    // Rounded fleece shoulder cap merging cleanly with coat yoke
    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), coatSleeveMat);
    shoulder.add(shoulderCap);

    // Upper sleeve
    const upperSleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.050, upperArmLen, 14),
      coatSleeveMat,
    );
    upperSleeve.position.y = -upperArmLen * 0.5;
    shoulder.add(upperSleeve);

    // Rounded elbow blend
    const elbow = new THREE.Group();
    elbow.position.set(0, -upperArmLen, 0);
    elbow.quaternion.copy(ik.elbowQuat);
    shoulder.add(elbow);

    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), coatSleeveMat);
    elbow.add(elbowCap);

    // Lower coat sleeve (covers forearm neatly down to wrist cuff)
    const lowerCoatLen = lowerArmLen - 0.032;
    const lowerSleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.044, lowerCoatLen, 14),
      coatSleeveMat,
    );
    lowerSleeve.position.y = -lowerCoatLen * 0.5;
    elbow.add(lowerSleeve);

    // Peeking light-blue sweatshirt cuff at wrist
    const wristCuff = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.011, 8, 14), sweatshirtMat);
    wristCuff.rotation.x = Math.PI * 0.5;
    wristCuff.position.y = -lowerCoatLen - 0.004;
    elbow.add(wristCuff);

    // Proportioned wrist + palm + curled fingers gripping/strumming
    const handGroup = new THREE.Group();
    handGroup.position.set(0, -lowerArmLen, 0);
    elbow.add(handGroup);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.033, 12, 10), skinMat);
    palm.scale.set(0.92, 1.08, 0.64);
    handGroup.add(palm);

    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.022, 4, 8), skinMat);
    thumb.position.set(isLeft ? -0.022 : 0.022, 0.006, 0.012);
    thumb.rotation.z = isLeft ? 0.55 : -0.55;
    handGroup.add(thumb);

    for (let f = 0; f < 3; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.008, 0.024, 4, 8), skinMat);
      finger.position.set((f - 1) * 0.013, -0.022, isLeft ? 0.012 : 0.008);
      finger.rotation.x = isLeft ? -0.85 : 0.35;
      handGroup.add(finger);
    }

    // Small cream risha plectrum pick held cleanly in front of soundboard strings
    if (!isLeft) {
      const risha = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.003), pickMat);
      risha.position.set(0.004, -0.028, 0.014);
      risha.rotation.x = 0.25;
      handGroup.add(risha);
    }

    return { shoulder, elbow, handGroup, baseElbowEuler: elbow.rotation.clone() };
  };

  const leftArm = buildArmRig(leftShoulderPos, leftIk, true);
  const rightArm = buildArmRig(rightShoulderPos, rightIk, false);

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

  if (Array.isArray(oud.userData.textures)) {
    for (const tex of oud.userData.textures as THREE.Texture[]) {
      track(tex);
    }
  }

  return {
    root,
    update(dt: number, elapsed: number) {
      // Gentle meditative sway & breathing while playing Syrian oud
      upperBody.rotation.z = Math.sin(elapsed * 1.55) * 0.032;
      upperBody.rotation.x = 0.06 + Math.sin(elapsed * 3.1) * 0.014;
      headGroup.rotation.y = Math.sin(elapsed * 1.1) * 0.07;
      headGroup.rotation.x = 0.07 + Math.sin(elapsed * 2.2) * 0.022;

      // Strumming parallel to the flat soundboard so the right hand never dips inside the oud body
      const strumWave = Math.sin(elapsed * 6.4) * 0.065 + Math.sin(elapsed * 12.8) * 0.020;
      rightArm.elbow.rotation.z = rightArm.baseElbowEuler.z + strumWave;
      rightArm.handGroup.rotation.z = strumWave * 0.6;
      leftArm.elbow.rotation.y = leftArm.baseElbowEuler.y + Math.sin(elapsed * 2.5) * 0.035;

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
