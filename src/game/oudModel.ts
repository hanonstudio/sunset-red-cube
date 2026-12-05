import * as THREE from 'three';
import { applyPainterlyToonStyle } from './shaders';

function createOudBowlTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7c4521';
    ctx.fillRect(0, 0, 256, 256);

    // Classic Syrian oud ribbed walnut/mahogany stripes with light maple fillets
    const ribs = 16;
    const ribW = 256 / ribs;
    for (let i = 0; i < ribs; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#743d1c' : '#8a4c25';
      ctx.fillRect(i * ribW, 0, ribW, 256);
      ctx.fillStyle = '#c89b68';
      ctx.fillRect(i * ribW, 0, 1.5, 256);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSoundboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#dfc08b');
    grad.addColorStop(0.5, '#d5af74');
    grad.addColorStop(1, '#c89e60');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle vertical spruce wood grain lines
    ctx.strokeStyle = 'rgba(130, 86, 40, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 4; x < 256; x += 6) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + Math.sin(x * 0.2) * 2, 256);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Slim, flat-backed modern Syrian Oud (+Y neck up, +Z spruce soundboard forward):
 * - Flat-backed teardrop body (~0.08 units total thickness) so it rests cleanly on lap
 * - Carved soundhole rosette, twin upper rosettes, dark raqma pickguard, bridge & 9 strings
 * - Sleek neck & backward-bent pegbox (-Z away from strings) with 10 tuning pegs
 */
export function createProceduralOudModel(): THREE.Group {
  const oudGroup = new THREE.Group();
  const bowlTex = createOudBowlTexture();
  const spruceTex = createSoundboardTexture();

  const toonOpts = {
    coolShadowStrength: 0.44,
    rimStrength: 0.24,
    groundAoHeight: 0,
    celBlend: 0.54,
    painterlyVariation: 0.04,
  };

  const bowlMat = applyPainterlyToonStyle(
    new THREE.MeshStandardMaterial({
      map: bowlTex,
      roughness: 0.44,
      metalness: 0.05,
    }),
    toonOpts,
  );

  const spruceMat = applyPainterlyToonStyle(
    new THREE.MeshStandardMaterial({
      map: spruceTex,
      roughness: 0.56,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    toonOpts,
  );

  const darkWoodMat = applyPainterlyToonStyle(
    new THREE.MeshStandardMaterial({
      color: 0x3b1f12,
      roughness: 0.52,
      metalness: 0.05,
    }),
    toonOpts,
  );

  const trimMat = applyPainterlyToonStyle(
    new THREE.MeshStandardMaterial({
      color: 0xc2935b,
      roughness: 0.5,
    }),
    toonOpts,
  );

  // Teardrop silhouette in XY
  const faceShape = new THREE.Shape();
  faceShape.moveTo(0, -0.21);
  faceShape.bezierCurveTo(0.138, -0.21, 0.168, -0.115, 0.165, -0.04);
  faceShape.bezierCurveTo(0.160, 0.055, 0.088, 0.135, 0.032, 0.195);
  faceShape.lineTo(-0.032, 0.195);
  faceShape.bezierCurveTo(-0.088, 0.135, -0.160, 0.055, -0.165, -0.04);
  faceShape.bezierCurveTo(-0.168, -0.115, -0.138, -0.21, 0, -0.21);

  // 1. Slim, completely flat-backed teardrop body (at scale 1.18 -> ~0.08 units thick)
  const slimBodyGeo = new THREE.ExtrudeGeometry(faceShape, {
    depth: 0.056,
    bevelEnabled: false,
    curveSegments: 24,
  });
  // Normalize UVs smoothly so walnut rib stripes run evenly across flat back & sides
  const bPos = slimBodyGeo.attributes.position;
  const bUv = slimBodyGeo.attributes.uv;
  for (let i = 0; i < bPos.count; i++) {
    bUv.setXY(i, (bPos.getX(i) + 0.18) * 3.0, (bPos.getY(i) + 0.22) * 2.4);
  }
  bUv.needsUpdate = true;

  const slimBody = new THREE.Mesh(slimBodyGeo, bowlMat);
  slimBody.position.set(0, 0, -0.062);
  slimBody.castShadow = true;
  slimBody.receiveShadow = true;
  oudGroup.add(slimBody);

  // Subtle maple edge binding rim framing the soundboard
  const rimGeo = new THREE.ExtrudeGeometry(faceShape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 24,
  });
  const rim = new THREE.Mesh(rimGeo, trimMat);
  rim.position.set(0, 0, -0.008);
  oudGroup.add(rim);

  // 2. Flat spruce soundboard face at +Z (completely flush front face)
  const soundboardGeo = new THREE.ShapeGeometry(faceShape, 24);
  const sbPos = soundboardGeo.attributes.position;
  const sbUv = soundboardGeo.attributes.uv;
  for (let i = 0; i < sbPos.count; i++) {
    sbUv.setXY(i, (sbPos.getX(i) + 0.17) * 2.9, (sbPos.getY(i) + 0.21) * 2.4);
  }
  sbUv.needsUpdate = true;

  const soundboard = new THREE.Mesh(soundboardGeo, spruceMat);
  soundboard.position.set(0, 0, 0.004);
  soundboard.castShadow = true;
  soundboard.receiveShadow = true;
  oudGroup.add(soundboard);

  // 3. Soundholes (main center rosette + twin upper accent rosettes) & dark teardrop pickguard (raqma)
  const rosetteBg = new THREE.Mesh(new THREE.CircleGeometry(0.042, 20), darkWoodMat);
  rosetteBg.position.set(0, 0.028, 0.0052);
  oudGroup.add(rosetteBg);

  const rosetteRing = new THREE.Mesh(new THREE.RingGeometry(0.034, 0.047, 20), trimMat);
  rosetteRing.position.set(0, 0.028, 0.006);
  oudGroup.add(rosetteRing);

  const innerFiligree = new THREE.Mesh(new THREE.RingGeometry(0.014, 0.022, 14), trimMat);
  innerFiligree.position.set(0, 0.028, 0.0065);
  oudGroup.add(innerFiligree);

  for (const side of [-1, 1] as const) {
    const smallHoleBg = new THREE.Mesh(new THREE.CircleGeometry(0.016, 14), darkWoodMat);
    smallHoleBg.position.set(side * 0.052, 0.088, 0.0052);
    oudGroup.add(smallHoleBg);

    const smallHoleRing = new THREE.Mesh(new THREE.RingGeometry(0.013, 0.019, 14), trimMat);
    smallHoleRing.position.set(side * 0.052, 0.088, 0.006);
    oudGroup.add(smallHoleRing);
  }

  const guard = new THREE.Mesh(new THREE.CircleGeometry(0.044, 16), darkWoodMat);
  guard.scale.set(1.18, 0.85, 1);
  guard.position.set(0.008, -0.052, 0.0056);
  oudGroup.add(guard);

  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.015, 0.010), darkWoodMat);
  bridge.position.set(0, -0.135, 0.0075);
  oudGroup.add(bridge);

  // 4. Sleek Flat-Backed Neck & Ebony Fingerboard (y = 0.195 .. 0.425)
  const neckBack = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.235, 0.024), bowlMat);
  neckBack.position.set(0, 0.308, -0.012);
  neckBack.castShadow = true;
  oudGroup.add(neckBack);

  const fingerboard = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.235, 0.008), darkWoodMat);
  fingerboard.position.set(0, 0.308, 0.003);
  oudGroup.add(fingerboard);

  // 5. Pegbox bent cleanly BACKWARD (-Z) away from the strings + 10 tuning pegs
  const pegboxGroup = new THREE.Group();
  pegboxGroup.position.set(0, 0.422, -0.002);
  pegboxGroup.rotation.x = -0.82; // Bends -47 deg cleanly backward (-Z) away from strings
  oudGroup.add(pegboxGroup);

  const pegboxBody = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.135, 0.026), darkWoodMat);
  pegboxBody.position.set(0, 0.064, -0.006);
  pegboxBody.castShadow = true;
  pegboxGroup.add(pegboxBody);

  const pegShaftGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 0.092, 6);
  pegShaftGeo.rotateZ(Math.PI * 0.5);
  const pegKnobGeo = new THREE.SphereGeometry(0.0095, 8, 6);

  for (let p = 0; p < 5; p++) {
    const py = 0.022 + p * 0.022;
    const shaft = new THREE.Mesh(pegShaftGeo, darkWoodMat);
    shaft.position.set(0, py, -0.006);
    pegboxGroup.add(shaft);

    for (const side of [-1, 1] as const) {
      const knob = new THREE.Mesh(pegKnobGeo, darkWoodMat);
      knob.scale.set(0.85, 1.25, 0.75);
      knob.position.set(side * 0.050, py, -0.006);
      pegboxGroup.add(knob);
    }
  }

  // 6. Crisp Oud Strings fanning from bridge up to nut
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xeee5cc });
  const stringGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 0.555, 4);
  for (let s = -4; s <= 4; s++) {
    const str = new THREE.Mesh(stringGeo, stringMat);
    str.position.set(s * 0.005, 0.142, 0.011);
    oudGroup.add(str);
  }

  oudGroup.userData.textures = [bowlTex, spruceTex];
  oudGroup.scale.setScalar(1.18);
  return oudGroup;
}
