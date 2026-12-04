import * as THREE from 'three';

export interface ProceduralTextureSet {
  sandstoneMap: THREE.CanvasTexture;
  sandstoneBump: THREE.CanvasTexture;
  rockStrataMap: THREE.CanvasTexture;
  rockStrataBump: THREE.CanvasTexture;
  meadowMap: THREE.CanvasTexture;
  meadowBump: THREE.CanvasTexture;
  redStoneMap: THREE.CanvasTexture;
  redStoneBump: THREE.CanvasTexture;
  waterCausticsMap: THREE.CanvasTexture;
  waterfallMap: THREE.CanvasTexture;
  mistSpriteMap: THREE.CanvasTexture;
  sunbeamMap: THREE.CanvasTexture;
  foliageCardMap: THREE.CanvasTexture;
  fernCardMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  skyDomeMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const anisotropy = Math.max(1, Math.min(8, maxAnisotropy));

  // 1. Hand-Painted Monumental Limestone Ashlar (Broad warm cream/beige washes, soft muted seams)
  const stoneColorCanvas = document.createElement('canvas');
  stoneColorCanvas.width = 512;
  stoneColorCanvas.height = 512;
  const sc = stoneColorCanvas.getContext('2d')!;

  const stoneBumpCanvas = document.createElement('canvas');
  stoneBumpCanvas.width = 512;
  stoneBumpCanvas.height = 512;
  const sb = stoneBumpCanvas.getContext('2d')!;

  const rand1 = makeSeededRandom(101);
  sc.fillStyle = '#bfb199';
  sc.fillRect(0, 0, 512, 512);
  sb.fillStyle = '#686868';
  sb.fillRect(0, 0, 512, 512);

  // Monumental 4-course large limestone blocks (broad, low-noise painterly surfaces per Art Bible §6)
  const rows = 4;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const cols = r % 2 === 0 ? 2 : 3;
    const offsetX = r % 2 === 0 ? 0 : 76;
    const colW = 512 / cols;
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + offsetX;
      const by = r * rowH;
      const warmShift = (rand1() - 0.5) * 16;
      const baseR = Math.round(234 + warmShift);
      const baseG = Math.round(218 + warmShift * 0.9);
      const baseB = Math.round(186 + warmShift * 0.75);

      const blockGrad = sc.createLinearGradient(bx, by, bx + colW, by + rowH);
      blockGrad.addColorStop(
        0,
        `rgb(${Math.min(255, baseR + 8)},${Math.min(255, baseG + 7)},${Math.min(255, baseB + 5)})`,
      );
      blockGrad.addColorStop(0.62, `rgb(${baseR},${baseG},${baseB})`);
      blockGrad.addColorStop(
        1,
        `rgb(${Math.max(0, baseR - 11)},${Math.max(0, baseG - 10)},${Math.max(0, baseB - 7)})`,
      );
      sc.fillStyle = blockGrad;
      sc.fillRect(bx + 2, by + 2, colW - 4, rowH - 4);

      // Broad soft watercolor washes across each block
      for (let w = 0; w < 6; w++) {
        const wx = bx + 16 + rand1() * Math.max(12, colW - 40);
        const wy = by + 16 + rand1() * (rowH - 32);
        const wr = 24 + rand1() * 34;
        const wg = sc.createRadialGradient(wx, wy, 2, wx, wy, wr);
        wg.addColorStop(
          0,
          rand1() > 0.48 ? 'rgba(255, 248, 232, 0.14)' : 'rgba(138, 128, 114, 0.10)',
        );
        wg.addColorStop(1, 'rgba(0,0,0,0)');
        sc.fillStyle = wg;
        sc.beginPath();
        sc.arc(wx, wy, wr, 0, Math.PI * 2);
        sc.fill();
      }

      // Soft top highlight & subtle mortar shadow
      sc.fillStyle = 'rgba(255, 250, 238, 0.25)';
      sc.fillRect(bx + 2, by + 2, colW - 4, 2.5);
      sc.fillStyle = 'rgba(84, 96, 114, 0.15)';
      sc.fillRect(bx + 2, by + rowH - 4, colW - 4, 2);

      const bVal = Math.round(176 + (rand1() - 0.5) * 20);
      sb.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      sb.fillRect(bx + 2, by + 2, colW - 4, rowH - 4);
    }
  }

  // Soft olive-moss bloom & delicate weathering hairline cracks
  for (let i = 0; i < 36; i++) {
    const x = rand1() * 512;
    const y = rand1() * 512;
    const r = 18 + rand1() * 34;
    const mg = sc.createRadialGradient(x, y, 2, x, y, r);
    mg.addColorStop(0, `rgba(116, 148, 62, ${0.10 + rand1() * 0.10})`);
    mg.addColorStop(1, 'rgba(116, 148, 62, 0)');
    sc.fillStyle = mg;
    sc.beginPath();
    sc.arc(x, y, r, 0, Math.PI * 2);
    sc.fill();
  }

  sc.strokeStyle = 'rgba(84, 88, 96, 0.14)';
  sc.lineWidth = 1.1;
  for (let i = 0; i < 18; i++) {
    let cx = rand1() * 512;
    let cy = rand1() * 512;
    sc.beginPath();
    sc.moveTo(cx, cy);
    for (let s = 0; s < 3; s++) {
      cx += (rand1() - 0.5) * 34;
      cy += (rand1() - 0.5) * 22;
      sc.lineTo(cx, cy);
    }
    sc.stroke();
  }

  const sandstoneMap = new THREE.CanvasTexture(stoneColorCanvas);
  sandstoneMap.colorSpace = THREE.SRGBColorSpace;
  sandstoneMap.wrapS = sandstoneMap.wrapT = THREE.RepeatWrapping;
  sandstoneMap.anisotropy = anisotropy;

  const sandstoneBump = new THREE.CanvasTexture(stoneBumpCanvas);
  sandstoneBump.wrapS = sandstoneBump.wrapT = THREE.RepeatWrapping;
  sandstoneBump.anisotropy = anisotropy;

  // 1b. Broad Painterly Slate & Limestone Cliff Washes (matching Ref 6!)
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = 512;
  rockCanvas.height = 512;
  const rkc = rockCanvas.getContext('2d')!;

  const rockBumpCanvas = document.createElement('canvas');
  rockBumpCanvas.width = 512;
  rockBumpCanvas.height = 512;
  const rkb = rockBumpCanvas.getContext('2d')!;

  const randR = makeSeededRandom(909);
  const rkBg = rkc.createLinearGradient(0, 0, 0, 512);
  rkBg.addColorStop(0, '#cfc2ab');
  rkBg.addColorStop(0.45, '#b2aca2');
  rkBg.addColorStop(1, '#78889c');
  rkc.fillStyle = rkBg;
  rkc.fillRect(0, 0, 512, 512);
  rkb.fillStyle = '#808080';
  rkb.fillRect(0, 0, 512, 512);

  // Broad soft painted rock planes & moss washes (zero noisy dark stripes)
  for (let i = 0; i < 85; i++) {
    const x = randR() * 512;
    const y = randR() * 512;
    const rx = 28 + randR() * 75;
    const ry = 14 + randR() * 34;
    const tone = randR();
    const rg = rkc.createRadialGradient(x, y, 4, x, y, rx);
    if (tone < 0.36) {
      rg.addColorStop(0, `rgba(236, 222, 194, ${0.22 + randR() * 0.14})`);
      rg.addColorStop(1, 'rgba(236, 222, 194, 0)');
    } else if (tone < 0.76) {
      rg.addColorStop(0, `rgba(98, 118, 142, ${0.18 + randR() * 0.14})`);
      rg.addColorStop(1, 'rgba(98, 118, 142, 0)');
    } else {
      rg.addColorStop(0, `rgba(112, 146, 62, ${0.16 + randR() * 0.14})`);
      rg.addColorStop(1, 'rgba(112, 146, 62, 0)');
    }
    rkc.save();
    rkc.translate(x, y);
    rkc.scale(1, ry / rx);
    rkc.fillStyle = rg;
    rkc.beginPath();
    rkc.arc(0, 0, rx, 0, Math.PI * 2);
    rkc.fill();
    rkc.restore();

    const bv = Math.round(108 + randR() * 90);
    rkb.fillStyle = `rgba(${bv},${bv},${bv},0.22)`;
    rkb.fillRect(x - rx * 0.5, y - ry * 0.5, rx, ry);
  }
  rkc.strokeStyle = 'rgba(72, 86, 108, 0.22)';
  rkc.lineWidth = 1.4;
  for (let i = 0; i < 22; i++) {
    let cx = randR() * 512;
    let cy = randR() * 512;
    rkc.beginPath();
    rkc.moveTo(cx, cy);
    for (let s = 0; s < 4; s++) {
      cx += (randR() - 0.5) * 22;
      cy += 22 + randR() * 28;
      rkc.lineTo(cx, cy);
    }
    rkc.stroke();
  }

  const rockStrataMap = new THREE.CanvasTexture(rockCanvas);
  rockStrataMap.colorSpace = THREE.SRGBColorSpace;
  rockStrataMap.wrapS = rockStrataMap.wrapT = THREE.RepeatWrapping;
  rockStrataMap.anisotropy = anisotropy;

  const rockStrataBump = new THREE.CanvasTexture(rockBumpCanvas);
  rockStrataBump.wrapS = rockStrataBump.wrapT = THREE.RepeatWrapping;
  rockStrataBump.anisotropy = anisotropy;

  // 2. Velvety Painterly Meadow Grass (Ghibli sunlit chartreuse dapple + emerald undertones)
  const meadowCanvas = document.createElement('canvas');
  meadowCanvas.width = 512;
  meadowCanvas.height = 512;
  const mc = meadowCanvas.getContext('2d')!;

  const meadowBumpCanvas = document.createElement('canvas');
  meadowBumpCanvas.width = 512;
  meadowBumpCanvas.height = 512;
  const mb = meadowBumpCanvas.getContext('2d')!;

  const rand2 = makeSeededRandom(202);
  mc.fillStyle = '#799c3b';
  mc.fillRect(0, 0, 512, 512);
  mb.fillStyle = '#808080';
  mb.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 240; i++) {
    const x = rand2() * 512;
    const y = rand2() * 512;
    const r = 18 + rand2() * 46;
    const pick = rand2();
    const grad = mc.createRadialGradient(x, y, 2, x, y, r);
    if (pick < 0.36) {
      grad.addColorStop(0, 'rgba(182, 206, 78, 0.38)');
      grad.addColorStop(1, 'rgba(182, 206, 78, 0)');
    } else if (pick < 0.72) {
      grad.addColorStop(0, 'rgba(74, 114, 42, 0.36)');
      grad.addColorStop(1, 'rgba(74, 114, 42, 0)');
    } else {
      grad.addColorStop(0, 'rgba(210, 222, 102, 0.28)');
      grad.addColorStop(1, 'rgba(210, 222, 102, 0)');
    }
    mc.fillStyle = grad;
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) continue;
        mc.beginPath();
        mc.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        mc.fill();
      }
    }
  }

  for (let i = 0; i < 2400; i++) {
    const x = rand2() * 512;
    const y = rand2() * 512;
    const len = 6 + rand2() * 10;
    mc.strokeStyle =
      rand2() > 0.48 ? 'rgba(214, 228, 108, 0.28)' : 'rgba(54, 90, 34, 0.26)';
    mc.lineWidth = 1.6;
    mc.beginPath();
    mc.moveTo(x, y);
    mc.quadraticCurveTo(x + (rand2() - 0.5) * 4, y - len * 0.5, x + (rand2() - 0.5) * 7, y - len);
    mc.stroke();

    const bv = Math.round(115 + rand2() * 75);
    mb.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    mb.fillRect(x, y - 3, 2, 5);
  }

  const meadowMap = new THREE.CanvasTexture(meadowCanvas);
  meadowMap.colorSpace = THREE.SRGBColorSpace;
  meadowMap.wrapS = meadowMap.wrapT = THREE.RepeatWrapping;
  meadowMap.repeat.set(6, 6);
  meadowMap.anisotropy = anisotropy;

  const meadowBump = new THREE.CanvasTexture(meadowBumpCanvas);
  meadowBump.wrapS = meadowBump.wrapT = THREE.RepeatWrapping;
  meadowBump.repeat.set(6, 6);
  meadowBump.anisotropy = anisotropy;

  // 3. Carved Cinnabar-Terracotta Ruin Cube Stone (warm weathered relief + ancient glyph)
  const redCanvas = document.createElement('canvas');
  redCanvas.width = 256;
  redCanvas.height = 256;
  const rc = redCanvas.getContext('2d')!;

  const redBumpCanvas = document.createElement('canvas');
  redBumpCanvas.width = 256;
  redBumpCanvas.height = 256;
  const rb = redBumpCanvas.getContext('2d')!;

  const rand3 = makeSeededRandom(303);
  const redBg = rc.createRadialGradient(128, 114, 18, 128, 128, 165);
  redBg.addColorStop(0, '#dd5b48');
  redBg.addColorStop(0.68, '#c34034');
  redBg.addColorStop(1, '#982c23');
  rc.fillStyle = redBg;
  rc.fillRect(0, 0, 256, 256);
  rb.fillStyle = '#b4b4b4';
  rb.fillRect(0, 0, 256, 256);

  // Subtle carved stone brush grain
  for (let i = 0; i < 240; i++) {
    const x = rand3() * 256;
    const y = rand3() * 256;
    const w = 6 + rand3() * 18;
    const h = 3 + rand3() * 6;
    rc.fillStyle =
      rand3() > 0.45 ? 'rgba(244, 134, 98, 0.14)' : 'rgba(116, 26, 22, 0.14)';
    rc.fillRect(x, y, w, h);

    const bv = Math.round(125 + rand3() * 70);
    rb.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    rb.fillRect(x, y, w, h);
  }

  // Carved double bevel frame + circular solar rune + corner notches
  rc.strokeStyle = 'rgba(252, 206, 152, 0.5)';
  rc.lineWidth = 6;
  rc.strokeRect(16, 16, 224, 224);
  rc.strokeStyle = 'rgba(92, 22, 18, 0.52)';
  rc.lineWidth = 5;
  rc.strokeRect(24, 24, 208, 208);
  rc.strokeStyle = 'rgba(255, 214, 156, 0.46)';
  rc.lineWidth = 4;
  rc.strokeRect(64, 64, 128, 128);
  rc.beginPath();
  rc.arc(128, 128, 28, 0, Math.PI * 2);
  rc.stroke();
  rc.beginPath();
  rc.arc(128, 128, 10, 0, Math.PI * 2);
  rc.fillStyle = 'rgba(255, 220, 164, 0.42)';
  rc.fill();

  rb.strokeStyle = '#484848';
  rb.lineWidth = 8;
  rb.strokeRect(24, 24, 208, 208);
  rb.lineWidth = 5;
  rb.strokeRect(64, 64, 128, 128);
  rb.beginPath();
  rb.arc(128, 128, 28, 0, Math.PI * 2);
  rb.stroke();

  const redStoneMap = new THREE.CanvasTexture(redCanvas);
  redStoneMap.colorSpace = THREE.SRGBColorSpace;
  redStoneMap.anisotropy = anisotropy;

  const redStoneBump = new THREE.CanvasTexture(redBumpCanvas);
  redStoneBump.anisotropy = anisotropy;

  // 4. Shimmering Turquoise Water Caustics Texture (high-contrast bright caustic webs)
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = 256;
  waterCanvas.height = 256;
  const wtc = waterCanvas.getContext('2d')!;
  const randW = makeSeededRandom(606);

  wtc.fillStyle = '#185462';
  wtc.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 48; i++) {
    const cx = randW() * 256;
    const cy = randW() * 256;
    const rx = 16 + randW() * 28;
    const ry = 10 + randW() * 20;
    const ang = randW() * Math.PI;
    wtc.strokeStyle = `rgba(184, 245, 255, ${0.22 + randW() * 0.22})`;
    wtc.lineWidth = 2.4;
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        wtc.beginPath();
        wtc.ellipse(cx + ox, cy + oy, rx, ry, ang, 0, Math.PI * 2);
        wtc.stroke();
      }
    }
  }
  const waterCausticsMap = new THREE.CanvasTexture(waterCanvas);
  waterCausticsMap.colorSpace = THREE.SRGBColorSpace;
  waterCausticsMap.wrapS = waterCausticsMap.wrapT = THREE.RepeatWrapping;
  waterCausticsMap.repeat.set(3, 3);
  waterCausticsMap.anisotropy = anisotropy;

  // 5. Cascading Waterfall Foam Texture
  const wfCanvas = document.createElement('canvas');
  wfCanvas.width = 256;
  wfCanvas.height = 512;
  const wc = wfCanvas.getContext('2d')!;
  const rand4 = makeSeededRandom(404);
  const wfGrad = wc.createLinearGradient(0, 0, 256, 0);
  wfGrad.addColorStop(0, 'rgba(78, 174, 196, 0.22)');
  wfGrad.addColorStop(0.16, 'rgba(156, 228, 242, 0.90)');
  wfGrad.addColorStop(0.5, 'rgba(242, 253, 255, 0.98)');
  wfGrad.addColorStop(0.84, 'rgba(148, 222, 238, 0.90)');
  wfGrad.addColorStop(1, 'rgba(78, 174, 196, 0.22)');
  wc.fillStyle = wfGrad;
  wc.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 220; i++) {
    const x = 16 + rand4() * 224;
    const y = rand4() * 512;
    const w = 2 + rand4() * 11;
    const h = 48 + rand4() * 130;
    wc.fillStyle =
      rand4() > 0.3
        ? `rgba(255, 255, 255, ${0.28 + rand4() * 0.48})`
        : `rgba(74, 170, 194, ${0.18 + rand4() * 0.25})`;
    wc.fillRect(x, y, w, h);
    if (y + h > 512) wc.fillRect(x, y - 512, w, h);
  }

  const waterfallMap = new THREE.CanvasTexture(wfCanvas);
  waterfallMap.colorSpace = THREE.SRGBColorSpace;
  waterfallMap.wrapS = waterfallMap.wrapT = THREE.RepeatWrapping;
  waterfallMap.anisotropy = anisotropy;

  // 6. Soft Diagonal Sunbeam Shaft Texture
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 128;
  beamCanvas.height = 256;
  const bc = beamCanvas.getContext('2d')!;
  const beamHGrad = bc.createLinearGradient(0, 0, 128, 0);
  beamHGrad.addColorStop(0, 'rgba(255, 242, 188, 0)');
  beamHGrad.addColorStop(0.5, 'rgba(255, 244, 200, 1)');
  beamHGrad.addColorStop(1, 'rgba(255, 242, 188, 0)');
  bc.fillStyle = beamHGrad;
  bc.fillRect(0, 0, 128, 256);

  bc.globalCompositeOperation = 'destination-in';
  const beamVGrad = bc.createLinearGradient(0, 0, 0, 256);
  beamVGrad.addColorStop(0, 'rgba(255,255,255,0)');
  beamVGrad.addColorStop(0.2, 'rgba(255,255,255,0.65)');
  beamVGrad.addColorStop(0.85, 'rgba(255,255,255,0.35)');
  beamVGrad.addColorStop(1, 'rgba(255,255,255,0)');
  bc.fillStyle = beamVGrad;
  bc.fillRect(0, 0, 128, 256);

  const sunbeamMap = new THREE.CanvasTexture(beamCanvas);
  sunbeamMap.colorSpace = THREE.SRGBColorSpace;

  // 7. Painterly Ghibli Leaf-Cluster Foliage Card Texture (alpha-tested crispy leaf crowns!)
  const folCanvas = document.createElement('canvas');
  folCanvas.width = 256;
  folCanvas.height = 256;
  const fc = folCanvas.getContext('2d')!;
  const randF = makeSeededRandom(808);
  fc.clearRect(0, 0, 256, 256);

  // Build layered organic overlapping painted leaves around center (128, 128)
  for (let i = 0; i < 68; i++) {
    const a = randF() * Math.PI * 2;
    const dist = Math.pow(randF(), 0.65) * 86;
    const lx = 128 + Math.cos(a) * dist;
    const ly = 128 + Math.sin(a) * dist * 0.9;
    const rx = 14 + randF() * 18;
    const ry = 10 + randF() * 14;
    const rot = randF() * Math.PI;
    // Slight top-light / bottom-shade variation baked into crisp leaf values so vertex/instance colors stay vivid
    const lum = Math.round(170 + (1 - ly / 256) * 72 + (randF() - 0.5) * 24);
    const r = Math.min(255, Math.round(lum * 0.92));
    const g = Math.min(255, lum);
    const b = Math.min(255, Math.round(lum * 0.72));
    fc.save();
    fc.translate(lx, ly);
    fc.rotate(rot);
    fc.fillStyle = `rgb(${r},${g},${b})`;
    fc.beginPath();
    fc.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    fc.fill();
    fc.restore();
  }
  const foliageCardMap = new THREE.CanvasTexture(folCanvas);
  foliageCardMap.colorSpace = THREE.SRGBColorSpace;
  foliageCardMap.anisotropy = anisotropy;

  // 8. Broad-Leaf Ruin Fern / Shrub Frond Alpha Texture
  const fernCanvas = document.createElement('canvas');
  fernCanvas.width = 256;
  fernCanvas.height = 256;
  const frc = fernCanvas.getContext('2d')!;
  frc.clearRect(0, 0, 256, 256);

  const fronds = [
    { angle: -0.62, len: 170, width: 30, tone: '#789e38' },
    { angle: -0.28, len: 205, width: 34, tone: '#98be46' },
    { angle: 0.04, len: 220, width: 36, tone: '#a6cc4c' },
    { angle: 0.34, len: 198, width: 32, tone: '#88af3e' },
    { angle: 0.66, len: 162, width: 28, tone: '#688f30' },
  ];
  for (const fr of fronds) {
    frc.save();
    frc.translate(128, 246);
    frc.rotate(fr.angle);
    const fg = frc.createLinearGradient(0, 0, 0, -fr.len);
    fg.addColorStop(0, '#446824');
    fg.addColorStop(0.55, fr.tone);
    fg.addColorStop(1, '#cde062');
    frc.fillStyle = fg;
    frc.beginPath();
    frc.moveTo(0, 0);
    frc.quadraticCurveTo(-fr.width, -fr.len * 0.45, 0, -fr.len);
    frc.quadraticCurveTo(fr.width, -fr.len * 0.45, 0, 0);
    frc.fill();
    // Center leaf midrib highlight
    frc.strokeStyle = 'rgba(224, 238, 128, 0.45)';
    frc.lineWidth = 2;
    frc.beginPath();
    frc.moveTo(0, -6);
    frc.lineTo(0, -fr.len * 0.85);
    frc.stroke();
    frc.restore();
  }
  const fernCardMap = new THREE.CanvasTexture(fernCanvas);
  fernCardMap.colorSpace = THREE.SRGBColorSpace;
  fernCardMap.anisotropy = anisotropy;

  // 9. Soft Radial Contact Shadow Disc
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const shc = shadowCanvas.getContext('2d')!;
  const shGrad = shc.createRadialGradient(64, 64, 6, 64, 64, 60);
  shGrad.addColorStop(0, 'rgba(30, 46, 68, 0.72)');
  shGrad.addColorStop(0.55, 'rgba(42, 60, 86, 0.32)');
  shGrad.addColorStop(1, 'rgba(42, 60, 86, 0)');
  shc.fillStyle = shGrad;
  shc.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  // 9b. Soft Feathered Mist Cloud Sprite for Waterfall Spray
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = 128;
  mistCanvas.height = 128;
  const msc = mistCanvas.getContext('2d')!;
  const mGrad = msc.createRadialGradient(64, 64, 6, 64, 64, 60);
  mGrad.addColorStop(0, 'rgba(246, 253, 255, 0.72)');
  mGrad.addColorStop(0.45, 'rgba(224, 246, 252, 0.36)');
  mGrad.addColorStop(1, 'rgba(210, 240, 250, 0)');
  msc.fillStyle = mGrad;
  msc.fillRect(0, 0, 128, 128);
  const mistSpriteMap = new THREE.CanvasTexture(mistCanvas);
  mistSpriteMap.colorSpace = THREE.SRGBColorSpace;

  // 10. Ghibli-Inspired Vibrant Cerulean Sky Dome & Sculptural Cumulus Cloud Towers
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 1024;
  skyCanvas.height = 512;
  const skc = skyCanvas.getContext('2d')!;
  const skyGrad = skc.createLinearGradient(0, 0, 0, 512);
  skyGrad.addColorStop(0, '#2e74c0');
  skyGrad.addColorStop(0.28, '#539ed8');
  skyGrad.addColorStop(0.52, '#86c5e4');
  skyGrad.addColorStop(0.68, '#aedbe4');
  skyGrad.addColorStop(0.84, '#9ad0da');
  skyGrad.addColorStop(1, '#8ecad8');
  skc.fillStyle = skyGrad;
  skc.fillRect(0, 0, 1024, 512);

  // Towering painted cumulus formations right in the visible horizon-to-upper sky band (y=130..270)
  const rand5 = makeSeededRandom(505);
  for (let c = 0; c < 18; c++) {
    const cx = rand5() * 1024;
    const cy = 158 + rand5() * 98;
    const puffs = 7 + Math.floor(rand5() * 7);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (p - puffs / 2) * 24 + (rand5() - 0.5) * 14;
      const py = cy - Math.sin((p / puffs) * Math.PI) * 44 + (rand5() - 0.5) * 10;
      const rad = 26 + rand5() * 40;

      // Cool lavender-blue cloud shadow underside
      skc.fillStyle = 'rgba(182, 204, 228, 0.45)';
      skc.beginPath();
      skc.arc(px, py + rad * 0.16, rad * 0.92, 0, Math.PI * 2);
      skc.fill();

      // Luminous warm sunlit cream-white top
      const cg = skc.createRadialGradient(px - rad * 0.15, py - rad * 0.34, 4, px, py, rad);
      cg.addColorStop(0, 'rgba(255, 252, 244, 0.96)');
      cg.addColorStop(0.68, 'rgba(246, 248, 250, 0.72)');
      cg.addColorStop(1, 'rgba(220, 234, 246, 0)');
      skc.fillStyle = cg;
      skc.beginPath();
      skc.arc(px, py, rad, 0, Math.PI * 2);
      skc.fill();
    }
  }

  const skyDomeMap = new THREE.CanvasTexture(skyCanvas);
  skyDomeMap.colorSpace = THREE.SRGBColorSpace;

  return {
    sandstoneMap,
    sandstoneBump,
    rockStrataMap,
    rockStrataBump,
    meadowMap,
    meadowBump,
    redStoneMap,
    redStoneBump,
    waterCausticsMap,
    waterfallMap,
    mistSpriteMap,
    sunbeamMap,
    foliageCardMap,
    fernCardMap,
    contactShadowMap,
    skyDomeMap,
    dispose: () => {
      sandstoneMap.dispose();
      sandstoneBump.dispose();
      rockStrataMap.dispose();
      rockStrataBump.dispose();
      meadowMap.dispose();
      meadowBump.dispose();
      redStoneMap.dispose();
      redStoneBump.dispose();
      waterCausticsMap.dispose();
      waterfallMap.dispose();
      mistSpriteMap.dispose();
      sunbeamMap.dispose();
      foliageCardMap.dispose();
      fernCardMap.dispose();
      contactShadowMap.dispose();
      skyDomeMap.dispose();
    },
  };
}
