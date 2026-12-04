import * as THREE from 'three';
import {
  applyPainterlyToonStyle,
  createInstancedMeadowGrass,
  createLeafClusterTexture,
  createPainterlyBush,
  createPainterlyGroundMaterial,
  createPainterlyTreeCanopy,
  createStorybookWater,
  createWeatheredStoneMaterial,
} from './shaders';
import type { ProceduralTextureSet } from './textures';
import { POND_ZONES, STONE_SIZE, WATERFALL_SOURCE, WORLD_COLLIDERS } from './worldLayout';

export interface StoneVisual {
  id: string;
  group: THREE.Group;
  cubeMesh: THREE.Mesh;
  highlightRing: THREE.Mesh;
}

export interface RuinsSceneAssets {
  environmentCollidersForCamera: THREE.Object3D[];
  stoneVisuals: Map<string, StoneVisual>;
  placementGhost: THREE.Group;
  placementGhostMat: THREE.MeshBasicMaterial;
  placementWireMat: THREE.LineBasicMaterial;
  update: (dt: number, elapsed: number, playerPos: THREE.Vector3) => void;
  spawnBurst: (x: number, y: number, z: number, colorHex: number, count: number, upward?: number) => void;
  dispose: () => void;
}

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Builds a chamfered, softly beveled ashlar stone block with clean box-projected UVs.
 */
function createChamferedBlockGeometry(
  width: number,
  height: number,
  depth: number,
  cornerRadius = 0.08,
  bevelSize = 0.045,
): THREE.ExtrudeGeometry {
  const hw = Math.max(0.06, width * 0.5 - bevelSize);
  const hd = Math.max(0.06, depth * 0.5 - bevelSize);
  const r = Math.min(cornerRadius, hw * 0.45, hd * 0.45);

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const innerH = Math.max(0.02, height - bevelSize * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();

  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const texScale = 0.25;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny >= nx && ny >= nz) uv.setXY(i, px * texScale, pz * texScale);
    else if (nx >= nz) uv.setXY(i, pz * texScale, py * texScale);
    else uv.setXY(i, px * texScale, py * texScale);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Builds a Roman masonry arch spandrel between two piers using ExtrudeGeometry.
 */
function createStoneArchGeometry(
  spanWidth: number,
  archHeight: number,
  thickness: number,
  wallHeight: number,
): { geo: THREE.ExtrudeGeometry; radius: number; springY: number } {
  const halfW = spanWidth * 0.5;
  const radius = Math.min(halfW * 0.78, wallHeight * 0.76);
  const springY = Math.max(0.15, Math.min(wallHeight - radius - 0.35, archHeight * 0.15));

  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(-radius, 0);
  shape.lineTo(-radius, springY);
  shape.absarc(0, springY, radius, Math.PI, 0, true);
  shape.lineTo(radius, 0);
  shape.lineTo(halfW, 0);
  shape.lineTo(halfW, wallHeight);
  shape.lineTo(-halfW, wallHeight);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 24,
  });
  geo.translate(0, 0, -thickness * 0.5);

  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const texScale = 0.22;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    if (ny >= nx && ny >= nz) uv.setXY(i, px * texScale, pz * texScale);
    else if (nx >= nz) uv.setXY(i, pz * texScale, py * texScale);
    else uv.setXY(i, px * texScale, py * texScale);
  }
  uv.needsUpdate = true;

  return { geo, radius, springY };
}

/**
 * Angular stepped stratified limestone cliff mass with sheer rock facets & strata shelves (Ref 6).
 */
function createSteppedCliffMassGeometry(
  width: number,
  height: number,
  depth: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, depth, 10, 14, 10);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const ny = (y / (height * 0.5) + 1) * 0.5; // 0 bottom -> 1 top
    // Taper gently toward crown like weathered cliff buttress
    const taper = 1.0 - ny * 0.16;
    // Stepped horizontal limestone shelves
    const shelf = Math.sin(y * 1.45 + seed) * 0.18 + Math.sin(y * 3.1 - seed * 0.7) * 0.08;
    // Angular vertical fractures
    const fracture = Math.sin(x * 1.15 + z * 0.95 + seed) * 0.24;

    const px = x * taper + fracture * 0.45 + shelf * Math.sign(x || 1) * 0.22;
    const py = y + Math.sin(x * 0.8 + z * 0.7 + seed) * 0.18;
    const pz = z * taper + Math.cos(x * 0.85 - z * 1.1 + seed) * 0.22 + shelf * Math.sign(z || 1) * 0.2;
    pos.setXYZ(i, px, py, pz);

    // Cool slate-blue lower crevices -> warm sunlit pale limestone shelves
    const sunBand = Math.max(0, Math.min(1, ny * 0.75 + Math.sin(y * 1.6 + seed) * 0.12 + 0.15));
    c.setRGB(
      0.46 + sunBand * 0.44,
      0.52 + sunBand * 0.35,
      0.62 + sunBand * 0.18,
    ).convertSRGBToLinear();
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + pos.getZ(i)) * 0.14, pos.getY(i) * 0.14);
  }
  uv.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Angular faceted mossy stream boulder (Ref 6 foreground boulders).
 */
function createFacetedBoulderGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    const crag = 0.88 + Math.sin(ux * 3.1 + seed) * Math.cos(uz * 2.7 - seed) * 0.18;
    const flatBase = uy < -0.35 ? -0.35 + (uy + 0.35) * 0.35 : uy;
    pos.setXYZ(i, ux * rx * crag, flatBase * ry * crag, uz * rz * crag);

    const topShade = Math.max(0, Math.min(1, (uy + 0.8) * 0.6));
    c.setRGB(
      0.48 + topShade * 0.40,
      0.54 + topShade * 0.32,
      0.62 + topShade * 0.18,
    ).convertSRGBToLinear();
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) + pos.getZ(i)) * 0.25, pos.getY(i) * 0.25);
  }
  uv.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Distant valley mountain ridge with vertical atmospheric crest-to-mist vertex gradient.
 */
function createMountainRidgeGeometry(farMist: boolean): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(28, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const undulate = 1 + Math.sin(x * 0.11) * Math.cos(z * 0.09) * 0.12;
    pos.setXYZ(i, x * undulate, y * (0.94 + Math.sin(x * 0.08) * 0.08), z * undulate);

    const h = Math.max(0, Math.min(1, y / 26));
    if (farMist) {
      // Hazy sky-blue valley base rising to soft periwinkle-cream ridge crest
      c.setRGB(0.70 - h * 0.10, 0.81 - h * 0.08, 0.91 - h * 0.08).convertSRGBToLinear();
    } else {
      c.setRGB(0.62 - h * 0.12, 0.75 - h * 0.11, 0.87 - h * 0.10).convertSRGBToLinear();
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth painterly foliage dome with deep Ghibli emerald base & golden-olive top.
 */
function createFoliageDomeGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 18, 12);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const bump =
      1 +
      Math.sin(x * 2.7 + seed) * Math.cos(y * 2.4 - seed) * 0.13 +
      Math.sin(z * 3.0 + seed * 1.9) * 0.09;
    const nx = x * bump;
    const ny = y * bump * 0.84;
    const nz = z * bump;
    pos.setXYZ(i, nx, ny, nz);

    const sunFactor = Math.max(0, Math.min(1, (ny / radius + 0.72) * 0.56 + (nx / radius) * 0.16));
    c.setRGB(
      0.16 + sunFactor * 0.44,
      0.34 + sunFactor * 0.42,
      0.12 + sunFactor * 0.11,
    ).convertSRGBToLinear();
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildRuinsEnvironment(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  stoneIds: string[],
): RuinsSceneAssets {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const cameraObstructionMeshes: THREE.Object3D[] = [];
  const rand = makeSeededRand(777);

  // 1. Sky Dome (Vibrant Azure & Ghibli Cumulus Towers)
  const skyGeo = track(new THREE.SphereGeometry(165, 32, 20));
  const skyMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.skyDomeMap,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  const windTimeUniform = { value: 0 };
  const sunDirection = new THREE.Vector3(28, 19, -5).normalize();

  // Shared Stylized 3-Band Ghibli Painterly Materials (Rich warm sandstone + cool slate-blue shadows)
  const sandstoneMat = track(
    createWeatheredStoneMaterial({
      stoneLight: '#c9b289',
      stoneMid: '#a8916b',
      stoneShadow: '#465a7d',
      mossColor: '#6b9642',
      rimColor: '#fff0c2',
      mossStrength: 0.62,
      sunDirection,
    }),
  );

  const weatheredStoneMat = track(
    createWeatheredStoneMaterial({
      stoneLight: '#bfa77d',
      stoneMid: '#9e8762',
      stoneShadow: '#425577',
      mossColor: '#658f3d',
      rimColor: '#ffedc0',
      mossStrength: 0.72,
      sunDirection,
    }),
  );

  const flagstoneMat = track(
    createWeatheredStoneMaterial({
      stoneLight: '#cfba93',
      stoneMid: '#b09a74',
      stoneShadow: '#4a5f82',
      mossColor: '#729b45',
      rimColor: '#fff0c6',
      mossStrength: 0.34,
      sunDirection,
    }),
  );

  const archTrimMat = track(
    createWeatheredStoneMaterial({
      stoneLight: '#d4be96',
      stoneMid: '#b49d77',
      stoneShadow: '#495d80',
      mossColor: '#6d9844',
      rimColor: '#fff4cc',
      mossStrength: 0.48,
      sunDirection,
    }),
  );

  const distantRuinMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0x9eb8d0,
        roughness: 0.94,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.48, rimStrength: 0.18, groundAoHeight: 0.0, celBlend: 0.45, painterlyVariation: 0.06 },
    ),
  );

  const painterlyGroundMat = track(createPainterlyGroundMaterial(sunDirection));

  const mossMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.48, rimStrength: 0.24, groundAoHeight: 0.0, celBlend: 0.56 },
    ),
  );

  // Natural sedimentary limestone cliff material with mossy top ledges
  const cliffMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xd8cbb8,
        map: textures.rockStrataMap,
        bumpMap: textures.rockStrataBump,
        bumpScale: 0.085,
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.6, rimStrength: 0.24, groundAoHeight: 1.1, celBlend: 0.62, mossTopStrength: 0.72 },
    ),
  );

  const barkMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0x563f32,
        roughness: 0.92,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.54, rimStrength: 0.18, groundAoHeight: 0.7, celBlend: 0.54 },
    ),
  );

  const foliageVertexMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.48, rimStrength: 0.28, groundAoHeight: 0.0, celBlend: 0.56 },
    ),
  );

  const fernCardMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.fernCardMap,
        alphaTest: 0.38,
        roughness: 0.78,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
      {
        coolShadowStrength: 0.42,
        rimStrength: 0.22,
        groundAoHeight: 0.0,
        celBlend: 0.44,
        windMode: 'grass',
        windTimeUniform,
      },
    ),
  );

  const vineStemMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0x456925,
        roughness: 0.88,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.48, rimStrength: 0.2, groundAoHeight: 0.0, celBlend: 0.52 },
    ),
  );

  const vineLeafMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.72,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
      {
        coolShadowStrength: 0.44,
        rimStrength: 0.26,
        groundAoHeight: 0.0,
        celBlend: 0.52,
        windMode: 'vine',
        windTimeUniform,
      },
    ),
  );

  const vineStripMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0x679434,
        roughness: 0.76,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
      {
        coolShadowStrength: 0.48,
        rimStrength: 0.28,
        groundAoHeight: 0.0,
        celBlend: 0.58,
        windMode: 'vine',
        windTimeUniform,
      },
    ),
  );

  // 2. Sculpted Terrain Basin (flat inside playable courtyard r<=21, rolling hills beyond)
  const groundGeo = track(new THREE.PlaneGeometry(185, 185, 78, 78));
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  for (let i = 0; i < gPos.count; i++) {
    const gx = gPos.getX(i);
    const gz = gPos.getZ(i);
    const dist = Math.hypot(gx * 0.92, gz * 0.95);
    let y = -0.05;
    if (dist > 22.5) {
      const t = Math.min(1, (dist - 22.5) / 28);
      const smooth = t * t * (3 - 2 * t);
      const hill =
        Math.sin(gx * 0.055) * Math.cos(gz * 0.055) * 4.4 +
        Math.sin(gx * 0.11 + 1.2) * Math.sin(gz * 0.09) * 1.9 +
        3.5;
      const valleyDip = gz < -26 ? Math.max(0.18, 1 - (-26 - gz) / 22) : 1.0;
      y = -0.05 + smooth * hill * valleyDip;
    }
    gPos.setY(i, y);
  }
  groundGeo.computeVertexNormals();
  const groundMesh = new THREE.Mesh(groundGeo, painterlyGroundMat);
  groundMesh.receiveShadow = true;
  groundMesh.frustumCulled = false;
  scene.add(groundMesh);

  // Distant valley sunlit lake visible through the viaduct arches (Ref 4!)
  const bayMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x7cb0d0,
      transparent: true,
      opacity: 0.82,
    }),
  );
  const distantBay = new THREE.Mesh(track(new THREE.PlaneGeometry(145, 70)), bayMat);
  distantBay.rotation.x = -Math.PI / 2;
  distantBay.position.set(0, -1.6, -55);
  distantBay.frustumCulled = false;
  scene.add(distantBay);

  // Soft Directional Ground Cast-Shadow Decals under major piers, pillars & trees
  const groundShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const groundShadowGeo = track(new THREE.PlaneGeometry(1, 1));
  groundShadowGeo.rotateX(-Math.PI / 2);
  const addDirectionalGroundShadow = (cx: number, cz: number, rx: number, rz: number, opacityScale = 1.0) => {
    const m = new THREE.Mesh(
      groundShadowGeo,
      opacityScale === 1 ? groundShadowMat : track(groundShadowMat.clone()),
    );
    if (opacityScale !== 1) (m.material as THREE.MeshBasicMaterial).opacity = 0.42 * opacityScale;
    // Offset slightly opposite sun direction (22, 28, 16) -> (-0.65, -0.45)
    m.position.set(cx - rx * 0.28, -0.036, cz - rz * 0.22);
    m.scale.set(rx * 2.1, 1, rz * 2.1);
    m.rotation.y = 0.55;
    scene.add(m);
  };

  addDirectionalGroundShadow(-7.1, 3.9, 1.8, 1.2, 1.05); // courtyard pillar
  addDirectionalGroundShadow(-9.4, -18.0, 3.6, 2.8, 1.15); // viaduct pier 1
  addDirectionalGroundShadow(0, -18.0, 3.6, 2.8, 1.15); // viaduct pier 2
  addDirectionalGroundShadow(9.4, -18.0, 3.6, 2.8, 1.15); // viaduct pier 3
  addDirectionalGroundShadow(12.2, -17.8, 4.6, 3.8, 1.2); // tower
  addDirectionalGroundShadow(8.0, 12.0, 3.4, 2.6, 0.95); // SE tree
  addDirectionalGroundShadow(-9.2, 13.4, 3.6, 2.8, 0.95); // SW tree
  addDirectionalGroundShadow(12.0, -10.0, 3.2, 2.4, 0.95); // NE tree

  // 3. Tight-Fitting Staggered Sanctuary Limestone Pavement (Mossy Mortar Joints + Organic Edge Stones)
  const mortarMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0x5c7536, roughness: 0.94, metalness: 0.0 }),
      { coolShadowStrength: 0.42, rimStrength: 0.04, groundAoHeight: 0.0, dappleGround: true, celBlend: 0.3 },
    ),
  );
  // Subtle recessed mossy earth bed beneath tight stone joints (only outside the ponds)
  const southCourtyardBed = new THREE.Mesh(track(new THREE.PlaneGeometry(8.8, 12.2)), mortarMat);
  southCourtyardBed.rotation.x = -Math.PI / 2;
  southCourtyardBed.position.set(0, -0.042, 8.0);
  southCourtyardBed.receiveShadow = true;
  southCourtyardBed.frustumCulled = false;
  scene.add(southCourtyardBed);

  const northWalkBed = new THREE.Mesh(track(new THREE.PlaneGeometry(9.2, 5.2)), mortarMat);
  northWalkBed.rotation.x = -Math.PI / 2;
  northWalkBed.position.set(0, -0.042, -9.2);
  northWalkBed.receiveShadow = true;
  northWalkBed.frustumCulled = false;
  scene.add(northWalkBed);

  const eastWalkBed = new THREE.Mesh(track(new THREE.PlaneGeometry(3.8, 8.6)), mortarMat);
  eastWalkBed.rotation.x = -Math.PI / 2;
  eastWalkBed.position.set(6.4, -0.042, -1.8);
  eastWalkBed.receiveShadow = true;
  scene.add(eastWalkBed);

  const widePaverGeo = track(createChamferedBlockGeometry(2.14, 0.105, 1.48, 0.11, 0.028));
  const squarePaverGeo = track(createChamferedBlockGeometry(1.52, 0.105, 1.48, 0.11, 0.028));
  const narrowPaverGeo = track(createChamferedBlockGeometry(1.12, 0.105, 1.48, 0.11, 0.028));

  const widePlacements: Array<[number, number, number, number]> = [];
  const squarePlacements: Array<[number, number, number, number]> = [];
  const narrowPlacements: Array<[number, number, number, number]> = [];

  // Tightly fitted staggered ashlar stone courses across southern & northern sunlit courtyard
  const slabWidths = [2.14, 1.52, 1.12];
  let rowIdx = 0;
  for (let gz = -11.4; gz <= 14.2; gz += 1.52) {
    const rowShift = rowIdx % 2 === 0 ? 0 : 0.72;
    let col = 0;
    let pick = (rowIdx * 2) % 3;
    let cx = -4.2 + rowShift + slabWidths[pick] * 0.5;
    while (cx <= 4.35) {
      const w = slabWidths[pick];
      const nextPick = (pick + 1 + ((rowIdx + col) % 2)) % 3;
      const nextW = slabWidths[nextPick];
      // Skip central pond interior
      const inPond = cx > -5.25 && cx < 4.45 && gz > -6.25 && gz < 1.65;
      if (!inPond) {
        const yaw = (rand() - 0.5) * 0.02;
        if (pick === 0) widePlacements.push([cx, 0, gz, yaw]);
        else if (pick === 1) squarePlacements.push([cx, 0, gz, yaw]);
        else narrowPlacements.push([cx, 0, gz, yaw]);
      }
      cx += w * 0.5 + nextW * 0.5 + 0.045;
      pick = nextPick;
      col += 1;
    }
    rowIdx += 1;
  }

  // Tightly fitted pond promenade & approach to eastern stairs
  for (let gx = -5.4; gx <= 7.8; gx += 1.56) {
    squarePlacements.push([gx, 0, 2.38, (rand() - 0.5) * 0.03]);
    if (gx > -4.6) widePlacements.push([gx, 0, -7.12, (rand() - 0.5) * 0.03]);
  }
  for (let gz = -6.2; gz <= 1.7; gz += 1.54) {
    if (gz > -2.3) squarePlacements.push([-5.98, 0, gz, (rand() - 0.5) * 0.035]);
    widePlacements.push([5.42, 0, gz, Math.PI * 0.5 + (rand() - 0.5) * 0.03]);
  }
  for (let sx = 6.9; sx <= 8.2; sx += 1.24) {
    for (let sz = -2.2; sz <= 2.6; sz += 1.54) {
      narrowPlacements.push([sx, 0, sz, (rand() - 0.5) * 0.04]);
    }
  }

  // Organic weathered stepping stones softening transitions out onto meadow grass (Ref 3)
  const edgeSteppingStones: Array<[number, number, number]> = [
    [-4.8, 4.4, 0.12], [-5.2, 6.2, -0.08], [4.9, 5.1, 0.14], [5.3, 7.6, -0.11],
    [-4.9, 9.5, 0.09], [4.7, 10.4, -0.14], [-3.8, 15.6, 0.18], [3.6, 15.8, -0.16],
    [-8.6, 1.4, 0.22], [-9.9, 3.8, -0.19], [-10.5, 7.1, 0.15],
  ];
  for (const [ex, ez, eyaw] of edgeSteppingStones) {
    narrowPlacements.push([ex, -0.008, ez, eyaw]);
  }

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  const populatePaverInst = (
    geo: THREE.BufferGeometry,
    list: Array<[number, number, number, number]>,
    seedOffset: number,
  ) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, flagstoneMat, list.length);
    inst.receiveShadow = true;
    list.forEach(([sx, sy, sz, yaw], i) => {
      const hJitter = (((i * 19 + seedOffset) % 7) - 3) * 0.0028;
      dummy.position.set(
        sx + Math.sin(i * 1.9 + seedOffset) * 0.015,
        sy - 0.022 + hJitter,
        sz + Math.cos(i * 2.1 + seedOffset) * 0.015,
      );
      dummy.rotation.set(
        Math.sin(i * 3.1 + seedOffset) * 0.014,
        yaw,
        Math.cos(i * 2.7 + seedOffset) * 0.014,
      );
      dummy.scale.set(0.97 + (i % 3) * 0.025, 1, 0.97 + ((i + 1) % 3) * 0.025);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      const shade = 0.87 + ((i * 37 + seedOffset) % 16) * 0.013;
      tint.setRGB(shade, shade * 0.96, shade * 0.90);
      inst.setColorAt(i, tint);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    scene.add(inst);
  };

  populatePaverInst(widePaverGeo, widePlacements, 11);
  populatePaverInst(squarePaverGeo, squarePlacements, 29);
  populatePaverInst(narrowPaverGeo, narrowPlacements, 47);

  // Sculpted stone coping blocks framing the outer lagoon perimeter
  const copingGeo = track(createChamferedBlockGeometry(0.98, 0.17, 0.58, 0.18, 0.045));
  const copingPositions: Array<[number, number, number, number]> = [];
  const addCopingRow = (x0: number, z0: number, x1: number, z1: number, step = 1.0) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const count = Math.max(1, Math.round(len / step));
    const yaw = Math.atan2(dx, dz) + Math.PI * 0.5;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      copingPositions.push([
        x0 + dx * t + (rand() - 0.5) * 0.06,
        z0 + dz * t + (rand() - 0.5) * 0.06,
        yaw + (rand() - 0.5) * 0.08,
        0.88 + rand() * 0.24,
      ]);
    }
  };
  addCopingRow(-4.8, -6.35, 4.3, -6.35);
  addCopingRow(4.55, -6.0, 4.55, 1.5);
  addCopingRow(-4.8, 1.75, 4.3, 1.75);
  addCopingRow(-5.35, -2.5, -5.35, 1.45);
  addCopingRow(-13.8, -11.65, -5.1, -11.65);
  addCopingRow(-4.95, -11.3, -4.95, -6.5);
  addCopingRow(-13.6, -2.65, -5.6, -2.65);

  const copingInst = new THREE.InstancedMesh(copingGeo, sandstoneMat, copingPositions.length);
  copingInst.receiveShadow = true;
  copingPositions.forEach(([cx, cz, cyaw, cscale], i) => {
    dummy.position.set(cx, 0.015, cz);
    dummy.rotation.set(0, cyaw, 0);
    dummy.scale.set(cscale, 0.9 + (i % 3) * 0.1, 0.95 + (i % 2) * 0.12);
    dummy.updateMatrix();
    copingInst.setMatrixAt(i, dummy.matrix);
    const sh = 0.9 + (i % 6) * 0.02;
    tint.setRGB(sh, sh * 0.97, sh * 0.92);
    copingInst.setColorAt(i, tint);
  });
  copingInst.instanceMatrix.needsUpdate = true;
  if (copingInst.instanceColor) copingInst.instanceColor.needsUpdate = true;
  copingInst.computeBoundingSphere();
  scene.add(copingInst);

  // 4. Walkable Stairs, Stepped Cheek Walls & Mossy Terraces
  const mossCushionGeo = track(createFoliageDomeGeometry(0.45, 19));
  for (const col of WORLD_COLLIDERS) {
    if (col.kind === 'step' || col.kind === 'terrace') {
      const w = col.maxX - col.minX;
      const d = col.maxZ - col.minZ;
      const h = col.maxY - col.minY;
      const cx = (col.minX + col.maxX) * 0.5;
      const cz = (col.minZ + col.maxZ) * 0.5;
      const cy = col.minY + h * 0.5;

      const block = new THREE.Mesh(
        track(createChamferedBlockGeometry(w + 0.04, h, d + 0.04, 0.12, 0.045)),
        col.kind === 'step' ? archTrimMat : sandstoneMat,
      );
      block.position.set(cx, cy, cz);
      block.castShadow = true;
      block.receiveShadow = true;
      block.frustumCulled = false;
      scene.add(block);
      cameraObstructionMeshes.push(block);

      if (col.kind === 'step') {
        for (const sideZ of [col.minZ + 0.16, col.maxZ - 0.16]) {
          const curb = new THREE.Mesh(
            track(createChamferedBlockGeometry(w * 0.96, 0.14, 0.34, 0.06, 0.03)),
            weatheredStoneMat,
          );
          curb.position.set(cx, col.maxY + 0.04, sideZ);
          curb.frustumCulled = false;
          scene.add(curb);
        }
      }

      if (col.kind === 'terrace') {
        const mossPad = new THREE.Mesh(
          track(createChamferedBlockGeometry(w * 0.86, 0.07, d * 0.86, 0.35, 0.03)),
          track(
            applyPainterlyToonStyle(
              new THREE.MeshStandardMaterial({ color: 0x6f9436, roughness: 0.9 }),
              { coolShadowStrength: 0.38, rimStrength: 0.12, groundAoHeight: 0, celBlend: 0.35 },
            ),
          ),
        );
        mossPad.position.set(cx, col.maxY - 0.015, cz);
        mossPad.receiveShadow = true;
        mossPad.frustumCulled = false;
        scene.add(mossPad);

        for (let m = 0; m < 4; m++) {
          const puff = new THREE.Mesh(mossCushionGeo, mossMat);
          puff.position.set(
            col.minX + 0.4 + m * ((w - 0.8) / 3),
            col.maxY + 0.02,
            col.minZ + (m % 2 === 0 ? 0.28 : d - 0.28),
          );
          puff.scale.set(0.85, 0.35, 0.72);
          scene.add(puff);
        }
      }
    }
  }

  // 5. Custom GLSL Storybook Reflecting Pools & Lotus Clusters
  const lilyPositions: Array<[number, number, boolean]> = [
    [-3.4, -1.1, true],
    [-2.6, -1.7, false],
    [-1.4, -3.5, true],
    [1.8, -4.4, false],
    [2.5, -2.1, true],
    [0.8, -0.4, false],
    [-7.8, -5.2, true],
    [-9.2, -4.5, false],
    [-6.6, -8.8, true],
    [-10.4, -5.8, true],
  ];

  const waterUpdates: Array<(time: number) => void> = [];
  for (const p of POND_ZONES) {
    const w = p.maxX - p.minX;
    const d = p.maxZ - p.minZ;
    const cx = (p.minX + p.maxX) * 0.5;
    const cz = (p.minZ + p.maxZ) * 0.5;

    const pondPadRings: THREE.Vector3[] = [];
    lilyPositions.forEach(([lx, lz], idx) => {
      if (lx >= p.minX && lx <= p.maxX && lz >= p.minZ && lz <= p.maxZ) {
        const radius = 0.35 * (0.76 + (idx % 3) * 0.22);
        pondPadRings.push(new THREE.Vector3(lx - cx, lz - cz, radius));
      }
    });
    if (p.id === 'waterfall-pool') {
      pondPadRings.push(new THREE.Vector3(WATERFALL_SOURCE.x - 1.2 - cx, WATERFALL_SOURCE.z - cz, 1.45));
    }

    const waterMesh = createStorybookWater({
      width: w,
      depth: d,
      lilyPadPositions: pondPadRings,
      sunDirection,
    });
    waterMesh.position.set(cx, p.waterSurfaceY, cz);
    scene.add(waterMesh);
    if (typeof waterMesh.userData.update === 'function') {
      waterUpdates.push(waterMesh.userData.update as (time: number) => void);
    }
    if (typeof waterMesh.userData.dispose === 'function') {
      track({ dispose: waterMesh.userData.dispose as () => void });
    }
  }

  const lilyPadGeo = track(new THREE.CylinderGeometry(0.35, 0.35, 0.02, 16, 1, false, 0.25, Math.PI * 1.82));
  const lilyPadMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0x69983a, roughness: 0.72 }),
      { coolShadowStrength: 0.4, rimStrength: 0.2, groundAoHeight: 0.0, celBlend: 0.54 },
    ),
  );
  const lotusMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0xf496af, roughness: 0.52 }),
      { coolShadowStrength: 0.32, rimStrength: 0.3, groundAoHeight: 0.0, celBlend: 0.55 },
    ),
  );
  const lilyPads: THREE.Group[] = [];
  const petalGeo = track(new THREE.SphereGeometry(0.055, 8, 6));
  petalGeo.scale(0.65, 1.5, 0.45);
  lilyPositions.forEach(([lx, lz, hasLotus], idx) => {
    const lg = new THREE.Group();
    lg.position.set(lx, 0.032, lz);
    lg.rotation.y = idx * 1.1;
    const pad = new THREE.Mesh(lilyPadGeo, lilyPadMat);
    pad.scale.setScalar(0.76 + (idx % 3) * 0.22);
    lg.add(pad);

    if (hasLotus) {
      for (let p = 0; p < 6; p++) {
        const petal = new THREE.Mesh(petalGeo, lotusMat);
        const ang = (p / 6) * Math.PI * 2;
        petal.position.set(Math.cos(ang) * 0.045, 0.055, Math.sin(ang) * 0.045);
        petal.rotation.z = -Math.cos(ang) * 0.52;
        petal.rotation.x = Math.sin(ang) * 0.52;
        lg.add(petal);
      }
    }
    scene.add(lg);
    lilyPads.push(lg);
  });

  // 6. Sculpted Angular Stepped Limestone Waterfall Cliff & Monumental Upper Ruin Arch (Ref 6!)
  const cliffGroup = new THREE.Group();
  const cliffBluffGeoA = track(createSteppedCliffMassGeometry(5.8, 12.2, 5.2, 11));
  const cliffBluffGeoB = track(createSteppedCliffMassGeometry(3.8, 8.4, 3.6, 23));
  const boulderRockGeo = track(createFacetedBoulderGeometry(1.15, 0.85, 1.05, 37));

  const cliffMasses: Array<[number, number, number, number, number, number, number]> = [
    [-19.2, 5.6, -12.6, 1.25, 1.08, 1.12, 0.18],
    [-19.0, 5.8, -4.6, 1.22, 1.05, 1.08, -0.22],
    [-21.8, 6.9, -8.6, 1.32, 1.18, 1.45, 0.06],
    [-16.6, 4.4, -13.2, 0.82, 0.92, 0.85, 0.28],
    [-16.4, 4.2, -4.2, 0.82, 0.88, 0.84, -0.26],
  ];
  for (const [cx, cy, cz, sx, sy, sz, ry] of cliffMasses) {
    const crag = new THREE.Mesh(cliffBluffGeoA, cliffMat);
    crag.position.set(cx, cy, cz);
    crag.scale.set(sx, sy, sz);
    crag.rotation.y = ry;
    crag.castShadow = true;
    crag.receiveShadow = true;
    cliffGroup.add(crag);
    cameraObstructionMeshes.push(crag);
  }

  // Carved ruined limestone buttress piers framing the waterfall gorge (matching Ref 6!)
  const wfWallGeo = track(createChamferedBlockGeometry(2.2, 10.6, 2.4, 0.18, 0.06));
  const wfLeftWall = new THREE.Mesh(wfWallGeo, weatheredStoneMat);
  wfLeftWall.position.set(-15.5, 5.2, -4.9);
  const wfRightWall = new THREE.Mesh(wfWallGeo, weatheredStoneMat);
  wfRightWall.position.set(-15.5, 5.2, -12.1);
  cliffGroup.add(wfLeftWall, wfRightWall);

  // Monumental ancient ruined arch curving directly OVER the waterfall cascade!
  const wfArchInfo = createStoneArchGeometry(9.2, 4.4, 2.3, 4.9);
  track(wfArchInfo.geo);
  const wfArch = new THREE.Mesh(wfArchInfo.geo, sandstoneMat);
  wfArch.position.set(-15.5, 9.6, -8.5);
  wfArch.rotation.y = Math.PI * 0.5;
  cliffGroup.add(wfArch);

  const wfArchRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(wfArchInfo.radius + 0.14, 0.13, 8, 24, Math.PI)),
    archTrimMat,
  );
  wfArchRim.position.set(-14.35, 9.6 + wfArchInfo.springY, -8.5);
  wfArchRim.rotation.y = Math.PI * 0.5;
  cliffGroup.add(wfArchRim);

  // Stepped mid-slope limestone shelves & angular plunge-pool boulders
  const midLedges: Array<[number, number, number, number, number, number]> = [
    [-14.8, 1.4, -3.5, 0.72, 0.55, 0.68],
    [-14.7, 1.9, -13.2, 0.82, 0.65, 0.78],
    [-14.6, 5.1, -12.2, 0.58, 0.72, 0.56],
    [-14.6, 4.8, -4.8, 0.58, 0.68, 0.58],
  ];
  for (const [lx, ly, lz, sx, sy, sz] of midLedges) {
    const ledge = new THREE.Mesh(cliffBluffGeoB, cliffMat);
    ledge.position.set(lx, ly, lz);
    ledge.scale.set(sx, sy, sz);
    ledge.rotation.set(0.04, lx * 0.35, -0.04);
    cliffGroup.add(ledge);
  }

  const boulderSpots: Array<[number, number, number, number]> = [
    [-13.8, 0.48, -3.4, 0.94],
    [-14.0, 0.78, -12.3, 1.15],
    [-13.4, 0.42, -13.6, 0.82],
    [-13.7, 0.52, -5.0, 0.78],
    [-13.9, 0.58, -11.0, 0.88],
    [-6.2, 0.34, -11.7, 0.64],
  ];
  for (const [rx, ry, rz, rs] of boulderSpots) {
    const rock = new THREE.Mesh(boulderRockGeo, cliffMat);
    rock.position.set(rx, ry, rz);
    rock.scale.set(rs * 1.16, rs * 0.78, rs);
    rock.rotation.y = rx * 1.3;
    cliffGroup.add(rock);
  }

  // Lush overhanging moss & fern canopy crowning the cliff & sluice arch
  const cliffCanopyPuff = track(createFoliageDomeGeometry(1.45, 41));
  const cliffMossSpots: Array<[number, number, number, number]> = [
    [-15.8, 14.4, -11.4, 1.3],
    [-15.2, 14.8, -8.5, 1.2],
    [-15.7, 14.3, -5.6, 1.25],
    [-18.8, 13.8, -11.2, 1.6],
    [-19.0, 13.7, -5.8, 1.5],
    [-14.8, 10.6, -12.6, 0.9],
    [-14.8, 10.4, -4.4, 0.9],
  ];
  for (const [mx, my, mz, ms] of cliffMossSpots) {
    const mossMound = new THREE.Mesh(cliffCanopyPuff, foliageVertexMat);
    mossMound.position.set(mx, my, mz);
    mossMound.scale.set(ms * 1.2, ms * 0.72, ms * 1.1);
    mossMound.rotation.y = mz * 0.4;
    cliffGroup.add(mossMound);
  }
  cliffGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.frustumCulled = false;
    }
  });
  scene.add(cliffGroup);
  cameraObstructionMeshes.push(wfLeftWall, wfRightWall, wfArch);

  // Wide Two-Layer Frothy Waterfall Cascade
  const wfOuterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.waterfallMap,
      emissive: 0x6ec9dd,
      emissiveIntensity: 0.34,
      roughness: 0.2,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    }),
  );
  const wfOuterGeo = track(new THREE.CylinderGeometry(3.8, 4.35, 11.4, 22, 6, true, -0.44, 0.88));
  const waterfallOuter = new THREE.Mesh(wfOuterGeo, wfOuterMat);
  waterfallOuter.position.set(-16.1, 5.6, -8.5);
  waterfallOuter.rotation.y = Math.PI * 0.5;
  scene.add(waterfallOuter);

  const wfCoreMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf4fcff,
      map: textures.waterfallMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const wfCoreGeo = track(new THREE.CylinderGeometry(3.75, 4.15, 11.3, 18, 4, true, -0.26, 0.52));
  const waterfallCore = new THREE.Mesh(wfCoreGeo, wfCoreMat);
  waterfallCore.position.set(-15.9, 5.55, -8.5);
  waterfallCore.rotation.y = Math.PI * 0.5;
  scene.add(waterfallCore);

  // Soft feathered mist spray sprites at waterfall plunge base (no hard spherical bubbles!)
  const mistPuffGeo = track(new THREE.PlaneGeometry(3.2, 2.2));
  const mistMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.mistSpriteMap,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const mistPuffs: THREE.Mesh[] = [];
  for (let m = 0; m < 7; m++) {
    const puff = new THREE.Mesh(mistPuffGeo, mistMat);
    const spread = (m - 3) * 0.72;
    puff.position.set(
      WATERFALL_SOURCE.x - 0.5 + (m % 2) * 0.45,
      0.55 + (m % 3) * 0.34,
      WATERFALL_SOURCE.z + spread,
    );
    puff.rotation.y = Math.PI * 0.35 + (m % 2) * 0.25;
    scene.add(puff);
    mistPuffs.push(puff);
  }

  // 7. Helper for Leafy Vine Garlands & Wind-Swayed Hanging Vine Strips on Arches
  const leafBladeGeo = track(new THREE.CircleGeometry(0.12, 5));
  leafBladeGeo.scale(0.7, 1.4, 1);
  const vineLeafTransforms: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: number; sunny: boolean }> = [];

  // Tapered multi-segment hanging ribbon strip geometry (uv.y = 1 at anchor top -> 0 at hanging tip)
  const vineStripGeo = track(new THREE.PlaneGeometry(0.28, 1.0, 2, 10));
  vineStripGeo.translate(0, -0.5, 0);
  const vsPos = vineStripGeo.attributes.position;
  const vsUv = vineStripGeo.attributes.uv;
  for (let i = 0; i < vsPos.count; i++) {
    const v = vsUv.getY(i); // 1 top -> 0 bottom
    const taper = 0.28 + 0.72 * Math.sin(v * Math.PI * 0.85 + 0.25);
    vsPos.setX(i, vsPos.getX(i) * taper + Math.sin(v * Math.PI * 2.2) * 0.04);
    vsPos.setZ(i, Math.cos(v * Math.PI * 2.5) * 0.035);
  }
  vineStripGeo.computeVertexNormals();

  const addVineStrip = (
    parent: THREE.Object3D,
    px: number,
    py: number,
    pz: number,
    len: number,
    rotY = 0,
  ) => {
    const strip = new THREE.Mesh(vineStripGeo, vineStripMat);
    strip.position.set(px, py, pz);
    strip.scale.set(0.8 + rand() * 0.45, len, 1);
    strip.rotation.y = rotY;
    parent.add(strip);
  };

  const addLeafyVine = (
    parent: THREE.Object3D,
    points: THREE.Vector3[],
    leafCount: number,
    worldOffsetX: number,
    worldOffsetZ: number,
    rotY: number,
    worldOffsetY = 0,
  ) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const tube = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 10, 0.036, 5, false)), vineStemMat);
    parent.add(tube);

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    for (let l = 1; l <= leafCount; l++) {
      const t = l / (leafCount + 0.5);
      const pt = curve.getPoint(t);
      const lx = pt.x * cosY + pt.z * sinY + worldOffsetX;
      const lz = -pt.x * sinY + pt.z * cosY + worldOffsetZ;
      vineLeafTransforms.push({
        pos: new THREE.Vector3(
          lx + (rand() - 0.5) * 0.14,
          pt.y + worldOffsetY + (rand() - 0.5) * 0.08,
          lz + (rand() - 0.5) * 0.14,
        ),
        rot: new THREE.Euler((rand() - 0.5) * 1.1, rand() * Math.PI * 2, (rand() - 0.5) * 1.1),
        scale: 0.85 + rand() * 0.78,
        sunny: rand() > 0.42,
      });
    }
  };

  // Add lush hanging vines & wind-swayed vine strips framing the waterfall sluice arch (Ref 6!)
  addLeafyVine(
    cliffGroup,
    [
      new THREE.Vector3(-14.3, 12.8, -10.5),
      new THREE.Vector3(-14.1, 10.6, -10.3),
      new THREE.Vector3(-14.2, 8.2, -10.4),
    ],
    18,
    0,
    0,
    0,
  );
  addLeafyVine(
    cliffGroup,
    [
      new THREE.Vector3(-14.3, 12.6, -6.5),
      new THREE.Vector3(-14.0, 10.4, -6.7),
      new THREE.Vector3(-14.2, 8.4, -6.6),
    ],
    16,
    0,
    0,
    0,
  );
  addVineStrip(cliffGroup, -14.15, 13.3, -9.8, 3.6, 0.4);
  addVineStrip(cliffGroup, -14.15, 13.4, -7.2, 3.2, -0.3);
  addVineStrip(cliffGroup, -14.2, 13.6, -8.5, 2.5, 0.15);

  // 8. Sculpted Monumental Ruined Arches & Viaducts (Ref 1, 3, 4, 5)
  const buildCompositeArchway = (
    x: number,
    z: number,
    rotY: number,
    span: number,
    height: number,
    thickness: number,
    includeTopBalustrade = true,
  ): THREE.Group => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotY;

    const pierW = 1.72;
    const pierH = height * 0.48;
    const archWallH = height * 0.52;

    const plinthGeo = track(createChamferedBlockGeometry(pierW + 0.38, 0.54, thickness + 0.38, 0.16, 0.05));
    const pierGeo = track(createChamferedBlockGeometry(pierW, pierH - 0.46, thickness, 0.18, 0.06));
    const bandGeo = track(createChamferedBlockGeometry(pierW + 0.18, 0.22, thickness + 0.18, 0.14, 0.035));
    const capGeo = track(createChamferedBlockGeometry(pierW + 0.36, 0.34, thickness + 0.36, 0.16, 0.05));

    [-1, 1].forEach((side) => {
      const px = side * (span * 0.5 - pierW * 0.5);

      const plinth = new THREE.Mesh(plinthGeo, weatheredStoneMat);
      plinth.position.set(px, 0.27, 0);
      plinth.castShadow = true;
      plinth.receiveShadow = true;

      const pier = new THREE.Mesh(pierGeo, sandstoneMat);
      pier.position.set(px, 0.5 + (pierH - 0.46) * 0.5, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;

      const midBand = new THREE.Mesh(bandGeo, weatheredStoneMat);
      midBand.position.set(px, pierH * 0.56, 0);

      const cap = new THREE.Mesh(capGeo, archTrimMat);
      cap.position.set(px, pierH, 0);
      cap.castShadow = true;

      group.add(plinth, pier, midBand, cap);
      cameraObstructionMeshes.push(plinth, pier, cap);
    });

    const { geo: archGeo, radius, springY } = createStoneArchGeometry(span, archWallH, thickness, archWallH);
    track(archGeo);
    const archMesh = new THREE.Mesh(archGeo, sandstoneMat);
    archMesh.position.set(0, pierH, 0);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    group.add(archMesh);
    cameraObstructionMeshes.push(archMesh);

    const voussoirGeo = track(new THREE.TorusGeometry(radius + 0.14, 0.13, 8, 24, Math.PI));
    const keystoneGeo = track(createChamferedBlockGeometry(0.46, 0.64, thickness + 0.24, 0.08, 0.03));
    for (const faceZ of [-thickness * 0.48, thickness * 0.48]) {
      const rim = new THREE.Mesh(voussoirGeo, archTrimMat);
      rim.position.set(0, pierH + springY, faceZ);
      group.add(rim);
    }
    const keystone = new THREE.Mesh(keystoneGeo, archTrimMat);
    keystone.position.set(0, pierH + springY + radius + 0.14, 0);
    group.add(keystone);

    const cornice = new THREE.Mesh(
      track(createChamferedBlockGeometry(span + 0.42, 0.34, thickness + 0.34, 0.12, 0.045)),
      weatheredStoneMat,
    );
    cornice.position.set(0, height, 0);
    cornice.castShadow = true;
    group.add(cornice);
    cameraObstructionMeshes.push(cornice);

    for (let m = 0; m < 4; m++) {
      const mp = new THREE.Mesh(mossCushionGeo, mossMat);
      mp.position.set(-span * 0.34 + m * (span * 0.23), height + 0.18, (m % 2 === 0 ? 1 : -1) * thickness * 0.22);
      mp.scale.set(1.1 + (m % 2) * 0.3, 0.36, 0.72);
      group.add(mp);
    }

    if (includeTopBalustrade) {
      const postGeo = track(createChamferedBlockGeometry(0.28, 0.78, 0.28, 0.08, 0.03));
      const railGeo = track(createChamferedBlockGeometry(span * 0.42, 0.18, 0.36, 0.06, 0.03));
      for (let bx = -span * 0.42; bx <= span * 0.42; bx += 1.08) {
        if (bx > span * 0.15 && bx < span * 0.26) continue;
        const post = new THREE.Mesh(postGeo, weatheredStoneMat);
        post.position.set(bx, height + 0.56, thickness * 0.34);
        group.add(post);
      }
      const leftRail = new THREE.Mesh(railGeo, archTrimMat);
      leftRail.position.set(-span * 0.23, height + 0.98, thickness * 0.34);
      const rightRail = new THREE.Mesh(railGeo, archTrimMat);
      rightRail.position.set(span * 0.24, height + 0.98, thickness * 0.34);
      rightRail.scale.x = 0.75;
      group.add(leftRail, rightRail);
    } else {
      const crownGeo = track(createChamferedBlockGeometry(1.4, 0.52, thickness * 0.85, 0.1, 0.04));
      [-span * 0.32, span * 0.28].forEach((bx, idx) => {
        const crown = new THREE.Mesh(crownGeo, weatheredStoneMat);
        crown.position.set(bx, height + 0.36, 0);
        crown.scale.set(1.0 + idx * 0.2, 0.85 + idx * 0.4, 1);
        group.add(crown);
      });
    }

    const tOff = thickness * 0.52;
    addLeafyVine(
      group,
      [
        new THREE.Vector3(-span * 0.24, height * 0.96, tOff),
        new THREE.Vector3(-span * 0.21, height * 0.74, tOff + 0.12),
        new THREE.Vector3(-span * 0.24, height * 0.52, tOff + 0.04),
      ],
      14,
      x,
      z,
      rotY,
    );
    addLeafyVine(
      group,
      [
        new THREE.Vector3(span * 0.18, height * 0.98, tOff),
        new THREE.Vector3(span * 0.2, height * 0.8, tOff + 0.1),
        new THREE.Vector3(span * 0.17, height * 0.64, tOff + 0.02),
      ],
      10,
      x,
      z,
      rotY,
    );
    // Swaying ribbon vine strips draping directly inside the arch soffit & faces
    addVineStrip(group, -span * 0.14, height * 0.96, tOff * 0.86, height * 0.28, 0.2);
    addVineStrip(group, span * 0.04, pierH + springY + radius * 0.92, tOff * 0.35, height * 0.22, -0.35);
    addVineStrip(group, span * 0.25, height * 0.95, tOff * 0.88, height * 0.25, 0.1);

    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
      }
    });
    scene.add(group);
    return group;
  };

  // Grand Northern Twin-Arch Viaduct Bridge
  buildCompositeArchway(-4.7, -18.0, 0, 9.6, 11.2, 2.2, true);
  buildCompositeArchway(4.7, -18.0, 0, 9.6, 11.2, 2.2, true);

  // Ruined Upper Second-Tier Aqueduct Archway rising gracefully behind the viaduct (matching Ref 4!)
  const upperTier = new THREE.Group();
  upperTier.position.set(0, 11.8, -22.5);
  const utPierGeo = track(createChamferedBlockGeometry(1.35, 3.8, 1.65, 0.15, 0.05));
  [-4.4, 0, 4.4].forEach((px) => {
    const p = new THREE.Mesh(utPierGeo, weatheredStoneMat);
    p.position.set(px, 1.9, 0);
    upperTier.add(p);
  });
  const utArchInfo = createStoneArchGeometry(4.8, 2.8, 1.65, 3.2);
  track(utArchInfo.geo);
  [-2.2, 2.2].forEach((ax) => {
    const a = new THREE.Mesh(utArchInfo.geo, sandstoneMat);
    a.position.set(ax, 3.6, 0);
    upperTier.add(a);
  });
  const utCornice = new THREE.Mesh(
    track(createChamferedBlockGeometry(10.6, 0.34, 1.9, 0.1, 0.04)),
    archTrimMat,
  );
  utCornice.position.set(0, 6.85, 0);
  upperTier.add(utCornice);
  upperTier.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.frustumCulled = false;
  });
  scene.add(upperTier);
  cameraObstructionMeshes.push(upperTier);

  // Ruined Multi-Tiered Watchtower on East Viaduct End (matching Ref 4)
  const towerGroup = new THREE.Group();
  towerGroup.position.set(12.2, 0, -17.8);
  const twPlinth = new THREE.Mesh(
    track(createChamferedBlockGeometry(4.9, 2.2, 4.9, 0.22, 0.08)),
    weatheredStoneMat,
  );
  twPlinth.position.y = 1.1;
  const twLower = new THREE.Mesh(
    track(createChamferedBlockGeometry(4.3, 6.8, 4.3, 0.2, 0.08)),
    sandstoneMat,
  );
  twLower.position.y = 5.5;
  const twMidBand = new THREE.Mesh(
    track(createChamferedBlockGeometry(4.6, 0.42, 4.6, 0.18, 0.05)),
    archTrimMat,
  );
  twMidBand.position.y = 9.0;
  const twUpper = new THREE.Mesh(
    track(createChamferedBlockGeometry(3.85, 5.2, 3.85, 0.2, 0.07)),
    sandstoneMat,
  );
  twUpper.position.y = 11.7;
  const darkAlcoveMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0x38485c, roughness: 0.95 }),
      { coolShadowStrength: 0.5, rimStrength: 0.08, groundAoHeight: 0.0, celBlend: 0.45 },
    ),
  );
  const alcove = new THREE.Mesh(track(new THREE.CylinderGeometry(0.85, 0.85, 0.28, 12)), darkAlcoveMat);
  alcove.rotation.x = Math.PI * 0.5;
  alcove.position.set(0, 12.1, 1.88);
  const alcoveLower = new THREE.Mesh(track(new THREE.BoxGeometry(1.7, 2.0, 0.28)), darkAlcoveMat);
  alcoveLower.position.set(0, 11.1, 1.88);
  const merlonGeo = track(createChamferedBlockGeometry(1.15, 1.25, 1.05, 0.12, 0.04));
  const merlon1 = new THREE.Mesh(merlonGeo, weatheredStoneMat);
  merlon1.position.set(-1.15, 14.8, 1.15);
  const merlon2 = new THREE.Mesh(merlonGeo, weatheredStoneMat);
  merlon2.position.set(1.1, 14.6, -1.1);
  merlon2.scale.y = 1.35;
  const twMoss = new THREE.Mesh(cliffCanopyPuff, foliageVertexMat);
  twMoss.position.set(-0.4, 14.4, 0.4);
  twMoss.scale.set(0.95, 0.45, 0.85);
  towerGroup.add(twPlinth, twLower, twMidBand, twUpper, alcove, alcoveLower, merlon1, merlon2, twMoss);
  towerGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.frustumCulled = false;
  });
  scene.add(towerGroup);
  cameraObstructionMeshes.push(twPlinth, twLower, twUpper);

  // Western Colonnade Arches, Eastern Terrace Back Arch, Southern Garden Entrance
  buildCompositeArchway(-13.3, 5.5, Math.PI / 2, 6.4, 6.8, 1.5, false);
  buildCompositeArchway(-13.3, 11.1, Math.PI / 2, 6.4, 6.8, 1.5, false);
  buildCompositeArchway(18.5, -0.3, Math.PI / 2, 9.2, 8.6, 1.6, false);
  buildCompositeArchway(0, 17.2, 0, 11.8, 7.4, 1.6, false);

  // Sculpted Broken Mossy Courtyard Pillar (Ref 1 foreground pillar)
  const brokenPillarGroup = new THREE.Group();
  brokenPillarGroup.position.set(-7.1, 0, 3.9);
  const pPlinth = new THREE.Mesh(
    track(createChamferedBlockGeometry(1.58, 0.52, 1.58, 0.22, 0.05)),
    weatheredStoneMat,
  );
  pPlinth.position.y = 0.26;
  const pBaseMolding = new THREE.Mesh(
    track(createChamferedBlockGeometry(1.32, 0.24, 1.32, 0.2, 0.04)),
    archTrimMat,
  );
  pBaseMolding.position.y = 0.62;
  const pShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.54, 0.59, 2.55, 14)), sandstoneMat);
  pShaft.position.y = 1.98;
  pShaft.castShadow = true;
  pShaft.receiveShadow = true;
  const pBrokenTop = new THREE.Mesh(
    track(createChamferedBlockGeometry(1.12, 0.36, 1.05, 0.32, 0.05)),
    weatheredStoneMat,
  );
  pBrokenTop.position.set(0.04, 3.32, -0.03);
  pBrokenTop.rotation.set(0.08, 0.4, -0.06);
  const pMossCap = new THREE.Mesh(mossCushionGeo, mossMat);
  pMossCap.position.set(-0.06, 3.52, 0.05);
  pMossCap.scale.set(1.12, 0.45, 1.02);
  brokenPillarGroup.add(pPlinth, pBaseMolding, pShaft, pBrokenTop, pMossCap);
  brokenPillarGroup.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) obj.frustumCulled = false;
  });
  scene.add(brokenPillarGroup);
  cameraObstructionMeshes.push(pPlinth, pShaft);

  // Fallen weathered architectural stone ruins & moss pedestals nestled along the courtyard (Ref 4 & 5)
  const fallenBlockGeo = track(createChamferedBlockGeometry(1.25, 0.42, 0.68, 0.14, 0.04));
  const fallenSpecs: Array<[number, number, number, number]> = [
    [6.6, 0.14, -4.6, 0.45],
    [-6.2, 0.12, 5.2, -0.35],
    [8.2, 0.15, 5.4, 0.72],
    [-11.2, 0.12, 1.1, 0.2],
  ];
  for (const [fx, fy, fz, frot] of fallenSpecs) {
    const fb = new THREE.Mesh(fallenBlockGeo, weatheredStoneMat);
    fb.position.set(fx, fy, fz);
    fb.rotation.set(0.05, frot, -0.08);
    scene.add(fb);
  }

  // 9. Distant Rolling Valley Mountains with Gradient Misty Haze & Far Roman Aqueduct (Ref 3 & 4)
  const mountainVertexMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.0,
      }),
      { coolShadowStrength: 0.44, rimStrength: 0.18, groundAoHeight: 0.0, celBlend: 0.4, painterlyVariation: 0.05 },
    ),
  );

  const ridgeNearGeo = track(createMountainRidgeGeometry(false));
  const ridgeFarGeo = track(createMountainRidgeGeometry(true));
  const ridgeSpecs: Array<[number, number, number, number, number, boolean]> = [
    [-54, -64, 24, 1.4, 0.95, false],
    [-16, -72, 20, 1.6, 0.85, true],
    [26, -66, 26, 1.5, 0.95, false],
    [60, -52, 22, 1.35, 0.9, true],
    [-66, 8, 18, 1.2, 1.1, false],
    [64, 14, 19, 1.25, 1.1, true],
  ];
  for (const [rx, rz, ryScale, sx, sz, light] of ridgeSpecs) {
    const ridge = new THREE.Mesh(light ? ridgeFarGeo : ridgeNearGeo, mountainVertexMat);
    ridge.position.set(rx, -4.0, rz);
    ridge.scale.set(sx, ryScale / 28, sz);
    ridge.frustumCulled = false;
    scene.add(ridge);
  }

  // Far Aqueduct Bridge Silhouette across the sunlit mist valley
  const distArchInfo = createStoneArchGeometry(10.8, 6.2, 2.2, 6.4);
  track(distArchInfo.geo);
  const distPierGeo = track(createChamferedBlockGeometry(2.35, 16.5, 2.35, 0.18, 0.05));
  for (let dx = -21.6; dx <= 21.6; dx += 10.8) {
    const distPier = new THREE.Mesh(distPierGeo, distantRuinMat);
    distPier.position.set(dx, 2.6, -46);
    distPier.frustumCulled = false;
    scene.add(distPier);
  }
  for (let ax = -16.2; ax <= 16.2; ax += 10.8) {
    const distArch = new THREE.Mesh(distArchInfo.geo, distantRuinMat);
    distArch.position.set(ax, 10.6, -46);
    distArch.frustumCulled = false;
    scene.add(distArch);
  }

  // 10. Soft Diagonal Sunbeam Light Shafts
  const sunbeamMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.sunbeamMap,
      color: 0xffe9a8,
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const sunbeamGeo = track(new THREE.PlaneGeometry(5.5, 22));
  const beamSpots: Array<[number, number, number, number]> = [
    [-4.8, 7.5, -13.5, 0.25],
    [4.4, 7.5, -13.0, -0.15],
    [-1.5, 6.8, -3.5, 0.1],
    [7.2, 7.0, 2.0, -0.3],
  ];
  const sunbeams: THREE.Mesh[] = [];
  for (const [bx, by, bz, ry] of beamSpots) {
    const beam = new THREE.Mesh(sunbeamGeo, sunbeamMat);
    beam.position.set(bx, by, bz);
    beam.rotation.set(0.28, ry, 0.42);
    scene.add(beam);
    sunbeams.push(beam);
  }

  // 11. Sinuous Gnarled Trees with Painterly Wind-Fluttering Leaf-Card Canopies
  const sharedLeafTexture = track(createLeafClusterTexture());
  const canopyUpdates: Array<(time: number) => void> = [];

  const buildGnarledTree = (tx: number, tz: number, scale: number, seed: number): THREE.Group => {
    const tree = new THREE.Group();
    tree.position.set(tx, 0, tz);
    tree.scale.setScalar(scale);

    // Sinuous multi-bend S-curve trunk
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.06, 0),
      new THREE.Vector3(Math.sin(seed) * 0.34, 1.05, Math.cos(seed) * 0.24),
      new THREE.Vector3(-Math.sin(seed * 0.8) * 0.22, 2.15, Math.sin(seed * 1.3) * 0.2),
      new THREE.Vector3(Math.sin(seed + 1.1) * 0.18, 3.05, Math.cos(seed + 0.9) * 0.16),
    ]);
    const trunk = new THREE.Mesh(track(new THREE.TubeGeometry(trunkCurve, 14, 0.31, 9, false)), barkMat);
    trunk.castShadow = true;
    tree.add(trunk);

    // Splayed gnarled buttress roots
    for (let r = 0; r < 4; r++) {
      const rang = seed + r * ((Math.PI * 2) / 4);
      const rootCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(rang) * 0.15, 0.58, Math.sin(rang) * 0.15),
        new THREE.Vector3(Math.cos(rang) * 0.52, 0.12, Math.sin(rang) * 0.52),
        new THREE.Vector3(Math.cos(rang) * 0.86, -0.09, Math.sin(rang) * 0.86),
      ]);
      tree.add(new THREE.Mesh(track(new THREE.TubeGeometry(rootCurve, 7, 0.12, 6, false)), barkMat));
    }

    // Sweeping organic limbs
    const limbTargets: Array<[number, number, number]> = [
      [-1.38, 3.92, 0.65],
      [1.32, 4.02, -0.52],
      [0.2, 4.55, 0.68],
      [-0.48, 4.25, -0.82],
    ];
    for (const [lx, ly, lz] of limbTargets) {
      const limbCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.sin(seed + 1.1) * 0.18, 2.55, Math.cos(seed + 0.9) * 0.16),
        new THREE.Vector3(lx * 0.52, 3.35, lz * 0.52),
        new THREE.Vector3(lx, ly, lz),
      ]);
      tree.add(new THREE.Mesh(track(new THREE.TubeGeometry(limbCurve, 7, 0.13, 6, false)), barkMat));
    }

    // Layered billowing Ghibli leaf-card crowns around the crown & limb tips
    const canopySpecs: Array<[number, number, number, number, number, number]> = [
      [0.08, 4.48, 0.05, 1.98, 78, 1.48],
      [-1.12, 3.98, 0.48, 1.42, 48, 1.28],
      [1.08, 4.08, -0.38, 1.44, 48, 1.28],
      [0.05, 4.92, -0.42, 1.36, 44, 1.24],
    ];
    canopySpecs.forEach(([cx, cy, cz, rad, cards, cardSize], idx) => {
      const canopy = createPainterlyTreeCanopy({
        radius: rad,
        cardCount: cards,
        cardSize,
        sunDirection,
        sharedLeafTexture,
        seed: seed * 10 + idx + 1,
      });
      canopy.position.set(cx, cy, cz);
      canopy.scale.set(1.08, 0.88, 1.04);
      tree.add(canopy);
      if (typeof canopy.userData.update === 'function') {
        canopyUpdates.push(canopy.userData.update as (time: number) => void);
      }
      if (typeof canopy.userData.dispose === 'function') {
        track({ dispose: canopy.userData.dispose as () => void });
      }
    });

    scene.add(tree);
    return tree;
  };

  buildGnarledTree(8.0, 12.0, 1.16, 1.2);
  buildGnarledTree(-9.2, 13.4, 1.22, 2.7);
  buildGnarledTree(12.0, -10.0, 1.08, 0.5);
  buildGnarledTree(-16.5, 16.5, 1.35, 3.4);
  buildGnarledTree(16.8, 12.5, 1.28, 4.1);
  buildGnarledTree(15.6, -11.5, 1.22, 5.0);

  // 12. Instanced Hanging Vine Leaves
  if (vineLeafTransforms.length > 0) {
    const vineLeafInst = new THREE.InstancedMesh(leafBladeGeo, vineLeafMat, vineLeafTransforms.length);
    vineLeafTransforms.forEach((v, i) => {
      dummy.position.copy(v.pos);
      dummy.rotation.copy(v.rot);
      dummy.scale.setScalar(v.scale);
      dummy.updateMatrix();
      vineLeafInst.setMatrixAt(i, dummy.matrix);
      tint.setHex(v.sunny ? 0x99bd42 : 0x56822b);
      vineLeafInst.setColorAt(i, tint);
    });
    vineLeafInst.instanceMatrix.needsUpdate = true;
    if (vineLeafInst.instanceColor) vineLeafInst.instanceColor.needsUpdate = true;
    vineLeafInst.computeBoundingSphere();
    scene.add(vineLeafInst);
  }

  // 13. Painterly Leaf-Card Shrubs, Broad-Leaf Ruin Ferns, Curved Grass Tufts & Wildflowers
  const shrubSpots: Array<[number, number, number]> = [
    [-6.2, 3.3, 1.1],
    [-7.9, 4.4, 0.9],
    [-12.6, 2.2, 1.3],
    [-12.4, 8.8, 1.2],
    [-12.8, -3.2, 1.4],
    [-5.6, -6.5, 1.0],
    [4.9, -6.4, 1.1],
    [6.8, 11.4, 1.3],
    [9.1, 12.6, 1.0],
    [-8.4, 12.6, 1.2],
    [13.2, -5.2, 1.1],
    [13.8, 4.8, 1.25],
    [-4.2, 16.5, 1.35],
    [4.4, 16.6, 1.25],
    [7.8, -1.6, 0.85],
    [7.9, 2.4, 0.92],
  ];
  shrubSpots.forEach(([sx, sz, ss], i) => {
    const bush = createPainterlyBush({
      radiusX: 0.78 * ss,
      radiusY: 0.56 * ss,
      radiusZ: 0.76 * ss,
      cardCount: 28,
      hasBlossoms: i % 2 === 0,
      sunDirection,
      sharedLeafTexture,
      seed: 200 + i,
    });
    bush.position.set(sx, -0.04, sz);
    bush.rotation.y = i * 0.9;
    scene.add(bush);
    if (typeof bush.userData.update === 'function') {
      canopyUpdates.push(bush.userData.update as (time: number) => void);
    }
    if (typeof bush.userData.dispose === 'function') {
      track({ dispose: bush.userData.dispose as () => void });
    }
  });

  // Broad-Leaf Ruin Fern Clusters (crossed alpha cards around pillar, pond banks & cliff boulders)
  const fernQuadGeo = track(new THREE.PlaneGeometry(0.75, 0.75));
  fernQuadGeo.translate(0, 0.36, 0);
  const fernLocations: Array<[number, number, number]> = [
    [-6.1, 4.2, 1.1],
    [-7.8, 3.2, 0.95],
    [-13.0, -3.5, 1.2],
    [-12.9, -11.5, 1.15],
    [-5.3, -2.5, 0.9],
    [5.0, -6.1, 1.0],
    [5.2, 1.7, 0.95],
    [-8.6, 12.1, 1.15],
    [7.2, 11.2, 1.1],
    [8.2, -3.0, 1.0],
    [8.2, 3.3, 1.0],
    [-12.2, 6.2, 1.1],
    [-12.2, 11.6, 1.05],
  ];
  const fernInst = new THREE.InstancedMesh(fernQuadGeo, fernCardMat, fernLocations.length * 2);
  let fni = 0;
  fernLocations.forEach(([fx, fz, fs], i) => {
    for (let c = 0; c < 2; c++) {
      dummy.position.set(fx, -0.04, fz);
      dummy.rotation.set(0.18, i * 0.8 + c * (Math.PI * 0.5), 0);
      dummy.scale.setScalar(fs);
      dummy.updateMatrix();
      fernInst.setMatrixAt(fni, dummy.matrix);
      tint.setHex(i % 2 === 0 ? 0xaed458 : 0x8cb842);
      fernInst.setColorAt(fni, tint);
      fni += 1;
    }
  });
  fernInst.instanceMatrix.needsUpdate = true;
  if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
  fernInst.computeBoundingSphere();
  scene.add(fernInst);

  // Dense Wind-Animated Instanced Grass Carpet matching tree foliage & painterly meadow colors
  const isMeadowSpot = (gx: number, gz: number): boolean => {
    if (Math.hypot(gx, gz) > 23.2) return false;
    // Exclude ponds + stone coping rims
    if (gx > -5.7 && gx < 4.9 && gz > -6.6 && gz < 2.1) return false;
    if (gx > -14.8 && gx < -4.7 && gz > -12.0 && gz < -2.4) return false;
    // Exclude central limestone courtyard & walkways
    if (Math.abs(gx) < 4.45 && gz > -11.8 && gz < 14.6) return false;
    if (gx >= -6.3 && gx <= 8.2 && gz >= -7.6 && gz <= 2.9) return false;
    // Exclude north overlook plinth & eastern stairs/terrace
    if (gx > -3.1 && gx < 3.5 && gz > -12.1 && gz < -7.5) return false;
    if (gx > 8.1 && gx < 19.6 && gz > -6.1 && gz < 5.6) return false;
    // Exclude waterfall cliff bluff footprint & solid ruin piers
    if (gx < -13.3 && gz > -16.0 && gz < -3.2) return false;
    for (const col of WORLD_COLLIDERS) {
      if (col.walkableTop) continue;
      if (gx >= col.minX - 0.35 && gx <= col.maxX + 0.35 && gz >= col.minZ - 0.35 && gz <= col.maxZ + 0.35) {
        return false;
      }
    }
    return true;
  };

  const grassCarpet = createInstancedMeadowGrass({
    count: 2000,
    areaSize: 48,
    center: new THREE.Vector3(0, -0.045, 0),
    isValidSpot: isMeadowSpot,
  });
  scene.add(grassCarpet);
  if (typeof grassCarpet.userData.dispose === 'function') {
    track({ dispose: grassCarpet.userData.dispose as () => void });
  }

  // Wildflowers (violet-bluebells, coral-pink, golden buttercups) scattered across grassy clearings
  const flowerGeo = track(new THREE.OctahedronGeometry(0.085, 1));
  const flowerMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 }),
      {
        coolShadowStrength: 0.34,
        rimStrength: 0.28,
        groundAoHeight: 0.0,
        celBlend: 0.5,
        windMode: 'grass',
        windTimeUniform,
      },
    ),
  );
  const flowerCount = 140;
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerColors = [0x6e98ea, 0xf082a6, 0xf8db58];
  let fi = 0;
  for (let a = 0; a < 950 && fi < flowerCount; a++) {
    const ang = a * 2.399963;
    const rad = 4.2 + Math.sqrt(a / 950) * 18.8;
    const fx = Math.cos(ang) * rad;
    const fz = Math.sin(ang) * rad;
    if (!isMeadowSpot(fx, fz)) continue;
    dummy.position.set(fx, 0.18, fz);
    dummy.rotation.set(0.2, a, 0.1);
    dummy.scale.set(1.05, 0.52, 1.05);
    dummy.updateMatrix();
    flowerInst.setMatrixAt(fi, dummy.matrix);
    tint.setHex(flowerColors[fi % flowerColors.length]);
    flowerInst.setColorAt(fi, tint);
    fi += 1;
  }
  flowerInst.count = fi;
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  flowerInst.computeBoundingSphere();
  scene.add(flowerInst);

  // 14. Carved Red Cube Stones (Beveled cubes + contact shadow + target ring)
  const stoneShape = new THREE.Shape();
  const sHalf = STONE_SIZE * 0.44;
  const rCorner = 0.06;
  stoneShape.moveTo(-sHalf + rCorner, -sHalf);
  stoneShape.lineTo(sHalf - rCorner, -sHalf);
  stoneShape.quadraticCurveTo(sHalf, -sHalf, sHalf, -sHalf + rCorner);
  stoneShape.lineTo(sHalf, sHalf - rCorner);
  stoneShape.quadraticCurveTo(sHalf, sHalf, sHalf - rCorner, sHalf);
  stoneShape.lineTo(-sHalf + rCorner, sHalf);
  stoneShape.quadraticCurveTo(-sHalf, sHalf, -sHalf, sHalf - rCorner);
  stoneShape.lineTo(-sHalf, -sHalf + rCorner);
  stoneShape.quadraticCurveTo(-sHalf, -sHalf, -sHalf + rCorner, -sHalf);

  const stoneCubeGeo = track(
    new THREE.ExtrudeGeometry(stoneShape, {
      depth: STONE_SIZE * 0.88,
      bevelEnabled: true,
      bevelThickness: 0.058,
      bevelSize: 0.058,
      bevelSegments: 2,
    }),
  );
  stoneCubeGeo.center();
  stoneCubeGeo.computeBoundingBox();
  if (stoneCubeGeo.boundingBox) {
    const size = new THREE.Vector3();
    stoneCubeGeo.boundingBox.getSize(size);
    stoneCubeGeo.scale(STONE_SIZE / size.x, STONE_SIZE / size.y, STONE_SIZE / size.z);
    stoneCubeGeo.translate(0, STONE_SIZE * 0.5, 0);
  }

  const posAttr = stoneCubeGeo.attributes.position;
  const normAttr = stoneCubeGeo.attributes.normal;
  const uvAttr = stoneCubeGeo.attributes.uv;
  for (let v = 0; v < posAttr.count; v++) {
    const px = posAttr.getX(v);
    const py = posAttr.getY(v) - STONE_SIZE * 0.5;
    const pz = posAttr.getZ(v);
    const nx = Math.abs(normAttr.getX(v));
    const ny = Math.abs(normAttr.getY(v));
    const nz = Math.abs(normAttr.getZ(v));
    if (ny >= nx && ny >= nz) uvAttr.setXY(v, px / STONE_SIZE + 0.5, pz / STONE_SIZE + 0.5);
    else if (nx >= nz) uvAttr.setXY(v, pz / STONE_SIZE + 0.5, py / STONE_SIZE + 0.5);
    else uvAttr.setXY(v, px / STONE_SIZE + 0.5, py / STONE_SIZE + 0.5);
  }
  uvAttr.needsUpdate = true;

  const redStoneMat = track(
    applyPainterlyToonStyle(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.redStoneMap,
        bumpMap: textures.redStoneBump,
        bumpScale: 0.05,
        roughness: 0.62,
        metalness: 0.04,
      }),
      { coolShadowStrength: 0.34, rimStrength: 0.34, groundAoHeight: 0.25, celBlend: 0.42 },
    ),
  );

  const ringGeo = track(new THREE.RingGeometry(0.58, 0.72, 28));
  ringGeo.rotateX(-Math.PI / 2);

  const stoneVisuals = new Map<string, StoneVisual>();
  for (const id of stoneIds) {
    const group = new THREE.Group();
    const cubeMatInstance = track(redStoneMat.clone());
    applyPainterlyToonStyle(cubeMatInstance, {
      coolShadowStrength: 0.34,
      rimStrength: 0.34,
      groundAoHeight: 0.25,
      celBlend: 0.42,
    });
    const cubeMesh = new THREE.Mesh(stoneCubeGeo, cubeMatInstance);
    cubeMesh.castShadow = true;
    cubeMesh.receiveShadow = true;
    group.add(cubeMesh);

    const highlightMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffd56b,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      }),
    );
    const highlightRing = new THREE.Mesh(ringGeo, highlightMat);
    highlightRing.position.y = 0.02;
    group.add(highlightRing);

    scene.add(group);
    stoneVisuals.set(id, { id, group, cubeMesh, highlightRing });
  }

  // 15. Placement Preview Ghost Cube
  const placementGhost = new THREE.Group();
  const ghostGeo = track(new THREE.BoxGeometry(STONE_SIZE * 0.99, STONE_SIZE * 0.99, STONE_SIZE * 0.99));
  ghostGeo.translate(0, STONE_SIZE * 0.5, 0);
  const placementGhostMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffe28a,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  placementGhost.add(new THREE.Mesh(ghostGeo, placementGhostMat));

  const wireGeo = track(new THREE.EdgesGeometry(ghostGeo));
  const placementWireMat = track(
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    }),
  );
  placementGhost.add(new THREE.LineSegments(wireGeo, placementWireMat));
  placementGhost.visible = false;
  scene.add(placementGhost);

  // 16. Soaring White Sanctuary Birds high near the Viaduct Arches (Ref 4!)
  const birdWingGeo = track(new THREE.PlaneGeometry(0.42, 0.14));
  birdWingGeo.translate(0.21, 0, 0);
  const birdMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xfbf9f4,
      side: THREE.DoubleSide,
    }),
  );
  const birds: Array<{
    group: THREE.Group;
    leftWing: THREE.Mesh;
    rightWing: THREE.Mesh;
    radius: number;
    speed: number;
    phase: number;
    baseY: number;
  }> = [];
  for (let b = 0; b < 4; b++) {
    const bg = new THREE.Group();
    const lw = new THREE.Mesh(birdWingGeo, birdMat);
    lw.rotation.x = Math.PI * 0.5;
    const rw = new THREE.Mesh(birdWingGeo, birdMat);
    rw.rotation.x = Math.PI * 0.5;
    rw.scale.x = -1;
    bg.add(lw, rw);
    scene.add(bg);
    birds.push({
      group: bg,
      leftWing: lw,
      rightWing: rw,
      radius: 10 + b * 2.5,
      speed: 0.22 + b * 0.04,
      phase: b * 1.55,
      baseY: 16.5 + b * 1.6,
    });
  }

  // 17. Zero-GC Pooled Particle Ring Buffer (Sunlit Pollen + Waterfall Mist + Action Bursts)
  const MAX_PARTICLES = 96;
  const particleGeo = track(new THREE.IcosahedronGeometry(0.075, 0));
  const particleMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  const particleInst = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
  particleInst.frustumCulled = false;

  const pX = new Float32Array(MAX_PARTICLES);
  const pY = new Float32Array(MAX_PARTICLES);
  const pZ = new Float32Array(MAX_PARTICLES);
  const pVx = new Float32Array(MAX_PARTICLES);
  const pVy = new Float32Array(MAX_PARTICLES);
  const pVz = new Float32Array(MAX_PARTICLES);
  const pLife = new Float32Array(MAX_PARTICLES);
  const pMaxLife = new Float32Array(MAX_PARTICLES);
  const pSize = new Float32Array(MAX_PARTICLES);
  const pKind = new Uint8Array(MAX_PARTICLES);
  let burstCursor = 48;

  for (let i = 0; i < 48; i++) {
    const isMist = i < 18;
    pKind[i] = 0;
    pLife[i] = Math.random() * 5;
    pMaxLife[i] = 4 + Math.random() * 4;
    if (isMist) {
      pX[i] = WATERFALL_SOURCE.x + (Math.random() - 0.5) * 4.2;
      pY[i] = 0.2 + Math.random() * 2.4;
      pZ[i] = WATERFALL_SOURCE.z + (Math.random() - 0.5) * 4.4;
      pVx[i] = (Math.random() - 0.3) * 0.55;
      pVy[i] = 0.45 + Math.random() * 0.65;
      pVz[i] = (Math.random() - 0.5) * 0.55;
      pSize[i] = 1.6 + Math.random() * 1.4;
      tint.setHex(0xeaf8fc);
    } else {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 18;
      pX[i] = Math.cos(ang) * rad;
      pY[i] = 0.6 + Math.random() * 4.5;
      pZ[i] = Math.sin(ang) * rad;
      pVx[i] = (Math.random() - 0.5) * 0.28;
      pVy[i] = 0.08 + Math.random() * 0.16;
      pVz[i] = (Math.random() - 0.5) * 0.28;
      pSize[i] = 0.48 + Math.random() * 0.42;
      tint.setHex(0xfff1b0);
    }
    particleInst.setColorAt(i, tint);
  }
  for (let i = 48; i < MAX_PARTICLES; i++) {
    pKind[i] = 1;
    pLife[i] = 0;
    pMaxLife[i] = 1;
    tint.setHex(0xfff1b0);
    particleInst.setColorAt(i, tint);
  }
  if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
  scene.add(particleInst);

  const pDummy = new THREE.Object3D();
  const pColor = new THREE.Color();

  const spawnBurst: RuinsSceneAssets['spawnBurst'] = (x, y, z, colorHex, count, upward = 2.6) => {
    pColor.setHex(colorHex);
    for (let n = 0; n < count; n++) {
      const idx = burstCursor;
      burstCursor = 48 + ((burstCursor - 48 + 1) % (MAX_PARTICLES - 48));
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.1;
      pX[idx] = x + (Math.random() - 0.5) * 0.35;
      pY[idx] = y + Math.random() * 0.25;
      pZ[idx] = z + (Math.random() - 0.5) * 0.35;
      pVx[idx] = Math.cos(ang) * spd;
      pVy[idx] = upward * (0.6 + Math.random() * 0.7);
      pVz[idx] = Math.sin(ang) * spd;
      pMaxLife[idx] = 0.45 + Math.random() * 0.45;
      pLife[idx] = pMaxLife[idx];
      pSize[idx] = 0.65 + Math.random() * 0.55;
      particleInst.setColorAt(idx, pColor);
    }
    if (particleInst.instanceColor) particleInst.instanceColor.needsUpdate = true;
  };

  const update: RuinsSceneAssets['update'] = (dt, elapsed, playerPos) => {
    windTimeUniform.value = elapsed;
    if (typeof grassCarpet.userData.update === 'function') {
      (grassCarpet.userData.update as (time: number) => void)(elapsed);
    }
    for (let i = 0; i < canopyUpdates.length; i++) {
      canopyUpdates[i](elapsed);
    }
    textures.waterfallMap.offset.y = (elapsed * 1.2) % 1;
    for (let i = 0; i < waterUpdates.length; i++) {
      waterUpdates[i](elapsed);
    }

    for (let m = 0; m < mistPuffs.length; m++) {
      mistPuffs[m].position.y = 0.4 + (m % 3) * 0.25 + Math.sin(elapsed * 1.8 + m) * 0.08;
      mistPuffs[m].scale.setScalar(1 + Math.sin(elapsed * 2.3 + m * 0.8) * 0.08);
    }

    for (let i = 0; i < sunbeams.length; i++) {
      sunbeams[i].position.y = 7.1 + Math.sin(elapsed * 0.6 + i) * 0.15;
    }

    for (let i = 0; i < lilyPads.length; i++) {
      lilyPads[i].position.y = 0.032 + Math.sin(elapsed * 1.6 + i) * 0.006;
    }

    for (let b = 0; b < birds.length; b++) {
      const bird = birds[b];
      const ang = elapsed * bird.speed + bird.phase;
      bird.group.position.set(
        Math.cos(ang) * bird.radius,
        bird.baseY + Math.sin(elapsed * 1.1 + b) * 0.75,
        -16 + Math.sin(ang) * bird.radius * 0.65,
      );
      bird.group.rotation.y = -ang;
      const flap = Math.sin(elapsed * 5.2 + bird.phase * 2) * 0.45;
      bird.leftWing.rotation.z = flap;
      bird.rightWing.rotation.z = -flap;
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (pKind[i] === 0) {
        pLife[i] -= dt;
        pX[i] += pVx[i] * dt + Math.sin(elapsed + i) * 0.08 * dt;
        pY[i] += pVy[i] * dt;
        pZ[i] += pVz[i] * dt;

        if (pLife[i] <= 0) {
          pLife[i] = pMaxLife[i];
          if (i < 18) {
            pX[i] = WATERFALL_SOURCE.x + (Math.random() - 0.5) * 4.0;
            pY[i] = 0.15 + Math.random() * 1.0;
            pZ[i] = WATERFALL_SOURCE.z + (Math.random() - 0.5) * 4.0;
          } else {
            pX[i] = playerPos.x + (Math.random() - 0.5) * 26;
            pY[i] = 0.5 + Math.random() * 4.5;
            pZ[i] = playerPos.z + (Math.random() - 0.5) * 26;
          }
        }
        const alphaScale = Math.sin((pLife[i] / pMaxLife[i]) * Math.PI);
        pDummy.position.set(pX[i], pY[i], pZ[i]);
        pDummy.scale.setScalar(Math.max(0.01, pSize[i] * alphaScale));
      } else {
        if (pLife[i] > 0) {
          pLife[i] = Math.max(0, pLife[i] - dt);
          pVy[i] -= 5.8 * dt;
          pX[i] += pVx[i] * dt;
          pY[i] += pVy[i] * dt;
          pZ[i] += pVz[i] * dt;
          const t = pLife[i] / pMaxLife[i];
          pDummy.position.set(pX[i], pY[i], pZ[i]);
          pDummy.scale.setScalar(Math.max(0.001, pSize[i] * t));
        } else {
          pDummy.position.set(0, -50, 0);
          pDummy.scale.setScalar(0.001);
        }
      }
      pDummy.updateMatrix();
      particleInst.setMatrixAt(i, pDummy.matrix);
    }
    particleInst.instanceMatrix.needsUpdate = true;
  };

  return {
    environmentCollidersForCamera: cameraObstructionMeshes,
    stoneVisuals,
    placementGhost,
    placementGhostMat,
    placementWireMat,
    update,
    spawnBurst,
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };
}
