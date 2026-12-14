import * as THREE from 'three';

export type BoyRigPartRegion =
  | 'torso'
  | 'shorts'
  | 'skirt'
  | 'head'
  | 'cap'
  | 'satchel'
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg';

export type LobsterRigPartRegion =
  | 'torso'
  | 'head'
  | 'hood'
  | 'leftArm'
  | 'rightArm'
  | 'leftClaw'
  | 'rightClaw'
  | 'leftLeg'
  | 'rightLeg'
  | 'tail';

export interface BoneCapsuleSpec {
  name: string;
  parent: string | null;
  localPosition: [number, number, number];
  segmentStart: [number, number, number];
  segmentEnd: [number, number, number];
  radius: number;
}

/**
 * Standard glTF 2.0 (+Z forward, +Y up, +X character-left) 21-bone humanoid + accessory rig
 * tailored to the 1.42m stylized explorer boy proportions (~3.2 heads tall, taller boots & shorts,
 * slender torso, and mid-thigh relaxed A-pose arms matching the turnaround reference).
 */
export const BOY_BONE_SPECS: readonly BoneCapsuleSpec[] = [
  {
    name: 'Hips',
    parent: null,
    localPosition: [0, 0.56, 0],
    segmentStart: [0, 0.48, 0],
    segmentEnd: [0, 0.62, 0],
    radius: 0.19,
  },
  {
    name: 'Spine',
    parent: 'Hips',
    localPosition: [0, 0.12, 0],
    segmentStart: [0, 0.62, 0],
    segmentEnd: [0, 0.76, 0],
    radius: 0.18,
  },
  {
    name: 'Chest',
    parent: 'Spine',
    localPosition: [0, 0.14, 0],
    segmentStart: [0, 0.76, 0],
    segmentEnd: [0, 0.93, 0],
    radius: 0.18,
  },
  {
    name: 'Neck',
    parent: 'Chest',
    localPosition: [0, 0.14, 0],
    segmentStart: [0, 0.93, 0],
    segmentEnd: [0, 1.02, 0],
    radius: 0.085,
  },
  {
    name: 'Head',
    parent: 'Neck',
    localPosition: [0, 0.17, 0],
    segmentStart: [0, 1.03, 0],
    segmentEnd: [0, 1.25, 0],
    radius: 0.23,
  },
  {
    name: 'Cap',
    parent: 'Head',
    localPosition: [0, 0.16, -0.01],
    segmentStart: [0, 1.26, -0.01],
    segmentEnd: [0, 1.44, -0.02],
    radius: 0.25,
  },
  {
    name: 'Satchel',
    parent: 'Chest',
    localPosition: [-0.20, -0.22, 0.035],
    segmentStart: [-0.20, 0.60, 0.035],
    segmentEnd: [-0.21, 0.44, 0.04],
    radius: 0.13,
  },
  {
    name: 'LeftShoulder',
    parent: 'Chest',
    localPosition: [0.08, 0.09, 0],
    segmentStart: [0.07, 0.91, 0],
    segmentEnd: [0.15, 0.90, 0],
    radius: 0.085,
  },
  {
    name: 'LeftUpperArm',
    parent: 'LeftShoulder',
    localPosition: [0.07, -0.01, 0],
    segmentStart: [0.15, 0.90, 0],
    segmentEnd: [0.275, 0.71, 0.015],
    radius: 0.095,
  },
  {
    name: 'LeftForearm',
    parent: 'LeftUpperArm',
    localPosition: [0.125, -0.19, 0.015],
    segmentStart: [0.275, 0.71, 0.015],
    segmentEnd: [0.38, 0.525, 0.035],
    radius: 0.065,
  },
  {
    name: 'LeftHand',
    parent: 'LeftForearm',
    localPosition: [0.105, -0.185, 0.02],
    segmentStart: [0.38, 0.525, 0.035],
    segmentEnd: [0.45, 0.43, 0.045],
    radius: 0.065,
  },
  {
    name: 'RightShoulder',
    parent: 'Chest',
    localPosition: [-0.08, 0.09, 0],
    segmentStart: [-0.07, 0.91, 0],
    segmentEnd: [-0.15, 0.90, 0],
    radius: 0.085,
  },
  {
    name: 'RightUpperArm',
    parent: 'RightShoulder',
    localPosition: [-0.07, -0.01, 0],
    segmentStart: [-0.15, 0.90, 0],
    segmentEnd: [-0.275, 0.71, 0.015],
    radius: 0.095,
  },
  {
    name: 'RightForearm',
    parent: 'RightUpperArm',
    localPosition: [-0.125, -0.19, 0.015],
    segmentStart: [-0.275, 0.71, 0.015],
    segmentEnd: [-0.38, 0.525, 0.035],
    radius: 0.065,
  },
  {
    name: 'RightHand',
    parent: 'RightForearm',
    localPosition: [-0.105, -0.185, 0.02],
    segmentStart: [-0.38, 0.525, 0.035],
    segmentEnd: [-0.45, 0.43, 0.045],
    radius: 0.065,
  },
  {
    name: 'LeftThigh',
    parent: 'Hips',
    localPosition: [0.095, -0.03, 0],
    segmentStart: [0.095, 0.53, 0],
    segmentEnd: [0.095, 0.34, 0],
    radius: 0.12,
  },
  {
    name: 'LeftShin',
    parent: 'LeftThigh',
    localPosition: [0, -0.19, 0],
    segmentStart: [0.095, 0.34, 0],
    segmentEnd: [0.095, 0.08, 0],
    radius: 0.095,
  },
  {
    name: 'LeftFoot',
    parent: 'LeftShin',
    localPosition: [0, -0.27, 0],
    segmentStart: [0.095, 0.05, -0.03],
    segmentEnd: [0.095, 0.04, 0.11],
    radius: 0.105,
  },
  {
    name: 'RightThigh',
    parent: 'Hips',
    localPosition: [-0.095, -0.03, 0],
    segmentStart: [-0.095, 0.53, 0],
    segmentEnd: [-0.095, 0.34, 0],
    radius: 0.12,
  },
  {
    name: 'RightShin',
    parent: 'RightThigh',
    localPosition: [0, -0.19, 0],
    segmentStart: [-0.095, 0.34, 0],
    segmentEnd: [-0.095, 0.08, 0],
    radius: 0.095,
  },
  {
    name: 'RightFoot',
    parent: 'RightShin',
    localPosition: [0, -0.27, 0],
    segmentStart: [-0.095, 0.05, -0.03],
    segmentEnd: [-0.095, 0.04, 0.11],
    radius: 0.105,
  },
];

const REGION_CANDIDATES: Record<BoyRigPartRegion, string[]> = {
  torso: ['Hips', 'Spine', 'Chest', 'Neck', 'LeftShoulder', 'RightShoulder'],
  shorts: ['Hips', 'LeftThigh', 'RightThigh'],
  skirt: ['Hips', 'LeftThigh', 'RightThigh'],
  head: ['Neck', 'Head'],
  cap: ['Cap'],
  satchel: ['Satchel'],
  leftArm: ['Chest', 'LeftShoulder', 'LeftUpperArm', 'LeftForearm', 'LeftHand'],
  rightArm: ['Chest', 'RightShoulder', 'RightUpperArm', 'RightForearm', 'RightHand'],
  leftLeg: ['Hips', 'LeftThigh', 'LeftShin', 'LeftFoot'],
  rightLeg: ['Hips', 'RightThigh', 'RightShin', 'RightFoot'],
};

export interface BoySkeletonBuild {
  rootBone: THREE.Bone;
  bones: THREE.Bone[];
  boneMap: Map<string, THREE.Bone>;
  boneIndexMap: Map<string, number>;
  skeleton: THREE.Skeleton;
}

export function createBoySkeleton(): BoySkeletonBuild {
  const bones: THREE.Bone[] = [];
  const boneMap = new Map<string, THREE.Bone>();
  const boneIndexMap = new Map<string, number>();

  BOY_BONE_SPECS.forEach((spec, idx) => {
    const bone = new THREE.Bone();
    bone.name = spec.name;
    bone.position.set(...spec.localPosition);
    bones.push(bone);
    boneMap.set(spec.name, bone);
    boneIndexMap.set(spec.name, idx);
  });

  BOY_BONE_SPECS.forEach((spec) => {
    if (spec.parent) {
      const parentBone = boneMap.get(spec.parent);
      const childBone = boneMap.get(spec.name);
      if (parentBone && childBone) {
        parentBone.add(childBone);
      }
    }
  });

  const rootBone = bones[0];
  rootBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();

  return { rootBone, bones, boneMap, boneIndexMap, skeleton };
}

function pointToSegmentDistance(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;
  return Math.hypot(px - cx, py - cy, pz - cz);
}

/**
 * Computes smooth, normalized 4-bone skinning weights per vertex using region-guarded
 * capsule distances so limbs bend cleanly without cross-limb mesh tearing.
 */
export function computeCapsuleBoneWeights(
  posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  boneIndexMap: Map<string, number>,
  region: BoyRigPartRegion,
): { skinIndices: Uint16Array; skinWeights: Float32Array } {
  const count = posAttr.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const candidateSpecs = REGION_CANDIDATES[region].map((name) => {
    const spec = BOY_BONE_SPECS.find((s) => s.name === name)!;
    const boneIdx = boneIndexMap.get(name)!;
    return { spec, boneIdx };
  });

  // Fast path for rigid accessory meshes (cap, satchel)
  if (candidateSpecs.length === 1) {
    const singleIdx = candidateSpecs[0].boneIdx;
    for (let i = 0; i < count; i++) {
      skinIndices[i * 4] = singleIdx;
      skinWeights[i * 4] = 1.0;
    }
    return { skinIndices, skinWeights };
  }

  const pairWeights: Array<{ idx: number; w: number }> = [];

  for (let i = 0; i < count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);

    pairWeights.length = 0;

    if (region === 'shorts') {
      // Split pant legs cleanly left vs right while blending smoothly into Hips at waistband
      const hipsIdx = boneIndexMap.get('Hips')!;
      const leftIdx = boneIndexMap.get('LeftThigh')!;
      const rightIdx = boneIndexMap.get('RightThigh')!;
      const thighWeight = THREE.MathUtils.smoothstep(0.57 - py, 0.0, 0.16);
      const hipsWeight = 1.0 - thighWeight * 0.92;
      const sideBlend = THREE.MathUtils.smoothstep(px, -0.032, 0.032); // 0 right, 1 left
      pairWeights.push({ idx: hipsIdx, w: hipsWeight });
      if (sideBlend > 0.001) pairWeights.push({ idx: leftIdx, w: thighWeight * sideBlend });
      if (1 - sideBlend > 0.001) pairWeights.push({ idx: rightIdx, w: thighWeight * (1 - sideBlend) });
    } else if (region === 'skirt') {
      // Anchored firmly to Hips at waist, gently tracking Left/RightThigh toward lower pleats
      const hipsIdx = boneIndexMap.get('Hips')!;
      const leftIdx = boneIndexMap.get('LeftThigh')!;
      const rightIdx = boneIndexMap.get('RightThigh')!;
      const hemT = THREE.MathUtils.smoothstep(0.60 - py, 0.0, 0.24);
      const thighWeight = hemT * 0.44;
      const hipsWeight = 1.0 - thighWeight;
      const sideBlend = THREE.MathUtils.smoothstep(px, -0.08, 0.08);
      pairWeights.push({ idx: hipsIdx, w: hipsWeight });
      if (sideBlend > 0.001) pairWeights.push({ idx: leftIdx, w: thighWeight * sideBlend });
      if (1 - sideBlend > 0.001) pairWeights.push({ idx: rightIdx, w: thighWeight * (1 - sideBlend) });
    } else if (region === 'head') {
      const neckIdx = boneIndexMap.get('Neck')!;
      const headIdx = boneIndexMap.get('Head')!;
      const headWeight = THREE.MathUtils.smoothstep(py, 0.96, 1.05);
      pairWeights.push({ idx: headIdx, w: Math.max(0.02, headWeight) });
      if (1 - headWeight > 0.001) pairWeights.push({ idx: neckIdx, w: 1 - headWeight });
    } else {
      for (const { spec, boneIdx } of candidateSpecs) {
        const d = pointToSegmentDistance(
          px,
          py,
          pz,
          spec.segmentStart[0],
          spec.segmentStart[1],
          spec.segmentStart[2],
          spec.segmentEnd[0],
          spec.segmentEnd[1],
          spec.segmentEnd[2],
        );
        const normD = d / Math.max(0.05, spec.radius);
        // Inverse-quartic heat falloff gives crisp bone assignment with soft joint bends
        const w = 1.0 / Math.pow(normD + 0.16, 4.2);
        pairWeights.push({ idx: boneIdx, w });
      }
    }

    pairWeights.sort((a, b) => b.w - a.w);
    const top = pairWeights.slice(0, 4);
    let sum = 0;
    for (let k = 0; k < top.length; k++) sum += top[k].w;
    if (sum <= 1e-8) sum = 1;

    for (let k = 0; k < 4; k++) {
      if (k < top.length) {
        skinIndices[i * 4 + k] = top[k].idx;
        skinWeights[i * 4 + k] = top[k].w / sum;
      } else {
        skinIndices[i * 4 + k] = 0;
        skinWeights[i * 4 + k] = 0;
      }
    }
  }

  return { skinIndices, skinWeights };
}

export function autoRigGeometryToSkeleton(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  skeletonBuild: BoySkeletonBuild,
  region: BoyRigPartRegion,
  meshName: string,
): THREE.SkinnedMesh {
  const posAttr = geometry.getAttribute('position');
  const { skinIndices, skinWeights } = computeCapsuleBoneWeights(
    posAttr,
    skeletonBuild.boneIndexMap,
    region,
  );

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.name = meshName;
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.bind(skeletonBuild.skeleton);
  return skinnedMesh;
}

function eulerQuatArray(rx: number, ry: number, rz: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  return [q.x, q.y, q.z, q.w];
}

function makeQuatTrack(
  boneName: string,
  times: number[],
  poses: Array<[number, number, number]>,
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  for (const [rx, ry, rz] of poses) {
    values.push(...eulerQuatArray(rx, ry, rz));
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function easeCosine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * THREE.MathUtils.clamp(t, 0, 1));
}

function makeSmoothLoopTrack(
  boneName: string,
  duration: number,
  steps: number,
  samplePose: (phaseRad: number, t: number) => [number, number, number],
): THREE.QuaternionKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    times.push(t * duration);
    const [rx, ry, rz] = samplePose(t * Math.PI * 2, t);
    values.push(...eulerQuatArray(rx, ry, rz));
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

/**
 * Generates clean looping AnimationClips (Idle, Walk, Run, Jump, Carry) bound to the 21-bone rig.
 * Coordinate reminder (+Z forward, +Y up, +X left):
 * - Negative X rotation on limbs swings forward (+Z)
 * - Positive X rotation on knees/shins bends backward (-Z)
 */
export function buildBoyAnimationClips(): THREE.AnimationClip[] {
  // 1. IDLE (2.6s calm breathing & relaxed natural A-pose)
  const idleSteps = 8;
  const idleDur = 2.6;
  const idleHipsTimes: number[] = [];
  const idleHipsValues: number[] = [];
  for (let i = 0; i <= idleSteps; i++) {
    const t = i / idleSteps;
    const p = t * Math.PI * 2;
    idleHipsTimes.push(t * idleDur);
    idleHipsValues.push(0, 0.56 + Math.sin(p) * 0.0045, 0);
  }
  const idleClip = new THREE.AnimationClip('Idle', idleDur, [
    new THREE.VectorKeyframeTrack('Hips.position', idleHipsTimes, idleHipsValues),
    makeSmoothLoopTrack('Spine', idleDur, idleSteps, (p) => [
      0.012 + Math.sin(p) * 0.008,
      Math.sin(p * 0.5) * 0.012,
      0,
    ]),
    makeSmoothLoopTrack('Head', idleDur, idleSteps, (p) => [
      0.008 - Math.sin(p) * 0.01,
      Math.sin(p) * 0.024,
      0,
    ]),
    makeSmoothLoopTrack('LeftUpperArm', idleDur, idleSteps, (p) => [
      -0.05 + Math.sin(p) * 0.018,
      0.02,
      -0.11 - Math.cos(p) * 0.016,
    ]),
    makeSmoothLoopTrack('RightUpperArm', idleDur, idleSteps, (p) => [
      -0.05 - Math.sin(p) * 0.018,
      -0.02,
      0.11 + Math.cos(p) * 0.016,
    ]),
    makeSmoothLoopTrack('LeftForearm', idleDur, idleSteps, (p) => [
      -0.16 - Math.sin(p) * 0.022,
      -0.06,
      0,
    ]),
    makeSmoothLoopTrack('RightForearm', idleDur, idleSteps, (p) => [
      -0.16 + Math.sin(p) * 0.022,
      0.06,
      0,
    ]),
  ]);

  // 2. WALK (0.8s smooth eased stride; at t=0 LeftThigh forward -Z/+Z, RightThigh backward)
  const walkSteps = 8;
  const walkDur = 0.8;
  const walkHipsTimes: number[] = [];
  const walkHipsValues: number[] = [];
  for (let i = 0; i <= walkSteps; i++) {
    const t = i / walkSteps;
    const p = t * Math.PI * 2;
    walkHipsTimes.push(t * walkDur);
    walkHipsValues.push(0, 0.56 + (0.5 - 0.5 * Math.cos(p * 2)) * 0.026, 0);
  }
  const walkClip = new THREE.AnimationClip('Walk', walkDur, [
    new THREE.VectorKeyframeTrack('Hips.position', walkHipsTimes, walkHipsValues),
    makeSmoothLoopTrack('Hips', walkDur, walkSteps, (p) => [
      0.018,
      Math.cos(p) * 0.055,
      Math.cos(p) * 0.016,
    ]),
    makeSmoothLoopTrack('Spine', walkDur, walkSteps, (p) => [
      0.025 + Math.sin(p * 2) * 0.008,
      0,
      0,
    ]),
    makeSmoothLoopTrack('Chest', walkDur, walkSteps, (p) => [
      0.028,
      -Math.cos(p) * 0.075,
      -Math.cos(p) * 0.014,
    ]),
    makeSmoothLoopTrack('Head', walkDur, walkSteps, (p) => [
      -0.015 + Math.cos(p * 2) * 0.01,
      Math.cos(p) * 0.02,
      0,
    ]),
    makeSmoothLoopTrack('LeftThigh', walkDur, walkSteps, (p) => [
      -0.02 - Math.cos(p) * 0.42,
      0,
      0,
    ]),
    makeSmoothLoopTrack('LeftShin', walkDur, walkSteps, (p) => {
      const swingLift = Math.max(0, -Math.sin(p));
      return [0.12 + easeCosine(swingLift) * 0.42, 0, 0];
    }),
    makeSmoothLoopTrack('RightThigh', walkDur, walkSteps, (p) => [
      -0.02 + Math.cos(p) * 0.42,
      0,
      0,
    ]),
    makeSmoothLoopTrack('RightShin', walkDur, walkSteps, (p) => {
      const swingLift = Math.max(0, Math.sin(p));
      return [0.12 + easeCosine(swingLift) * 0.42, 0, 0];
    }),
    // Arms swing naturally in opposition to legs (LeftArm back when LeftLeg forward)
    makeSmoothLoopTrack('LeftUpperArm', walkDur, walkSteps, (p) => [
      -0.04 + Math.cos(p) * 0.34,
      Math.cos(p) * 0.04,
      -0.11 - Math.sin(p) * 0.03,
    ]),
    makeSmoothLoopTrack('LeftForearm', walkDur, walkSteps, (p) => [
      -0.24 + Math.cos(p) * 0.11,
      -0.07,
      0,
    ]),
    makeSmoothLoopTrack('RightUpperArm', walkDur, walkSteps, (p) => [
      -0.04 - Math.cos(p) * 0.34,
      -Math.cos(p) * 0.04,
      0.11 + Math.sin(p) * 0.03,
    ]),
    makeSmoothLoopTrack('RightForearm', walkDur, walkSteps, (p) => [
      -0.24 - Math.cos(p) * 0.11,
      0.07,
      0,
    ]),
  ]);

  // 3. RUN (0.52s energetic eased run)
  const runSteps = 8;
  const runDur = 0.52;
  const runHipsTimes: number[] = [];
  const runHipsValues: number[] = [];
  for (let i = 0; i <= runSteps; i++) {
    const t = i / runSteps;
    const p = t * Math.PI * 2;
    runHipsTimes.push(t * runDur);
    runHipsValues.push(0, 0.54 + (0.5 - 0.5 * Math.cos(p * 2)) * 0.052, 0);
  }
  const runClip = new THREE.AnimationClip('Run', runDur, [
    new THREE.VectorKeyframeTrack('Hips.position', runHipsTimes, runHipsValues),
    makeSmoothLoopTrack('Spine', runDur, runSteps, (p) => [
      0.075,
      Math.cos(p) * 0.065,
      0,
    ]),
    makeSmoothLoopTrack('Chest', runDur, runSteps, (p) => [
      0.04,
      -Math.cos(p) * 0.09,
      0,
    ]),
    makeSmoothLoopTrack('Head', runDur, runSteps, (p) => [
      -0.04 + Math.cos(p * 2) * 0.015,
      0,
      0,
    ]),
    makeSmoothLoopTrack('LeftThigh', runDur, runSteps, (p) => [
      -0.05 - Math.cos(p) * 0.63,
      0,
      0,
    ]),
    makeSmoothLoopTrack('LeftShin', runDur, runSteps, (p) => {
      const lift = Math.max(0, -Math.sin(p));
      return [0.22 + easeCosine(lift) * 0.62, 0, 0];
    }),
    makeSmoothLoopTrack('RightThigh', runDur, runSteps, (p) => [
      -0.05 + Math.cos(p) * 0.63,
      0,
      0,
    ]),
    makeSmoothLoopTrack('RightShin', runDur, runSteps, (p) => {
      const lift = Math.max(0, Math.sin(p));
      return [0.22 + easeCosine(lift) * 0.62, 0, 0];
    }),
    makeSmoothLoopTrack('LeftUpperArm', runDur, runSteps, (p) => [
      -0.08 + Math.cos(p) * 0.54,
      Math.cos(p) * 0.07,
      -0.13 - Math.sin(p) * 0.04,
    ]),
    makeSmoothLoopTrack('LeftForearm', runDur, runSteps, (p) => [
      -0.52 + Math.cos(p) * 0.16,
      -0.12,
      0,
    ]),
    makeSmoothLoopTrack('RightUpperArm', runDur, runSteps, (p) => [
      -0.08 - Math.cos(p) * 0.54,
      -Math.cos(p) * 0.07,
      0.13 + Math.sin(p) * 0.04,
    ]),
    makeSmoothLoopTrack('RightForearm', runDur, runSteps, (p) => [
      -0.52 - Math.cos(p) * 0.16,
      0.12,
      0,
    ]),
  ]);

  // 4. JUMP (0.8s buoyant mid-air pose)
  const jumpTimes = [0, 0.4, 0.8];
  const jumpClip = new THREE.AnimationClip('Jump', 0.8, [
    makeQuatTrack('Spine', jumpTimes, [
      [0.06, 0, 0],
      [0.03, 0, 0],
      [0.06, 0, 0],
    ]),
    makeQuatTrack('Head', jumpTimes, [
      [-0.03, 0, 0],
      [-0.01, 0, 0],
      [-0.03, 0, 0],
    ]),
    makeQuatTrack('LeftThigh', jumpTimes, [
      [-0.50, 0, 0],
      [-0.38, 0, 0],
      [-0.50, 0, 0],
    ]),
    makeQuatTrack('LeftShin', jumpTimes, [
      [0.68, 0, 0],
      [0.52, 0, 0],
      [0.68, 0, 0],
    ]),
    makeQuatTrack('RightThigh', jumpTimes, [
      [0.24, 0, 0],
      [0.16, 0, 0],
      [0.24, 0, 0],
    ]),
    makeQuatTrack('RightShin', jumpTimes, [
      [0.38, 0, 0],
      [0.28, 0, 0],
      [0.38, 0, 0],
    ]),
    makeQuatTrack('LeftUpperArm', jumpTimes, [
      [-0.48, 0, -0.18],
      [-0.58, 0, -0.22],
      [-0.48, 0, -0.18],
    ]),
    makeQuatTrack('RightUpperArm', jumpTimes, [
      [-0.48, 0, 0.18],
      [-0.58, 0, 0.22],
      [-0.48, 0, 0.18],
    ]),
  ]);

  // 5. CARRY (0.8s upper-body cradling pose for holding red cube stone in front of chest)
  const carryTimes = [0, 0.4, 0.8];
  const carryClip = new THREE.AnimationClip('Carry', 0.8, [
    makeQuatTrack('LeftUpperArm', carryTimes, [
      [-0.98, -0.34, 0.24],
      [-0.96, -0.34, 0.24],
      [-0.98, -0.34, 0.24],
    ]),
    makeQuatTrack('LeftForearm', carryTimes, [
      [-0.22, -0.08, 0],
      [-0.24, -0.08, 0],
      [-0.22, -0.08, 0],
    ]),
    makeQuatTrack('RightUpperArm', carryTimes, [
      [-0.98, 0.34, -0.24],
      [-0.96, 0.34, -0.24],
      [-0.98, 0.34, -0.24],
    ]),
    makeQuatTrack('RightForearm', carryTimes, [
      [-0.22, 0.08, 0],
      [-0.24, 0.08, 0],
      [-0.22, 0.08, 0],
    ]),
  ]);

  return [idleClip, walkClip, runClip, jumpClip, carryClip];
}

// ---------------------------------------------------------------------------
// 24-Bone Evil Lobster Kid Skeleton (+ 3-Bone Articulated Curved Lobster Tail)
// ---------------------------------------------------------------------------
export const LOBSTER_BONE_SPECS: readonly BoneCapsuleSpec[] = [
  ...BOY_BONE_SPECS,
  {
    name: 'TailBase',
    parent: 'Hips',
    localPosition: [0.055, -0.06, -0.14],
    segmentStart: [0.01, 0.50, -0.12],
    segmentEnd: [0.075, 0.39, -0.24],
    radius: 0.14,
  },
  {
    name: 'TailMid',
    parent: 'TailBase',
    localPosition: [0.075, -0.12, -0.11],
    segmentStart: [0.075, 0.39, -0.24],
    segmentEnd: [0.15, 0.27, -0.34],
    radius: 0.125,
  },
  {
    name: 'TailTip',
    parent: 'TailMid',
    localPosition: [0.085, -0.11, -0.08],
    segmentStart: [0.15, 0.27, -0.34],
    segmentEnd: [0.24, 0.16, -0.41],
    radius: 0.15,
  },
];

const LOBSTER_REGION_CANDIDATES: Record<LobsterRigPartRegion, string[]> = {
  torso: ['Hips', 'Spine', 'Chest', 'Neck', 'LeftShoulder', 'RightShoulder'],
  head: ['Neck', 'Head'],
  hood: ['Head'],
  leftArm: ['Chest', 'LeftShoulder', 'LeftUpperArm', 'LeftForearm'],
  rightArm: ['Chest', 'RightShoulder', 'RightUpperArm', 'RightForearm'],
  leftClaw: ['LeftHand'],
  rightClaw: ['RightHand'],
  leftLeg: ['Hips', 'LeftThigh', 'LeftShin', 'LeftFoot'],
  rightLeg: ['Hips', 'RightThigh', 'RightShin', 'RightFoot'],
  tail: ['Hips', 'TailBase', 'TailMid', 'TailTip'],
};

export function createLobsterSkeleton(): BoySkeletonBuild {
  const bones: THREE.Bone[] = [];
  const boneMap = new Map<string, THREE.Bone>();
  const boneIndexMap = new Map<string, number>();

  LOBSTER_BONE_SPECS.forEach((spec, idx) => {
    const bone = new THREE.Bone();
    bone.name = spec.name;
    bone.position.set(...spec.localPosition);
    bones.push(bone);
    boneMap.set(spec.name, bone);
    boneIndexMap.set(spec.name, idx);
  });

  LOBSTER_BONE_SPECS.forEach((spec) => {
    if (spec.parent) {
      const parentBone = boneMap.get(spec.parent);
      const childBone = boneMap.get(spec.name);
      if (parentBone && childBone) {
        parentBone.add(childBone);
      }
    }
  });

  const rootBone = bones[0];
  rootBone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();

  return { rootBone, bones, boneMap, boneIndexMap, skeleton };
}

export function computeLobsterBoneWeights(
  posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  boneIndexMap: Map<string, number>,
  region: LobsterRigPartRegion,
): { skinIndices: Uint16Array; skinWeights: Float32Array } {
  const count = posAttr.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  const candidateSpecs = LOBSTER_REGION_CANDIDATES[region].map((name) => {
    const spec = LOBSTER_BONE_SPECS.find((s) => s.name === name)!;
    const boneIdx = boneIndexMap.get(name)!;
    return { spec, boneIdx };
  });

  if (candidateSpecs.length === 1) {
    const singleIdx = candidateSpecs[0].boneIdx;
    for (let i = 0; i < count; i++) {
      skinIndices[i * 4] = singleIdx;
      skinWeights[i * 4] = 1.0;
    }
    return { skinIndices, skinWeights };
  }

  const pairWeights: Array<{ idx: number; w: number }> = [];

  for (let i = 0; i < count; i++) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);

    pairWeights.length = 0;
    if (region === 'head') {
      const neckIdx = boneIndexMap.get('Neck')!;
      const headIdx = boneIndexMap.get('Head')!;
      const headWeight = THREE.MathUtils.smoothstep(py, 0.96, 1.05);
      pairWeights.push({ idx: headIdx, w: Math.max(0.05, headWeight) });
      if (1 - headWeight > 0.001) pairWeights.push({ idx: neckIdx, w: 1 - headWeight });
    } else {
      for (const { spec, boneIdx } of candidateSpecs) {
        const d = pointToSegmentDistance(
          px,
          py,
          pz,
          spec.segmentStart[0],
          spec.segmentStart[1],
          spec.segmentStart[2],
          spec.segmentEnd[0],
          spec.segmentEnd[1],
          spec.segmentEnd[2],
        );
        const normD = d / Math.max(0.05, spec.radius);
        const w = 1.0 / Math.pow(normD + 0.16, 4.2);
        pairWeights.push({ idx: boneIdx, w });
      }
    }

    pairWeights.sort((a, b) => b.w - a.w);
    const top = pairWeights.slice(0, 4);
    let sum = 0;
    for (let k = 0; k < top.length; k++) sum += top[k].w;
    if (sum <= 1e-8) sum = 1;

    for (let k = 0; k < 4; k++) {
      if (k < top.length) {
        skinIndices[i * 4 + k] = top[k].idx;
        skinWeights[i * 4 + k] = top[k].w / sum;
      } else {
        skinIndices[i * 4 + k] = 0;
        skinWeights[i * 4 + k] = 0;
      }
    }
  }

  return { skinIndices, skinWeights };
}

export function autoRigLobsterGeometryToSkeleton(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  skeletonBuild: BoySkeletonBuild,
  region: LobsterRigPartRegion,
  meshName: string,
): THREE.SkinnedMesh {
  const posAttr = geometry.getAttribute('position');
  const { skinIndices, skinWeights } = computeLobsterBoneWeights(
    posAttr,
    skeletonBuild.boneIndexMap,
    region,
  );

  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  skinnedMesh.name = meshName;
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.bind(skeletonBuild.skeleton);
  return skinnedMesh;
}

export function buildLobsterAnimationClips(): THREE.AnimationClip[] {
  const baseClips = buildBoyAnimationClips();
  const tailTracksByClip: Record<string, THREE.KeyframeTrack[]> = {
    Idle: [
      makeSmoothLoopTrack('TailBase', 2.6, 8, (p) => [
        0.04 * Math.sin(p),
        0.10 * Math.cos(p),
        0.03 * Math.sin(p),
      ]),
      makeSmoothLoopTrack('TailMid', 2.6, 8, (p) => [
        0.05 * Math.cos(p),
        0.14 * Math.sin(p),
        0.04 * Math.cos(p),
      ]),
      makeSmoothLoopTrack('TailTip', 2.6, 8, (p) => [
        0.08 * Math.sin(p + 0.6),
        0.18 * Math.cos(p + 0.6),
        0,
      ]),
    ],
    Walk: [
      makeSmoothLoopTrack('TailBase', 0.8, 8, (p) => [
        0.06 * Math.sin(p * 2),
        0.16 * Math.sin(p),
        0.04 * Math.cos(p),
      ]),
      makeSmoothLoopTrack('TailMid', 0.8, 8, (p) => [
        0.08 * Math.cos(p * 2),
        0.22 * Math.sin(p - 0.5),
        0,
      ]),
      makeSmoothLoopTrack('TailTip', 0.8, 8, (p) => [
        0.10 * Math.sin(p * 2),
        0.26 * Math.sin(p - 1.0),
        0,
      ]),
    ],
    Run: [
      makeSmoothLoopTrack('TailBase', 0.52, 8, (p) => [
        0.12 + 0.08 * Math.sin(p * 2),
        0.22 * Math.sin(p),
        0,
      ]),
      makeSmoothLoopTrack('TailMid', 0.52, 8, (p) => [
        0.10 + 0.09 * Math.cos(p * 2),
        0.28 * Math.sin(p - 0.5),
        0,
      ]),
      makeSmoothLoopTrack('TailTip', 0.52, 8, (p) => [
        0.12 * Math.sin(p * 2),
        0.34 * Math.sin(p - 1.0),
        0,
      ]),
    ],
    Jump: [
      makeQuatTrack('TailBase', [0, 0.4, 0.8], [
        [0.24, 0.08, 0],
        [0.14, -0.08, 0],
        [0.24, 0.08, 0],
      ]),
      makeQuatTrack('TailMid', [0, 0.4, 0.8], [
        [0.22, 0.12, 0],
        [0.12, -0.12, 0],
        [0.22, 0.12, 0],
      ]),
      makeQuatTrack('TailTip', [0, 0.4, 0.8], [
        [0.18, 0.16, 0],
        [0.10, -0.16, 0],
        [0.18, 0.16, 0],
      ]),
    ],
  };

  return baseClips.map((clip) => {
    const extra = tailTracksByClip[clip.name];
    if (!extra) return clip;
    return new THREE.AnimationClip(clip.name, clip.duration, [...clip.tracks, ...extra]);
  });
}

