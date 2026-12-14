import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildLobsterAnimationClips } from './autoRig';
import { createStylizedWhiteEyes, updateStylizedWhiteEyes, type StylizedEyeRig } from './boyCharacter';
import { applyPainterlyToonStyle } from './shaders';

function easeOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

const SHOOT_ANIM_DURATION = 0.56;

export interface EvilLobsterRig {
  root: THREE.Group;
  triggerShootAnim: () => void;
  setTargetHighlight: (amount: number) => void;
  updateAnimation: (params: {
    dt: number;
    elapsed: number;
    speed: number;
    grounded: boolean;
    emerging: boolean;
    windingUp: boolean;
    hitFlash: number;
    lookTargetPos?: THREE.Vector3 | null;
  }) => void;
  dispose: () => void;
}

const _lookLocal = new THREE.Vector3();

/**
 * Loads and animates the 24-bone rigged Evil Lobster Kid GLB (`./assets/models/lobster_kid.glb`)
 * with procedural plush lobster fallback while loading, menacing white eyes, articulated tail,
 * claw-raise green-water spit animations, and cone-targeting rim highlight.
 */
export function createEvilLobsterRig(): EvilLobsterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const toonOpts = { coolShadowStrength: 0.34, rimStrength: 0.38, groundAoHeight: 0, celBlend: 0.56 };
  const highlightMaterials: THREE.MeshStandardMaterial[] = [];

  const plushMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.78, metalness: 0.0 }),
      toonOpts,
    ),
  );
  const skinMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0xe0af8c, roughness: 0.72, metalness: 0.0 }),
      toonOpts,
    ),
  );
  const hairMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0x3b2319, roughness: 0.78, metalness: 0.0 }),
      toonOpts,
    ),
  );
  const darkInkMat = track(new THREE.MeshBasicMaterial({ color: 0x1e1411 }));
  const eyeWhiteMat = track(new THREE.MeshBasicMaterial({ color: 0xfffef9 }));
  highlightMaterials.push(plushMat, skinMat);

  // Compact procedural fallback (hidden immediately once rigged GLB finishes mounting)
  const fallbackTorso = new THREE.Mesh(
    track(new THREE.CapsuleGeometry(0.21, 0.34, 6, 14)),
    plushMat,
  );
  fallbackTorso.position.set(0, 0.72, 0);
  bodyGroup.add(fallbackTorso);

  const fallbackHead = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.23, 14, 12)),
    plushMat,
  );
  fallbackHead.position.set(0, 1.15, 0);
  bodyGroup.add(fallbackHead);

  const fallbackFace = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.16, 12, 10)),
    skinMat,
  );
  fallbackFace.position.set(0, 1.14, -0.09);
  bodyGroup.add(fallbackFace);

  const fallbackHair = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.14, 10, 8)),
    hairMat,
  );
  fallbackHair.position.set(0, 1.24, -0.07);
  bodyGroup.add(fallbackHair);

  const fallbackLeftArm = new THREE.Group();
  fallbackLeftArm.position.set(-0.22, 0.88, 0);
  const fallbackRightArm = new THREE.Group();
  fallbackRightArm.position.set(0.22, 0.88, 0);
  const clawGeo = track(new THREE.SphereGeometry(0.11, 10, 8));
  const lArmMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.06, 0.28, 4, 8)), plushMat);
  lArmMesh.position.set(-0.08, -0.18, 0);
  const lClawMesh = new THREE.Mesh(clawGeo, plushMat);
  lClawMesh.position.set(-0.14, -0.38, -0.04);
  fallbackLeftArm.add(lArmMesh, lClawMesh);

  const rArmMesh = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.06, 0.28, 4, 8)), plushMat);
  rArmMesh.position.set(0.08, -0.18, 0);
  const rClawMesh = new THREE.Mesh(clawGeo, plushMat);
  rClawMesh.position.set(0.14, -0.38, -0.04);
  fallbackRightArm.add(rArmMesh, rClawMesh);
  bodyGroup.add(fallbackLeftArm, fallbackRightArm);

  const fallbackEyes = track(
    createStylizedWhiteEyes(fallbackHead, { facingPositiveZ: false, zOffset: 0.22, eyeScale: 0.85 }),
  );
  fallbackEyes.currentEmotion.focus = 0.85;

  const fallbackLegGeo = track(new THREE.CapsuleGeometry(0.08, 0.34, 4, 8));
  const fallbackLeftLeg = new THREE.Mesh(fallbackLegGeo, plushMat);
  fallbackLeftLeg.position.set(-0.1, 0.25, 0);
  const fallbackRightLeg = new THREE.Mesh(fallbackLegGeo, plushMat);
  fallbackRightLeg.position.set(0.1, 0.25, 0);
  bodyGroup.add(fallbackLeftLeg, fallbackRightLeg);

  for (const side of [-1, 1] as const) {
    const stalk = new THREE.Mesh(track(new THREE.SphereGeometry(0.04, 8, 8)), plushMat);
    stalk.position.set(side * 0.11, 1.4, -0.1);
    const stalkWhite = new THREE.Mesh(track(new THREE.SphereGeometry(0.03, 8, 8)), eyeWhiteMat);
    stalkWhite.position.set(side * 0.11, 1.4, -0.13);
    const stalkPupil = new THREE.Mesh(track(new THREE.SphereGeometry(0.015, 6, 6)), darkInkMat);
    stalkPupil.position.set(side * 0.11, 1.4, -0.155);
    bodyGroup.add(stalk, stalkWhite, stalkPupil);
  }

  interface LobsterGlbState {
    wrapper: THREE.Group;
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
      leftUpperArm?: THREE.Bone;
      leftForearm?: THREE.Bone;
      rightUpperArm?: THREE.Bone;
      rightForearm?: THREE.Bone;
      tailBase?: THREE.Bone;
    };
    eyeRig: StylizedEyeRig | null;
    headLookYaw: number;
    headLookPitch: number;
  }

  let glbState: LobsterGlbState | null = null;
  let disposed = false;
  let shootTimer = 0;
  let windupBlend = 0;
  let currentHighlight = 0;

  // Claw pose quaternions (in glTF +Z forward space)
  const qWindupLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.72, -0.25, -0.42, 'XYZ'));
  const qWindupLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.92, -0.12, 0, 'XYZ'));
  const qWindupRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.72, 0.25, 0.42, 'XYZ'));
  const qWindupRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.92, 0.12, 0, 'XYZ'));

  const qSpitLeftUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.42, 0.18, -0.14, 'XYZ'));
  const qSpitLeftFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.26, 0.08, 0, 'XYZ'));
  const qSpitRightUpper = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.42, -0.18, 0.14, 'XYZ'));
  const qSpitRightFore = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.26, -0.08, 0, 'XYZ'));

  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    './assets/models/lobster_kid.glb',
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
      wrapper.rotation.y = Math.PI; // Convert glTF +Z forward to game -Z forward
      wrapper.add(gltf.scene);

      const boneByName = new Map<string, THREE.Bone>();
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) {
          boneByName.set(obj.name, obj as THREE.Bone);
        }
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          if (mesh.name.startsWith('LobsterStaticEye')) {
            mesh.visible = false;
            return;
          }
          mesh.castShadow = false;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;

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
      const clips = buildLobsterAnimationClips();
      const findAction = (clipName: string) => {
        const clip =
          THREE.AnimationClip.findByName(clips, clipName) ??
          THREE.AnimationClip.findByName(gltf.animations, clipName);
        if (!clip) return undefined;
        const action = mixer.clipAction(clip);
        action.play();
        action.setEffectiveWeight(clipName === 'Idle' ? 1 : 0);
        return action;
      };

      const headBone = boneByName.get('Head');
      const eyeRig = headBone
        ? track(
            createStylizedWhiteEyes(headBone, {
              facingPositiveZ: true,
              zOffset: 0.205,
              eyeScale: 0.84,
              withEyelashes: false,
            }),
          )
        : null;
      if (eyeRig) {
        eyeRig.leftEye.position.y += 0.012;
        eyeRig.rightEye.position.y += 0.012;
      }

      glbState = {
        wrapper,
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
          leftUpperArm: boneByName.get('LeftUpperArm'),
          leftForearm: boneByName.get('LeftForearm'),
          rightUpperArm: boneByName.get('RightUpperArm'),
          rightForearm: boneByName.get('RightForearm'),
          tailBase: boneByName.get('TailBase'),
        },
        eyeRig,
        headLookYaw: 0,
        headLookPitch: 0,
      };

      bodyGroup.visible = false;
      root.add(wrapper);
    },
    undefined,
    (err) => {
      console.warn('Could not load rigged lobster GLB, keeping procedural fallback:', err);
    },
  );

  const applyHighlightOrHitFlash = (hitFlash: number) => {
    const useFlash = hitFlash > 0.05;
    for (const m of highlightMaterials) {
      if (useFlash) {
        m.emissive.setHex(0xffe45c);
        m.emissiveIntensity = Math.min(0.65, hitFlash * 0.6);
      } else if (currentHighlight > 0.01) {
        m.emissive.setHex(0xffcb45);
        m.emissiveIntensity = currentHighlight * 0.24;
      } else {
        m.emissive.setHex(0x000000);
        m.emissiveIntensity = 0;
      }
    }
  };

  return {
    root,
    triggerShootAnim: () => {
      shootTimer = SHOOT_ANIM_DURATION;
    },
    setTargetHighlight: (amount: number) => {
      const clamped = THREE.MathUtils.clamp(amount, 0, 1);
      currentHighlight = clamped;
    },
    updateAnimation: ({
      dt,
      elapsed,
      speed,
      grounded,
      emerging,
      windingUp,
      hitFlash,
      lookTargetPos = null,
    }) => {
      const safeDt = Math.min(dt, 0.04);
      shootTimer = Math.max(0, shootTimer - safeDt);
      windupBlend = THREE.MathUtils.lerp(windupBlend, windingUp ? 1 : 0, 1 - Math.exp(-10 * safeDt));
      applyHighlightOrHitFlash(hitFlash);

      const normalizedMove = Math.min(1, speed / 3.8);
      const runBlend = THREE.MathUtils.smoothstep(speed, 1.5, 3.6);

      if (glbState) {
        const { wrapper, mixer, actions, bones, eyeRig } = glbState;
        const jumpWeight = grounded && !emerging ? 0 : emerging ? 0.35 : 1;
        const groundWeight = 1 - jumpWeight;
        const moveWeight = emerging ? 0 : THREE.MathUtils.smoothstep(speed, 0.1, 1.2);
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
          actions.walk.timeScale = 0.9 + normalizedMove * 0.55;
        }
        if (actions.run) {
          actions.run.setEffectiveWeight(
            THREE.MathUtils.lerp(actions.run.getEffectiveWeight(), runWeight, weightDamp),
          );
        }
        if (actions.jump) {
          actions.jump.setEffectiveWeight(
            THREE.MathUtils.lerp(actions.jump.getEffectiveWeight(), jumpWeight, weightDamp),
          );
        }

        bones.hips?.rotation.set(0, 0, 0);
        bones.hips?.position.set(0, 0.56, 0);
        bones.spine?.rotation.set(0, 0, 0);
        bones.chest?.rotation.set(0, 0, 0);
        bones.neck?.rotation.set(0, 0, 0);
        bones.head?.rotation.set(0, 0, 0);

        mixer.update(safeDt);

        // Claw wind-up & green-water spit burst pose
        let clawBlend = easeInOutCubic(windupBlend) * 0.85;
        let torsoPitch = -0.14 * easeInOutCubic(windupBlend);
        let useSpitPhase = 0;

        if (shootTimer > 0) {
          const p = THREE.MathUtils.clamp(1 - shootTimer / SHOOT_ANIM_DURATION, 0, 1);
          if (p < 0.35) {
            const u = easeOutCubic(p / 0.35);
            clawBlend = 1;
            useSpitPhase = u;
            torsoPitch = THREE.MathUtils.lerp(-0.16, 0.24, u);
          } else {
            const u = easeInOutCubic((p - 0.35) / 0.65);
            clawBlend = 1 - u;
            useSpitPhase = 1 - u * 0.4;
            torsoPitch = 0.24 * (1 - u);
          }
        } else if (emerging) {
          clawBlend = 0.72;
          torsoPitch = -0.12 + Math.sin(elapsed * 8.0) * 0.05;
        }

        if (clawBlend > 0.01) {
          const qULeft = qWindupLeftUpper.clone().slerp(qSpitLeftUpper, useSpitPhase);
          const qFLeft = qWindupLeftFore.clone().slerp(qSpitLeftFore, useSpitPhase);
          const qURight = qWindupRightUpper.clone().slerp(qSpitRightUpper, useSpitPhase);
          const qFRight = qWindupRightFore.clone().slerp(qSpitRightFore, useSpitPhase);

          bones.leftUpperArm?.quaternion.slerp(qULeft, clawBlend);
          bones.leftForearm?.quaternion.slerp(qFLeft, clawBlend);
          bones.rightUpperArm?.quaternion.slerp(qURight, clawBlend);
          bones.rightForearm?.quaternion.slerp(qFRight, clawBlend);
        }

        // Glare toward target player
        let targetYaw = 0;
        let targetPitch = 0;
        if (lookTargetPos) {
          _lookLocal.copy(lookTargetPos);
          root.worldToLocal(_lookLocal);
          const denomZ = Math.max(0.55, Math.abs(-_lookLocal.z));
          targetYaw = THREE.MathUtils.clamp(Math.atan2(-_lookLocal.x, denomZ), -0.65, 0.65) * 0.5;
          targetPitch = -THREE.MathUtils.clamp(Math.atan2(_lookLocal.y - 1.0, denomZ), -0.25, 0.25) * 0.35;
        }
        const headLerp = easeOutCubic(Math.min(1, safeDt * 7.0));
        glbState.headLookYaw = THREE.MathUtils.lerp(glbState.headLookYaw, targetYaw, headLerp);
        glbState.headLookPitch = THREE.MathUtils.lerp(glbState.headLookPitch, targetPitch, headLerp);

        if (bones.spine) {
          bones.spine.rotation.x += torsoPitch * 0.45;
        }
        if (bones.chest) {
          bones.chest.rotation.x += torsoPitch * 0.55;
        }
        if (bones.head) {
          bones.head.rotation.y += glbState.headLookYaw;
          bones.head.rotation.x += glbState.headLookPitch;
        }

        const breath = Math.sin(elapsed * 3.8) * 0.025;
        const emergeScale = emerging ? 1 + Math.sin(elapsed * 14) * 0.03 : 1;
        wrapper.scale.set(
          (1 + breath * 0.35) * emergeScale,
          (1 - breath * 0.45) * (hitFlash > 0.2 ? 0.91 : 1),
          (1 + breath * 0.35) * emergeScale,
        );

        if (eyeRig) {
          updateStylizedWhiteEyes(eyeRig, {
            dt: safeDt,
            speed,
            isGrounded: grounded,
            velocityY: 0,
            justLanded: false,
            isNearCube: windingUp || shootTimer > 0,
            isPushingOrLifting: true,
            gazeTargetX: glbState.headLookYaw * 0.25,
            gazeTargetY: glbState.headLookPitch * 0.2,
          });
          // Keep evil scowl brow active on the Lobster Kid's white eyes
          eyeRig.currentEmotion.focus = THREE.MathUtils.lerp(eyeRig.currentEmotion.focus, 0.92, 0.35);
          eyeRig.leftMat.uniforms.uFocus.value = eyeRig.currentEmotion.focus;
          eyeRig.rightMat.uniforms.uFocus.value = eyeRig.currentEmotion.focus;
        }
        return;
      }

      // Procedural fallback animation
      const stride = Math.sin(elapsed * 7.5) * 0.42 * normalizedMove;
      fallbackLeftLeg.rotation.x = stride;
      fallbackRightLeg.rotation.x = -stride;
      const raiseArm = windupBlend > 0.1 || shootTimer > 0 || emerging ? 1.15 : 0.15;
      fallbackLeftArm.rotation.x = raiseArm - stride * 0.4;
      fallbackRightArm.rotation.x = raiseArm + stride * 0.4;
      fallbackEyes.currentEmotion.focus = 0.92;
      updateStylizedWhiteEyes(fallbackEyes, {
        dt: safeDt,
        speed,
        isGrounded: grounded,
        velocityY: 0,
        isNearCube: true,
        isPushingOrLifting: true,
      });
    },
    dispose: () => {
      disposed = true;
      if (glbState) {
        glbState.mixer.stopAllAction();
      }
      for (const item of disposables) item.dispose();
    },
  };
}
