import * as THREE from 'three';
import { createProceduralOudModel } from './oudModel';

export interface OudMusicianNpc {
  root: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
}

export function createOudMusicianNpc(): OudMusicianNpc {
  const root = new THREE.Group();

  // Materials matching the player boy aesthetic (lavender sweater, orange shorts, boots, dark curls, duck cap)
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf2c49b, roughness: 0.62 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x9b8ae8, roughness: 0.72 }); // Lavender
  const shortsMat = new THREE.MeshStandardMaterial({ color: 0xe28548, roughness: 0.68 }); // Orange
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x689e78, roughness: 0.55 }); // Sage green
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x3d2314, roughness: 0.85 }); // Curly brown
  const capMat = new THREE.MeshStandardMaterial({ color: 0xebd36b, roughness: 0.55 }); // Mustard yellow duck cap

  // 1. Sitting Hips / Lower Body (seated on stone plinth)
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.position.set(0, 0.42, 0);
  root.add(lowerBodyGroup);

  // Shorts / hips
  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.32, 16), shortsMat);
  hips.position.y = 0.08;
  lowerBodyGroup.add(hips);

  // Folded / crossed legs resting on bench
  for (const side of [-1, 1] as const) {
    const thighGroup = new THREE.Group();
    thighGroup.position.set(side * 0.12, 0.02, 0.05);
    thighGroup.rotation.x = 1.1;
    thighGroup.rotation.z = side * 0.35;
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.32, 6, 10), shortsMat);
    thigh.position.y = -0.16;
    thighGroup.add(thigh);

    const shinGroup = new THREE.Group();
    shinGroup.position.set(0, -0.32, 0);
    shinGroup.rotation.x = -1.2;
    shinGroup.rotation.y = side * 0.4;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.28, 6, 10), skinMat);
    shin.position.y = -0.14;
    shinGroup.add(shin);

    // Boot
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.074, 0.22, 12), bootMat);
    boot.position.set(0, -0.30, 0.04);
    boot.rotation.x = 0.4;
    shinGroup.add(boot);

    thighGroup.add(shinGroup);
    lowerBodyGroup.add(thighGroup);
  }

  // 2. Torso & Upper Body (slight forward lean for focused playing posture)
  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.24, 0.02);
  upperBody.rotation.x = 0.16;
  lowerBodyGroup.add(upperBody);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.20, 0.46, 16), shirtMat);
  torso.position.y = 0.23;
  upperBody.add(torso);

  // Neck & Head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 12), skinMat);
  neck.position.y = 0.50;
  upperBody.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.62, 0.01);
  upperBody.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.20, 20, 16), skinMat);
  headGroup.add(head);

  // Curly brown hair
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
  hair.position.set(0, 0.04, -0.01);
  headGroup.add(hair);

  // Mustard duck cap
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.215, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), capMat);
  cap.position.set(0, 0.10, -0.01);
  cap.rotation.x = -0.15;
  headGroup.add(cap);

  // Peaceful closed eyes (gentle curved arcs) / smiling expression
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2b1810 });
  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.003, 6, 12, Math.PI), eyeMat);
    eye.position.set(side * 0.065, 0.02, 0.18);
    eye.rotation.z = side * 0.1;
    headGroup.add(eye);
  }

  // 3. Arms & Procedural Syrian Oud
  const oud = createProceduralOudModel();
  oud.position.set(0.02, 0.24, 0.18);
  oud.rotation.set(-0.25, 0.35, -0.45);
  upperBody.add(oud);

  // Left arm (holding neck of oud)
  const leftArmGroup = new THREE.Group();
  leftArmGroup.position.set(0.16, 0.38, 0.04);
  leftArmGroup.rotation.set(-0.4, -0.2, -0.6);
  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.30, 6, 10), shirtMat);
  leftArm.position.y = -0.12;
  leftArmGroup.add(leftArm);
  upperBody.add(leftArmGroup);

  // Right arm (plucking strings with plectrum / risha)
  const rightArmGroup = new THREE.Group();
  rightArmGroup.position.set(-0.16, 0.36, 0.08);
  rightArmGroup.rotation.set(-0.6, 0.4, 0.8);
  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.28, 6, 10), shirtMat);
  rightArm.position.y = -0.11;
  rightArmGroup.add(rightArm);
  upperBody.add(rightArmGroup);

  // Stone bench / plinth he is sitting on
  const benchGeo = new THREE.BoxGeometry(1.1, 0.44, 0.85);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x98a2b5, roughness: 0.78 });
  const bench = new THREE.Mesh(benchGeo, stoneMat);
  bench.position.set(0, 0.21, 0);
  bench.castShadow = true;
  bench.receiveShadow = true;
  root.add(bench);

  // Moss on bench top
  const mossGeo = new THREE.BoxGeometry(1.02, 0.04, 0.78);
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x567c3b, roughness: 0.82 });
  const moss = new THREE.Mesh(mossGeo, mossMat);
  moss.position.set(0, 0.43, 0);
  root.add(moss);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return {
    root,
    update(elapsed: number) {
      // Gentle breathing & rhythmic swaying while playing oud
      upperBody.rotation.z = Math.sin(elapsed * 2.2) * 0.025;
      headGroup.rotation.y = Math.sin(elapsed * 1.5) * 0.035;
      rightArmGroup.rotation.z = 0.8 + Math.sin(elapsed * 6.5) * 0.06; // plucking motion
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
    },
  };
}
