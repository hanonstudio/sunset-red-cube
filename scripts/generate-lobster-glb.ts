import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  autoRigLobsterGeometryToSkeleton,
  buildLobsterAnimationClips,
  createLobsterSkeleton,
  type LobsterRigPartRegion,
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
// Procedural Textures Matching Lobster Kid Front & Back Reference Photos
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

function createLobsterPlushTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(256, 256, (u, v, x, y) => {
    // Rich scarlet plush red fur texture with delicate fibrous fleece shading
    const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    const noise = (hash - Math.floor(hash) - 0.5) * 0.08;
    const tuft = Math.sin(u * Math.PI * 38) * Math.cos(v * Math.PI * 38) * 0.035;
    const shade = 0.96 + noise + tuft;
    return [218 * shade, 54 * shade, 40 * shade, 255];
  });
}

function createLobsterSkinTexture(): THREE.DataTexture {
  return makeRgbaDataTexture(128, 128, (u, v) => {
    const r = 224;
    const g = 175;
    const b = 140;
    const shade = 0.97 + Math.sin(u * Math.PI * 6) * 0.015 + Math.cos(v * Math.PI * 6) * 0.015;
    return [r * shade, g * shade, b * shade, 255];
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
  if (!merged) throw new Error('Failed to merge lobster character geometry parts');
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

function makeTaperedCurveTube(
  points: Array<[number, number, number]>,
  baseRadius: number,
  tipRadius: number,
  tubularSegs = 16,
  radialSegs = 10,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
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
    const rad = THREE.MathUtils.lerp(baseRadius, tipRadius, Math.pow(t, 1.15));

    for (let j = 0; j <= radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const cos = -Math.cos(phi);
      const sin = Math.sin(phi);
      n.set(
        cos * N.x + sin * B.x,
        cos * N.y + sin * B.y,
        cos * N.z + sin * B.z,
      ).normalize();
      positions.push(p.x + rad * n.x, p.y + rad * n.y, p.z + rad * n.z);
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
// Evil Lobster Kid Geometry Assembly (+Z forward, +Y up, +X left)
// ---------------------------------------------------------------------------
function buildLobsterCharacterParts() {
  const skinHeadParts: THREE.BufferGeometry[] = [];
  const hairParts: THREE.BufferGeometry[] = [];
  const darkInkHeadParts: THREE.BufferGeometry[] = [];
  const eyeWhiteParts: THREE.BufferGeometry[] = [];
  const eyeOutlineParts: THREE.BufferGeometry[] = [];

  const hoodRedParts: THREE.BufferGeometry[] = [];
  const stalkEyeWhiteParts: THREE.BufferGeometry[] = [];
  const stalkEyePupilParts: THREE.BufferGeometry[] = [];

  const torsoRedParts: THREE.BufferGeometry[] = [];
  const torsoSeamRedParts: THREE.BufferGeometry[] = [];
  const leftArmParts: THREE.BufferGeometry[] = [];
  const rightArmParts: THREE.BufferGeometry[] = [];
  const leftClawParts: THREE.BufferGeometry[] = [];
  const rightClawParts: THREE.BufferGeometry[] = [];
  const leftLegParts: THREE.BufferGeometry[] = [];
  const rightLegParts: THREE.BufferGeometry[] = [];
  const tailParts: THREE.BufferGeometry[] = [];

  // 1. Kid Head, Ears, Nose, Frowning Mouth & Curly Hair Bangs inside Hood
  skinHeadParts.push(
    makeTransformed(new THREE.SphereGeometry(0.185, 24, 18), {
      pos: [0, 1.14, 0.025],
      scale: [1.0, 1.02, 0.96],
    }),
  );
  for (const side of [-1, 1] as const) {
    skinHeadParts.push(
      makeTransformed(new THREE.SphereGeometry(0.036, 10, 8), {
        pos: [side * 0.18, 1.12, 0.025],
        scale: [0.65, 1.0, 0.85],
      }),
    );
  }
  skinHeadParts.push(
    makeTransformed(new THREE.SphereGeometry(0.021, 10, 8), {
      pos: [0, 1.108, 0.205],
    }),
  );

  // Grumpy frown mouth (curved downward)
  darkInkHeadParts.push(
    makeTransformed(new THREE.TorusGeometry(0.028, 0.0055, 6, 12, Math.PI * 0.68), {
      pos: [0, 1.045, 0.194],
      rot: [0, 0, Math.PI * 0.16],
    }),
  );

  // Static white circular eyes + dark ink rims (also kept crisp in-game!)
  for (const side of [-1, 1] as const) {
    const ex = side * 0.062;
    const ey = 1.145;
    const ez = 0.195;
    eyeWhiteParts.push(
      makeTransformed(new THREE.SphereGeometry(0.038, 14, 12), {
        pos: [ex, ey, ez],
        scale: [0.95, 1.08, 0.34],
        rot: [0, side * 0.22, 0],
      }),
    );
    eyeOutlineParts.push(
      makeTransformed(new THREE.TorusGeometry(0.038, 0.006, 6, 18), {
        pos: [ex, ey, ez + 0.003],
        scale: [0.95, 1.08, 0.65],
        rot: [0, side * 0.22, 0],
      }),
    );
  }

  // Curly dark brown hair bangs tucked inside the lobster hood forehead
  const bangCurls: Array<[number, number, number, number]> = [
    [-0.125, 1.215, 0.145, 0.052],
    [-0.072, 1.242, 0.168, 0.056],
    [-0.014, 1.248, 0.176, 0.060],
    [0.046, 1.242, 0.172, 0.056],
    [0.105, 1.222, 0.155, 0.052],
    [-0.142, 1.175, 0.125, 0.045],
    [0.142, 1.175, 0.125, 0.045],
    [0.0, 1.275, 0.115, 0.068],
  ];
  for (const [bx, by, bz, br] of bangCurls) {
    hairParts.push(
      makeTransformed(new THREE.SphereGeometry(br, 12, 10), {
        pos: [bx, by, bz],
        scale: [1.08, 0.92, 0.92],
      }),
    );
  }

  // 2. Plush Lobster Hood (back shell + open face framing rim + chin collar)
  hoodRedParts.push(
    // Main back & side hood dome (carved open on +Z face via open arc sphere)
    makeTransformed(
      new THREE.SphereGeometry(0.258, 26, 20, Math.PI * 0.24, Math.PI * 1.52, 0, Math.PI * 0.92),
      {
        pos: [0, 1.16, -0.015],
        rot: [0, Math.PI * 0.5, 0],
        scale: [1.04, 1.08, 1.10],
      },
    ),
    // Top brow / lobster carapace ridge over forehead
    makeTransformed(new THREE.SphereGeometry(0.235, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), {
      pos: [0, 1.205, 0.025],
      rot: [-0.28, 0, 0],
      scale: [1.02, 0.88, 1.12],
    }),
    // Face-framing padded hood rim
    makeTransformed(new THREE.TorusGeometry(0.205, 0.044, 12, 28), {
      pos: [0, 1.145, 0.135],
      scale: [0.98, 1.12, 1.0],
    }),
    // High plush neck zip collar
    makeTransformed(new THREE.CylinderGeometry(0.145, 0.175, 0.088, 22), {
      pos: [0, 0.975, 0.01],
    }),
  );

  // Lobster Eye Stalks on top of hood + 2 Tall Top Antennae + 2 Drooping Whisker Feelers
  for (const side of [-1, 1] as const) {
    const ex = side * 0.112;
    const ey = 1.402;
    const ez = 0.125;
    // Red eye socket bulb
    hoodRedParts.push(
      makeTransformed(new THREE.SphereGeometry(0.042, 14, 12), {
        pos: [ex, ey, ez],
      }),
    );
    // White sclera sphere protruding forward
    stalkEyeWhiteParts.push(
      makeTransformed(new THREE.SphereGeometry(0.033, 14, 12), {
        pos: [ex, ey + 0.004, ez + 0.025],
      }),
    );
    // Black pupil dot
    stalkEyePupilParts.push(
      makeTransformed(new THREE.SphereGeometry(0.015, 10, 8), {
        pos: [ex, ey + 0.005, ez + 0.052],
      }),
    );

    // Tall upward curved segmented antenna
    hoodRedParts.push(
      makeTaperedCurveTube(
        [
          [side * 0.045, 1.385, 0.075],
          [side * 0.072, 1.48, 0.085],
          [side * 0.112, 1.56, 0.062],
          [side * 0.155, 1.62, 0.028],
        ],
        0.017,
        0.010,
        14,
        10,
      ),
    );
    // Segmented ring collar halfway up each tall antenna
    torsoSeamRedParts.push(
      makeTransformed(new THREE.TorusGeometry(0.017, 0.005, 8, 12), {
        pos: [side * 0.082, 1.50, 0.078],
        rot: [Math.PI * 0.45, side * -0.25, 0],
      }),
    );

    // Drooping side whisker antenna sweeping wide
    hoodRedParts.push(
      makeTaperedCurveTube(
        [
          [side * 0.095, 1.335, 0.145],
          [side * 0.185, 1.305, 0.135],
          [side * 0.255, 1.245, 0.095],
          [side * 0.305, 1.195, 0.055],
        ],
        0.015,
        0.008,
        14,
        10,
      ),
    );
  }

  // 3. Quilted Segmented Lobster Torso & 3 Pairs of Little Side Legs
  // Core plush torso body (y = 0.54..0.95)
  torsoRedParts.push(
    makeTransformed(new THREE.CylinderGeometry(0.185, 0.205, 0.38, 24), {
      pos: [0, 0.74, 0],
      scale: [1.08, 1.0, 0.88],
    }),
    // Quilted puffy horizontal rib pillows (3 tiers)
    makeTransformed(new THREE.SphereGeometry(0.205, 22, 14), {
      pos: [0, 0.85, 0.005],
      scale: [1.02, 0.44, 0.88],
    }),
    makeTransformed(new THREE.SphereGeometry(0.214, 22, 14), {
      pos: [0, 0.735, 0.008],
      scale: [1.04, 0.46, 0.90],
    }),
    makeTransformed(new THREE.SphereGeometry(0.208, 22, 14), {
      pos: [0, 0.62, 0.008],
      scale: [1.02, 0.46, 0.88],
    }),
    // Rounded lower belly / pelvic shell flap matching the front photo
    makeTransformed(new THREE.SphereGeometry(0.182, 20, 14), {
      pos: [0, 0.535, 0.015],
      scale: [1.05, 0.62, 0.86],
    }),
  );

  // Subtle recessed seam bands between quilted lobster ribs
  for (const seamY of [0.79, 0.675, 0.568]) {
    torsoSeamRedParts.push(
      makeTransformed(new THREE.TorusGeometry(0.186, 0.011, 8, 26), {
        pos: [0, seamY, 0.005],
        rot: [Math.PI * 0.5, 0, 0],
        scale: [1.03, 0.88, 1.0],
      }),
    );
  }

  // 3 pairs of little plush side legs dangling off the sides of the lobster torso
  for (const side of [-1, 1] as const) {
    const legPairs: Array<[number, number, number]> = [
      [0.72, 0.025, 0.16],
      [0.64, 0.010, 0.19],
      [0.56, -0.008, 0.22],
    ];
    for (const [ly, lz, flare] of legPairs) {
      torsoRedParts.push(
        makeTaperedCurveTube(
          [
            [side * 0.18, ly, lz],
            [side * (0.245 + flare * 0.08), ly - 0.045, lz + 0.01],
            [side * (0.26 + flare * 0.14), ly - 0.125, lz + 0.015],
          ],
          0.024,
          0.013,
          10,
          10,
        ),
      );
    }
  }

  // 4. Plush Sleeves + Big Lobster Claws on Left & Right Arms
  for (const side of [-1, 1] as const) {
    const shoulder = new THREE.Vector3(side * 0.16, 0.89, 0);
    const elbow = new THREE.Vector3(side * 0.275, 0.71, 0.015);
    const wrist = new THREE.Vector3(side * 0.375, 0.535, 0.035);
    const armTarget = side > 0 ? leftArmParts : rightArmParts;
    const clawTarget = side > 0 ? leftClawParts : rightClawParts;

    // Puffy plush arm sleeves
    armTarget.push(
      makeTransformed(new THREE.SphereGeometry(0.082, 14, 12), {
        pos: [side * 0.175, 0.885, 0],
      }),
      makeCapsuleBetween(shoulder, elbow, 0.068, 8, 14),
      makeCapsuleBetween(elbow, wrist, 0.062, 8, 14),
      // Soft wrist cuff
      makeTransformed(new THREE.TorusGeometry(0.056, 0.014, 8, 16), {
        pos: [wrist.x, wrist.y, wrist.z],
        rot: [Math.PI * 0.5, 0, side * 0.48],
      }),
    );

    // Big plush 2-pronged Lobster Claw centered on LeftHand / RightHand
    const palmX = side * 0.445;
    const palmY = 0.435;
    const palmZ = 0.050;
    clawTarget.push(
      // Rounded plush claw palm
      makeTransformed(new THREE.SphereGeometry(0.092, 18, 14), {
        pos: [palmX, palmY, palmZ],
        rot: [0.15, 0, side * 0.35],
        scale: [0.85, 1.15, 0.72],
      }),
      // Large outer curved pincer finger
      makeTaperedCurveTube(
        [
          [palmX + side * 0.045, palmY - 0.035, palmZ],
          [palmX + side * 0.075, palmY - 0.115, palmZ + 0.01],
          [palmX + side * 0.040, palmY - 0.175, palmZ + 0.025],
          [palmX - side * 0.005, palmY - 0.165, palmZ + 0.035],
        ],
        0.044,
        0.018,
        14,
        12,
      ),
      // Inner opposing thumb pincer finger
      makeTaperedCurveTube(
        [
          [palmX - side * 0.035, palmY - 0.040, palmZ + 0.015],
          [palmX - side * 0.062, palmY - 0.102, palmZ + 0.028],
          [palmX - side * 0.035, palmY - 0.145, palmZ + 0.038],
        ],
        0.033,
        0.015,
        12,
        10,
      ),
    );
  }

  // 5. Curved Segmented Lobster Tail & 5-Lobed Fan Fin (curving toward back-left +X/-Z)
  const tailSegments: Array<{ pos: [number, number, number]; rot: [number, number, number]; rx: number; ry: number; rz: number }> = [
    { pos: [0.025, 0.505, -0.145], rot: [0.55, 0.24, -0.18], rx: 0.135, ry: 0.088, rz: 0.105 },
    { pos: [0.068, 0.422, -0.220], rot: [0.68, 0.34, -0.24], rx: 0.120, ry: 0.082, rz: 0.098 },
    { pos: [0.115, 0.338, -0.290], rot: [0.78, 0.42, -0.28], rx: 0.105, ry: 0.076, rz: 0.090 },
    { pos: [0.165, 0.256, -0.352], rot: [0.85, 0.48, -0.32], rx: 0.090, ry: 0.068, rz: 0.080 },
  ];
  for (const seg of tailSegments) {
    tailParts.push(
      makeTransformed(new THREE.SphereGeometry(1, 18, 12), {
        pos: seg.pos,
        rot: seg.rot,
        scale: [seg.rx, seg.ry, seg.rz],
      }),
    );
  }
  // 5 fanned paddle lobes at tail tip
  const fanAngles = [-0.62, -0.31, 0, 0.31, 0.62];
  for (const fa of fanAngles) {
    const lobeOffsetX = 0.215 + Math.sin(fa) * 0.078;
    const lobeOffsetY = 0.178 + Math.cos(fa) * 0.025 - 0.02;
    const lobeOffsetZ = -0.398 - Math.cos(fa) * 0.028;
    tailParts.push(
      makeTransformed(new THREE.SphereGeometry(0.056, 14, 10), {
        pos: [lobeOffsetX, lobeOffsetY, lobeOffsetZ],
        rot: [0.75, 0.48, fa - 0.32],
        scale: [0.68, 1.35, 0.38],
      }),
    );
  }

  // 6. Plush Red Pant Legs & Cuffed Slipper Boots (flush at y = 0)
  for (const side of [-1, 1] as const) {
    const lx = side * 0.102;
    const legTarget = side > 0 ? leftLegParts : rightLegParts;

    // Puffy plush pant leg (hip to ankle)
    legTarget.push(
      makeCapsuleBetween(
        new THREE.Vector3(lx, 0.52, 0),
        new THREE.Vector3(lx, 0.29, 0.005),
        0.090,
        8,
        16,
      ),
      makeCapsuleBetween(
        new THREE.Vector3(lx, 0.29, 0.005),
        new THREE.Vector3(lx, 0.11, 0.005),
        0.082,
        8,
        16,
      ),
      // Soft gathered ankle cuff ring
      makeTransformed(new THREE.TorusGeometry(0.072, 0.017, 10, 18), {
        pos: [lx, 0.105, 0.008],
        rot: [Math.PI * 0.5, 0, 0],
      }),
      // Puffy rounded red slipper boot sitting flat on ground y = 0
      makeTransformed(new THREE.SphereGeometry(0.076, 16, 12), {
        pos: [lx, 0.052, 0.042],
        scale: [1.04, 0.72, 1.48],
      }),
      makeTransformed(new THREE.CylinderGeometry(0.078, 0.082, 0.026, 20), {
        pos: [lx, 0.013, 0.036],
        scale: [1.04, 1.0, 1.46],
      }),
    );
  }

  return {
    skinHead: mergeNormalized(skinHeadParts),
    hair: mergeNormalized(hairParts),
    darkInkHead: mergeNormalized(darkInkHeadParts),
    eyeWhite: mergeNormalized(eyeWhiteParts),
    eyeOutline: mergeNormalized(eyeOutlineParts),

    hoodRed: mergeNormalized(hoodRedParts),
    stalkEyeWhite: mergeNormalized(stalkEyeWhiteParts),
    stalkEyePupil: mergeNormalized(stalkEyePupilParts),

    torsoRed: mergeNormalized(torsoRedParts),
    torsoSeamRed: mergeNormalized(torsoSeamRedParts),
    leftArm: mergeNormalized(leftArmParts),
    rightArm: mergeNormalized(rightArmParts),
    leftClaw: mergeNormalized(leftClawParts),
    rightClaw: mergeNormalized(rightClawParts),
    leftLeg: mergeNormalized(leftLegParts),
    rightLeg: mergeNormalized(rightLegParts),
    tail: mergeNormalized(tailParts),
  };
}

// ---------------------------------------------------------------------------
// Build Complete Rigged Evil Lobster Kid GLB & Verify Round-Trip
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  installNodeGltfShims();

  const characterRoot = new THREE.Group();
  characterRoot.name = 'EvilLobsterKid';

  const skelBuild = createLobsterSkeleton();
  characterRoot.add(skelBuild.rootBone);

  const plushTex = createLobsterPlushTexture();
  const skinTex = createLobsterSkinTexture();

  const matPlushRed = new THREE.MeshStandardMaterial({
    name: 'LobsterPlushRedMat',
    map: plushTex,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const matSeamRed = new THREE.MeshStandardMaterial({
    name: 'LobsterSeamRedMat',
    color: 0xa62118,
    roughness: 0.85,
    metalness: 0.0,
  });
  const matSkin = new THREE.MeshStandardMaterial({
    name: 'LobsterKidSkinMat',
    map: skinTex,
    roughness: 0.72,
    metalness: 0.0,
  });
  const matHair = new THREE.MeshStandardMaterial({
    name: 'LobsterKidHairMat',
    color: 0x3b2319,
    roughness: 0.78,
    metalness: 0.02,
  });
  const matDarkInk = new THREE.MeshStandardMaterial({
    name: 'LobsterDarkInkMat',
    color: 0x1e1411,
    roughness: 0.42,
    metalness: 0.0,
  });
  const matEyeWhite = new THREE.MeshStandardMaterial({
    name: 'LobsterEyeWhiteMat',
    color: 0xfffef9,
    emissive: 0xfff8e6,
    emissiveIntensity: 0.14,
    roughness: 0.32,
    metalness: 0.0,
  });

  const parts = buildLobsterCharacterParts();
  const rigEntries: Array<{
    geo: THREE.BufferGeometry;
    mat: THREE.Material;
    region: LobsterRigPartRegion;
    name: string;
  }> = [
    { geo: parts.skinHead, mat: matSkin, region: 'head', name: 'LobsterKidFace' },
    { geo: parts.hair, mat: matHair, region: 'head', name: 'LobsterKidHair' },
    { geo: parts.darkInkHead, mat: matDarkInk, region: 'head', name: 'LobsterKidFrown' },
    { geo: parts.eyeWhite, mat: matEyeWhite, region: 'head', name: 'LobsterStaticEyes' },
    { geo: parts.eyeOutline, mat: matDarkInk, region: 'head', name: 'LobsterStaticEyeOutlines' },

    { geo: parts.hoodRed, mat: matPlushRed, region: 'hood', name: 'LobsterHoodAndAntennae' },
    { geo: parts.stalkEyeWhite, mat: matEyeWhite, region: 'hood', name: 'LobsterStalkEyeWhites' },
    { geo: parts.stalkEyePupil, mat: matDarkInk, region: 'hood', name: 'LobsterStalkEyePupils' },

    { geo: parts.torsoRed, mat: matPlushRed, region: 'torso', name: 'LobsterPlushTorso' },
    { geo: parts.torsoSeamRed, mat: matSeamRed, region: 'torso', name: 'LobsterRibSeams' },
    { geo: parts.leftArm, mat: matPlushRed, region: 'leftArm', name: 'LobsterLeftSleeve' },
    { geo: parts.rightArm, mat: matPlushRed, region: 'rightArm', name: 'LobsterRightSleeve' },
    { geo: parts.leftClaw, mat: matPlushRed, region: 'leftClaw', name: 'LobsterLeftClaw' },
    { geo: parts.rightClaw, mat: matPlushRed, region: 'rightClaw', name: 'LobsterRightClaw' },
    { geo: parts.leftLeg, mat: matPlushRed, region: 'leftLeg', name: 'LobsterLeftLegBoot' },
    { geo: parts.rightLeg, mat: matPlushRed, region: 'rightLeg', name: 'LobsterRightLegBoot' },
    { geo: parts.tail, mat: matPlushRed, region: 'tail', name: 'LobsterArticulatedTail' },
  ];

  for (const entry of rigEntries) {
    const skinnedMesh = autoRigLobsterGeometryToSkeleton(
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

  const animations = buildLobsterAnimationClips();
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
  const outPath = path.join(outDir, 'lobster_kid.glb');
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
