import * as THREE from 'three';

export interface PainterlyToonOptions {
  /** Strength of cool slate-blue shadow tinting (0..1) */
  coolShadowStrength?: number;
  /** Warm golden Fresnel rim highlight strength (0..1) */
  rimStrength?: number;
  /** Ground-level ambient occlusion darkening height in meters (0 = off) */
  groundAoHeight?: number;
  /** Enable soft dappled courtyard canopy shadow patches on world XZ */
  dappleGround?: boolean;
  /** Subtle sun-step cel contrast (0 = smooth PBR, 1 = crisp 3-band Ghibli cel) */
  celBlend?: number;
  /** Broad hand-painted world-space tonal & brushstroke variation (0..0.25) */
  painterlyVariation?: number;
  /** Procedural moss growth along upward-facing stone surfaces (0..1) */
  mossTopStrength?: number;
  /** Optional vertex wind sway mode */
  windMode?: 'none' | 'grass' | 'vine';
  /** Shared elapsed time uniform when windMode !== 'none' */
  windTimeUniform?: { value: number };
}

/**
 * Custom 3-Band Ghibli-Inspired Painterly Toon Shader Extension:
 * - 3 discrete lighting bands (cool shadow / warm midtone / golden highlight)
 * - Cool slate-blue shadow grading + warm golden Fresnel rim lighting
 * - Procedural multi-octave brushstroke noise & broad tonal washes
 * - Optional upward-facing stone moss masking & vertex wind sway for grass/vines
 */
export function applyPainterlyToonStyle<T extends THREE.MeshStandardMaterial>(
  material: T,
  options: PainterlyToonOptions = {},
): T {
  const {
    coolShadowStrength = 0.52,
    rimStrength = 0.28,
    groundAoHeight = 0.85,
    dappleGround = false,
    celBlend = 0.62,
    painterlyVariation = 0.11,
    mossTopStrength = 0.0,
    windMode = 'none',
    windTimeUniform,
  } = options;

  const keyTag = `painterly_v3_${coolShadowStrength}_${rimStrength}_${groundAoHeight}_${dappleGround ? 1 : 0}_${celBlend}_${painterlyVariation}_${mossTopStrength}_${windMode}`;
  material.customProgramCacheKey = () => keyTag;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = { value: new THREE.Vector3(28, 19, -5).normalize() };
    shader.uniforms.uCoolShadowColor = { value: new THREE.Color(0x3b5984) };
    shader.uniforms.uWarmMidTint = { value: new THREE.Color(0xfff5dc) };
    shader.uniforms.uWarmSunTint = { value: new THREE.Color(0xffeaad) };
    shader.uniforms.uMossColor = { value: new THREE.Color(0x6c9634) };
    shader.uniforms.uCoolStrength = { value: coolShadowStrength };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uGroundAoHeight = { value: groundAoHeight };
    shader.uniforms.uCelBlend = { value: celBlend };
    shader.uniforms.uVariation = { value: painterlyVariation };
    shader.uniforms.uMossTopStrength = { value: mossTopStrength };
    shader.uniforms.uWindTime = windTimeUniform ?? { value: 0 };

    let vShader =
      `varying vec3 vWorldPosPainterly;\nvarying vec3 vWorldNormalPainterly;\nuniform float uWindTime;\n` +
      shader.vertexShader;

    if (windMode === 'grass') {
      vShader = vShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wInstPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wInstPos = instanceMatrix * wInstPos;
        #endif
        wInstPos = modelMatrix * wInstPos;
        float grassFlex = clamp(position.y * 2.4, 0.0, 1.0);
        grassFlex *= grassFlex;
        float gustA = sin(wInstPos.x * 0.65 + wInstPos.z * 0.45 + uWindTime * 2.25);
        float gustB = cos(wInstPos.x * 1.4 - wInstPos.z * 1.1 + uWindTime * 3.6);
        transformed.x += (gustA * 0.075 + gustB * 0.03 + 0.025) * grassFlex;
        transformed.z += (gustA * 0.045 - gustB * 0.025) * grassFlex;`,
      );
    } else if (windMode === 'vine') {
      vShader = vShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 vInstPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          vInstPos = instanceMatrix * vInstPos;
        #endif
        vInstPos = modelMatrix * vInstPos;
        float hangFlex = clamp(1.0 - uv.y, 0.0, 1.0);
        float vineWave = sin(vInstPos.x * 0.9 + vInstPos.y * 1.3 + uWindTime * 1.65);
        float vineFlutter = cos(vInstPos.z * 1.6 + uWindTime * 2.4);
        transformed.x += vineWave * 0.065 * hangFlex;
        transformed.z += vineFlutter * 0.055 * hangFlex;`,
      );
    }

    shader.vertexShader = vShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vec4 pWorldPos = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        pWorldPos = instanceMatrix * pWorldPos;
      #endif
      pWorldPos = modelMatrix * pWorldPos;
      vWorldPosPainterly = pWorldPos.xyz;

      vec3 pLocalNormal = objectNormal;
      #ifdef USE_INSTANCING
        pLocalNormal = mat3( instanceMatrix ) * pLocalNormal;
      #endif
      vWorldNormalPainterly = normalize( mat3( modelMatrix ) * pLocalNormal );`,
    );

    const dappleSnippet = dappleGround
      ? `
        // Broad sunlit clearing vs cool canopy/ruin shadows across the courtyard
        float dapA = sin(vWorldPosPainterly.x * 0.21 + vWorldPosPainterly.z * 0.16) *
                     cos(vWorldPosPainterly.z * 0.19 - vWorldPosPainterly.x * 0.13);
        float dapB = sin(vWorldPosPainterly.x * 0.46 - 1.1) * sin(vWorldPosPainterly.z * 0.42 + 0.8);
        float dappleWave = smoothstep(-0.32, 0.36, dapA * 0.72 + dapB * 0.28);

        float viaductShade = 1.0 - 0.56 * smoothstep(4.2, 0.0, abs(vWorldPosPainterly.z + 16.5));
        float westArcadeShade = 1.0 - 0.42 * smoothstep(3.6, 0.0, abs(vWorldPosPainterly.x + 13.0));
        float treeShadeSW = 1.0 - 0.46 * smoothstep(5.0, 1.0, length(vWorldPosPainterly.xz - vec2(-8.8, 12.6)));
        float treeShadeSE = 1.0 - 0.46 * smoothstep(4.8, 1.0, length(vWorldPosPainterly.xz - vec2(8.2, 11.4)));
        float centerClearingSun = smoothstep(10.5, 4.0, length(vWorldPosPainterly.xz - vec2(-0.5, 3.5))) * 0.18;

        float sunMask = clamp(
          (0.66 + 0.34 * dappleWave + centerClearingSun) *
          viaductShade * westArcadeShade * treeShadeSW * treeShadeSE,
          0.38,
          1.08
        );
        outgoingLight *= mix(uCoolShadowColor * 1.24, uWarmSunTint * 1.04, sunMask);
      `
      : '';

    const aoSnippet =
      groundAoHeight > 0.01
        ? `
        float groundAO = smoothstep(0.0, uGroundAoHeight, max(0.0, vWorldPosPainterly.y + 0.05));
        outgoingLight *= mix(0.64, 1.0, groundAO);
      `
        : '';

    const mossSnippet =
      mossTopStrength > 0.01
        ? `
        float topSlope = smoothstep(0.58, 0.88, nWorld.y);
        float mossNoiseA = sin(vWorldPosPainterly.x * 1.7 + vWorldPosPainterly.z * 1.3) *
                           cos(vWorldPosPainterly.z * 1.9 - vWorldPosPainterly.x * 1.1);
        float mossNoiseB = sin(vWorldPosPainterly.x * 4.3 - 0.7) * cos(vWorldPosPainterly.z * 4.1 + 1.2);
        float mossPatch = smoothstep(0.05, 0.52, mossNoiseA * 0.65 + mossNoiseB * 0.35 + 0.18);
        float mossBlend = topSlope * mossPatch * uMossTopStrength;
        vec3 mossLit = uMossColor * mix(vec3(0.55, 0.68, 0.45), vec3(1.12, 1.16, 0.82), bandHigh);
        outgoingLight = mix(outgoingLight, mossLit, clamp(mossBlend, 0.0, 0.85));
      `
        : '';

    shader.fragmentShader =
      `varying vec3 vWorldPosPainterly;
       varying vec3 vWorldNormalPainterly;
       uniform vec3 uSunDir;
       uniform vec3 uCoolShadowColor;
       uniform vec3 uWarmMidTint;
       uniform vec3 uWarmSunTint;
       uniform vec3 uMossColor;
       uniform float uCoolStrength;
       uniform float uRimStrength;
       uniform float uGroundAoHeight;
       uniform float uCelBlend;
       uniform float uVariation;
       uniform float uMossTopStrength;

       float pHash3(vec3 p) {
         p = fract(p * 0.3183099 + 0.1);
         p *= 17.0;
         return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
       }

       float pBrushNoise(vec3 p) {
         vec3 i = floor(p);
         vec3 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(mix(pHash3(i + vec3(0,0,0)), pHash3(i + vec3(1,0,0)), f.x),
               mix(pHash3(i + vec3(0,1,0)), pHash3(i + vec3(1,1,0)), f.x), f.y),
           mix(mix(pHash3(i + vec3(0,0,1)), pHash3(i + vec3(1,0,1)), f.x),
               mix(pHash3(i + vec3(0,1,1)), pHash3(i + vec3(1,1,1)), f.x), f.y),
           f.z
         );
       }\n` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 nWorld = normalize(vWorldNormalPainterly);
        float ndotl = dot(nWorld, uSunDir);

        // Subtle procedural directional brushstroke noise (1-octave lattice + fast trig grain)
        float brushCoarse = pBrushNoise(vWorldPosPainterly * vec3(1.4, 2.3, 1.4));
        float brushFine = 0.5 + 0.5 * sin(vWorldPosPainterly.x * 6.2 + brushCoarse * 3.1) * cos(vWorldPosPainterly.z * 5.8);
        float brushDelta = (brushCoarse * 0.65 + brushFine * 0.35 - 0.5);

        // 3 discrete Ghibli cel-shading bands (Shadow -> Warm Midtone -> Sunlit Highlight)
        float celNdotL = ndotl + brushDelta * 0.08;
        float bandMid = smoothstep(-0.22, -0.05, celNdotL);
        float bandHigh = smoothstep(0.28, 0.44, celNdotL);

        vec3 shadowTone = outgoingLight * mix(vec3(1.0), uCoolShadowColor * 1.44, uCoolStrength);
        vec3 midTone = outgoingLight * mix(vec3(1.0), uWarmMidTint, 0.14);
        vec3 highTone = outgoingLight * mix(vec3(1.0), uWarmSunTint * 1.12, 0.34);

        vec3 celShaded = mix(shadowTone, midTone, bandMid);
        celShaded = mix(celShaded, highTone, bandHigh);
        outgoingLight = mix(outgoingLight, celShaded, uCelBlend);

        // Broad hand-painted world-space tonal wash + fine gouache brushstroke texture
        float broadWash = sin(vWorldPosPainterly.x * 0.33 + vWorldPosPainterly.y * 0.27) *
                          cos(vWorldPosPainterly.z * 0.31 - vWorldPosPainterly.y * 0.19);
        outgoingLight *= (1.0 + broadWash * (uVariation * 0.72) + brushDelta * (uVariation * 0.85));

        ${mossSnippet}

        // Warm golden Fresnel rim glow on sunlit silhouette edges
        vec3 viewDirW = normalize(cameraPosition - vWorldPosPainterly);
        float fresnel = pow(1.0 - max(0.0, dot(viewDirW, nWorld)), 2.8);
        float sunRimMask = smoothstep(-0.24, 0.54, ndotl);
        outgoingLight += uWarmSunTint * (fresnel * uRimStrength * (0.35 + 0.65 * sunRimMask)) * 0.32;

        ${aoSnippet}
        ${dappleSnippet}

        #include <opaque_fragment>`,
      );
  };

  return material;
}

export interface StylizedWaterResult {
  material: THREE.ShaderMaterial;
  update: (elapsed: number) => void;
}

/**
 * Custom GLSL Storybook Reflecting Pool Shader:
 * - Translucent turquoise-emerald depth gradient
 * - Painterly sky-blue & warm cream arch reflection sheen
 * - Dual-scrolling animated caustics & crisp broken shoreline foam
 * - Churning concentric waterfall plunge foam & ripples
 */
export function createStylizedWaterMaterial(causticsMap: THREE.Texture): StylizedWaterResult {
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uCausticsMap: { value: causticsMap },
      uShallowColor: { value: new THREE.Color(0x64ced0) },
      uDeepColor: { value: new THREE.Color(0x236b7f) },
      uSkyReflectColor: { value: new THREE.Color(0xc5e8f7) },
      uWarmArchReflect: { value: new THREE.Color(0xf2e3c4) },
      uWaterfallPos: { value: new THREE.Vector2(-11.8, -8.5) },
    },
  ]);

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        worldPos.y += sin(worldPos.x * 1.4 + uTime * 1.6) * 0.005 + cos(worldPos.z * 1.6 - uTime * 1.3) * 0.005;
        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform sampler2D uCausticsMap;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSkyReflectColor;
      uniform vec3 uWarmArchReflect;
      uniform vec2 uWaterfallPos;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vec2 edgeDist2 = abs(vUv - 0.5) * 2.0;
        float edgeProx = max(edgeDist2.x, edgeDist2.y);
        float shallowMask = smoothstep(0.42, 0.98, edgeProx);

        vec2 cUv1 = vWorldPos.xz * 0.17 + vec2(uTime * 0.028, uTime * 0.02);
        vec2 cUv2 = vWorldPos.xz * 0.22 - vec2(uTime * 0.022, uTime * 0.032);
        float c1 = texture2D(uCausticsMap, cUv1).b;
        float c2 = texture2D(uCausticsMap, cUv2).b;
        float caustic = smoothstep(0.58, 0.90, (c1 + c2) * 0.52);

        float wx = cos(vWorldPos.x * 2.1 + uTime * 1.7) * 0.04 + sin(vWorldPos.z * 2.8 - uTime * 1.3) * 0.025;
        float wz = sin(vWorldPos.z * 2.3 - uTime * 1.5) * 0.04 + cos(vWorldPos.x * 2.6 + uTime * 1.1) * 0.025;
        vec3 normal = normalize(vec3(wx, 1.0, wz));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, normal)), 2.2);

        // Subtle warm architectural silhouette reflection toward north & west rims
        float archReflectMask = smoothstep(1.5, -5.8, vWorldPos.z) * 0.28;
        vec3 reflectTint = mix(uSkyReflectColor, uWarmArchReflect, archReflectMask);

        // Animated churning waterfall plunge foam & expanding frothy rings
        float wfDist = length(vWorldPos.xz - uWaterfallPos);
        float wfRipple = sin(wfDist * 4.6 - uTime * 4.2) * 0.5 + 0.5;
        float wfNoise = texture2D(uCausticsMap, vWorldPos.xz * 0.35 + vec2(uTime * 0.09, -uTime * 0.07)).b;
        float wfMask = smoothstep(6.6, 0.7, wfDist);
        float coreFoam = smoothstep(2.6, 0.45, wfDist) * (0.65 + 0.35 * wfNoise);
        float ringFoam = smoothstep(0.52, 0.85, wfRipple * 0.72 + wfNoise * 0.42) * wfMask * 0.52;
        float plungeFoam = clamp(coreFoam + ringFoam, 0.0, 0.92);

        // Organic broken animated shoreline foam hugging stone coping
        float shoreJitter = sin(vWorldPos.x * 3.1 + uTime * 1.8) * cos(vWorldPos.z * 2.9 - uTime * 1.4);
        float shoreCrest = smoothstep(0.86, 0.992, edgeProx + shoreJitter * 0.035 + c1 * 0.05);
        float shoreBand = smoothstep(0.955, 0.998, edgeProx);
        float shoreFoam = clamp(shoreCrest * 0.48 + shoreBand * 0.65, 0.0, 0.86);

        vec3 sunDir = normalize(vec3(28.0, 19.0, -5.0));
        vec3 halfDir = normalize(sunDir + viewDir);
        float spec = pow(max(0.0, dot(normal, halfDir)), 56.0) * 0.42;

        vec3 baseWater = mix(uDeepColor, uShallowColor, shallowMask * 0.76);
        baseWater += vec3(0.45, 0.80, 0.84) * caustic * 0.22;
        vec3 color = mix(baseWater, reflectTint, clamp(fresnel * 0.62 + 0.14, 0.0, 0.76));
        color += vec3(0.97, 0.99, 1.0) * clamp(plungeFoam + shoreFoam + spec, 0.0, 0.88);

        float alpha = mix(0.84, 0.95, clamp(fresnel + shoreFoam + plungeFoam, 0.0, 1.0));
        gl_FragColor = vec4(color, alpha);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  return {
    material,
    update: (elapsed: number) => {
      material.uniforms.uTime.value = elapsed;
    },
  };
}

/**
 * Custom Post-Processing ShaderPass for Ghibli Warm-Leaning Color Grading & Subtle Vignette.
 */
export const StorybookPostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uWarmLift: { value: new THREE.Vector3(1.045, 1.015, 0.955) },
    uShadowCool: { value: new THREE.Vector3(0.95, 0.985, 1.05) },
    uSaturation: { value: 1.08 },
    uVignetteOffset: { value: 0.92 },
    uVignetteDarkness: { value: 0.34 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec3 uWarmLift;
    uniform vec3 uShadowCool;
    uniform float uSaturation;
    uniform float uVignetteOffset;
    uniform float uVignetteDarkness;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      // Split-tone warm sunlit highlights while preserving cool slate-blue shadows
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = mix(col * uShadowCool, col * uWarmLift, smoothstep(0.18, 0.78, luma));

      // Gentle storybook saturation boost
      float gLuma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      graded = mix(vec3(gLuma), graded, uSaturation);

      // Subtle warm-soft edge vignette
      vec2 centered = (vUv - 0.5) * 2.0;
      float dist = length(centered * vec2(1.0, 0.88));
      float vig = smoothstep(uVignetteOffset * 0.55, uVignetteOffset * 1.48, dist);
      graded *= mix(1.0, 1.0 - uVignetteDarkness, vig);

      gl_FragColor = vec4(clamp(graded, 0.0, 1.0), tex.a);
    }
  `,
};

export interface PainterlyTreeCanopyOptions {
  radius?: number;
  cardCount?: number;
  cardSize?: number;
  sunDirection?: THREE.Vector3;
  litColor?: THREE.ColorRepresentation;
  midColor?: THREE.ColorRepresentation;
  shadowColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  sharedLeafTexture?: THREE.Texture;
  seed?: number;
}

/**
 * Generates a crisp procedural painted leaf-cluster alpha texture (no external PNG needed).
 */
export function createLeafClusterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const leaves = 18;
    for (let i = 0; i < leaves; i++) {
      const angle = (i / leaves) * Math.PI * 2 + (i % 2) * 0.2;
      const dist = 25 + (i % 3) * 24;
      const x = 128 + Math.cos(angle) * dist;
      const y = 128 + Math.sin(angle) * dist;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle + 0.5);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, 0, 34, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a billowing Ghibli-style painterly tree canopy from outward-normal-transferred
 * Fibonacci sphere leaf cards with wind flutter, 3-step foliage ramp, and sunlit rim glow.
 */
export function createPainterlyTreeCanopy({
  radius = 3.2,
  cardCount = 95,
  cardSize = 1.85,
  sunDirection = new THREE.Vector3(28, 19, -5).normalize(),
  litColor = '#84b548',
  midColor = '#4f8544',
  shadowColor = '#264952',
  rimColor = '#fff0b8',
  sharedLeafTexture,
  seed = 1,
}: PainterlyTreeCanopyOptions = {}): THREE.Mesh {
  const ownsTexture = !sharedLeafTexture;
  const leafTex = sharedLeafTexture ?? createLeafClusterTexture();

  let s = (Math.floor(seed * 9973) + 1337) >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const basePlane = new THREE.PlaneGeometry(cardSize, cardSize);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const dummy = new THREE.Object3D();
  const lookTarget = new THREE.Vector3();
  const sphereNormal = new THREE.Vector3();
  const vertPos = new THREE.Vector3();
  const posAttr = basePlane.attributes.position;
  const uvAttr = basePlane.attributes.uv;
  const idxAttr = basePlane.index;

  for (let i = 0; i < cardCount; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / cardCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i + seed * 0.7;

    const r = radius * (0.72 + nextRand() * 0.28);
    dummy.position.set(
      r * Math.sin(phi) * Math.cos(theta),
      r * Math.cos(phi) * 0.85,
      r * Math.sin(phi) * Math.sin(theta),
    );

    lookTarget.copy(dummy.position).multiplyScalar(2);
    dummy.lookAt(lookTarget);
    dummy.rotateZ(nextRand() * Math.PI * 2);
    const sc = 0.85 + nextRand() * 0.55;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();

    // Transfer smooth radial normal from canopy center to avoid flat card shading seams
    sphereNormal.copy(dummy.position).normalize();

    const vertOffset = positions.length / 3;
    for (let v = 0; v < posAttr.count; v++) {
      vertPos.fromBufferAttribute(posAttr, v).applyMatrix4(dummy.matrix);
      positions.push(vertPos.x, vertPos.y, vertPos.z);
      normals.push(sphereNormal.x, sphereNormal.y, sphereNormal.z);
      uvs.push(uvAttr.getX(v), uvAttr.getY(v));
    }

    if (idxAttr) {
      for (let j = 0; j < idxAttr.count; j++) {
        indices.push(idxAttr.getX(j) + vertOffset);
      }
    }
  }
  basePlane.dispose();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uLeafMap: { value: leafTex },
        uTime: { value: 0 },
        uSunDir: { value: sunDirection.clone().normalize() },
        uLitColor: { value: new THREE.Color(litColor) },
        uMidColor: { value: new THREE.Color(midColor) },
        uShadowColor: { value: new THREE.Color(shadowColor) },
        uRimColor: { value: new THREE.Color(rimColor) },
      },
    ]),
    fog: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vNormal = normalize(mat3(modelMatrix) * normal);

        // Gentle wind flutter on outer leaf tips
        vec3 displaced = position;
        float flutter = sin(uTime * 2.2 + position.x * 1.7 + position.y * 2.1) * 0.08;
        displaced.x += flutter * uv.y;
        displaced.z += flutter * 0.6 * uv.x;

        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vViewDir = normalize(cameraPosition - worldPos.xyz);

        vec4 mvPosition = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform sampler2D uLeafMap;
      uniform vec3 uSunDir;
      uniform vec3 uLitColor;
      uniform vec3 uMidColor;
      uniform vec3 uShadowColor;
      uniform vec3 uRimColor;

      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        vec4 tex = texture2D(uLeafMap, vUv);
        if (tex.a < 0.45) discard;

        vec3 n = normalize(vNormal);
        float NdotL = dot(n, normalize(uSunDir));

        // 3-step Ghibli foliage ramp
        vec3 col = mix(uShadowColor, uMidColor, smoothstep(-0.35, -0.15, NdotL));
        col = mix(col, uLitColor, smoothstep(0.25, 0.45, NdotL));

        // Subsurface sunlit rim glow around outer leaves
        float rim = pow(1.0 - max(dot(normalize(vViewDir), n), 0.0), 3.0);
        col += uRimColor * rim * 0.45 * smoothstep(-0.1, 0.5, NdotL);

        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafTex,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = depthMaterial;

  mesh.userData.update = (time: number) => {
    material.uniforms.uTime.value = time;
  };
  mesh.userData.dispose = () => {
    geometry.dispose();
    material.dispose();
    depthMaterial.dispose();
    if (ownsTexture) leafTex.dispose();
  };

  return mesh;
}

/**
 * Painterly Ghibli-inspired Ground Shader with multi-scale organic color patches,
 * brushstroke grain, soft toon lighting ramp, courtyard canopy shade, and fog.
 */
export function createPainterlyGroundMaterial(
  sunDir: THREE.Vector3 = new THREE.Vector3(28, 19, -5).normalize(),
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uSunDir: { value: sunDir.clone().normalize() },
        uSunGrass: { value: new THREE.Color('#97c447') },
        uMidGrass: { value: new THREE.Color('#6ca143') },
        uShadowGrass: { value: new THREE.Color('#32635c') },
        uPatchColor: { value: new THREE.Color('#b5cf55') },
      },
    ]),
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 uSunDir;
      uniform vec3 uSunGrass;
      uniform vec3 uMidGrass;
      uniform vec3 uShadowGrass;
      uniform vec3 uPatchColor;
      varying vec3 vWorldPos;
      varying vec3 vNormal;

      float gHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float gNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x),
          mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      void main() {
        // Broad painterly color zones + medium & fine brushstroke grain
        float bigPatch = gNoise(vWorldPos.xz * 0.18);
        float medStroke = gNoise(vWorldPos.xz * 0.85);
        float fineBrush = gNoise(vWorldPos.xz * 3.5);

        vec3 base = mix(uMidGrass, uSunGrass, smoothstep(0.35, 0.72, bigPatch));
        base = mix(base, uPatchColor, smoothstep(0.62, 0.88, bigPatch * 0.7 + medStroke * 0.3));
        base *= (0.93 + fineBrush * 0.14);

        // Soft courtyard architecture & gnarled tree canopy dappled shadow pools
        float viaductShade = 1.0 - 0.55 * smoothstep(4.2, 0.0, abs(vWorldPos.z + 16.5));
        float westArcadeShade = 1.0 - 0.42 * smoothstep(3.6, 0.0, abs(vWorldPos.x + 13.0));
        float treeShadeSW = 1.0 - 0.48 * smoothstep(4.6, 0.9, length(vWorldPos.xz - vec2(-9.2, 13.4)));
        float treeShadeSE = 1.0 - 0.48 * smoothstep(4.6, 0.9, length(vWorldPos.xz - vec2(8.0, 12.0)));
        float treeShadeNE = 1.0 - 0.44 * smoothstep(4.2, 0.8, length(vWorldPos.xz - vec2(12.0, -10.0)));
        float canopyShadow = viaductShade * westArcadeShade * treeShadeSW * treeShadeSE * treeShadeNE;

        // Soft toon lighting ramp
        float NdotL = dot(normalize(vNormal), normalize(uSunDir)) + (medStroke - 0.5) * 0.15;
        float lightBand = smoothstep(-0.1, 0.18, NdotL) * smoothstep(0.45, 0.92, canopyShadow);
        vec3 col = mix(uShadowGrass, base, lightBand);

        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export interface InstancedMeadowGrassOptions {
  count?: number;
  areaSize?: number;
  center?: THREE.Vector3;
  isValidSpot?: (x: number, z: number) => boolean;
}

/**
 * Dense wind-animated instanced grass blade carpet matching the painterly ground & tree foliage palette.
 */
export function createInstancedMeadowGrass({
  count = 2000,
  areaSize = 46,
  center = new THREE.Vector3(0, -0.045, 0),
  isValidSpot = () => true,
}: InstancedMeadowGrassOptions = {}): THREE.InstancedMesh {
  const bladeGeo = new THREE.PlaneGeometry(0.13, 0.54, 1, 2);
  bladeGeo.translate(0, 0.26, 0);
  const pos = bladeGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / 0.52;
    pos.setX(i, pos.getX(i) * (1.0 - t * 0.85));
    pos.setZ(i, t * t * 0.12);
  }
  bladeGeo.computeVertexNormals();

  const grassMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uBaseColor: { value: new THREE.Color('#3b6e52') },
        uTipColor: { value: new THREE.Color('#a8d455') },
      },
    ]),
    fog: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      uniform float uTime;
      varying float vHeightRatio;
      varying float vShade;

      void main() {
        vHeightRatio = clamp(position.y / 0.52, 0.0, 1.0);

        vec4 worldBase = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 displaced = position;

        // Traveling wind gust wave across the meadow
        float wind = sin(uTime * 2.4 + worldBase.x * 0.35 + worldBase.z * 0.25) * 0.18
                   + sin(uTime * 4.5 + worldBase.x * 0.9) * 0.05;
        displaced.x += wind * vHeightRatio * vHeightRatio;
        displaced.z += wind * 0.35 * vHeightRatio * vHeightRatio;

        // Subtle per-clump sunlit variation
        vShade = 0.88 + 0.22 * sin(worldBase.x * 0.42 + worldBase.z * 0.37);

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(displaced, 1.0);
        vec4 mvPosition = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      varying float vHeightRatio;
      varying float vShade;

      void main() {
        vec3 col = mix(uBaseColor, uTipColor * vShade, pow(vHeightRatio, 1.25));
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const instancedGrass = new THREE.InstancedMesh(bladeGeo, grassMat, count);
  const dummy = new THREE.Object3D();
  let placed = 0;

  let s = 424242 >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < count * 2.4 && placed < count; i++) {
    const x = center.x + (nextRand() - 0.5) * areaSize;
    const z = center.z + (nextRand() - 0.5) * areaSize;
    if (!isValidSpot(x, z)) continue;

    dummy.position.set(x, center.y, z);
    dummy.rotation.y = nextRand() * Math.PI * 2;
    const scale = 0.72 + nextRand() * 0.78;
    dummy.scale.set(scale, scale * (0.78 + nextRand() * 0.48), scale);
    dummy.updateMatrix();
    instancedGrass.setMatrixAt(placed++, dummy.matrix);
  }

  instancedGrass.count = placed;
  instancedGrass.instanceMatrix.needsUpdate = true;
  instancedGrass.computeBoundingSphere();

  instancedGrass.userData.update = (time: number) => {
    grassMat.uniforms.uTime.value = time;
  };
  instancedGrass.userData.dispose = () => {
    bladeGeo.dispose();
    grassMat.dispose();
  };

  return instancedGrass;
}

export interface AttachedContactShadow {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  radius: number;
  update: (groundY?: number) => void;
  dispose: () => void;
}

export interface ContactShadowSystem {
  attachShadow: (
    targetObject: THREE.Object3D,
    options?: { radius?: number; isSquare?: boolean },
  ) => AttachedContactShadow;
  dispose: () => void;
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(28, 38, 62, 0.58)');
    grad.addColorStop(0.45, 'rgba(28, 38, 62, 0.30)');
    grad.addColorStop(0.8, 'rgba(28, 38, 62, 0.08)');
    grad.addColorStop(1.0, 'rgba(28, 38, 62, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Painterly cool slate-indigo contact shadow system with Z-fighting polygonOffset protection
 * and automatic height-based fade & shrink.
 */
export function createContactShadowSystem(scene: THREE.Scene): ContactShadowSystem {
  const shadowTex = createSoftShadowTexture();
  const baseMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const planeGeo = new THREE.PlaneGeometry(1, 1);
  planeGeo.rotateX(-Math.PI / 2);

  function attachShadow(
    targetObject: THREE.Object3D,
    { radius = 1.1, isSquare = false }: { radius?: number; isSquare?: boolean } = {},
  ): AttachedContactShadow {
    const mat = baseMat.clone();
    const mesh = new THREE.Mesh(planeGeo, mat);
    const zAspect = isSquare ? 1.0 : 0.9;
    mesh.scale.set(radius, 1, radius * zAspect);
    mesh.renderOrder = 1;
    scene.add(mesh);

    return {
      mesh,
      mat,
      radius,
      update(groundY = 0.01) {
        const pos = targetObject.position;
        mesh.position.set(pos.x, groundY + 0.015, pos.z);
        const heightAboveGround = Math.max(0, pos.y - groundY);
        const fade = THREE.MathUtils.clamp(1.0 - heightAboveGround * 0.28, 0.15, 1.0);
        const scale = radius * (0.85 + fade * 0.25);
        mesh.scale.set(scale, 1, scale * zAspect);
        mat.opacity = fade;
      },
      dispose() {
        scene.remove(mesh);
        mat.dispose();
      },
    };
  }

  return {
    attachShadow,
    dispose: () => {
      shadowTex.dispose();
      baseMat.dispose();
      planeGeo.dispose();
    },
  };
}

export interface WeatheredStoneOptions {
  stoneLight?: THREE.ColorRepresentation;
  stoneMid?: THREE.ColorRepresentation;
  stoneShadow?: THREE.ColorRepresentation;
  mossColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  mossStrength?: number;
  sunDirection?: THREE.Vector3;
}

/**
 * Custom Weathered Sandstone Shader with procedural multi-octave pitting,
 * derivative-perturbed bump normals (zero texture lookups), upward/base moss patina,
 * 3-band toon shading, and warm sunlit rim glow. Supports InstancedMesh and regular Meshes.
 */
export function createWeatheredStoneMaterial({
  stoneLight = '#c9b289',
  stoneMid = '#a8916b',
  stoneShadow = '#465a7d',
  mossColor = '#6b9642',
  rimColor = '#fff0c2',
  mossStrength = 0.55,
  sunDirection = new THREE.Vector3(28, 19, -5).normalize(),
}: WeatheredStoneOptions = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uStoneLight: { value: new THREE.Color(stoneLight) },
        uStoneMid: { value: new THREE.Color(stoneMid) },
        uStoneShadow: { value: new THREE.Color(stoneShadow) },
        uMossColor: { value: new THREE.Color(mossColor) },
        uRimColor: { value: new THREE.Color(rimColor) },
        uMossStrength: { value: mossStrength },
        uSunDir: { value: sunDirection.clone().normalize() },
      },
    ]),
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vInstColor;

      void main() {
        vec4 localPos = vec4(position, 1.0);
        vec3 localNorm = normal;
        vInstColor = vec3(1.0);
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNorm = mat3(instanceMatrix) * localNorm;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vInstColor = instanceColor;
        #endif

        vec4 wp = modelMatrix * localPos;
        vWorldPos = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * localNorm);
        vViewDir = normalize(cameraPosition - wp.xyz);

        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 uStoneLight;
      uniform vec3 uStoneMid;
      uniform vec3 uStoneShadow;
      uniform vec3 uMossColor;
      uniform vec3 uRimColor;
      uniform float uMossStrength;
      uniform vec3 uSunDir;

      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vInstColor;

      float wHash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float wNoise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(wHash(i + vec3(0,0,0)), wHash(i + vec3(1,0,0)), f.x),
              mix(wHash(i + vec3(0,1,0)), wHash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(wHash(i + vec3(0,0,1)), wHash(i + vec3(1,0,1)), f.x),
              mix(wHash(i + vec3(0,1,1)), wHash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      // Single-octave sandstone pitting & weathering heightfield for fast integrated-GPU shading
      float stoneHeight(vec3 p, float mipFade) {
        return wNoise(p * 1.45) * (0.40 + 0.25 * mipFade);
      }

      // Perturb surface normal smoothly using screen-space derivatives without aliasing
      vec3 perturbNormal(vec3 N, vec3 pos, float strength) {
        vec3 dPosX = dFdx(pos);
        vec3 dPosY = dFdy(pos);
        float pixelSize = length(dPosX) + length(dPosY);
        float mipFade = 1.0 - smoothstep(0.018, 0.10, pixelSize);

        float h = stoneHeight(pos, mipFade);
        float dHx = dFdx(h);
        float dHy = dFdy(h);

        vec3 r1 = cross(dPosY, N);
        vec3 r2 = cross(N, dPosX);
        float det = dot(dPosX, r1);
        float absDet = abs(det);
        if (absDet < 1e-6) return N;

        vec3 surfGrad = sign(det) * (dHx * r1 + dHy * r2);
        vec3 offset = (strength * (0.3 + 0.7 * mipFade)) * (surfGrad / absDet);
        // Clamp perturbation slope so distant blocks never flip into noisy shadow speckles
        float maxSlope = 0.42;
        float offLen = length(offset);
        if (offLen > maxSlope) offset *= maxSlope / offLen;
        return normalize(N - offset);
      }

      void main() {
        vec3 baseN = normalize(vNormal);
        vec3 bumpedN = perturbNormal(baseN, vWorldPos, 0.14);
        vec3 toonN = normalize(mix(baseN, bumpedN, 0.45));

        // Broad painterly weathering variation across blocks
        vec3 dPosX = dFdx(vWorldPos);
        vec3 dPosY = dFdy(vWorldPos);
        float mipFade = 1.0 - smoothstep(0.02, 0.12, length(dPosX) + length(dPosY));

        float weather = wNoise(vWorldPos * 0.8);
        float grain = 0.5 + 0.35 * sin(vWorldPos.x * 4.8 + weather * 2.5) * cos(vWorldPos.z * 4.4);
        grain = mix(0.5, grain, 0.35 + 0.65 * mipFade);
        vec3 albedo = mix(uStoneMid, uStoneLight, smoothstep(0.24, 0.78, weather));
        albedo *= vInstColor;
        albedo *= (0.94 + grain * 0.11);

        // Subtle mossy patina on upward-facing surfaces & near ground level
        float upFacing = clamp(baseN.y, 0.0, 1.0);
        float nearGround = 1.0 - smoothstep(0.0, 0.85, vWorldPos.y);
        float mossMask = smoothstep(0.58, 0.84, weather * 0.55 + upFacing * 0.36 + nearGround * 0.35);
        albedo = mix(albedo, uMossColor, mossMask * uMossStrength);

        // Soft 3-band toon lighting using stabilized normal
        vec3 sun = normalize(uSunDir);
        float NdotL = dot(toonN, sun);
        float lightBand = smoothstep(-0.14, 0.14, NdotL) * 0.62
                        + smoothstep(0.38, 0.62, NdotL) * 0.38;

        vec3 shaded = mix(albedo * uStoneShadow * 1.35, albedo * 0.92, lightBand);

        // Warm sunlit rim on stone edges
        float rim = pow(1.0 - max(dot(normalize(vViewDir), toonN), 0.0), 3.4);
        shaded += uRimColor * rim * 0.24 * smoothstep(-0.1, 0.45, NdotL);

        gl_FragColor = vec4(shaded, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

export interface StorybookWaterOptions {
  width?: number;
  depth?: number;
  lilyPadPositions?: THREE.Vector3[]; // (localX, localZ, radius)
  sunDirection?: THREE.Vector3;
}

/**
 * Storybook Ghibli Reflecting Pool Water Shader with Voronoi caustics,
 * shallow aqua -> deep teal gradient, animated shoreline foam, and pulsing foam rings
 * around floating lily pads and waterfall plunge zones.
 */
export function createStorybookWater({
  width = 18,
  depth = 16,
  lilyPadPositions = [],
  sunDirection = new THREE.Vector3(28, 19, -5).normalize(),
}: StorybookWaterOptions = {}): THREE.Mesh {
  const pads = Array.from({ length: 8 }, (_, i) =>
    lilyPadPositions[i]
      ? lilyPadPositions[i].clone()
      : new THREE.Vector3(999, 999, 0),
  );

  const waterMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSize: { value: new THREE.Vector2(width, depth) },
        uShallowColor: { value: new THREE.Color('#8be3d4') },
        uDeepColor: { value: new THREE.Color('#3b8ea5') },
        uFoamColor: { value: new THREE.Color('#f7fffc') },
        uCausticColor: { value: new THREE.Color('#c7fff0') },
        uSunDir: { value: sunDirection.clone().normalize() },
        uPads: { value: pads },
      },
    ]),
    transparent: true,
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      uniform float uTime;
      varying vec2 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;

      void main() {
        // Geometry is rotated into XZ plane at creation time
        vLocalPos = position.xz;

        // Subtle gentle surface swell along Y
        vec3 displaced = position;
        displaced.y += sin(position.x * 1.4 + uTime * 1.8) * 0.018
                     + cos(position.z * 1.7 + uTime * 1.5) * 0.018;

        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vViewDir = normalize(cameraPosition - wp.xyz);

        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec2 uSize;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      uniform vec3 uCausticColor;
      uniform vec3 uSunDir;
      uniform vec3 uPads[8];

      varying vec2 vLocalPos;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;

      // Fast scrolling sine-wave caustics (zero nested loops for integrated GPUs)
      float sineCaustics(vec2 x, float time) {
        float waveA = sin(x.x * 2.25 + sin(x.y * 1.65 + time * 1.1) + time * 0.85);
        float waveB = cos(x.y * 2.35 + cos(x.x * 1.75 - time * 0.95) - time * 0.65);
        float ridge = abs(waveA + waveB);
        return smoothstep(0.46, 0.04, ridge);
      }

      void main() {
        // 1. Distance to rectangular stone pool border
        vec2 halfSize = uSize * 0.5;
        vec2 distToWall = halfSize - abs(vLocalPos);
        float edgeDist = min(distToWall.x, distToWall.y);

        // 2. Distance to floating lily pads & waterfall plunge
        float padDist = 99.0;
        for (int i = 0; i < 8; i++) {
          if (uPads[i].z > 0.0) {
            float d = length(vLocalPos - uPads[i].xy) - uPads[i].z;
            padDist = min(padDist, d);
          }
        }

        float shoreDist = min(edgeDist, max(0.0, padDist));

        // 3. Shallow turquoise -> Deep teal water gradient
        float depthFactor = smoothstep(0.0, 2.8, edgeDist);
        vec3 waterCol = mix(uShallowColor, uDeepColor, depthFactor);

        // 4. Layered scrolling sine-wave caustics
        vec2 uv1 = vWorldPos.xz * 0.65 + vec2(uTime * 0.08, uTime * 0.05);
        vec2 uv2 = vWorldPos.xz * 0.95 - vec2(uTime * 0.06, -uTime * 0.07);
        float c1 = sineCaustics(uv1, uTime);
        float c2 = sineCaustics(uv2, uTime * 0.8);
        float caustics = clamp(c1 * 0.65 + c2 * 0.55, 0.0, 1.0);
        waterCol += uCausticColor * caustics * (0.28 + (1.0 - depthFactor) * 0.25);

        // 5. Animated shoreline & lily-pad foam rings
        float wave = sin(shoreDist * 9.0 - uTime * 2.6) * 0.5 + 0.5;
        float noiseBreak = sineCaustics(vWorldPos.xz * 1.8, uTime * 1.4);

        float innerFoam = 1.0 - smoothstep(0.08, 0.26 + noiseBreak * 0.14, shoreDist);
        float rippleRing = smoothstep(0.55, 0.82, wave * (1.0 - smoothstep(0.2, 1.1, shoreDist)) * (0.5 + noiseBreak * 0.7));
        float foamMask = clamp(innerFoam + rippleRing * 0.75, 0.0, 1.0);

        waterCol = mix(waterCol, uFoamColor, foamMask);

        // 6. Subtle sky reflection & sun glint at grazing angles
        float fresnel = pow(1.0 - max(dot(normalize(vViewDir), vec3(0.0, 1.0, 0.0)), 0.0), 3.0);
        waterCol = mix(waterCol, vec3(0.88, 0.96, 1.0), fresnel * 0.35);

        float alpha = mix(0.84, 0.96, depthFactor);
        alpha = max(alpha, foamMask);

        gl_FragColor = vec4(waterCol, alpha);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const geo = new THREE.PlaneGeometry(width, depth, 42, 42);
  geo.rotateX(-Math.PI / 2);

  const waterMesh = new THREE.Mesh(geo, waterMat);
  waterMesh.receiveShadow = true;

  waterMesh.userData.update = (elapsedTime: number) => {
    waterMat.uniforms.uTime.value = elapsedTime;
  };
  waterMesh.userData.dispose = () => {
    geo.dispose();
    waterMat.dispose();
  };

  return waterMesh;
}

export interface PainterlyBushOptions {
  radiusX?: number;
  radiusY?: number;
  radiusZ?: number;
  cardCount?: number;
  hasBlossoms?: boolean;
  sunDirection?: THREE.Vector3;
  litColor?: THREE.ColorRepresentation;
  midColor?: THREE.ColorRepresentation;
  shadowColor?: THREE.ColorRepresentation;
  rimColor?: THREE.ColorRepresentation;
  sharedLeafTexture?: THREE.Texture;
  seed?: number;
}

/**
 * Painterly leaf-card shrub mound with upper-hemisphere Fibonacci leaf cards,
 * ground-contact AO darkening, wind rustle, optional blossoms, and grounded shadow disc.
 */
export function createPainterlyBush({
  radiusX = 0.95,
  radiusY = 0.65,
  radiusZ = 0.95,
  cardCount = 34,
  hasBlossoms = false,
  sunDirection = new THREE.Vector3(28, 19, -5).normalize(),
  litColor = '#93c44b',
  midColor = '#568f45',
  shadowColor = '#274d54',
  rimColor = '#fff0b8',
  sharedLeafTexture,
  seed = 1,
}: PainterlyBushOptions = {}): THREE.Group {
  const ownsTexture = !sharedLeafTexture;
  const leafTex = sharedLeafTexture ?? createLeafClusterTexture();
  const basePlane = new THREE.PlaneGeometry(1.02, 1.02);

  let s = (Math.floor(seed * 7919) + 2111) >>> 0;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const heights: number[] = [];
  const indices: number[] = [];

  const dummy = new THREE.Object3D();
  const domeNormal = new THREE.Vector3();
  const vertPos = new THREE.Vector3();
  const posAttr = basePlane.attributes.position;
  const uvAttr = basePlane.attributes.uv;
  const idxAttr = basePlane.index;

  for (let i = 0; i < cardCount; i++) {
    const t = (i + 0.5) / cardCount;
    const phi = Math.acos(1 - t * 0.92);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i + seed;

    const jitter = 0.82 + nextRand() * 0.28;
    const x = radiusX * jitter * Math.sin(phi) * Math.cos(theta);
    const y = radiusY * jitter * Math.cos(phi);
    const z = radiusZ * jitter * Math.sin(phi) * Math.sin(theta);

    dummy.position.set(x, Math.max(0.08, y), z);
    dummy.lookAt(x * 2, y * 2.5 + 0.5, z * 2);
    dummy.rotateZ(nextRand() * Math.PI * 2);

    const cardScale = (0.85 + nextRand() * 0.45) * Math.min(radiusX, radiusZ);
    dummy.scale.set(cardScale, cardScale, cardScale);
    dummy.updateMatrix();

    domeNormal.set(x / radiusX, y / radiusY + 0.35, z / radiusZ).normalize();
    const heightRatio = THREE.MathUtils.clamp(y / radiusY, 0, 1);

    const vertOffset = positions.length / 3;
    for (let v = 0; v < posAttr.count; v++) {
      vertPos.fromBufferAttribute(posAttr, v).applyMatrix4(dummy.matrix);
      positions.push(vertPos.x, vertPos.y, vertPos.z);
      normals.push(domeNormal.x, domeNormal.y, domeNormal.z);
      uvs.push(uvAttr.getX(v), uvAttr.getY(v));
      heights.push(heightRatio);
    }

    if (idxAttr) {
      for (let j = 0; j < idxAttr.count; j++) {
        indices.push(idxAttr.getX(j) + vertOffset);
      }
    }
  }
  basePlane.dispose();

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aHeightRatio', new THREE.Float32BufferAttribute(heights, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uLeafMap: { value: leafTex },
        uTime: { value: 0 },
        uSunDir: { value: sunDirection.clone().normalize() },
        uLitColor: { value: new THREE.Color(litColor) },
        uMidColor: { value: new THREE.Color(midColor) },
        uShadowColor: { value: new THREE.Color(shadowColor) },
        uRimColor: { value: new THREE.Color(rimColor) },
        uHasBlossoms: { value: hasBlossoms ? 1.0 : 0.0 },
      },
    ]),
    fog: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float aHeightRatio;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying float vHeight;

      void main() {
        vUv = uv;
        vHeight = aHeightRatio;
        vNormal = normalize(mat3(modelMatrix) * normal);

        vec3 displaced = position;
        float sway = sin(uTime * 2.5 + position.x * 3.1 + position.z * 2.7) * 0.035;
        displaced.x += sway * aHeightRatio;
        displaced.z += sway * 0.6 * aHeightRatio;

        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vViewDir = normalize(cameraPosition - wp.xyz);

        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform sampler2D uLeafMap;
      uniform vec3 uSunDir;
      uniform vec3 uLitColor;
      uniform vec3 uMidColor;
      uniform vec3 uShadowColor;
      uniform vec3 uRimColor;
      uniform float uHasBlossoms;

      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying float vHeight;

      void main() {
        vec4 tex = texture2D(uLeafMap, vUv);
        if (tex.a < 0.45) discard;

        vec3 n = normalize(vNormal);
        float NdotL = dot(n, normalize(uSunDir));

        vec3 col = mix(uShadowColor, uMidColor, smoothstep(-0.3, -0.05, NdotL));
        col = mix(col, uLitColor, smoothstep(0.25, 0.5, NdotL));
        col = mix(uShadowColor * 0.85, col, smoothstep(0.0, 0.35, vHeight));

        if (uHasBlossoms > 0.5 && vHeight > 0.55) {
          float flowerDot = smoothstep(0.14, 0.08, length(vUv - vec2(0.52, 0.48)));
          col = mix(col, vec3(1.0, 0.96, 0.82), flowerDot * 0.9);
        }

        float rim = pow(1.0 - max(dot(normalize(vViewDir), n), 0.0), 3.0);
        col += uRimColor * rim * 0.38 * smoothstep(-0.1, 0.5, NdotL);

        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const bushGroup = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  bushGroup.add(mesh);

  const shadowGeo = new THREE.CircleGeometry(Math.max(radiusX, radiusZ) * 1.05, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#213347',
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.y = 0.015;
  bushGroup.add(shadowDisc);

  bushGroup.userData.update = (elapsedTime: number) => {
    material.uniforms.uTime.value = elapsedTime;
  };
  bushGroup.userData.dispose = () => {
    geometry.dispose();
    material.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    if (ownsTexture) leafTex.dispose();
  };

  return bushGroup;
}

export interface SunHazeShaftsResult {
  shafts: THREE.Group;
  update: (elapsedTime: number) => void;
  dispose: () => void;
}

/**
 * Soft volumetric sunlight cones streaming down through the ruins courtyard arches
 * paired with a warm additive horizon halo behind the distant aqueducts.
 */
export function createSunHazeShafts(
  scene: THREE.Scene,
  sunDirection: THREE.Vector3 = new THREE.Vector3(35, 55, 25).normalize(),
): SunHazeShaftsResult {
  const beamMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#ffe9b0') },
      uTime: { value: 0 },
      uOpacity: { value: 0.14 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        float verticalFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        vec3 viewDir = normalize(vViewPos);
        float edgeFade = pow(abs(dot(normalize(vNormalView), viewDir)), 1.8);
        float shimmer = 0.85 + 0.15 * sin(vUv.x * 18.84 + uTime * 0.7);
        float alpha = verticalFade * edgeFade * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const beamGeo = new THREE.CylinderGeometry(1.8, 4.5, 22, 20, 1, true);
  const shafts = new THREE.Group();

  const beamSpots = [
    new THREE.Vector3(-3, 9, -4),
    new THREE.Vector3(4, 10, -8),
    new THREE.Vector3(0, 9, 3),
  ];

  const sunDirNorm = sunDirection.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, sunDirNorm);

  beamSpots.forEach((pos, idx) => {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.copy(pos);
    beam.quaternion.copy(quat);
    beam.scale.setScalar(0.85 + idx * 0.2);
    beam.frustumCulled = false;
    shafts.add(beam);
  });

  const sunGlowGeo = new THREE.PlaneGeometry(45, 45);
  const sunGlowMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#fff0c4') } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float d = length((vUv - 0.5) * 2.0);
        float glow = pow(max(0.0, 1.0 - d), 3.0) * 0.35;
        gl_FragColor = vec4(uColor, glow);
      }
    `,
  });
  const sunHalo = new THREE.Mesh(sunGlowGeo, sunGlowMat);
  sunHalo.position.copy(sunDirNorm).multiplyScalar(65);
  sunHalo.lookAt(0, 0, 0);
  sunHalo.frustumCulled = false;
  shafts.add(sunHalo);

  scene.add(shafts);

  return {
    shafts,
    update(elapsedTime: number) {
      beamMat.uniforms.uTime.value = elapsedTime;
    },
    dispose() {
      scene.remove(shafts);
      beamGeo.dispose();
      beamMat.dispose();
      sunGlowGeo.dispose();
      sunGlowMat.dispose();
    },
  };
}



