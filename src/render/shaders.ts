export const FULLSCREEN_VS = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos;
  gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Pass 1: Twilight Archipelago Ocean & Island Ground G-buffer pass.
 * Writes directly into G-buffer MRT:
 *  0: alb (RGB + material tag A: 0.0 ground, 0.5 water, 0.85 bridge)
 *  1: nor (RGB encoded normal + A height/255)
 *  2: emi (RGB emissive glow + A occluder 0)
 *  3: lock (R8 0)
 * Evaluates all 13 islands, animated water ripples, shoreline foam, and built/unbuilt bridge decks.
 */
export const GROUND_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec2 uOrigin;
uniform vec2 uUsedSize;
uniform float uTime;
uniform vec4 uIslands[25];     // cx, cy, rx, ry
uniform vec4 uIslandsMeta[25]; // biome(0..3), elevationZ, unlocked, solved
uniform vec4 uBridges[24];     // ax, ay, bx, by
uniform float uBridgeSolved[24];
uniform int uActiveStage;

layout(location=0) out vec4 outAlb;
layout(location=1) out vec4 outNor;
layout(location=2) out vec4 outEmi;
layout(location=3) out float outLock;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float segDist(vec2 p, vec2 a, vec2 b, out float tOut) {
  vec2 v = b - a;
  float l2 = dot(v, v);
  if (l2 < 1e-4) { tOut = 0.0; return length(p - a); }
  tOut = clamp(dot(p - a, v) / l2, 0.0, 1.0);
  return length(p - (a + v * tOut));
}

void main() {
  vec2 px = floor(uOrigin + vUv * uUsedSize);
  // World coords from projected map coords (K = 0.6)
  float wx = px.x;
  float wy = px.y / 0.6;
  vec2 w = vec2(wx, wy);

  // Check island membership (nearest signed normalized distance)
  float bestD = 999.0;
  int bestId = -1;
  for (int i = 0; i < 25; i++) {
    vec4 isl = uIslands[i];
    vec2 d = (w - isl.xy) / isl.zw;
    float nd = length(d) - 1.0;
    if (nd < bestD) {
      bestD = nd;
      bestId = i;
    }
  }

  // Check bridges
  float bridgeMask = 0.0;
  float bridgeSolvedMask = 0.0;
  float bridgeT = 0.0;
  float bridgeEdge = 0.0;
  int bridgeId = -1;
  for (int i = 0; i < 24; i++) {
    vec4 br = uBridges[i];
    float tSeg = 0.0;
    float dSeg = segDist(w, br.xy, br.zw, tSeg);
    if (dSeg < 24.0) {
      if (uBridgeSolved[i] > 0.5) {
        bridgeMask = 1.0;
        bridgeSolvedMask = 1.0;
        bridgeT = tSeg;
        bridgeEdge = dSeg / 24.0;
        bridgeId = i;
      } else if (dSeg < 22.0 && (tSeg < 0.08 || tSeg > 0.92)) {
        // Stone anchor pier tips even when bridge unbuilt
        bridgeMask = 1.0;
        bridgeSolvedMask = 0.0;
        bridgeT = tSeg;
        bridgeEdge = dSeg / 22.0;
        bridgeId = i;
      }
    }
  }

  vec3 alb = vec3(0.0);
  vec3 nor = vec3(0.0, 0.8, 0.6); // flat ground rotated to camera (0, cos, sin)
  vec3 emi = vec3(0.0);
  float matTag = 0.0;
  float hByte = 0.0;

  // Quantized pixel water time (15 fps retro feel)
  float wt = floor(uTime * 15.0) / 15.0;

  if (bridgeMask > 0.5) {
    matTag = 0.85;
    hByte = 6.0 / 255.0;
    vec2 plankCell = floor(vec2(bridgeT * 26.0, bridgeEdge * 4.0));
    float grain = hash21(plankCell + float(bridgeId) * 7.0);
    if (bridgeSolvedMask > 0.5) {
      vec3 wood = mix(vec3(0.36, 0.24, 0.16), vec3(0.49, 0.34, 0.21), grain);
      // Side rails & glowing rune center line
      if (bridgeEdge > 0.82) wood *= 0.65;
      alb = wood;
      if (bridgeEdge < 0.14 && mod(floor(bridgeT * 26.0), 2.0) < 0.5) {
        emi = vec3(0.22, 0.85, 0.95) * 0.75;
      }
      nor = normalize(vec3((grain - 0.5) * 0.15, 0.78, 0.62));
    } else {
      // Unbuilt stone pier dock
      alb = mix(vec3(0.24, 0.28, 0.35), vec3(0.35, 0.40, 0.48), grain);
      if (bridgeId == uActiveStage || bridgeEdge < 0.25) {
        float pulse = 0.5 + 0.5 * sin(wt * 4.0);
        emi = vec3(0.95, 0.68, 0.22) * (0.3 + 0.45 * pulse);
      }
    }
  } else if (bestD <= 0.0) {
    // Island ground surface & dark rocky reef shelf underneath the painted island sprite
    matTag = 0.0;
    vec4 meta = uIslandsMeta[bestId];
    float biome = meta.x;
    float zElev = meta.y;
    hByte = clamp(zElev / 255.0, 0.0, 1.0);

    vec2 cell = floor(w * 0.25); // 4-wu pixel pattern
    float n1 = noise2(cell * 0.18);
    float n2 = hash21(cell);
    float shelfD = bestD + (n1 - 0.5) * 0.08 + (n2 - 0.5) * 0.03;
    float shelfBlend = smoothstep(-0.26, -0.02, shelfD);

    vec3 innerCol = vec3(0.08, 0.20, 0.26);
    vec3 rimCol = vec3(0.05, 0.15, 0.22);
    vec3 runeCol = vec3(0.18, 0.82, 0.88);
    if (biome > 0.5 && biome < 1.5) {
      innerCol = vec3(0.16, 0.18, 0.14);
      rimCol = vec3(0.08, 0.15, 0.18);
      runeCol = vec3(0.95, 0.64, 0.24);
    } else if (biome >= 1.5 && biome < 2.5) {
      innerCol = vec3(0.10, 0.16, 0.28);
      rimCol = vec3(0.06, 0.14, 0.24);
      runeCol = vec3(0.45, 0.86, 1.0);
    } else if (biome >= 2.5) {
      innerCol = vec3(0.14, 0.16, 0.24);
      rimCol = vec3(0.07, 0.14, 0.22);
      runeCol = vec3(1.0, 0.84, 0.42);
    }

    alb = mix(innerCol * (0.85 + 0.25 * n1), rimCol * (0.85 + 0.30 * n2), shelfBlend);
    // Faint survey grid carved into inner stone deck
    vec2 gmod = mod(floor(w), 32.0);
    if ((gmod.x < 1.0 || gmod.y < 1.0) && bestD < -0.24) {
      alb *= 0.88;
      if (meta.w > 0.5) emi += runeCol * 0.14;
    }
    if (shelfD > -0.04) {
      alb *= 0.78;
      if (n2 > 0.72) emi += runeCol * 0.18;
      nor = normalize(vec3((n2 - 0.5) * 0.2, 0.65, 0.74));
    } else {
      nor = normalize(vec3((n2 - 0.5) * 0.1, 0.8, 0.6));
    }
  } else {
    // Twilight bioluminescent ocean
    matTag = 0.5;
    vec2 wp = floor(w * 0.25);
    float w1 = noise2(wp * 0.12 + vec2(wt * 0.6, wt * 0.25));
    float w2 = noise2(wp * 0.26 - vec2(wt * 0.45, -wt * 0.35));
    float wave = w1 * 0.6 + w2 * 0.4;
    float edgeN = (w1 - 0.5) * 0.08 + (hash21(wp) - 0.5) * 0.04;
    float shore = exp(-max(0.0, bestD + edgeN) * 8.5);
    vec3 deep = vec3(0.03, 0.09, 0.16);
    vec3 shallow = vec3(0.05, 0.18, 0.26);
    alb = mix(deep, shallow, clamp(shore * 0.85 + wave * 0.28, 0.0, 1.0));
    // Broken pixelated coastal ripple without a sharp oval ring
    float foam = smoothstep(0.62, 0.92, shore * (0.65 + 0.5 * w2) + 0.14 * sin((bestD + edgeN) * 26.0 - wt * 4.0));
    if (foam > 0.42 && bestD < 0.16) {
      alb = mix(alb, vec3(0.32, 0.68, 0.76), 0.48);
      emi = vec3(0.10, 0.40, 0.50) * 0.38;
    } else if (wave > 0.76) {
      emi = vec3(0.05, 0.28, 0.36) * 0.4;
    }
    nor = normalize(vec3((w1 - 0.5) * 0.32, 0.78 + (w2 - 0.5) * 0.18, 0.62));
  }

  outAlb = vec4(alb, matTag);
  outNor = vec4(nor * 0.5 + 0.5, hByte);
  outEmi = vec4(emi, 0.0);
  outLock = 0.0;
}`;

export const SPRITE_VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 i0; // x, y, wy, z
layout(location=2) in vec4 i1; // fx, fy, fw, fh
layout(location=3) in vec4 i2; // ax, ay, flipX, matTag
layout(location=4) in vec4 i3; // sway, phase, lockFlag, tintAlpha

uniform vec2 uOrigin;
uniform vec2 uUsedSize;
uniform vec2 uAtlasSize;
uniform float uTime;

out vec2 vUv;
out vec2 vLocal;
out float vFlip;
out float vMatTag;
out float vLock;
out float vZ;
out float vTint;

void main() {
  float x = i0.x;
  float y = i0.y;
  float wy = i0.z;
  float z = i0.w;
  float fw = i1.z;
  float fh = i1.w;
  float ax = i2.x;
  float ay = i2.y;
  float flipX = i2.z;

  float sway = i3.x * sin(uTime * 2.1 + i3.y) * (1.0 - aPos.y);
  vec2 corner = vec2(
    floor(x) - ax + aPos.x * fw + sway,
    floor(y) - ay + aPos.y * fh
  );
  vec2 ndc = ((corner - uOrigin) / uUsedSize) * 2.0 - 1.0;
  float depth = clamp(1.0 - (wy + 512.0) / 4096.0, 0.001, 0.999);
  gl_Position = vec4(ndc, depth * 2.0 - 1.0, 1.0);

  float u0 = i1.x / uAtlasSize.x;
  float v0 = i1.y / uAtlasSize.y;
  float uw = fw / uAtlasSize.x;
  float vh = fh / uAtlasSize.y;
  float ux = flipX > 0.5 ? (1.0 - aPos.x) : aPos.x;
  vUv = vec2(u0 + ux * uw, v0 + aPos.y * vh);
  vLocal = aPos;
  vFlip = flipX;
  vMatTag = i2.w;
  vLock = i3.z;
  vZ = z;
  vTint = i3.w;
}`;

export const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in float vFlip;
in float vMatTag;
in float vLock;
in float vZ;
in float vTint;

uniform sampler2D uAlb;
uniform sampler2D uNor;
uniform sampler2D uEmi;

layout(location=0) out vec4 outAlb;
layout(location=1) out vec4 outNor;
layout(location=2) out vec4 outEmi;
layout(location=3) out float outLock;

void main() {
  vec4 a = texture(uAlb, vUv);
  if (a.a < 0.5) discard;
  vec4 n = texture(uNor, vUv);
  vec4 e = texture(uEmi, vUv);
  if (vFlip > 0.5) n.r = 1.0 - n.r;
  vec3 col = mix(a.rgb, vec3(1.0, 0.85, 0.35), vTint);
  outAlb = vec4(col, vMatTag);
  outNor = vec4(n.rgb, clamp(vZ / 255.0 + n.a * 0.15, 0.0, 1.0));
  outEmi = vec4(e.rgb, 1.0);
  outLock = vLock;
}`;

/** Contact shadow / blob shader rendered into R8 shadow target with MAX blending. */
export const SHADOW_VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 i0; // sx, sy, rx, ry
uniform vec2 uOrigin;
uniform vec2 uUsedSize;
out vec2 vLocal;
void main() {
  vec2 p = i0.xy + (aPos * 2.0 - 1.0) * i0.zw;
  vec2 ndc = ((p - uOrigin) / uUsedSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vLocal = aPos * 2.0 - 1.0;
}`;

export const SHADOW_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
out float outShadow;
void main() {
  float d = dot(vLocal, vLocal);
  if (d > 1.0) discard;
  outShadow = smoothstep(1.0, 0.15, d) * 0.52;
}`;

/** Additive HDR light accumulation pass (point lights over world coordinates). */
export const LIGHT_VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 i0; // wx, wy, z, radius
layout(location=2) in vec4 i1; // r, g, b, intensity
uniform vec2 uOrigin;
uniform vec2 uUsedSize;
out vec4 vLightPos; // wx, wy, z, radius
out vec4 vLightCol; // rgb, intensity
void main() {
  float sx = i0.x;
  float sy = i0.y * 0.6 - i0.z * 0.5;
  float rad = i0.w;
  vec2 p = vec2(sx, sy) + (aPos * 2.0 - 1.0) * vec2(rad, rad * 0.72 + i0.z);
  vec2 ndc = ((p - uOrigin) / uUsedSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vLightPos = i0;
  vLightCol = i1;
}`;

export const LIGHT_FS = `#version 300 es
precision highp float;
in vec4 vLightPos;
in vec4 vLightCol;
uniform sampler2D uNor;
uniform vec2 uOrigin;
uniform vec2 uTargetSize;
out vec4 outLight;
void main() {
  vec2 uv = gl_FragCoord.xy / uTargetSize;
  vec4 norSamp = texture(uNor, uv);
  vec3 N = normalize(norSamp.rgb * 2.0 - 1.0);
  vec2 mapPx = uOrigin + gl_FragCoord.xy;
  float h = norSamp.a * 255.0;
  vec3 worldPt = vec3(mapPx.x, (mapPx.y + h) / 0.6, h);
  vec3 delta = vLightPos.xyz - worldPt;
  float d = length(delta);
  float r = max(1.0, vLightPos.w);
  if (d >= r) discard;
  float att = 1.0 - d / r;
  att = att * att;
  vec3 L = normalize(delta + vec3(0.0, 0.0, 12.0));
  float wrap = max(0.2, (dot(N, L) + 0.45) / 1.45);
  outLight = vec4(vLightCol.rgb * (vLightCol.a * att * wrap), 0.0);
}`;

/** Combine pass: twilight ambient + sun key + local light buffer + shadow + emissive -> linear lit. */
export const COMBINE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uAlb;
uniform sampler2D uNor;
uniform sampler2D uEmi;
uniform sampler2D uShadow;
uniform sampler2D uLight;
uniform vec2 uMaxUv;
uniform float uVictoryGlow;
out vec4 outLit;

vec3 s2l(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

void main() {
  vec2 uv = clamp(vUv * uMaxUv, vec2(0.0), uMaxUv);
  vec4 a = texture(uAlb, uv);
  vec4 n = texture(uNor, uv);
  vec4 e = texture(uEmi, uv);
  float sh = texture(uShadow, uv).r;
  vec3 loc = texture(uLight, uv).rgb;

  vec3 N = normalize(n.rgb * 2.0 - 1.0);
  vec3 sunDir = normalize(vec3(-0.45, -0.55, 0.7));
  float diff = clamp((dot(N, sunDir) + 0.35) / 1.35, 0.18, 1.0);

  vec3 ambCol = mix(vec3(0.40, 0.50, 0.68), vec3(0.68, 0.72, 0.85), uVictoryGlow);
  vec3 sunCol = mix(vec3(0.85, 0.74, 0.65), vec3(1.15, 0.96, 0.76), uVictoryGlow);
  float shadowMul = 1.0 - sh * (a.a < 0.88 ? 0.65 : 0.2);

  vec3 base = s2l(a.rgb);
  vec3 lit = base * (ambCol * 0.58 + sunCol * diff * 0.72) * shadowMul + base * loc + s2l(e.rgb) * 1.35;
  outLit = vec4(lit, 1.0);
}`;

export const BLOOM_PRE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uLit;
uniform vec2 uMaxUv;
out vec4 outCol;
void main() {
  vec2 uv = clamp(vUv, vec2(0.0), uMaxUv);
  vec3 c = texture(uLit, uv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp((l - 0.72) / 0.45, 0.0, 1.0);
  outCol = vec4(c * soft * soft, 1.0);
}`;

export const BLOOM_STEP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform vec2 uMaxUv;
out vec4 outCol;
void main() {
  vec2 d = uTexel;
  vec3 c = texture(uSrc, clamp(vUv, vec2(0.0), uMaxUv)).rgb * 0.4;
  c += texture(uSrc, clamp(vUv + vec2(-d.x, -d.y), vec2(0.0), uMaxUv)).rgb * 0.15;
  c += texture(uSrc, clamp(vUv + vec2( d.x, -d.y), vec2(0.0), uMaxUv)).rgb * 0.15;
  c += texture(uSrc, clamp(vUv + vec2(-d.x,  d.y), vec2(0.0), uMaxUv)).rgb * 0.15;
  c += texture(uSrc, clamp(vUv + vec2( d.x,  d.y), vec2(0.0), uMaxUv)).rgb * 0.15;
  outCol = vec4(c, 1.0);
}`;

/** Post grading + optional debug G-buffer view selector. */
export const POST_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uLit;
uniform sampler2D uBloom;
uniform sampler2D uAlb;
uniform sampler2D uNor;
uniform sampler2D uEmi;
uniform sampler2D uShadow;
uniform sampler2D uLight;
uniform sampler2D uLock;
uniform vec2 uMaxUv;
uniform int uDebugView; // 0=normal post, 1=albedo, 2=normal, 3=emissive, 4=light, 5=shadow, 6=lit
out vec4 outPost;

vec3 l2s(vec3 c) { return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)); }

void main() {
  vec2 uv = clamp(vUv * uMaxUv, vec2(0.0), uMaxUv);
  float lockMask = texture(uLock, uv).r;
  if (uDebugView == 1) { outPost = vec4(texture(uAlb, uv).rgb, lockMask); return; }
  if (uDebugView == 2) { outPost = vec4(texture(uNor, uv).rgb, lockMask); return; }
  if (uDebugView == 3) { outPost = vec4(texture(uEmi, uv).rgb, lockMask); return; }
  if (uDebugView == 4) { outPost = vec4(l2s(texture(uLight, uv).rgb), lockMask); return; }
  if (uDebugView == 5) { float s = texture(uShadow, uv).r; outPost = vec4(vec3(s), lockMask); return; }

  vec3 lit = texture(uLit, uv).rgb;
  if (uDebugView == 6) { outPost = vec4(l2s(lit), lockMask); return; }

  vec3 bloom = texture(uBloom, uv).rgb;
  vec3 c = lit + bloom * 0.42;
  // Filmic soft highlight roll-off
  c = c / (vec3(1.0) + c * 0.28);
  c = l2s(c);
  // Subtle twilight vignette
  vec2 d = (uv / max(uMaxUv, vec2(1e-4))) - 0.5;
  c *= clamp(1.0 - dot(d, d) * 0.35, 0.72, 1.0);
  outPost = vec4(c, lockMask);
}`;

/** Sharp-bilinear upscale to canvas with Y flip and subpixel camera remainder crisp scroll. */
export const UPSCALE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uPost;
uniform vec2 uCanvasSize;
uniform vec2 uTargetSize;
uniform vec2 uMaxUv;
uniform vec2 uRemainder;
uniform float uScale;
out vec4 outCol;

void main() {
  vec2 dev = vec2(gl_FragCoord.x, uCanvasSize.y - gl_FragCoord.y);
  vec2 artShifted = (dev + uRemainder) / uScale;
  vec2 artUnshifted = dev / uScale;

  // Check lock mask so player sprite stays pinned to exact integer pixels
  vec2 uvShift = clamp(artShifted / uTargetSize, vec2(0.0), uMaxUv);
  vec2 uvUn = clamp(artUnshifted / uTargetSize, vec2(0.0), uMaxUv);
  float lk = max(texture(uPost, uvShift).a, texture(uPost, uvUn).a);
  vec2 art = lk > 0.5 ? artUnshifted : artShifted;

  // Sharp-bilinear texel clamping
  vec2 texel = floor(art) + 0.5;
  vec2 frac = fract(art) - 0.5;
  float sharpness = clamp(uScale, 1.0, 6.0);
  vec2 offset = clamp(frac * sharpness, -0.5, 0.5);
  vec2 finalUv = (texel + offset) / uTargetSize;
  outCol = vec4(texture(uPost, clamp(finalUv, vec2(0.0), uMaxUv)).rgb, 1.0);
}`;

/** Fallback colored geometric shape batch (used for interactive Pythagoras triangle overlays & procedural backup sprites). */
export const SHAPE_VS = `#version 300 es
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 i0; // x, y, w, h (projected map px)
layout(location=2) in vec4 i1; // r, g, b, a
uniform vec2 uOrigin;
uniform vec2 uUsedSize;
out vec4 vCol;
out vec2 vLocal;
void main() {
  vec2 p = i0.xy + aPos * i0.zw;
  vec2 ndc = ((p - uOrigin) / uUsedSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
  vCol = i1;
  vLocal = aPos;
}`;

export const SHAPE_FS = `#version 300 es
precision highp float;
in vec4 vCol;
out vec4 outCol;
void main() {
  outCol = vCol;
}`;
