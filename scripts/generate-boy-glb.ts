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
    raw[rowOff] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowOff + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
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
// Procedural Texture Generators Matching Reference Turnaround Details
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

function createCorduroyCapTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(128, 128, (u, v) => {
    const rib = Math.sin(u * Math.PI * 44) * 0.5 + 0.5;
    const weave = Math.sin(v * Math.PI * 96) * 0.5 + 0.5;
    const shade = 0.91 + rib * 0.11 + weave * 0.03;
    return [229 * shade, 181 * shade, 70 * shade, 255];
  });
}

function createFaceSkinTexture(): THREE.DataTexture {
  // LatheGeometry UVs wrap horizontally around Y: u=0.5 faces +Z (front face) when rotated cleanly
  return makeRgbaDataTexture(256, 128, (u, v) => {
    // Base warm peach skin (#e7b798)
    let r = 231;
    let g = 183;
    let b = 152;

    // Rosy coral-peach cheek blush on front cheeks (around u=0.39 & u=0.61, v=0.36..0.46)
    const dLeft = Math.hypot((u - 0.61) * 3.8, (v - 0.39) * 3.0);
    const dRight = Math.hypot((u - 0.39) * 3.8, (v - 0.39) * 3.0);
    const blush = Math.max(Math.exp(-dLeft * dLeft * 7.5), Math.exp(-dRight * dRight * 7.5)) * 0.42;
    r = r * (1 - blush) + 236 * blush;
    g = g * (1 - blush) + 128 * blush;
    b = b * (1 - blush) + 112 * blush;
    return [r, g, b, 255];
  });
}

function createSweaterKnitTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(128, 128, (u, v) => {
    const knit = Math.sin(u * Math.PI * 56) * Math.sin(v * Math.PI * 56);
    const shade = 0.96 + knit * 0.04;
    return [156 * shade, 142 * shade, 198 * shade, 255];
  });
}

function createPocketBirdTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(128, 128, (u, v) => {
    // Taupe-grey pocket fabric (#8f837b)
    let r = 143;
    let g = 131;
    let b = 123;

    // Subtle stitched border near outer edges
    if (u < 0.08 || u > 0.92 || v < 0.08 || v > 0.92) {
      r *= 0.9;
      g *= 0.9;
      b *= 0.9;
    }

    // Tiny embroidered sparrow/robin bird in upper-center of pocket (u ~ 0.5, v ~ 0.55)
    const bx = (u - 0.5) * 2.6;
    const by = (v - 0.55) * 2.8;
    const bodyDist = Math.hypot(bx * 1.1, by * 1.35);
    const headDist = Math.hypot((bx - 0.22) * 1.6, (by - 0.20) * 1.6);
    const tail = bx < -0.18 && bx > -0.52 && Math.abs(by - (-0.28 * bx - 0.02)) < 0.09;

    if (bodyDist < 0.36 || headDist < 0.22 || tail) {
      // Warm brown back/head vs cream belly
      if (by < -0.02 && bx > -0.15) {
        r = 242;
        g = 232;
        b = 216;
      } else {
        r = 122;
        g = 86;
        b = 58;
      }
      // Tiny dark bird eye
      if (Math.hypot(bx - 0.27, by - 0.24) < 0.042) {
        r = 42;
        g = 28;
        b = 22;
      }
    }
    // Tiny orange beak
    if (bx >= 0.35 && bx <= 0.49 && Math.abs(by - 0.19) < 0.045 * (1 - (bx - 0.35) / 0.14)) {
      r = 218;
      g = 132;
      b = 58;
    }

    return [r, g, b, 255];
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
  // Keep strictly position, normal, uv so mergeGeometries never mismatches attributes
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
  if (!merged) throw new Error('Failed to merge character geometry parts');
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

// ---------------------------------------------------------------------------
// High-Fidelity Boy Character Geometry Assembly (+Z forward, +Y up, 1.42m tall)
// ---------------------------------------------------------------------------
function buildBoyCharacterParts() {
  const skinHeadParts: THREE.BufferGeometry[] = [];
  const skinTorsoParts: THREE.BufferGeometry[] = [];
  const skinLeftArmParts: THREE.BufferGeometry[] = [];
  const skinRightArmParts: THREE.BufferGeometry[] = [];
  const skinLeftLegParts: THREE.BufferGeometry[] = [];
  const skinRightLegParts: THREE.BufferGeometry[] = [];

  const sweaterTorsoParts: THREE.BufferGeometry[] = [];
  const sweaterLeftArmParts: THREE.BufferGeometry[] = [];
  const sweaterRightArmParts: THREE.BufferGeometry[] = [];

  const shortsParts: THREE.BufferGeometry[] = [];
  const pocketPlainParts: THREE.BufferGeometry[] = [];
  const pocketBirdParts: THREE.BufferGeometry[] = [];

  const bootLeftParts: THREE.BufferGeometry[] = [];
  const bootRightParts: THREE.BufferGeometry[] = [];
  const bootAccentLeftParts: THREE.BufferGeometry[] = [];
  const bootAccentRightParts: THREE.BufferGeometry[] = [];

  const hairParts: THREE.BufferGeometry[] = [];
  const capParts: THREE.BufferGeometry[] = [];
  const billOrangeParts: THREE.BufferGeometry[] = [];
  const darkInkHeadParts: THREE.BufferGeometry[] = [];
  const darkInkCapParts: THREE.BufferGeometry[] = [];
  const eyeWhiteParts: THREE.BufferGeometry[] = [];
  const eyeOutlineParts: THREE.BufferGeometry[] = [];

  const strapParts: THREE.BufferGeometry[] = [];
  const satchelPinkParts: THREE.BufferGeometry[] = [];
  const satchelGreenParts: THREE.BufferGeometry[] = [];

  // 1. Head + Neck + Ears + Nose + Mouth + Eyes (facing +Z, ~3.2 heads tall overall)
  const headLathe = makeLathe(
    [
      [0.0, 0.99],
      [0.135, 1.005],
      [0.200, 1.065],
      [0.210, 1.140],
      [0.194, 1.225],
      [0.125, 1.285],
      [0.0, 1.300],
    ],
    28,
    { rot: [0, -Math.PI * 0.5, 0], scale: [1.05, 1.0, 0.97] },
  );
  skinHeadParts.push(headLathe);

  // Ears
  for (const side of [-1, 1] as const) {
    skinHeadParts.push(
      makeTransformed(new THREE.SphereGeometry(0.042, 12, 10), {
        pos: [side * 0.214, 1.13, -0.005],
        scale: [0.76, 1.08, 0.85],
      }),
    );
  }

  // Tiny button nose
  skinHeadParts.push(
    makeTransformed(new THREE.SphereGeometry(0.019, 10, 8), {
      pos: [0, 1.096, 0.211],
      scale: [1.1, 0.9, 0.95],
    }),
  );

  // Neck
  skinHeadParts.push(
    makeTransformed(new THREE.CylinderGeometry(0.062, 0.076, 0.11, 18), {
      pos: [0, 0.965, 0],
    }),
  );

  // Serious / focused subtle downward-curved mouth line
  darkInkHeadParts.push(
    makeTransformed(new THREE.TorusGeometry(0.025, 0.0042, 6, 12, Math.PI * 0.55), {
      pos: [0, 1.046, 0.194],
      rot: [0, 0, Math.PI * 0.22],
    }),
  );

  // Expressive White Oval Eyes + Dark Outlines (standalone GLB look matching reference)
  for (const side of [-1, 1] as const) {
    const ex = side * 0.070;
    const ey = 1.126;
    const ez = 0.200;
    const ry = side * 0.24;
    eyeWhiteParts.push(
      makeTransformed(new THREE.SphereGeometry(0.043, 14, 12), {
        pos: [ex, ey, ez],
        rot: [0, ry, 0],
        scale: [0.86, 1.12, 0.28],
      }),
    );
    eyeOutlineParts.push(
      makeTransformed(new THREE.TorusGeometry(0.042, 0.0046, 6, 20), {
        pos: [ex, ey, ez + 0.004],
        rot: [0, ry, 0],
        scale: [0.86, 1.12, 0.45],
      }),
    );
  }

  // 2. Fluffy Chocolate-Brown Curly Hair (skull cap + scalloped bangs + tucked cheek & nape curls)
  hairParts.push(
    makeTransformed(new THREE.SphereGeometry(0.212, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), {
      pos: [0, 1.168, -0.006],
      scale: [1.04, 0.96, 0.98],
    }),
  );

  const curlSpecs: Array<[number, number, number, number]> = [
    // Front scalloped bangs peeking out cleanly between forehead/eyes and raised cap brim
    [-0.128, 1.202, 0.158, 0.048],
    [-0.046, 1.210, 0.184, 0.048],
    [0.046, 1.210, 0.184, 0.048],
    [0.128, 1.202, 0.158, 0.048],
    // Soft temple & cheek-framing curls (tucked closer to face so silhouette matches turnaround)
    [-0.184, 1.186, 0.088, 0.056],
    [0.184, 1.186, 0.088, 0.056],
    [-0.204, 1.140, 0.015, 0.066],
    [0.204, 1.140, 0.015, 0.066],
    [-0.196, 1.078, -0.055, 0.066],
    [0.196, 1.078, -0.055, 0.066],
    // Lush back-of-head curly cloud (matching back turnaround)
    [0.0, 1.155, -0.176, 0.098],
    [-0.115, 1.145, -0.155, 0.090],
    [0.115, 1.145, -0.155, 0.090],
    [-0.165, 1.075, -0.120, 0.082],
    [0.165, 1.075, -0.120, 0.082],
    [-0.078, 1.055, -0.180, 0.088],
    [0.078, 1.055, -0.180, 0.088],
    [0.0, 1.038, -0.186, 0.088],
    [-0.132, 1.008, -0.132, 0.068],
    [0.132, 1.008, -0.132, 0.068],
    [0.0, 0.998, -0.148, 0.072],
  ];
  for (const [cx, cy, cz, cr] of curlSpecs) {
    hairParts.push(
      makeTransformed(new THREE.SphereGeometry(cr, 12, 10), {
        pos: [cx, cy, cz],
      }),
    );
  }

  // 3. Mustard-Yellow Corduroy Duck Cap (seated slightly higher & tilted back so eyes & bangs stay clear)
  capParts.push(
    makeTransformed(new THREE.SphereGeometry(0.222, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.53), {
      pos: [0, 1.242, -0.010],
      rot: [-0.14, 0, 0],
      scale: [1.03, 0.92, 1.05],
    }),
  );
  // Fuzzy pom-pom at crown
  capParts.push(
    makeTransformed(new THREE.SphereGeometry(0.036, 14, 10), {
      pos: [0, 1.422, -0.032],
    }),
  );
  // Neat curved front cap brim angled gently up so eyes remain unobstructed from camera
  capParts.push(
    makeTransformed(
      new THREE.CylinderGeometry(0.224, 0.228, 0.019, 22, 1, false, -Math.PI * 0.33, Math.PI * 0.66),
      {
        pos: [0, 1.248, 0.056],
        rot: [-0.14, 0, 0],
        scale: [1.0, 1.0, 1.08],
      },
    ),
  );
  // Orange duck bill seated on front cap above brim (+Z)
  billOrangeParts.push(
    makeTransformed(new THREE.SphereGeometry(0.072, 16, 12), {
      pos: [0, 1.288, 0.220],
      rot: [-0.10, 0, 0],
      scale: [1.26, 0.36, 0.98],
    }),
  );
  // Glossy black dot duck eyes on cap
  for (const side of [-1, 1] as const) {
    darkInkCapParts.push(
      makeTransformed(new THREE.SphereGeometry(0.015, 10, 8), {
        pos: [side * 0.070, 1.348, 0.178],
      }),
    );
  }

  // 4. Lavender 3/4-Sleeve Crewneck Sweatshirt (Slender kid torso y = 0.60 -> 0.945)
  sweaterTorsoParts.push(
    makeLathe(
      [
        [0.0, 0.60],
        [0.178, 0.61],
        [0.186, 0.70],
        [0.176, 0.82],
        [0.148, 0.905],
        [0.082, 0.945],
        [0.0, 0.945],
      ],
      26,
      { scale: [1.0, 1.0, 0.84] },
    ),
  );
  // Ribbed neckline collar
  sweaterTorsoParts.push(
    makeTransformed(new THREE.TorusGeometry(0.078, 0.016, 10, 22), {
      pos: [0, 0.940, 0],
      rot: [Math.PI * 0.5, 0, 0],
      scale: [1.0, 0.88, 1.0],
    }),
  );

  // 5. Left & Right 3/4 Sleeves + Forearms + 5-Finger Hands in graceful ~33 deg A-pose
  for (const side of [-1, 1] as const) {
    const sleeveParts = side === 1 ? sweaterLeftArmParts : sweaterRightArmParts;
    const armSkin = side === 1 ? skinLeftArmParts : skinRightArmParts;

    const shoulderPt = new THREE.Vector3(side * 0.150, 0.900, 0);
    const elbowPt = new THREE.Vector3(side * 0.275, 0.710, 0.015);
    const wristPt = new THREE.Vector3(side * 0.380, 0.525, 0.035);
    const armDir = new THREE.Vector3().subVectors(wristPt, shoulderPt).normalize();

    // Puffed knit sleeve down to rolled cuff just below elbow
    sleeveParts.push(makeCapsuleBetween(shoulderPt, elbowPt, 0.064, 8, 16));
    // Rolled fabric cuff ring at 3/4 sleeve end
    const cuffQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), armDir);
    const cuffEuler = new THREE.Euler().setFromQuaternion(cuffQuat, 'XYZ');
    sleeveParts.push(
      makeTransformed(new THREE.TorusGeometry(0.058, 0.019, 10, 18), {
        pos: [elbowPt.x, elbowPt.y, elbowPt.z],
        rot: [cuffEuler.x, cuffEuler.y, cuffEuler.z],
      }),
    );

    // Bare forearm skin
    armSkin.push(makeCapsuleBetween(elbowPt, wristPt, 0.036, 8, 14));

    // Sculpted 5-Finger Hand oriented along A-pose arm direction (reaching mid-shorts y ~ 0.43)
    const palmCenter = wristPt.clone().addScaledVector(armDir, 0.042);
    const handQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), armDir);
    const handEuler = new THREE.Euler().setFromQuaternion(handQuat, 'XYZ');
    armSkin.push(
      makeTransformed(new THREE.SphereGeometry(0.042, 14, 12), {
        pos: [palmCenter.x, palmCenter.y, palmCenter.z],
        rot: [handEuler.x, handEuler.y, handEuler.z],
        scale: [0.95, 1.05, 0.55],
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
      { baseOffset: [0.014, 0.030, 0.022], dirOffset: [0.45, 0.6, 0.55], len: 0.038, rad: 0.0115 },
      { baseOffset: [0.034, 0.022, 0.012], dirOffset: [0.92, 0.25, 0.14], len: 0.044, rad: 0.010 },
      { baseOffset: [0.040, 0.007, 0.004], dirOffset: [0.98, 0.04, 0.05], len: 0.049, rad: 0.010 },
      { baseOffset: [0.038, -0.009, -0.004], dirOffset: [0.95, -0.14, -0.04], len: 0.044, rad: 0.0095 },
      { baseOffset: [0.032, -0.024, -0.011], dirOffset: [0.88, -0.32, -0.12], len: 0.036, rad: 0.0085 },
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
  }

  // 6. Rust-Orange Tailored Shorts + Taupe Pockets (y = 0.39 -> 0.635, longer clean silhouette)
  shortsParts.push(
    makeLathe(
      [
        [0.0, 0.51],
        [0.175, 0.52],
        [0.188, 0.58],
        [0.180, 0.635],
        [0.0, 0.635],
      ],
      24,
      { scale: [1.0, 1.0, 0.84] },
    ),
  );
  // Left & Right flared shorts legs (y = 0.39 -> 0.57)
  for (const side of [-1, 1] as const) {
    shortsParts.push(
      makeLathe(
        [
          [0.075, 0.39],
          [0.108, 0.39],
          [0.110, 0.47],
          [0.100, 0.57],
          [0.0, 0.57],
        ],
        20,
        { pos: [side * 0.095, 0, 0], scale: [1.0, 1.0, 1.04] },
      ),
    );
  }

  // Front slanted pockets (Left pocket x > 0 gets the embroidered bird texture!)
  for (const side of [-1, 1] as const) {
    const pocketTarget = side === 1 ? pocketBirdParts : pocketPlainParts;
    pocketTarget.push(
      makeTransformed(new THREE.BoxGeometry(0.095, 0.115, 0.022), {
        pos: [side * 0.115, 0.535, 0.105],
        rot: [-0.05, side * 0.50, side * -0.04],
      }),
    );
    // Back pentagon-style pocket flaps
    pocketPlainParts.push(
      makeTransformed(new THREE.BoxGeometry(0.085, 0.098, 0.022), {
        pos: [side * 0.085, 0.535, -0.128],
        rot: [0.05, side * -0.22, 0],
      }),
    );
  }

  // 7. Diagonal Crossbody Strap & Dragonfruit Satchel (Left shoulder -> Right hip!)
  const strapCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.112, 0.935, 0.01),   // Top of left shoulder
      new THREE.Vector3(0.02, 0.80, 0.156),    // Across front chest
      new THREE.Vector3(-0.12, 0.68, 0.12),    // Front right waist
      new THREE.Vector3(-0.195, 0.60, 0.03),   // Right hip ring where satchel hangs
      new THREE.Vector3(-0.12, 0.68, -0.12),   // Back right waist
      new THREE.Vector3(0.02, 0.80, -0.154),   // Across back
    ],
    true,
  );
  strapParts.push(normalizeGeometry(new THREE.TubeGeometry(strapCurve, 44, 0.013, 8, true)));

  // Dragonfruit Satchel hanging cleanly at Right Hip (-0.205, 0.515, 0.035)
  satchelPinkParts.push(
    makeTransformed(new THREE.SphereGeometry(0.082, 18, 14), {
      pos: [-0.205, 0.515, 0.035],
      rot: [0.08, 0.25, -0.18],
      scale: [0.85, 1.24, 0.82],
    }),
  );
  const dragonLeafSpecs: Array<[number, number, number, number, number, number]> = [
    [-0.205, 0.625, 0.035, 0.1, 0, -0.15],
    [-0.252, 0.592, 0.062, 0.35, 0, 0.62],
    [-0.158, 0.582, 0.062, 0.35, 0, -0.68],
    [-0.242, 0.568, -0.002, -0.4, 0, 0.65],
    [-0.262, 0.512, 0.056, 0.5, 0, 0.95],
    [-0.176, 0.482, 0.082, 0.9, 0, -0.25],
    [-0.224, 0.472, -0.030, -0.95, 0, 0.42],
  ];
  for (const [lx, ly, lz, rx, ry, rz] of dragonLeafSpecs) {
    satchelGreenParts.push(
      makeTransformed(new THREE.ConeGeometry(0.020, 0.064, 5), {
        pos: [lx, ly, lz],
        rot: [rx, ry, rz],
      }),
    );
  }

  // 8. Bare Knees & Taller Sage-Green Rain Boots with Orange Cuff & Lugged Sole (flush at y = 0)
  for (const side of [-1, 1] as const) {
    const legSkin = side === 1 ? skinLeftLegParts : skinRightLegParts;
    const bootMain = side === 1 ? bootLeftParts : bootRightParts;
    const bootTrim = side === 1 ? bootAccentLeftParts : bootAccentRightParts;
    const lx = side * 0.095;

    // Bare knee & lower thigh (y = 0.27 -> 0.42)
    legSkin.push(
      makeTransformed(new THREE.CapsuleGeometry(0.044, 0.14, 8, 14), {
        pos: [lx, 0.34, 0],
      }),
    );

    // Taller sage-green boot shaft (y = 0.034 -> 0.285)
    bootMain.push(
      makeLathe(
        [
          [0.0, 0.034],
          [0.068, 0.036],
          [0.062, 0.16],
          [0.071, 0.285],
          [0.054, 0.285],
          [0.0, 0.255],
        ],
        20,
        { pos: [lx, 0, 0] },
      ),
    );
    // Rounded boot toe facing +Z
    bootMain.push(
      makeTransformed(new THREE.SphereGeometry(0.066, 14, 12), {
        pos: [lx, 0.062, 0.052],
        scale: [0.95, 0.62, 1.38],
      }),
    );

    // Orange top collar trim ring
    bootTrim.push(
      makeTransformed(new THREE.TorusGeometry(0.070, 0.011, 8, 20), {
        pos: [lx, 0.285, 0],
        rot: [Math.PI * 0.5, 0, 0],
      }),
    );

    // Thick orange lugged rubber sole flush at y = 0
    bootTrim.push(
      makeTransformed(new THREE.CylinderGeometry(0.072, 0.075, 0.034, 20), {
        pos: [lx, 0.017, 0.022],
        scale: [1.0, 1.0, 1.48],
      }),
    );
  }

  return {
    skinHead: mergeNormalized(skinHeadParts),
    skinTorso: skinTorsoParts.length > 0 ? mergeNormalized(skinTorsoParts) : null,
    skinLeftArm: mergeNormalized(skinLeftArmParts),
    skinRightArm: mergeNormalized(skinRightArmParts),
    skinLeftLeg: mergeNormalized(skinLeftLegParts),
    skinRightLeg: mergeNormalized(skinRightLegParts),

    sweaterTorso: mergeNormalized(sweaterTorsoParts),
    sweaterLeftArm: mergeNormalized(sweaterLeftArmParts),
    sweaterRightArm: mergeNormalized(sweaterRightArmParts),

    shorts: mergeNormalized(shortsParts),
    pocketPlain: mergeNormalized(pocketPlainParts),
    pocketBird: mergeNormalized(pocketBirdParts),

    bootLeft: mergeNormalized(bootLeftParts),
    bootRight: mergeNormalized(bootRightParts),
    bootAccentLeft: mergeNormalized(bootAccentLeftParts),
    bootAccentRight: mergeNormalized(bootAccentRightParts),

    hair: mergeNormalized(hairParts),
    cap: mergeNormalized(capParts),
    billOrange: mergeNormalized(billOrangeParts),
    darkInkHead: mergeNormalized(darkInkHeadParts),
    darkInkCap: mergeNormalized(darkInkCapParts),
    eyeWhite: mergeNormalized(eyeWhiteParts),
    eyeOutline: mergeNormalized(eyeOutlineParts),

    strap: mergeNormalized(strapParts),
    satchelPink: mergeNormalized(satchelPinkParts),
    satchelGreen: mergeNormalized(satchelGreenParts),
  };
}

// ---------------------------------------------------------------------------
// Build Complete Rigged Character Scene, Export .GLB & Verify Round-Trip
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  installNodeGltfShims();

  const characterRoot = new THREE.Group();
  characterRoot.name = 'ExplorerBoy';

  const skelBuild = createBoySkeleton();
  characterRoot.add(skelBuild.rootBone);

  const capTex = createCorduroyCapTexture();
  const faceTex = createFaceSkinTexture();
  const sweaterTex = createSweaterKnitTexture();
  const pocketBirdTex = createPocketBirdTexture();

  const matFace = new THREE.MeshStandardMaterial({
    name: 'SkinFaceMat',
    map: faceTex,
    roughness: 0.72,
    metalness: 0.0,
  });
  const matSkin = new THREE.MeshStandardMaterial({
    name: 'SkinMat',
    color: 0xe7b798,
    roughness: 0.72,
    metalness: 0.0,
  });
  const matSweater = new THREE.MeshStandardMaterial({
    name: 'SweaterMat',
    map: sweaterTex,
    roughness: 0.85,
    metalness: 0.0,
  });
  const matShorts = new THREE.MeshStandardMaterial({
    name: 'ShortsMat',
    color: 0xcb6736,
    roughness: 0.82,
    metalness: 0.0,
  });
  const matPocketPlain = new THREE.MeshStandardMaterial({
    name: 'PocketPlainMat',
    color: 0x8f837b,
    roughness: 0.86,
    metalness: 0.0,
  });
  const matPocketBird = new THREE.MeshStandardMaterial({
    name: 'PocketBirdMat',
    map: pocketBirdTex,
    roughness: 0.86,
    metalness: 0.0,
  });
  const matBoots = new THREE.MeshStandardMaterial({
    name: 'BootsSageMat',
    color: 0x7da98f,
    roughness: 0.36,
    metalness: 0.04,
  });
  const matBootAccent = new THREE.MeshStandardMaterial({
    name: 'BootOrangeMat',
    color: 0xdd6f30,
    roughness: 0.48,
    metalness: 0.02,
  });
  const matHair = new THREE.MeshStandardMaterial({
    name: 'HairMat',
    color: 0x38241c,
    roughness: 0.88,
    metalness: 0.0,
  });
  const matCap = new THREE.MeshStandardMaterial({
    name: 'CapYellowMat',
    map: capTex,
    roughness: 0.80,
    metalness: 0.0,
  });
  const matBill = new THREE.MeshStandardMaterial({
    name: 'CapDuckBillMat',
    color: 0xde6b2c,
    roughness: 0.52,
    metalness: 0.0,
  });
  const matDarkInk = new THREE.MeshStandardMaterial({
    name: 'DarkInkMat',
    color: 0x221714,
    roughness: 0.45,
    metalness: 0.0,
  });
  const matEyeWhite = new THREE.MeshStandardMaterial({
    name: 'EyeWhiteMat',
    color: 0xfffef9,
    emissive: 0xfff6dc,
    emissiveIntensity: 0.15,
    roughness: 0.35,
    metalness: 0.0,
  });
  const matStrap = new THREE.MeshStandardMaterial({
    name: 'StrapMat',
    color: 0xc9632c,
    roughness: 0.72,
    metalness: 0.0,
  });
  const matSatchelPink = new THREE.MeshStandardMaterial({
    name: 'SatchelPinkMat',
    color: 0xd83e72,
    roughness: 0.64,
    metalness: 0.0,
  });
  const matSatchelGreen = new THREE.MeshStandardMaterial({
    name: 'SatchelGreenMat',
    color: 0x7ba93d,
    roughness: 0.66,
    metalness: 0.0,
  });

  const parts = buildBoyCharacterParts();
  const rigEntries: Array<{
    geo: THREE.BufferGeometry | null;
    mat: THREE.Material;
    region: BoyRigPartRegion;
    name: string;
  }> = [
    { geo: parts.skinHead, mat: matFace, region: 'head', name: 'BoyHeadFace' },
    { geo: parts.skinLeftArm, mat: matSkin, region: 'leftArm', name: 'BoyLeftArmSkin' },
    { geo: parts.skinRightArm, mat: matSkin, region: 'rightArm', name: 'BoyRightArmSkin' },
    { geo: parts.skinLeftLeg, mat: matSkin, region: 'leftLeg', name: 'BoyLeftLegSkin' },
    { geo: parts.skinRightLeg, mat: matSkin, region: 'rightLeg', name: 'BoyRightLegSkin' },
    { geo: parts.sweaterTorso, mat: matSweater, region: 'torso', name: 'BoySweaterTorso' },
    { geo: parts.sweaterLeftArm, mat: matSweater, region: 'leftArm', name: 'BoySweaterLeftSleeve' },
    { geo: parts.sweaterRightArm, mat: matSweater, region: 'rightArm', name: 'BoySweaterRightSleeve' },
    { geo: parts.shorts, mat: matShorts, region: 'shorts', name: 'BoyShorts' },
    { geo: parts.pocketPlain, mat: matPocketPlain, region: 'shorts', name: 'BoyPocketsPlain' },
    { geo: parts.pocketBird, mat: matPocketBird, region: 'shorts', name: 'BoyPocketBirdPatch' },
    { geo: parts.bootLeft, mat: matBoots, region: 'leftLeg', name: 'BoyBootLeft' },
    { geo: parts.bootRight, mat: matBoots, region: 'rightLeg', name: 'BoyBootRight' },
    { geo: parts.bootAccentLeft, mat: matBootAccent, region: 'leftLeg', name: 'BoyBootAccentLeft' },
    { geo: parts.bootAccentRight, mat: matBootAccent, region: 'rightLeg', name: 'BoyBootAccentRight' },
    { geo: parts.hair, mat: matHair, region: 'head', name: 'BoyCurlyHair' },
    { geo: parts.cap, mat: matCap, region: 'cap', name: 'BoyDuckCap' },
    { geo: parts.billOrange, mat: matBill, region: 'cap', name: 'BoyDuckBill' },
    { geo: parts.darkInkHead, mat: matDarkInk, region: 'head', name: 'BoyFaceInk' },
    { geo: parts.darkInkCap, mat: matDarkInk, region: 'cap', name: 'BoyCapEyes' },
    { geo: parts.eyeWhite, mat: matEyeWhite, region: 'head', name: 'BoyStaticEyes' },
    { geo: parts.eyeOutline, mat: matDarkInk, region: 'head', name: 'BoyStaticEyeOutlines' },
    { geo: parts.strap, mat: matStrap, region: 'torso', name: 'BoyCrossbodyStrap' },
    { geo: parts.satchelPink, mat: matSatchelPink, region: 'satchel', name: 'BoyDragonfruitBag' },
    { geo: parts.satchelGreen, mat: matSatchelGreen, region: 'satchel', name: 'BoyDragonfruitLeaves' },
  ];

  for (const entry of rigEntries) {
    if (!entry.geo) continue;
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
  const outPath = path.join(outDir, 'boy_character.glb');
  const outBytes = Buffer.from(glbBuffer);
  fs.writeFileSync(outPath, outBytes);

  // Verify GLB binary header & JSON chunk cleanly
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
    animations?: Array<{ name?: string; channels?: unknown[] }>;
    images?: Array<{ mimeType?: string }>;
    materials?: Array<{ name?: string }>;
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
