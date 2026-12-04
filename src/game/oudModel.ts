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
  tex.wrapT = THREE.ClampToEdgeWrapping;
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
 * Handcrafted stylized Syrian Oud (+Y neck up, +Z soundboard forward)
 * matching the reference illustrations: ribbed pear-shaped bowl, spruce face,
 * carved soundhole rosette, dark pickguard, bridge, angled pegbox & 10 pegs.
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

  // 1. Sculpted pear-shaped soundbox bowl (back half along -Z)
  const bowlProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -0.22),
    new THREE.Vector2(0.085, -0.205),
    new THREE.Vector2(0.155, -0.15),
    new THREE.Vector2(0.175, -0.06),
    new THREE.Vector2(0.152, 0.05),
    new THREE.Vector2(0.095, 0.14),
    new THREE.Vector2(0.036, 0.21),
    new THREE.Vector2(0.0, 0.22),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlProfile, 22, Math.PI, Math.PI);
  bowlGeo.scale(1.02, 1.0, 0.92);
  const bowl = new THREE.Mesh(bowlGeo, bowlMat);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  oudGroup.add(bowl);

  // 2. Pear-shaped spruce soundboard face (at Z = 0 facing +Z)
  const faceShape = new THREE.Shape();
  faceShape.moveTo(0, -0.22);
  faceShape.bezierCurveTo(0.145, -0.22, 0.178, -0.12, 0.174, -0.04);
  faceShape.bezierCurveTo(0.168, 0.06, 0.095, 0.15, 0.036, 0.22);
  faceShape.lineTo(-0.036, 0.22);
  faceShape.bezierCurveTo(-0.095, 0.15, -0.168, 0.06, -0.174, -0.04);
  faceShape.bezierCurveTo(-0.178, -0.12, -0.145, -0.22, 0, -0.22);

  const soundboardGeo = new THREE.ShapeGeometry(faceShape, 20);
  const soundboard = new THREE.Mesh(soundboardGeo, spruceMat);
  soundboard.position.set(0, 0, 0.002);
  soundboard.castShadow = true;
  soundboard.receiveShadow = true;
  oudGroup.add(soundboard);

  // Edge binding rim around soundboard
  const rimGeo = new THREE.ExtrudeGeometry(faceShape, {
    depth: 0.012,
    bevelEnabled: false,
    curveSegments: 18,
  });
  const rim = new THREE.Mesh(rimGeo, trimMat);
  rim.position.set(0, 0, -0.01);
  oudGroup.add(rim);

  // 3. Soundholes (main center rosette + upper accent ring) & dark teardrop pickguard (raqma)
  const rosetteBg = new THREE.Mesh(new THREE.CircleGeometry(0.044, 20), darkWoodMat);
  rosetteBg.position.set(0, 0.035, 0.004);
  oudGroup.add(rosetteBg);

  const rosetteRing = new THREE.Mesh(new THREE.RingGeometry(0.036, 0.049, 20), trimMat);
  rosetteRing.position.set(0, 0.035, 0.005);
  oudGroup.add(rosetteRing);

  const innerFiligree = new THREE.Mesh(new THREE.RingGeometry(0.015, 0.023, 14), trimMat);
  innerFiligree.position.set(0, 0.035, 0.0055);
  oudGroup.add(innerFiligree);

  // Teardrop pickguard below main soundhole (matches reference photo!)
  const guard = new THREE.Mesh(new THREE.CircleGeometry(0.046, 16), darkWoodMat);
  guard.scale.set(1.18, 0.85, 1);
  guard.position.set(0.01, -0.055, 0.0045);
  oudGroup.add(guard);

  // Bridge / tailpiece near bottom of soundboard
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.016, 0.012), darkWoodMat);
  bridge.position.set(0, -0.14, 0.006);
  oudGroup.add(bridge);

  // 4. Neck & Fretboard (unfretted dark ebony fingerboard extending up to y = 0.44)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.034, 0.24, 12), bowlMat);
  neck.scale.set(1.05, 1.0, 0.68);
  neck.position.set(0, 0.32, -0.008);
  neck.castShadow = true;
  oudGroup.add(neck);

  const fingerboard = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.008), darkWoodMat);
  fingerboard.position.set(0, 0.32, 0.004);
  oudGroup.add(fingerboard);

  // 5. Angled Pegbox (bent back ~28 degrees like authentic Arabic/Syrian oud) + 10 tuning pegs
  const pegboxGroup = new THREE.Group();
  pegboxGroup.position.set(0, 0.44, 0.0);
  pegboxGroup.rotation.x = -0.52;
  oudGroup.add(pegboxGroup);

  const pegboxBody = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.145, 0.030), darkWoodMat);
  pegboxBody.position.set(0, 0.068, -0.006);
  pegboxBody.castShadow = true;
  pegboxGroup.add(pegboxBody);

  const pegShaftGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.095, 6);
  pegShaftGeo.rotateZ(Math.PI * 0.5);
  const pegKnobGeo = new THREE.SphereGeometry(0.010, 8, 6);

  for (let p = 0; p < 5; p++) {
    const py = 0.025 + p * 0.023;
    const shaft = new THREE.Mesh(pegShaftGeo, darkWoodMat);
    shaft.position.set(0, py, -0.006);
    pegboxGroup.add(shaft);

    for (const side of [-1, 1] as const) {
      const knob = new THREE.Mesh(pegKnobGeo, darkWoodMat);
      knob.scale.set(0.85, 1.25, 0.75);
      knob.position.set(side * 0.052, py, -0.006);
      pegboxGroup.add(knob);
    }
  }

  // 6. Crisp Oud Strings fanning from bridge up to nut
  const stringMat = new THREE.MeshBasicMaterial({ color: 0xeee5cc });
  const stringGeo = new THREE.CylinderGeometry(0.0011, 0.0011, 0.58, 4);
  for (let s = -4; s <= 4; s++) {
    const str = new THREE.Mesh(stringGeo, stringMat);
    str.position.set(s * 0.0052, 0.148, 0.011);
    oudGroup.add(str);
  }

  oudGroup.scale.setScalar(1.32);
  return oudGroup;
}
