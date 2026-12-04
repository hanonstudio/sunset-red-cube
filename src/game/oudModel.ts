import * as THREE from 'three';

export function createProceduralOudModel(): THREE.Group {
  const oudGroup = new THREE.Group();

  // 1. Pear-shaped soundbox bowl
  const bowlGeo = new THREE.SphereGeometry(0.18, 16, 14);
  bowlGeo.scale(1.0, 1.35, 0.82);
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x8a5229, // Warm polished rosewood / walnut
    roughness: 0.38,
    metalness: 0.08,
  });
  const bowl = new THREE.Mesh(bowlGeo, woodMat);
  bowl.castShadow = true;
  oudGroup.add(bowl);

  // 2. Soundboard (flat spruce face)
  const soundboardGeo = new THREE.PlaneGeometry(0.24, 0.32);
  const spruceMat = new THREE.MeshStandardMaterial({
    color: 0xd6b885,
    roughness: 0.65,
    metalness: 0.02,
  });
  const soundboard = new THREE.Mesh(soundboardGeo, spruceMat);
  soundboard.position.set(0, 0.02, 0.072);
  soundboard.rotation.x = -Math.PI * 0.05;
  oudGroup.add(soundboard);

  // 3. Central ornate sound hole (rosette)
  const rosetteGeo = new THREE.RingGeometry(0.015, 0.028, 16);
  const inkMat = new THREE.MeshBasicMaterial({ color: 0x24140b, side: THREE.DoubleSide });
  const rosette = new THREE.Mesh(rosetteGeo, inkMat);
  rosette.position.set(0, 0.04, 0.075);
  oudGroup.add(rosette);

  // 4. Neck & Pegbox
  const neckGeo = new THREE.CylinderGeometry(0.024, 0.032, 0.38, 10);
  const neck = new THREE.Mesh(neckGeo, woodMat);
  neck.position.set(0, 0.25, 0.02);
  neck.rotation.x = 0.15;
  oudGroup.add(neck);

  const pegboxGeo = new THREE.BoxGeometry(0.045, 0.12, 0.035);
  const pegbox = new THREE.Mesh(pegboxGeo, woodMat);
  pegbox.position.set(0, 0.42, 0.005);
  pegbox.rotation.x = -0.35;
  oudGroup.add(pegbox);

  // 5. Strings
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xe0d6b6 });
  for (let s = -5; s <= 5; s++) {
    const stringGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 0.52, 4);
    const stringMesh = new THREE.Mesh(stringGeo, stringMat);
    stringMesh.position.set(s * 0.006, 0.22, 0.088);
    oudGroup.add(stringMesh);
  }

  oudGroup.scale.setScalar(1.35);
  return oudGroup;
}
