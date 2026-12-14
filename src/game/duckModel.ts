import * as THREE from 'three';
import { applyPainterlyToonStyle } from './shaders';

export interface DuckAssetFactory {
  createDuckMesh: (scale?: number) => THREE.Group;
  dispose: () => void;
}

/**
 * Shared factory building stylized rubber ducks matching the attached reference:
 * plump glossy sunny-yellow body & head, upturned tail, 3-scallop wings,
 * smiling orange two-lip beak, and big glowing white eyes with dark ink outlines.
 */
export function createRubberDuckFactory(): DuckAssetFactory {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const toonOpts = { coolShadowStrength: 0.30, rimStrength: 0.42, groundAoHeight: 0, celBlend: 0.56 };
  const yellowMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xf7cf34,
        roughness: 0.34,
        metalness: 0.04,
      }),
      toonOpts,
    ),
  );
  const orangeBeakMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xec7324,
        roughness: 0.38,
        metalness: 0.02,
      }),
      toonOpts,
    ),
  );
  const eyeWhiteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfffef8,
      emissive: 0xfff4c8,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    }),
  );
  const darkInkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x241712,
      roughness: 0.45,
    }),
  );

  // Build canonical ~0.34m tall duck facing -Z forward, resting cleanly with bottom at y = 0
  const bodyGeo = track(new THREE.SphereGeometry(0.155, 18, 14));
  const chestGeo = track(new THREE.SphereGeometry(0.115, 14, 12));
  const tailGeo = track(new THREE.ConeGeometry(0.088, 0.145, 12));
  const headGeo = track(new THREE.SphereGeometry(0.118, 18, 14));
  const wingGeo = track(new THREE.SphereGeometry(0.072, 12, 10));
  const featherGeo = track(new THREE.SphereGeometry(0.036, 10, 8));
  const beakUpperGeo = track(new THREE.SphereGeometry(0.058, 14, 10));
  const beakLowerGeo = track(new THREE.SphereGeometry(0.048, 14, 10));
  const eyeWhiteGeo = track(new THREE.SphereGeometry(0.030, 12, 10));
  const eyeOutlineGeo = track(new THREE.TorusGeometry(0.030, 0.0048, 6, 16));

  const createDuckMesh = (scale = 1.0): THREE.Group => {
    const group = new THREE.Group();
    group.scale.setScalar(scale);

    // Plump oval body
    const body = new THREE.Mesh(bodyGeo, yellowMat);
    body.position.set(0, 0.125, 0.015);
    body.scale.set(0.96, 0.80, 1.18);
    group.add(body);

    // Smooth chest transition up to head
    const chest = new THREE.Mesh(chestGeo, yellowMat);
    chest.position.set(0, 0.185, -0.055);
    chest.scale.set(0.92, 0.88, 0.92);
    group.add(chest);

    // Upturned cheeky tail at +Z rear
    const tail = new THREE.Mesh(tailGeo, yellowMat);
    tail.position.set(0, 0.215, 0.165);
    tail.rotation.x = 0.68;
    tail.scale.set(0.95, 1.0, 0.65);
    group.add(tail);

    // Side scalloped wings (matched left/right)
    for (const side of [-1, 1] as const) {
      const wing = new THREE.Mesh(wingGeo, yellowMat);
      wing.position.set(side * 0.132, 0.138, 0.025);
      wing.rotation.set(-0.18, side * 0.15, side * -0.2);
      wing.scale.set(0.55, 0.86, 1.45);
      group.add(wing);

      const tip1 = new THREE.Mesh(featherGeo, yellowMat);
      tip1.position.set(side * 0.138, 0.162, 0.105);
      tip1.scale.set(0.65, 0.85, 1.25);
      group.add(tip1);

      const tip2 = new THREE.Mesh(featherGeo, yellowMat);
      tip2.position.set(side * 0.138, 0.124, 0.112);
      tip2.scale.set(0.65, 0.85, 1.2);
      group.add(tip2);
    }

    // Round glossy head
    const head = new THREE.Mesh(headGeo, yellowMat);
    head.position.set(0, 0.292, -0.052);
    head.scale.set(1.0, 0.96, 1.0);
    group.add(head);

    // Sculpted two-lip smiling orange beak facing -Z
    const beakUpper = new THREE.Mesh(beakUpperGeo, orangeBeakMat);
    beakUpper.position.set(0, 0.275, -0.172);
    beakUpper.rotation.x = 0.08;
    beakUpper.scale.set(1.25, 0.42, 1.15);
    group.add(beakUpper);

    const beakLower = new THREE.Mesh(beakLowerGeo, orangeBeakMat);
    beakLower.position.set(0, 0.248, -0.162);
    beakLower.rotation.x = -0.14;
    beakLower.scale.set(1.14, 0.34, 1.05);
    group.add(beakLower);

    // Big pure white eyes with crisp dark outline matching the boy & girl characters
    for (const side of [-1, 1] as const) {
      const ex = side * 0.064;
      const ey = 0.322;
      const ez = -0.132;
      const ry = side * -0.45;

      const eyeWhite = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
      eyeWhite.position.set(ex, ey, ez);
      eyeWhite.rotation.y = ry;
      eyeWhite.scale.set(0.85, 1.10, 0.35);
      group.add(eyeWhite);

      const eyeOutline = new THREE.Mesh(eyeOutlineGeo, darkInkMat);
      eyeOutline.position.set(ex, ey, ez - 0.002);
      eyeOutline.rotation.y = ry;
      eyeOutline.scale.set(0.85, 1.10, 0.45);
      group.add(eyeOutline);
    }

    group.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.frustumCulled = false;
        m.castShadow = false;
        m.receiveShadow = true;
      }
    });

    return group;
  };

  return {
    createDuckMesh,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Dynamic glowing golden-yellow grenade trail ribbon rendered behind a flying duck.
 */
export class DuckYellowTrailEffect {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly maxPoints = 22;
  private readonly history: THREE.Vector3[] = [];
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;
  private readonly headCol: THREE.Color;
  private readonly tailCol: THREE.Color;

  constructor(colors?: { headHex?: number; tailHex?: number }) {
    this.headCol = new THREE.Color(colors?.headHex ?? 0xfff49a);
    this.tailCol = new THREE.Color(colors?.tailHex ?? 0xf7aa16);
    this.geometry = new THREE.BufferGeometry();
    const vertCount = this.maxPoints * 2;
    this.posAttr = new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3);
    this.colorAttr = new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3);
    const indices: number[] = [];
    for (let i = 0; i < this.maxPoints - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colorAttr);
    this.geometry.setIndex(indices);

    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  public pushPoint(point: THREE.Vector3, cameraPos: THREE.Vector3): void {
    if (
      this.history.length === 0 ||
      this.history[this.history.length - 1].distanceToSquared(point) > 0.008
    ) {
      this.history.push(point.clone());
      if (this.history.length > this.maxPoints) {
        this.history.shift();
      }
    } else {
      this.history[this.history.length - 1].copy(point);
    }

    if (this.history.length < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    const tangent = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const side = new THREE.Vector3();
    const c = new THREE.Color();

    for (let i = 0; i < this.maxPoints; i++) {
      const histIdx = Math.min(this.history.length - 1, Math.floor((i / (this.maxPoints - 1)) * (this.history.length - 1)));
      const curr = this.history[histIdx];
      const next = this.history[Math.min(this.history.length - 1, histIdx + 1)];
      const prev = this.history[Math.max(0, histIdx - 1)];

      tangent.subVectors(next, prev);
      if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0);
      else tangent.normalize();

      toCam.subVectors(cameraPos, curr).normalize();
      side.crossVectors(tangent, toCam);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      else side.normalize();

      const t = i / (this.maxPoints - 1);
      const halfWidth = 0.02 + Math.pow(t, 1.1) * 0.16;

      this.posAttr.setXYZ(i * 2, curr.x + side.x * halfWidth, curr.y + side.y * halfWidth, curr.z + side.z * halfWidth);
      this.posAttr.setXYZ(i * 2 + 1, curr.x - side.x * halfWidth, curr.y - side.y * halfWidth, curr.z - side.z * halfWidth);

      c.lerpColors(this.tailCol, this.headCol, t).multiplyScalar(t * 0.95);
      this.colorAttr.setXYZ(i * 2, c.r, c.g, c.b);
      this.colorAttr.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    }

    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
