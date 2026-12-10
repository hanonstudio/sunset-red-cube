import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  autoRigGeometryToSkeleton,
  buildBoyAnimationClips,
  createBoySkeleton,
  type BoyRigPartRegion,
} from '../src/game/autoRig';

// ---------------------------------------------------------------------------
// Minimal Pure-Node PNG + FileReader + OffscreenCanvas Shims for GLTFExporter
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, Buffer.from(data)]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crcBuf]);
}

function encodeRgbaToPng(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function installNodeGltfShims(): void {
  const g = globalThis as Record<string, unknown>;

  if (typeof g.FileReader === 'undefined') {
    g.FileReader = class NodeFileReader {
      public result: ArrayBuffer | string | null = null;
      public onloadend: (() => void) | null = null;
      public onerror: ((err: unknown) => void) | null = null;

      readAsArrayBuffer(blob: Blob): void {
        blob
          .arrayBuffer()
          .then((buf) => {
            this.result = buf;
            this.onloadend?.();
          })
          .catch((err) => this.onerror?.(err));
      }

      readAsDataURL(blob: Blob): void {
        blob
          .arrayBuffer()
          .then((buf) => {
            const b64 = Buffer.from(buf).toString('base64');
            this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
            this.onloadend?.();
          })
          .catch((err) => this.onerror?.(err));
      }
    };
  }

  if (typeof g.ImageData === 'undefined') {
    g.ImageData = class NodeImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    };
  }

  if (typeof g.OffscreenCanvas === 'undefined') {
    g.OffscreenCanvas = class NodeOffscreenCanvas {
      private pixels: Uint8ClampedArray;
      constructor(
        public width: number,
        public height: number,
      ) {
        this.pixels = new Uint8ClampedArray(width * height * 4);
      }
      getContext() {
        return {
          putImageData: (imgData: { data: Uint8ClampedArray; width?: number; height?: number }) => {
            if (imgData.width) this.width = imgData.width;
            if (imgData.height) this.height = imgData.height;
            if (this.pixels.length !== imgData.data.length) {
              this.pixels = new Uint8ClampedArray(imgData.data.length);
            }
            this.pixels.set(imgData.data);
          },
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(this.pixels),
            width: w,
            height: h,
          }),
          drawImage: () => {},
        };
      }
      convertToBlob({ type = 'image/png' } = {}): Promise<Blob> {
        const png = encodeRgbaToPng(this.pixels, this.width, this.height);
        return Promise.resolve(new Blob([new Uint8Array(png)], { type }));
      }
    };
  }
}

// ---------------------------------------------------------------------------
// Procedural Texture Generators Matching Girl Front & Back Reference Photos
// ---------------------------------------------------------------------------
function makeRgbaDataTexture(
  width: number,
  height: number,
  paintPixel: (u: number, v: number, x: number, y: number) => [number, number, number, number],
): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const [r, gr, b, a] = paintPixel(u, v, x, y);
      const idx = (y * width + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(gr)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(a)));
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createGirlFaceSkinTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(256, 128, (u, v) => {
    let r = 238;
    let g = 188;
    let b = 158;

    const dLeft = Math.hypot((u - 0.61) * 3.8, (v - 0.39) * 3.0);
    const dRight = Math.hypot((u - 0.39) * 3.8, (v - 0.39) * 3.0);
    const blush = Math.max(Math.exp(-dLeft * dLeft * 7.5), Math.exp(-dRight * dRight * 7.5)) * 0.45;
    r = r * (1 - blush) + 242 * blush;
    g = g * (1 - blush) + 128 * blush;
    b = b * (1 - blush) + 118 * blush;
    return [r, g, b, 255];
  });
}

function createBucketHatTexture(): THREE.DataTexture {
  // Tangerine-orange canvas weave with subtle concentric stitched lines
  return makeRgbaDataTexture(128, 128, (u, v) => {
    const weave =
      (Math.sin(u * Math.PI * 64) * 0.5 + 0.5) * 0.03 +
      (Math.sin(v * Math.PI * 64) * 0.5 + 0.5) * 0.03;
    const stitchBand = (v * 14) % 1;
    const isStitch = stitchBand < 0.08 && (u * 52) % 1 < 0.55;
    const shade = isStitch ? 0.87 : 0.96 + weave;
    return [244 * shade, 146 * shade, 60 * shade, 255];
  });
}

function createYellowPufferTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(128, 128, (u, v) => {
    const micro = Math.sin(u * Math.PI * 72) * Math.sin(v * Math.PI * 72) * 0.018;
    const shade = 0.98 + micro;
    return [246 * shade, 206 * shade, 62 * shade, 255];
  });
}

function createRibbedKnitTexture(baseRgb: [number, number, number]): THREE.DataTexture {
  return makeRgbaDataTexture(128, 128, (u, v) => {
    const rib = Math.sin(u * Math.PI * 56) * 0.08;
    const purl = Math.sin(v * Math.PI * 80) * 0.025;
    const shade = 0.95 + rib + purl;
    return [baseRgb[0] * shade, baseRgb[1] * shade, baseRgb[2] * shade, 255];
  });
}

function createTartanPlaidTexture(): THREE.DataTexture {
  // Crisp teal-blue + emerald-green + golden-yellow + navy tartan matching Photos 1 & 2
  return makeRgbaDataTexture(256, 256, (u, v) => {
    const tx = (u * 4.0) % 1;
    const ty = (v * 4.0) % 1;

    const inBand = (t: number, center: number, width: number) =>
      Math.abs(t - center) < width * 0.5 || Math.abs(t - (center - 1)) < width * 0.5 || Math.abs(t - (center + 1)) < width * 0.5;

    const xGreen = inBand(tx, 0.25, 0.34);
    const yGreen = inBand(ty, 0.25, 0.34);
    const xNavy = inBand(tx, 0.72, 0.14);
    const yNavy = inBand(ty, 0.72, 0.14);
    const xYellow = inBand(tx, 0.72, 0.036) || inBand(tx, 0.25, 0.028);
    const yYellow = inBand(ty, 0.72, 0.036) || inBand(ty, 0.25, 0.028);
    const xCyanLine = inBand(tx, 0.48, 0.022);
    const yCyanLine = inBand(ty, 0.48, 0.022);

    // Base rich peacock teal-blue (#16759c)
    let r = 22;
    let g = 117;
    let b = 156;

    // Intersecting emerald green sett (#228c55)
    if (xGreen && yGreen) {
      r = 34;
      g = 142;
      b = 84;
    } else if (xGreen || yGreen) {
      r = 24;
      g = 132;
      b = 116;
    }

    // Deep navy cross-bands
    if (xNavy || yNavy) {
      r *= 0.52;
      g *= 0.62;
      b *= 0.76;
    }

    // Crisp bright cyan hairlines
    if (xCyanLine || yCyanLine) {
      r = r * 0.4 + 92;
      g = g * 0.4 + 175;
      b = b * 0.4 + 178;
    }

    // Golden-yellow overcheck stripes (#ecd048)
    if (xYellow || yYellow) {
      r = 236;
      g = 208;
      b = 72;
    }

    // Fine diagonal twill weave texture
    const twill = Math.sin((u + v) * Math.PI * 160) * 0.035;
    return [r * (1 + twill), g * (1 + twill), b * (1 + twill), 255];
  });
}

// ---------------------------------------------------------------------------
// Geometry Helpers
// ---------------------------------------------------------------------------
function normalizeGeometry(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const cleaned = parts.map(normalizeGeometry);
  const merged = mergeGeometries(cleaned, false);
  if (!merged) throw new Error('Failed to merge girl character geometry parts');
  for (const p of cleaned) p.dispose();
  return merged;
}

function makeTransformed(
  geo: THREE.BufferGeometry,
  opts: {
    pos?: [number, number, number];
    rot?: [number, number, number];
    scale?: [number, number, number];
  } = {},
): THREE.BufferGeometry {
  const g = normalizeGeometry(geo);
  if (opts.scale) {
    const sm = new THREE.Matrix4().makeScale(opts.scale[0], opts.scale[1], opts.scale[2]);
    g.applyMatrix4(sm);
    const nAttr = g.getAttribute('normal');
    if (nAttr) {
      const nv = new THREE.Vector3();
      for (let i = 0; i < nAttr.count; i++) {
        nv.fromBufferAttribute(nAttr, i).normalize();
        nAttr.setXYZ(i, nv.x, nv.y, nv.z);
      }
      nAttr.needsUpdate = true;
    }
  }
  if (opts.rot) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...opts.rot, 'XYZ'));
    g.applyMatrix4(m);
  }
  if (opts.pos) g.translate(opts.pos[0], opts.pos[1], opts.pos[2]);
  geo.dispose();
  return g;
}

function makeCapsuleBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  capSegs = 8,
  radSegs = 14,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.001, dir.length());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const cap = normalizeGeometry(new THREE.CapsuleGeometry(radius, len, capSegs, radSegs));
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  cap.applyMatrix4(mat);
  return cap;
}

function makeLathe(
  points: Array<[number, number]>,
  segments = 24,
  opts: {
    pos?: [number, number, number];
    rot?: [number, number, number];
    scale?: [number, number, number];
  } = {},
): THREE.BufferGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  return makeTransformed(geo, opts);
}

/**
 * Builds an open-front U-shaped quilted puffer baffle ring (solid closed back -Z, open chest gap +Z).
 */
function buildOpenFrontPufferBaffle(
  innerR: number,
  outerR: number,
  height: number,
  yBottom: number,
  openHalfAngle = 0.28,
): THREE.BufferGeometry {
  const startTheta = -Math.PI * 0.5 + openHalfAngle;
  const endTheta = Math.PI * 1.5 - openHalfAngle;
  const steps = 28;
  const shape = new THREE.Shape();

  for (let i = 0; i <= steps; i++) {
    const t = startTheta + ((endTheta - startTheta) * i) / steps;
    const x = Math.cos(t) * outerR;
    const z = Math.sin(t) * (outerR * 0.88);
    if (i === 0) shape.moveTo(x, z);
    else shape.lineTo(x, z);
  }
  for (let i = steps; i >= 0; i--) {
    const t = startTheta + ((endTheta - startTheta) * i) / steps;
    const x = Math.cos(t) * innerR;
    const z = Math.sin(t) * (innerR * 0.88);
    shape.lineTo(x, z);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, height - 0.024),
    bevelEnabled: true,
    bevelThickness: 0.016,
    bevelSize: 0.015,
    bevelSegments: 3,
    curveSegments: 20,
  });
  // Rotate so shape's -Y maps to +Z world front (opening at +Z, solid back at -Z)
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, yBottom + 0.012, 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a crisp 24-pleat high-waisted flared skirt with clean UV coordinates for tartan plaid.
 */
function buildPleatedSkirtGeometry(): THREE.BufferGeometry {
  const radialSegs = 96; // 24 crisp accordion pleats (4 segs per pleat)
  const heightSegs = 8;
  const pleats = 24;
  const yTop = 0.615;
  const yBot = 0.348;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs; // 0 top waist -> 1 bottom hem
    const y = THREE.MathUtils.lerp(yTop, yBot, v);
    const baseRadius = THREE.MathUtils.lerp(0.172, 0.258, Math.pow(v, 0.92));
    const pleatDepth = THREE.MathUtils.lerp(0.004, 0.022, v);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2;
      // Sharp knife-pleat wave
      const rawWave = ((u * pleats) % 1);
      const pleatWave = rawWave < 0.5 ? rawWave * 4 - 1 : 3 - rawWave * 4;
      const r = baseRadius + pleatWave * pleatDepth;
      const x = Math.sin(theta) * r;
      const z = Math.cos(theta) * (r * 0.91);
      positions.push(x, y, z);
      uvs.push(u * 2.0, 1 - v);
    }
  }

  const rowStride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * rowStride + ix;
      const b = a + 1;
      const c = (iy + 1) * rowStride + ix;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted wavy hair strand tapering gracefully at the tip.
 */
function makeWavyHairStrand(
  points: Array<[number, number, number]>,
  baseRadius: number,
  tipRadius: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const tubularSegs = 18;
  const radialSegs = 10;
  const frames = curve.computeFrenetFrames(tubularSegs, false);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, p);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const bulge = Math.sin(t * Math.PI) * 0.25 + 1.0;
    const rad = THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow(t, 1.35)) * bulge;

    for (let j = 0; j <= radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const cos = -Math.cos(phi);
      const sin = Math.sin(phi);
      n.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z,
      ).normalize();
      positions.push(p.x + rad * n.x, p.y + rad * n.y * 0.85, p.z + rad * n.z * 0.72);
      uvs.push(j / radialSegs, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  // Tip cap
  const tipCenterIdx = positions.length / 3;
  const endPt = curve.getPointAt(1);
  positions.push(endPt.x, endPt.y, endPt.z);
  uvs.push(0.5, 1);
  const lastRow = tubularSegs * stride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(lastRow + j, tipCenterIdx, lastRow + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// High-Fidelity Girl Character Geometry Assembly (+Z forward, +Y up, 1.42m tall)
// Matching Photos 1 & 2 faithfully
// ---------------------------------------------------------------------------
function buildGirlCharacterParts() {
  const skinHeadParts: THREE.BufferGeometry[] = [];
  const skinLeftArmParts: THREE.BufferGeometry[] = [];
  const skinRightArmParts: THREE.BufferGeometry[] = [];
  const skinLeftLegParts: THREE.BufferGeometry[] = [];
  const skinRightLegParts: THREE.BufferGeometry[] = [];

  const innerSweaterParts: THREE.BufferGeometry[] = [];
  const pufferTorsoParts: THREE.BufferGeometry[] = [];
  const pufferRibParts: THREE.BufferGeometry[] = [];
  const pufferLeftArmParts: THREE.BufferGeometry[] = [];
  const pufferRightArmParts: THREE.BufferGeometry[] = [];
  const zipperSilverParts: THREE.BufferGeometry[] = [];

  const skirtParts: THREE.BufferGeometry[] = [];
  const sockLeftParts: THREE.BufferGeometry[] = [];
  const sockRightParts: THREE.BufferGeometry[] = [];
  const bootLeftParts: THREE.BufferGeometry[] = [];
  const bootRightParts: THREE.BufferGeometry[] = [];
  const bootSoleLeftParts: THREE.BufferGeometry[] = [];
  const bootSoleRightParts: THREE.BufferGeometry[] = [];

  const hairParts: THREE.BufferGeometry[] = [];
  const bucketHatParts: THREE.BufferGeometry[] = [];
  const darkInkHeadParts: THREE.BufferGeometry[] = [];
  const eyeWhiteParts: THREE.BufferGeometry[] = [];
  const eyeOutlineParts: THREE.BufferGeometry[] = [];

  // 1. Head + Neck + Ears + Nose + Gentle Smile + Winged Eyelashes + Big Oval Eyes
  skinHeadParts.push(
    makeLathe(
      [
        [0.0, 0.99],
        [0.132, 1.005],
        [0.198, 1.065],
        [0.208, 1.140],
        [0.192, 1.225],
        [0.125, 1.285],
        [0.0, 1.300],
      ],
      28,
      { rot: [0, -Math.PI * 0.5, 0], scale: [1.04, 1.0, 0.97] },
    ),
  );

  for (const side of [-1, 1] as const) {
    skinHeadParts.push(
      makeTransformed(new THREE.SphereGeometry(0.040, 12, 10), {
        pos: [side * 0.210, 1.125, -0.005],
        scale: [0.75, 1.05, 0.85],
      }),
    );
  }

  // Cute button nose
  skinHeadParts.push(
    makeTransformed(new THREE.SphereGeometry(0.018, 10, 8), {
      pos: [0, 1.094, 0.209],
      scale: [1.05, 0.9, 0.95],
    }),
  );

  // Neck
  skinHeadParts.push(
    makeTransformed(new THREE.CylinderGeometry(0.060, 0.072, 0.11, 18), {
      pos: [0, 0.965, 0],
    }),
  );

  // Gentle warm smile arc (inverted downward-curving smile at chin)
  darkInkHeadParts.push(
    makeTransformed(new THREE.TorusGeometry(0.026, 0.0042, 6, 12, Math.PI * 0.58), {
      pos: [0, 1.065, 0.194],
      rot: [0, 0, Math.PI * 1.21],
    }),
  );

  // Big Expressive White Eyes + Outlines + Cute Winged Upper Eyelashes (Photo 2)
  for (const side of [-1, 1] as const) {
    const ex = side * 0.069;
    const ey = 1.128;
    const ez = 0.198;
    const ry = side * 0.24;
    eyeWhiteParts.push(
      makeTransformed(new THREE.SphereGeometry(0.044, 14, 12), {
        pos: [ex, ey, ez],
        rot: [0, ry, 0],
        scale: [0.88, 1.14, 0.28],
      }),
    );
    eyeOutlineParts.push(
      makeTransformed(new THREE.TorusGeometry(0.043, 0.0048, 6, 20), {
        pos: [ex, ey, ez + 0.004],
        rot: [0, ry, 0],
        scale: [0.88, 1.14, 0.45],
      }),
    );
    // Winged upper outer eyelash
    darkInkHeadParts.push(
      makeCapsuleBetween(
        new THREE.Vector3(ex + side * 0.030, ey + 0.032, ez - 0.004),
        new THREE.Vector3(ex + side * 0.052, ey + 0.045, ez - 0.012),
        0.0045,
        4,
        8,
      ),
    );
  }

  // 2. Warm Chestnut-Brown Wavy Hair (Tucked cleanly inside hat crown, parted bangs + lush cascade emerging beneath brim)
  hairParts.push(
    makeTransformed(new THREE.SphereGeometry(0.194, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), {
      pos: [0, 1.156, -0.008],
      scale: [1.01, 0.88, 0.98],
    }),
  );

  // Parted soft front curtain bangs emerging cleanly from underneath the orange bucket hat brim
  for (const side of [-1, 1] as const) {
    hairParts.push(
      makeWavyHairStrand(
        [
          [side * 0.012, 1.222, 0.148],
          [side * 0.072, 1.190, 0.184],
          [side * 0.138, 1.158, 0.156],
        ],
        0.033,
        0.016,
      ),
    );
    // Front chest-draping wavy shoulder locks framing face (Photo 2)
    hairParts.push(
      makeWavyHairStrand(
        [
          [side * 0.168, 1.195, 0.055],
          [side * 0.224, 1.080, 0.055],
          [side * 0.195, 0.975, 0.088],
          [side * 0.220, 0.880, 0.078],
          [side * 0.185, 0.832, 0.115],
        ],
        0.040,
        0.014,
      ),
    );
    // Secondary temple wave
    hairParts.push(
      makeWavyHairStrand(
        [
          [side * 0.180, 1.176, -0.010],
          [side * 0.236, 1.055, -0.025],
          [side * 0.214, 0.945, 0.010],
          [side * 0.234, 0.865, -0.015],
        ],
        0.040,
        0.014,
      ),
    );
  }

  // Lush wavy hair cascade down the back emerging strictly underneath the back bucket hat brim (Photo 1)
  const backStrands: Array<Array<[number, number, number]>> = [
    [
      [0.0, 1.202, -0.152],
      [0.018, 1.095, -0.216],
      [-0.022, 0.985, -0.195],
      [0.012, 0.885, -0.205],
      [0.0, 0.835, -0.182],
    ],
    [
      [-0.080, 1.195, -0.138],
      [-0.105, 1.085, -0.202],
      [-0.075, 0.980, -0.185],
      [-0.105, 0.880, -0.190],
      [-0.078, 0.830, -0.165],
    ],
    [
      [0.080, 1.195, -0.138],
      [0.105, 1.085, -0.202],
      [0.075, 0.980, -0.185],
      [0.105, 0.880, -0.190],
      [0.078, 0.830, -0.165],
    ],
    [
      [-0.150, 1.178, -0.095],
      [-0.192, 1.065, -0.155],
      [-0.165, 0.960, -0.145],
      [-0.198, 0.875, -0.155],
      [-0.175, 0.845, -0.125],
    ],
    [
      [0.150, 1.178, -0.095],
      [0.192, 1.065, -0.155],
      [0.165, 0.960, -0.145],
      [0.198, 0.875, -0.155],
      [0.175, 0.845, -0.125],
    ],
  ];
  for (const pts of backStrands) {
    hairParts.push(makeWavyHairStrand(pts, 0.052, 0.016));
  }

  // 3. Tangerine-Orange Bucket Hat pivoted cleanly around band height (y = 1.26) with closed underside
  bucketHatParts.push(
    makeLathe(
      [
        [0.0, 0.180],
        [0.156, 0.176],
        [0.206, 0.152],
        [0.222, 0.092],
        [0.236, 0.008],
        [0.296, -0.042],
        [0.338, -0.084],
        [0.328, -0.092],
        [0.228, -0.008],
        [0.192, 0.002],
        [0.0, 0.002],
      ],
      36,
      {
        pos: [0, 1.258, -0.006],
        rot: [-0.048, 0, 0],
        scale: [1.03, 1.0, 1.05],
      },
    ),
  );

  // 4. Inner Warm Marigold-Orange Crewneck Sweater (visible cleanly down front opening)
  innerSweaterParts.push(
    makeLathe(
      [
        [0.0, 0.60],
        [0.155, 0.61],
        [0.162, 0.72],
        [0.154, 0.83],
        [0.132, 0.91],
        [0.075, 0.945],
        [0.0, 0.945],
      ],
      22,
      { scale: [1.0, 1.0, 0.84] },
    ),
  );
  // Ribbed orange neck collar
  innerSweaterParts.push(
    makeTransformed(new THREE.TorusGeometry(0.075, 0.015, 10, 22), {
      pos: [0, 0.940, 0.005],
      rot: [Math.PI * 0.5, 0, 0],
      scale: [1.0, 0.88, 1.0],
    }),
  );

  // 5. Sunny-Yellow Quilted Puffer Jacket (4 horizontal puffer baffles + stand-up collar + ribbed bottom hem + metallic silver zipper)
  const baffles: Array<[number, number, number, number]> = [
    [0.148, 0.186, 0.082, 0.635],
    [0.146, 0.192, 0.082, 0.712],
    [0.140, 0.186, 0.080, 0.788],
    [0.122, 0.168, 0.074, 0.862],
  ];
  for (const [inR, outR, h, yBot] of baffles) {
    pufferTorsoParts.push(buildOpenFrontPufferBaffle(inR, outR, h, yBot, 0.25));
  }
  // Stand-up puffer collar framing neck sides & back
  pufferTorsoParts.push(buildOpenFrontPufferBaffle(0.086, 0.130, 0.056, 0.918, 0.52));

  // Ribbed yellow knit bottom hem band (matching back & front waistband trim)
  pufferRibParts.push(buildOpenFrontPufferBaffle(0.146, 0.178, 0.050, 0.592, 0.24));

  // Silver metallic zipper strips + zipper pull on front jacket edges (Photo 2)
  for (const side of [-1, 1] as const) {
    const zx = side * 0.044;
    zipperSilverParts.push(
      makeTransformed(new THREE.BoxGeometry(0.013, 0.34, 0.016), {
        pos: [zx, 0.765, 0.166],
        rot: [-0.04, side * 0.2, 0],
      }),
    );
    // Diagonal welt pocket slit on lower front jacket panel
    pufferRibParts.push(
      makeTransformed(new THREE.BoxGeometry(0.068, 0.014, 0.018), {
        pos: [side * 0.118, 0.695, 0.142],
        rot: [0, side * 0.45, side * -0.58],
      }),
    );
  }
  // Zipper slider pull hanging cleanly on lower right zipper edge (character left / viewer right in Photo 2)
  zipperSilverParts.push(
    makeTransformed(new THREE.BoxGeometry(0.014, 0.028, 0.012), {
      pos: [-0.046, 0.585, 0.168],
    }),
  );

  // 6. Quilted Puffer Sleeves + Ribbed Knit Cuffs + 5-Finger Hands in A-pose
  for (const side of [-1, 1] as const) {
    const sleeveParts = side === 1 ? pufferLeftArmParts : pufferRightArmParts;
    const armSkin = side === 1 ? skinLeftArmParts : skinRightArmParts;

    const shoulderPt = new THREE.Vector3(side * 0.155, 0.900, 0);
    const midArmPt = new THREE.Vector3(side * 0.268, 0.720, 0.015);
    const wristPt = new THREE.Vector3(side * 0.376, 0.535, 0.032);
    const armDir = new THREE.Vector3().subVectors(wristPt, shoulderPt).normalize();

    // 3 puffy quilted baffle capsules along the sleeve
    for (let seg = 0; seg < 3; seg++) {
      const t0 = seg / 3;
      const t1 = (seg + 0.88) / 3;
      const p0 = new THREE.Vector3().lerpVectors(shoulderPt, wristPt, t0);
      const p1 = new THREE.Vector3().lerpVectors(shoulderPt, wristPt, t1);
      sleeveParts.push(makeCapsuleBetween(p0, p1, 0.066 - seg * 0.004, 8, 16));
    }

    // Yellow ribbed knit cuff at wrist
    const cuffQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), armDir);
    const cuffEuler = new THREE.Euler().setFromQuaternion(cuffQuat, 'XYZ');
    sleeveParts.push(
      makeTransformed(new THREE.TorusGeometry(0.048, 0.018, 10, 18), {
        pos: [wristPt.x, wristPt.y, wristPt.z],
        rot: [cuffEuler.x, cuffEuler.y, cuffEuler.z],
      }),
    );

    // 5-Finger Hand oriented naturally at wrist
    const palmCenter = wristPt.clone().addScaledVector(armDir, 0.044);
    const handQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), armDir);
    const handEuler = new THREE.Euler().setFromQuaternion(handQuat, 'XYZ');
    armSkin.push(
      makeTransformed(new THREE.SphereGeometry(0.041, 14, 12), {
        pos: [palmCenter.x, palmCenter.y, palmCenter.z],
        rot: [handEuler.x, handEuler.y, handEuler.z],
        scale: [0.94, 1.05, 0.54],
      }),
    );

    const forwardVec = new THREE.Vector3(0, 0, 1);
    const sideVec = new THREE.Vector3().crossVectors(armDir, forwardVec).normalize();
    const fingerSpecs: Array<{
      baseOffset: [number, number, number];
      dirOffset: [number, number, number];
      len: number;
      rad: number;
    }> = [
      { baseOffset: [0.014, 0.028, 0.020], dirOffset: [0.45, 0.62, 0.55], len: 0.036, rad: 0.011 },
      { baseOffset: [0.032, 0.021, 0.012], dirOffset: [0.92, 0.25, 0.14], len: 0.043, rad: 0.0098 },
      { baseOffset: [0.038, 0.007, 0.004], dirOffset: [0.98, 0.04, 0.05], len: 0.047, rad: 0.0098 },
      { baseOffset: [0.036, -0.009, -0.004], dirOffset: [0.95, -0.14, -0.04], len: 0.042, rad: 0.0092 },
      { baseOffset: [0.030, -0.023, -0.010], dirOffset: [0.88, -0.32, -0.12], len: 0.035, rad: 0.0085 },
    ];

    for (const f of fingerSpecs) {
      const fStart = palmCenter
        .clone()
        .addScaledVector(armDir, f.baseOffset[0])
        .addScaledVector(sideVec, f.baseOffset[1] * side)
        .addScaledVector(forwardVec, f.baseOffset[2]);
      const fDir = new THREE.Vector3()
        .addScaledVector(armDir, f.dirOffset[0])
        .addScaledVector(sideVec, f.dirOffset[1] * side)
        .addScaledVector(forwardVec, f.dirOffset[2])
        .normalize();
      const fEnd = fStart.clone().addScaledVector(fDir, f.len);
      armSkin.push(makeCapsuleBetween(fStart, fEnd, f.rad, 4, 8));
    }
    void midArmPt;
  }

  // 7. High-Waisted Plaid Pleated Skirt (y = 0.348 -> 0.615) + Waistband
  skirtParts.push(buildPleatedSkirtGeometry());
  skirtParts.push(
    makeLathe(
      [
        [0.0, 0.585],
        [0.168, 0.585],
        [0.175, 0.625],
        [0.0, 0.625],
      ],
      24,
      { scale: [1.0, 1.0, 0.90] },
    ),
  );

  // 8. Bare Knees, Creamy Ribbed Knit Socks & Off-White Rain Boots (flush at y = 0)
  for (const side of [-1, 1] as const) {
    const legSkin = side === 1 ? skinLeftLegParts : skinRightLegParts;
    const sockParts = side === 1 ? sockLeftParts : sockRightParts;
    const bootMain = side === 1 ? bootLeftParts : bootRightParts;
    const bootSole = side === 1 ? bootSoleLeftParts : bootSoleRightParts;
    const lx = side * 0.092;

    // Bare knee & upper calf (y = 0.26 -> 0.44)
    legSkin.push(
      makeTransformed(new THREE.CapsuleGeometry(0.043, 0.16, 8, 14), {
        pos: [lx, 0.34, 0],
      }),
    );

    // Creamy ribbed sock cuff peeking above boot collar (y = 0.24 -> 0.31)
    sockParts.push(
      makeTransformed(new THREE.CylinderGeometry(0.056, 0.052, 0.075, 18), {
        pos: [lx, 0.275, 0],
      }),
    );
    sockParts.push(
      makeTransformed(new THREE.TorusGeometry(0.054, 0.011, 8, 18), {
        pos: [lx, 0.305, 0],
        rot: [Math.PI * 0.5, 0, 0],
      }),
    );

    // Off-white rain boot shaft with flared top collar (y = 0.034 -> 0.265)
    bootMain.push(
      makeLathe(
        [
          [0.0, 0.034],
          [0.068, 0.036],
          [0.062, 0.15],
          [0.070, 0.265],
          [0.056, 0.265],
          [0.0, 0.240],
        ],
        20,
        { pos: [lx, 0, 0] },
      ),
    );

    // Smooth rounded top rim collar & signature rear heel pull-tab loop (Photo 1)
    bootMain.push(
      makeTransformed(new THREE.TorusGeometry(0.067, 0.011, 8, 20), {
        pos: [lx, 0.262, 0],
        rot: [Math.PI * 0.5, 0, 0],
      }),
    );
    bootMain.push(
      makeTransformed(new THREE.BoxGeometry(0.020, 0.036, 0.014), {
        pos: [lx, 0.268, -0.070],
      }),
    );

    // Rounded off-white boot toe facing +Z
    bootMain.push(
      makeTransformed(new THREE.SphereGeometry(0.066, 14, 12), {
        pos: [lx, 0.062, 0.052],
        scale: [0.95, 0.62, 1.38],
      }),
    );

    // Cream lugged outsole sitting flush at y = 0
    bootSole.push(
      makeTransformed(new THREE.CylinderGeometry(0.072, 0.075, 0.034, 20), {
        pos: [lx, 0.017, 0.022],
        scale: [1.0, 1.0, 1.48],
      }),
    );
  }

  return {
    skinHead: mergeNormalized(skinHeadParts),
    skinLeftArm: mergeNormalized(skinLeftArmParts),
    skinRightArm: mergeNormalized(skinRightArmParts),
    skinLeftLeg: mergeNormalized(skinLeftLegParts),
    skinRightLeg: mergeNormalized(skinRightLegParts),

    innerSweater: mergeNormalized(innerSweaterParts),
    pufferTorso: mergeNormalized(pufferTorsoParts),
    pufferRib: mergeNormalized(pufferRibParts),
    pufferLeftArm: mergeNormalized(pufferLeftArmParts),
    pufferRightArm: mergeNormalized(pufferRightArmParts),
    zipperSilver: mergeNormalized(zipperSilverParts),

    skirt: mergeNormalized(skirtParts),
    sockLeft: mergeNormalized(sockLeftParts),
    sockRight: mergeNormalized(sockRightParts),
    bootLeft: mergeNormalized(bootLeftParts),
    bootRight: mergeNormalized(bootRightParts),
    bootSoleLeft: mergeNormalized(bootSoleLeftParts),
    bootSoleRight: mergeNormalized(bootSoleRightParts),

    hair: mergeNormalized(hairParts),
    bucketHat: mergeNormalized(bucketHatParts),
    darkInkHead: mergeNormalized(darkInkHeadParts),
    eyeWhite: mergeNormalized(eyeWhiteParts),
    eyeOutline: mergeNormalized(eyeOutlineParts),
  };
}

// ---------------------------------------------------------------------------
// Build Complete Rigged Girl GLB & Verify Round-Trip
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  installNodeGltfShims();

  const characterRoot = new THREE.Group();
  characterRoot.name = 'ExplorerGirl';

  const skelBuild = createBoySkeleton();
  characterRoot.add(skelBuild.rootBone);

  const faceTex = createGirlFaceSkinTexture();
  const hatTex = createBucketHatTexture();
  const pufferTex = createYellowPufferTexture();
  const ribYellowTex = createRibbedKnitTexture([235, 192, 52]);
  const sockCreamTex = createRibbedKnitTexture([236, 230, 218]);
  const plaidTex = createTartanPlaidTexture();

  const matFace = new THREE.MeshStandardMaterial({
    name: 'GirlSkinFaceMat',
    map: faceTex,
    roughness: 0.72,
    metalness: 0.0,
  });
  const matSkin = new THREE.MeshStandardMaterial({
    name: 'GirlSkinMat',
    color: 0xeebc9e,
    roughness: 0.72,
    metalness: 0.0,
  });
  const matInnerSweater = new THREE.MeshStandardMaterial({
    name: 'GirlInnerSweaterMat',
    color: 0xf49d34,
    roughness: 0.86,
    metalness: 0.0,
  });
  const matPuffer = new THREE.MeshStandardMaterial({
    name: 'GirlYellowPufferMat',
    map: pufferTex,
    roughness: 0.52,
    metalness: 0.02,
  });
  const matPufferRib = new THREE.MeshStandardMaterial({
    name: 'GirlPufferRibMat',
    map: ribYellowTex,
    roughness: 0.84,
    metalness: 0.0,
  });
  const matZipper = new THREE.MeshStandardMaterial({
    name: 'GirlSilverZipperMat',
    color: 0xd4dae0,
    roughness: 0.25,
    metalness: 0.82,
  });
  const matSkirt = new THREE.MeshStandardMaterial({
    name: 'GirlTartanSkirtMat',
    map: plaidTex,
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const matSocks = new THREE.MeshStandardMaterial({
    name: 'GirlSocksMat',
    map: sockCreamTex,
    roughness: 0.88,
    metalness: 0.0,
  });
  const matBoots = new THREE.MeshStandardMaterial({
    name: 'GirlWhiteBootsMat',
    color: 0xf1eee8,
    roughness: 0.34,
    metalness: 0.03,
  });
  const matBootSole = new THREE.MeshStandardMaterial({
    name: 'GirlWhiteBootSoleMat',
    color: 0xe3dfd6,
    roughness: 0.62,
    metalness: 0.0,
  });
  const matHair = new THREE.MeshStandardMaterial({
    name: 'GirlWavyHairMat',
    color: 0x7a4e30,
    roughness: 0.72,
    metalness: 0.02,
  });
  const matHat = new THREE.MeshStandardMaterial({
    name: 'GirlBucketHatMat',
    map: hatTex,
    roughness: 0.82,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const matDarkInk = new THREE.MeshStandardMaterial({
    name: 'GirlDarkInkMat',
    color: 0x221714,
    roughness: 0.45,
    metalness: 0.0,
  });
  const matEyeWhite = new THREE.MeshStandardMaterial({
    name: 'GirlEyeWhiteMat',
    color: 0xfffef9,
    emissive: 0xfff6dc,
    emissiveIntensity: 0.15,
    roughness: 0.35,
    metalness: 0.0,
  });

  const parts = buildGirlCharacterParts();
  const rigEntries: Array<{
    geo: THREE.BufferGeometry;
    mat: THREE.Material;
    region: BoyRigPartRegion;
    name: string;
  }> = [
    { geo: parts.skinHead, mat: matFace, region: 'head', name: 'GirlHeadFace' },
    { geo: parts.skinLeftArm, mat: matSkin, region: 'leftArm', name: 'GirlLeftArmSkin' },
    { geo: parts.skinRightArm, mat: matSkin, region: 'rightArm', name: 'GirlRightArmSkin' },
    { geo: parts.skinLeftLeg, mat: matSkin, region: 'leftLeg', name: 'GirlLeftLegSkin' },
    { geo: parts.skinRightLeg, mat: matSkin, region: 'rightLeg', name: 'GirlRightLegSkin' },
    { geo: parts.innerSweater, mat: matInnerSweater, region: 'torso', name: 'GirlInnerSweater' },
    { geo: parts.pufferTorso, mat: matPuffer, region: 'torso', name: 'GirlPufferJacket' },
    { geo: parts.pufferRib, mat: matPufferRib, region: 'torso', name: 'GirlPufferRibTrim' },
    { geo: parts.pufferLeftArm, mat: matPuffer, region: 'leftArm', name: 'GirlPufferLeftSleeve' },
    { geo: parts.pufferRightArm, mat: matPuffer, region: 'rightArm', name: 'GirlPufferRightSleeve' },
    { geo: parts.zipperSilver, mat: matZipper, region: 'torso', name: 'GirlJacketZipper' },
    { geo: parts.skirt, mat: matSkirt, region: 'skirt', name: 'GirlPlaidSkirt' },
    { geo: parts.sockLeft, mat: matSocks, region: 'leftLeg', name: 'GirlSockLeft' },
    { geo: parts.sockRight, mat: matSocks, region: 'rightLeg', name: 'GirlSockRight' },
    { geo: parts.bootLeft, mat: matBoots, region: 'leftLeg', name: 'GirlBootLeft' },
    { geo: parts.bootRight, mat: matBoots, region: 'rightLeg', name: 'GirlBootRight' },
    { geo: parts.bootSoleLeft, mat: matBootSole, region: 'leftLeg', name: 'GirlBootSoleLeft' },
    { geo: parts.bootSoleRight, mat: matBootSole, region: 'rightLeg', name: 'GirlBootSoleRight' },
    { geo: parts.hair, mat: matHair, region: 'head', name: 'GirlWavyHair' },
    { geo: parts.bucketHat, mat: matHat, region: 'head', name: 'GirlBucketHat' },
    { geo: parts.darkInkHead, mat: matDarkInk, region: 'head', name: 'GirlFaceInk' },
    { geo: parts.eyeWhite, mat: matEyeWhite, region: 'head', name: 'BoyStaticEyes' },
    { geo: parts.eyeOutline, mat: matDarkInk, region: 'head', name: 'BoyStaticEyeOutlines' },
  ];

  for (const entry of rigEntries) {
    const skinnedMesh = autoRigGeometryToSkeleton(
      entry.geo,
      entry.mat,
      skelBuild,
      entry.region,
      entry.name,
    );
    characterRoot.add(skinnedMesh);
  }

  characterRoot.updateMatrixWorld(true);
  skelBuild.skeleton.calculateInverses();

  const animations = buildBoyAnimationClips();
  const exporter = new GLTFExporter();
  const glbBuffer = await exporter.parseAsync(characterRoot, {
    binary: true,
    animations,
  });

  if (!(glbBuffer instanceof ArrayBuffer)) {
    throw new Error('Expected ArrayBuffer from binary GLTFExporter');
  }

  const outDir = path.resolve(process.cwd(), 'public/assets/models');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'girl_character.glb');
  const outBytes = Buffer.from(glbBuffer);
  fs.writeFileSync(outPath, outBytes);

  const magic = outBytes.toString('ascii', 0, 4);
  const version = outBytes.readUInt32LE(4);
  const totalLen = outBytes.readUInt32LE(8);
  const jsonLen = outBytes.readUInt32LE(12);
  const jsonType = outBytes.toString('ascii', 16, 20);
  if (magic !== 'glTF' || version !== 2 || jsonType !== 'JSON' || totalLen !== outBytes.byteLength) {
    throw new Error(`Invalid GLB header: magic=${magic}, version=${version}, type=${jsonType}`);
  }
  const gltfJson = JSON.parse(outBytes.toString('utf8', 20, 20 + jsonLen)) as {
    meshes?: Array<{ name?: string }>;
    skins?: Array<{ joints?: number[] }>;
    animations?: Array<{ name?: string }>;
    images?: Array<{ mimeType?: string }>;
  };

  const bbox = new THREE.Box3().setFromObject(characterRoot);
  const size = new THREE.Vector3();
  bbox.getSize(size);

  console.log(`Generated ${outPath} (${(glbBuffer.byteLength / 1024).toFixed(1)} KB)`);
  console.log(
    `Verified GLB v${version}: ${gltfJson.meshes?.length ?? 0} meshes, ${gltfJson.skins?.length ?? 0} skins (${gltfJson.skins?.[0]?.joints?.length ?? 0} joints), ${gltfJson.images?.length ?? 0} embedded PNGs, ${gltfJson.animations?.length ?? 0} animations [${(gltfJson.animations ?? []).map((a) => a.name).join(', ')}], bounds=[${size.x.toFixed(2)}, ${size.y.toFixed(2)}, ${size.z.toFixed(2)}], minY=${bbox.min.y.toFixed(3)}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
