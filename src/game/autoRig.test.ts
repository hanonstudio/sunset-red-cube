import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  autoRigGeometryToSkeleton,
  BOY_BONE_SPECS,
  buildBoyAnimationClips,
  computeCapsuleBoneWeights,
  createBoySkeleton,
} from './autoRig';

test('createBoySkeleton builds a valid 21-bone hierarchy with invertible bind matrices', () => {
  const { rootBone, bones, boneMap, skeleton } = createBoySkeleton();
  assert.equal(bones.length, 21);
  assert.equal(rootBone.name, 'Hips');
  assert.equal(skeleton.boneInverses.length, 21);

  for (const spec of BOY_BONE_SPECS) {
    const bone = boneMap.get(spec.name);
    assert.ok(bone, `Missing bone ${spec.name}`);
    if (spec.parent) {
      assert.equal(bone.parent?.name, spec.parent);
    }
  }

  // Verify wrist world positions form an A-pose clear of the torso
  const leftHandPos = new THREE.Vector3();
  const rightHandPos = new THREE.Vector3();
  boneMap.get('LeftHand')!.getWorldPosition(leftHandPos);
  boneMap.get('RightHand')!.getWorldPosition(rightHandPos);
  assert.ok(leftHandPos.x > 0.34, `LeftHand should be at +X > 0.34, got ${leftHandPos.x}`);
  assert.ok(rightHandPos.x < -0.34, `RightHand should be at -X < -0.34, got ${rightHandPos.x}`);
});

test('computeCapsuleBoneWeights produces normalized weights and keeps left/right limbs isolated', () => {
  const { boneIndexMap } = createBoySkeleton();

  const leftHandGeo = new THREE.SphereGeometry(0.03, 8, 8);
  leftHandGeo.translate(0.41, 0.48, 0.04);
  const { skinIndices, skinWeights } = computeCapsuleBoneWeights(
    leftHandGeo.getAttribute('position'),
    boneIndexMap,
    'leftArm',
  );

  const leftHandIdx = boneIndexMap.get('LeftHand')!;
  const rightHandIdx = boneIndexMap.get('RightHand')!;
  const rightThighIdx = boneIndexMap.get('RightThigh')!;

  const vertCount = leftHandGeo.getAttribute('position').count;
  for (let v = 0; v < vertCount; v++) {
    let sum = 0;
    let hasLeftHand = false;
    for (let k = 0; k < 4; k++) {
      const idx = skinIndices[v * 4 + k];
      const w = skinWeights[v * 4 + k];
      sum += w;
      assert.notEqual(idx, rightHandIdx, 'Left arm must never bind to RightHand');
      assert.notEqual(idx, rightThighIdx, 'Left arm must never bind to RightThigh');
      if (idx === leftHandIdx && w > 0.3) hasLeftHand = true;
    }
    assert.ok(Math.abs(sum - 1.0) < 1e-4, `Weights must sum to 1.0, got ${sum}`);
    assert.ok(hasLeftHand, 'LeftHand vertex must have strong LeftHand weight');
  }
});

test('autoRigGeometryToSkeleton binds SkinnedMesh and Walk/Carry clips swing limbs forward (+Z)', () => {
  const skelBuild = createBoySkeleton();
  const geo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
  geo.translate(0, 0.7, 0);
  const skinned = autoRigGeometryToSkeleton(
    geo,
    new THREE.MeshStandardMaterial(),
    skelBuild,
    'torso',
    'TorsoTest',
  );
  assert.equal(skinned.isSkinnedMesh, true);
  assert.ok(skinned.geometry.getAttribute('skinIndex'));
  assert.ok(skinned.geometry.getAttribute('skinWeight'));

  const clips = buildBoyAnimationClips();
  assert.deepEqual(
    clips.map((c) => c.name),
    ['Idle', 'Walk', 'Run', 'Jump', 'Carry'],
  );

  // Evaluate Walk at t=0 (LeftThigh should swing forward into +Z, RightThigh backward into -Z)
  const root = new THREE.Group();
  root.add(skelBuild.rootBone);
  root.add(skinned);
  const mixer = new THREE.AnimationMixer(root);
  const walkAction = mixer.clipAction(clips.find((c) => c.name === 'Walk')!);
  walkAction.play();
  mixer.update(0.001);
  root.updateMatrixWorld(true);

  const leftFootPos = new THREE.Vector3();
  const rightFootPos = new THREE.Vector3();
  skelBuild.boneMap.get('LeftFoot')!.getWorldPosition(leftFootPos);
  skelBuild.boneMap.get('RightFoot')!.getWorldPosition(rightFootPos);
  assert.ok(leftFootPos.z > 0.1, `LeftFoot should swing forward (+Z) at Walk t=0, got ${leftFootPos.z}`);
  assert.ok(rightFootPos.z < -0.1, `RightFoot should swing backward (-Z) at Walk t=0, got ${rightFootPos.z}`);

  // Evaluate Carry clip: hands should reach forward into +Z in front of chest
  walkAction.stop();
  const carryAction = mixer.clipAction(clips.find((c) => c.name === 'Carry')!);
  carryAction.play();
  mixer.update(0.001);
  root.updateMatrixWorld(true);

  const leftHandPos = new THREE.Vector3();
  skelBuild.boneMap.get('LeftHand')!.getWorldPosition(leftHandPos);
  assert.ok(leftHandPos.z > 0.25, `LeftHand should reach forward (+Z) during Carry, got ${leftHandPos.z}`);
});

test('skirt region binds smoothly to Hips and thighs without touching arms or head', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { boneIndexMap } = createBoySkeleton();

  const skirtGeo = new THREE.CylinderGeometry(0.18, 0.28, 0.28, 16, 4, true);
  skirtGeo.translate(0, 0.43, 0);
  const { skinIndices, skinWeights } = computeCapsuleBoneWeights(
    skirtGeo.getAttribute('position'),
    boneIndexMap,
    'skirt',
  );

  const allowedBones = new Set([
    boneIndexMap.get('Hips')!,
    boneIndexMap.get('LeftThigh')!,
    boneIndexMap.get('RightThigh')!,
  ]);

  const vertCount = skirtGeo.getAttribute('position').count;
  for (let v = 0; v < vertCount; v++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const idx = skinIndices[v * 4 + k];
      const w = skinWeights[v * 4 + k];
      sum += w;
      if (w > 0.001) {
        assert.ok(allowedBones.has(idx), `Skirt vertex bound to unexpected bone index ${idx}`);
      }
    }
    assert.ok(Math.abs(sum - 1.0) < 1e-4, `Skirt weights must sum to 1.0, got ${sum}`);
  }

  const girlGlbPath = path.resolve(process.cwd(), 'public/assets/models/girl_character.glb');
  assert.equal(fs.existsSync(girlGlbPath), true, 'girl_character.glb should exist in public/assets/models');
  const header = fs.readFileSync(girlGlbPath).subarray(0, 12);
  assert.equal(header.toString('utf8', 0, 4), 'glTF');
  assert.equal(header.readUInt32LE(4), 2);
});

test('createLobsterSkeleton builds 24-bone hierarchy with articulated tail and valid lobster_kid.glb', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const {
    autoRigLobsterGeometryToSkeleton,
    buildLobsterAnimationClips,
    computeLobsterBoneWeights,
    createLobsterSkeleton,
    LOBSTER_BONE_SPECS,
  } = await import('./autoRig');

  const skelBuild = createLobsterSkeleton();
  assert.equal(skelBuild.bones.length, 24);
  assert.equal(skelBuild.rootBone.name, 'Hips');
  assert.equal(skelBuild.skeleton.boneInverses.length, 24);

  for (const spec of LOBSTER_BONE_SPECS) {
    const bone = skelBuild.boneMap.get(spec.name);
    assert.ok(bone, `Missing lobster bone ${spec.name}`);
    if (spec.parent) {
      assert.equal(bone.parent?.name, spec.parent);
    }
  }

  // Tail geometry should bind exclusively to tail / hips bones
  const tailGeo = new THREE.BoxGeometry(0.16, 0.16, 0.4);
  tailGeo.translate(0, 0.42, -0.35);
  const { skinIndices, skinWeights } = computeLobsterBoneWeights(
    tailGeo.getAttribute('position'),
    skelBuild.boneIndexMap,
    'tail',
  );
  const allowedTailBones = new Set([
    skelBuild.boneIndexMap.get('Hips')!,
    skelBuild.boneIndexMap.get('TailBase')!,
    skelBuild.boneIndexMap.get('TailMid')!,
    skelBuild.boneIndexMap.get('TailTip')!,
  ]);
  const vertCount = tailGeo.getAttribute('position').count;
  for (let v = 0; v < vertCount; v++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const idx = skinIndices[v * 4 + k];
      const w = skinWeights[v * 4 + k];
      sum += w;
      if (w > 0.001) {
        assert.ok(allowedTailBones.has(idx), `Tail vertex bound to unexpected bone index ${idx}`);
      }
    }
    assert.ok(Math.abs(sum - 1.0) < 1e-4, `Tail weights must sum to 1.0, got ${sum}`);
  }

  const skinnedTail = autoRigLobsterGeometryToSkeleton(
    tailGeo,
    new THREE.MeshStandardMaterial(),
    skelBuild,
    'tail',
    'TailTest',
  );
  assert.equal(skinnedTail.isSkinnedMesh, true);

  const clips = buildLobsterAnimationClips();
  assert.deepEqual(
    clips.map((c) => c.name),
    ['Idle', 'Walk', 'Run', 'Jump', 'Carry'],
  );

  const lobsterGlbPath = path.resolve(process.cwd(), 'public/assets/models/lobster_kid.glb');
  assert.equal(fs.existsSync(lobsterGlbPath), true, 'lobster_kid.glb should exist in public/assets/models');
  const header = fs.readFileSync(lobsterGlbPath).subarray(0, 12);
  assert.equal(header.toString('utf8', 0, 4), 'glTF');
  assert.equal(header.readUInt32LE(4), 2);
});


