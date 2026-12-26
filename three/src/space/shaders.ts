/** GLSL for the planets, the sky and the camera. Radiance unit: a white matt surface facing the unfiltered Sun is 1. */

export const bodyVert = /* glsl */ `
uniform vec3 uCentre; uniform float uProxy;
varying vec3 vDir;
void main() {
  vDir = position * uProxy + uCentre;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vDir, 1.0);
  gl_Position.z = 0.0; // depth is not used between bodies, never clip
}`;

const common = /* glsl */ `
#define PI 3.14159265
precision highp float; precision highp sampler2D;
uniform vec3 uO;        // camera in the body frame, in radii
uniform mat3 uToBody;   // world to body
uniform vec3 uSun;      // toward the Sun, body frame
uniform float uKm;      // radius in km
uniform float uPixel;   // angle of one pixel
varying vec3 vDir;
vec2 bodyUv(vec3 n) { return vec2(0.5 + atan(-n.z, n.x) / (2.0 * PI), 0.5 + asin(clamp(n.y, -1.0, 1.0)) / PI); }
void uvGrad(vec2 uv, out vec2 gx, out vec2 gy) {
  gx = dFdx(uv); gy = dFdy(uv);
  gx.x -= sign(gx.x) * step(0.5, abs(gx.x)); gy.x -= sign(gy.x) * step(0.5, abs(gy.x));
}
vec3 tri(vec3 n) { vec3 w = pow(abs(n), vec3(6.0)); return w / (w.x + w.y + w.z); }
`;

export const earthFrag = common + /* glsl */ `
uniform sampler2D tDay, tNight, tCloud, tWater, tDetail, tLut;
uniform float uNightGain, uAirglow, uDetail, uClouds; uniform vec3 uMoonlight;
const float ATM = 90.0;
const vec3 BR = vec3(5.802e-3, 13.558e-3, 33.1e-3); const float BM = 3.996e-3, BMX = 4.44e-3; const vec3 BO = vec3(0.65e-3, 1.881e-3, 0.085e-3);
vec3 sunT(float hKm, float mu) {
  float r = 1.0 + max(hKm, 0.0) / uKm; float mh = -sqrt(max(0.0, 1.0 - 1.0 / (r * r)));
  float x = sqrt(clamp((mu - mh) / (1.0 - mh), 0.0, 1.0));
  return texture2D(tLut, vec2(x * (255.0 / 256.0) + 0.5 / 256.0, sqrt(clamp(hKm / 80.0, 0.0, 1.0)) * (63.0 / 64.0) + 0.5 / 64.0)).rgb * smoothstep(-0.0047, 0.0047, mu - mh);
}
float ggx(float nh, float a) { float d = nh * nh * (a * a - 1.0) + 1.0; return a * a / (PI * d * d); }
vec2 detail(vec3 n, float km) {
  vec3 w = tri(n); vec3 p = n * uKm / km;
  return w.x * texture2D(tDetail, p.zy).rg + w.y * texture2D(tDetail, p.xz).rg + w.z * texture2D(tDetail, p.xy).rg;
}
float erode(float c, vec2 d) {
  float k = mix(d.r, d.g, smoothstep(0.35, 0.8, c)) - 0.5;
  return clamp(c + k * uDetail * mix(2.0, 0.7, c) * smoothstep(0.01, 0.16, c), 0.0, 1.0);
}
void main() {
  vec3 d = normalize(uToBody * vDir);
  float b = dot(uO, d); vec3 cr = cross(uO, d); float p2 = dot(cr, cr);
  float ra = 1.0 + ATM / uKm; float da = ra * ra - p2;
  float sa = sqrt(max(da, 0.0)); float t0 = max(0.0, -b - sa), t1 = -b + sa;
  float g = 1.0 - p2; float tg = -b - sqrt(max(g, 0.0));
  float tApp = max(-b, 0.0); float cover = b < 0.0 ? clamp(0.5 + (1.0 - sqrt(p2)) / (tApp * uPixel), 0.0, 1.0) : 0.0;
  bool hit = cover > 0.0;
  vec3 P = uO + d * (g > 0.0 ? tg : tApp); vec3 n = normalize(P);
  vec2 uv = bodyUv(n), gx, gy; uvGrad(uv, gx, gy);
  if (da <= 0.0) discard;
  if (hit) t1 = min(t1, max(g > 0.0 ? tg : tApp, 0.0));
  float cs = dot(d, uSun);
  float pr = 3.0 / (16.0 * PI) * (1.0 + cs * cs);
  float gm = 0.78; float pm = 3.0 / (8.0 * PI) * ((1.0 - gm * gm) * (1.0 + cs * cs)) / ((2.0 + gm * gm) * pow(max(1.0 + gm * gm - 2.0 * gm * cs, 1e-4), 1.5));
  vec3 L = vec3(0.0), T = vec3(1.0);
  if (t1 > t0) {
    const int N = 18; float ds = (t1 - t0) / float(N); float dk = ds * uKm;
    float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 0; i < N; i++) {
      vec3 q = uO + d * (t0 + ds * (float(i) + 0.35 + 0.3 * j)); float r = length(q); float h = max((r - 1.0) * uKm, 0.0); float mu = dot(q, uSun) / r;
      vec3 sR = BR * exp(-h / 8.0); float m = exp(-h / 1.2); float oz = max(0.0, 1.0 - abs(h - 25.0) / 15.0);
      vec3 ext = sR + BMX * m + BO * oz; vec3 st = exp(-ext * dk);
      vec3 s = sunT(h, mu);
      vec3 src = (sR * pr + BM * m * pm) * s * PI + (sR + BM * m) * (0.055 * smoothstep(-0.13, 0.35, mu)) * mix(vec3(1.0), vec3(0.75, 0.9, 1.1), 0.5);
      L += T * src * (1.0 - st) / max(ext, vec3(1e-9)); T *= st;
    }
  }
  // airglow: a thin emitting shell near 90 km, bright only edge-on
  float r1 = 1.0 + 86.0 / uKm, r2 = 1.0 + 89.5 / uKm; float ch = (sqrt(max(r2 * r2 - p2, 0.0)) - sqrt(max(r1 * r1 - p2, 0.0))) * uKm * (hit ? 1.0 : 2.0);
  vec3 qa = normalize(uO + d * tApp); L += uAirglow * vec3(0.50, 0.58, 0.30) * pow(ch / 420.0, 1.5) * smoothstep(0.05, -0.2, dot(qa, uSun));
  float alpha = 1.0 - dot(T, vec3(0.3333)); 
  if (hit) {
    float mu = dot(n, uSun); vec3 v = -d; float nv = max(dot(n, v), 0.02);
    vec3 day = textureGrad(tDay, uv, gx, gy).rgb; float water = textureGrad(tWater, uv, gx, gy).r;
    vec2 dt = uDetail > 0.0 ? mix(detail(n, 263.0), detail(n.zxy, 61.0), 0.33) : vec2(0.5);
    float cRaw = textureGrad(tCloud, uv, gx, gy).r; float c = erode(cRaw, dt) * uClouds;
    // step toward the Sun along the ground: for the relief of cloud tops and for the shadow on what is below
    vec3 tang = uSun - n * mu; float tl = length(tang); vec3 td = tang / max(tl, 1e-3);
    float km = clamp(tl / max(mu, 0.06), 0.0, 9.0) * 5.0; float sKm = max(3.5, tApp * uKm * uPixel * 1.2);
    vec3 n1 = normalize(n + td * (sKm / uKm)), n2 = normalize(n + td * (max(km, sKm) / uKm));
    vec2 u1 = bodyUv(n1), u2 = bodyUv(n2);
    float c1 = erode(textureGrad(tCloud, u1, gx, gy).r, uDetail > 0.0 ? mix(detail(n1, 263.0), detail(n1.zxy, 61.0), 0.33) : vec2(0.5)) * uClouds;
    float c2 = erode(textureGrad(tCloud, u2, gx * 1.5, gy * 1.5).r, uDetail > 0.0 ? detail(n2, 263.0) : vec2(0.5)) * uClouds;
    vec3 sun0 = sunT(0.2, mu), sunC = sunT(7.0, mu + 0.03);
    float sky = smoothstep(-0.12, 0.4, mu); vec3 amb = vec3(0.045, 0.078, 0.135) * sky;
    float shade = 1.0 - 0.72 * smoothstep(0.08, 0.75, c2);
    day = mix(vec3(dot(day, vec3(0.3, 0.55, 0.15))), day, 0.74); vec3 col = day * day * 0.35 + day * 0.78; // the picture is already flat; keep dark forests dark
    if (uDetail > 0.0) col *= 1.0 + (1.0 - water) * uDetail * ((dt.g - 0.5) * 0.5 + (detail(n.yzx, 17.0).g - 0.5) * 0.35);
    vec3 ground = col * (sun0 * max(mu, 0.0) * shade + amb);
    // sea: sky reflection and the Cox-Munk glint
    vec3 h = normalize(uSun + v); float nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
    float F = 0.02 + 0.98 * pow(1.0 - vh, 5.0), Fv = 0.02 + 0.6 * pow(1.0 - nv, 5.0);
    float a = 0.19 + 0.07 * (dt.r - 0.5); float spec = ggx(nh, a) * F / (4.0 * max(nv, 0.12)) * smoothstep(-0.01, 0.08, mu);
    ground += water * (spec * PI * sun0 * shade + Fv * amb * 0.7);
    float relief = clamp((c - c1) * 1.6, -0.55, 0.6);
    float lam = max(mu, 0.0); float wrap = max(mu + 0.10, 0.0) / 1.10;
    vec3 cl = vec3(0.90, 0.91, 0.92) * (0.72 + 0.28 * c) * (sunC * mix(lam, wrap, 0.45) * clamp(1.0 + relief * (0.5 + 1.3 * tl * tl), 0.25, 1.5) + amb * 1.3);
    float ca = 1.0 - exp(-c * c * 5.0 - c * 0.7); ca = mix(ca, 1.0, 0.5 * ca * (1.0 - nv));
    vec3 s = mix(ground, cl, ca);
    float nt = smoothstep(0.02, -0.12, mu); float lights = textureGrad(tNight, uv, gx, gy).r; float ln = lights * lights; if (uDetail > 0.0) ln *= mix(1.0, 0.25 + 3.2 * smoothstep(0.42, 0.85, detail(n.yzx, 23.0).r), uDetail * 0.85); ln = ln * (0.35 + 1.9 * lights * lights);
    s += nt * uNightGain * (ln * mix(vec3(1.0, 0.56, 0.24), vec3(1.0, 0.80, 0.56), smoothstep(0.2, 0.9, lights)) * (1.0 - 0.85 * ca));
    s += uMoonlight * mix(col * 0.8, vec3(0.75), ca);
    L += T * s * cover; alpha = mix(alpha, 1.0, cover);
  }
  gl_FragColor = vec4(L, alpha);
}`;

export const moonFrag = common + /* glsl */ `
uniform sampler2D tColor, tHeight, tSx, tSy, tDetail;
uniform float uRelief; uniform vec3 uShineDir, uShine; uniform float uAlbedo;
const float LO = -9.5, SPAN = 20.5;
float height(vec3 p, float lod) { return (textureLod(tHeight, bodyUv(p), lod).r * SPAN + LO) / uKm; }
float dec(float s) { s = s * 2.0 - 1.0; return sign(s) * pow(abs(s), 1.3333); }
void main() {
  vec3 d = normalize(uToBody * vDir);
  float b = dot(uO, d); vec3 cr = cross(uO, d); float p2 = dot(cr, cr);
  float tApp = max(-b, 0.0); float g = 1.0 - p2; float t = g > 0.0 ? -b - sqrt(g) : tApp; float cover;
  if (uRelief > 0.5) {
    float ro = 1.0 + (LO + SPAN) / uKm; float o = ro * ro - p2; cover = 0.0;
    if (o > 0.0 && b < 0.0) {
      float so = sqrt(o); t = max(0.0, -b - so); float tEnd = -b + so; float best = 1e9, bt = t; float prev = t;
      for (int i = 0; i < 60; i++) {
        vec3 p = uO + d * t; float r = length(p); float pix = t * uPixel;
        float lod = clamp(log2(pix * 652.0), 0.0, 6.0); float al = r - 1.0 - height(p / r, lod);
        float q = al / max(pix, 1e-7); if (q < best) { best = q; bt = t; }
        if (al < pix * 0.3) { best = 0.0; float a0 = prev, a1 = t; if (i > 0) for (int k = 0; k < 5; k++) { float m = 0.5 * (a0 + a1); vec3 pm = uO + d * m; float rm = length(pm); if (rm - 1.0 - height(pm / rm, lod) < 0.0) a1 = m; else a0 = m; } bt = a1; break; }
        prev = t; t += max(al * 1.4, 0.00008 + pix); if (t > tEnd) break; if (i == 59) { best = 0.0; bt = t; }
      }
      cover = 1.0 - clamp(best, 0.0, 1.0); t = bt;
    }
  } else cover = b < 0.0 ? clamp(0.5 + (1.0 - sqrt(p2)) / (tApp * uPixel), 0.0, 1.0) : 0.0;
  vec3 n = normalize(uO + d * t); vec2 uv = bodyUv(n), gx, gy; uvGrad(bodyUv(normalize(uO + d * (g > 0.0 ? max(-b - sqrt(g), 0.0) : tApp))), gx, gy);
  float lim = max(length(gx), length(gy)); if (lim > 0.02) { gx *= 0.02 / lim; gy *= 0.02 / lim; }
  if (cover <= 0.0) discard;
  vec3 v = -d; vec3 e = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-6)); vec3 no = cross(n, e);
  float dx = 1.35 * dec(textureGrad(tSx, uv, gx, gy).r), dy = 1.35 * dec(textureGrad(tSy, uv, gx, gy).r);
  float ao = 1.0;
  float px = t * uPixel * uKm;
  float det = uRelief > 0.5 ? smoothstep(6.0, 0.8, px) : 0.0;
  vec3 col = textureGrad(tColor, uv, gx, gy).rgb;
  if (det > 0.0) {
    // smaller craters: the same kind of ground again at a tenth and a hundredth of the scale
    vec2 q = vec2(uv.x * 2.0 * PI * cos(floor((uv.y - 0.5) * 60.0) / 60.0 * PI), (uv.y - 0.5) * PI) * uKm;
    vec3 w = tri(n); vec3 p = n * uKm;
    vec2 s1 = vec2(0.0); float hh = 0.0; float amp = 0.55 * det;
    for (int k = 0; k < 2; k++) {
      float sc = k == 0 ? 1.0 / 97.0 : 1.0 / 19.7; vec3 r = p * sc + float(k) * 0.37;
      vec3 a = w.x * texture2D(tDetail, r.zy).rgb + w.y * texture2D(tDetail, r.xz).rgb + w.z * texture2D(tDetail, r.xy).rgb;
      vec2 z = a.rg * 2.0 - 1.0; s1 += sign(z) * z * z * amp; hh += a.b - 0.5; amp *= 0.9;
    }
    dx += s1.x; dy += s1.y; col *= 1.0 + hh * 0.35 * det;
  }
  vec3 m = normalize(n - e * dx - no * dy);
  float mu0 = dot(m, uSun), mu = max(dot(m, v), 0.05); float el = dot(n, uSun);
  float lit = smoothstep(-0.0047, 0.0047, el + 0.02);
  if (uRelief > 0.5 && el < 0.4 && el > -0.08 && mu0 > 0.0) {
    float s = 0.0012; vec3 o = n * (1.0 + height(n, 0.0)); float sh = 1.0;
    for (int i = 0; i < 16; i++) { vec3 p = o + uSun * s; float r = length(p); float al = r - 1.0 - height(p / r, clamp(float(i) * 0.25, 0.0, 3.0)); sh = min(sh, 0.5 + 90.0 * al / s); s *= 1.26; if (sh < 0.0) break; }
    lit *= smoothstep(0.0, 1.0, sh);
  }
  mu0 = max(mu0, 0.0);
  // lunar soil: Lommel-Seeliger with an opposition surge, so the full disc is flat and not a ball
  float cg = dot(uSun, v); float gph = acos(clamp(cg, -1.0, 1.0));
  float ph = 0.55 + 0.75 * exp(-gph * 1.7) + 0.25 * exp(-gph * 14.0);
  float ls = mu0 / (mu0 + mu) * 2.0;
  vec3 alb = pow(col, vec3(1.35)) * uAlbedo;
  vec3 c = alb * (mix(ls * ph, mu0 * 1.25, 0.25 + 0.40 * det) * lit) + alb * uShine * max(dot(m, uShineDir), 0.0);
  gl_FragColor = vec4(c * cover, cover);
}`;

export const skyVert = /* glsl */ `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = 0.0; }`;
export const skyFrag = /* glsl */ `
precision highp float; uniform sampler2D tMilky; uniform float uGain; uniform mat3 uToSky; varying vec3 vDir;
void main() { vec3 n = normalize(uToSky * vDir); vec2 uv = vec2(0.5 - atan(-n.z, n.x) / 6.2831853, 0.5 + asin(clamp(n.y, -1.0, 1.0)) / 3.14159265);
  vec2 gx = dFdx(uv), gy = dFdy(uv); gx.x -= sign(gx.x) * step(0.5, abs(gx.x)); gy.x -= sign(gy.x) * step(0.5, abs(gy.x));
  vec3 c = textureGrad(tMilky, uv, gx, gy).rgb; float l = dot(c, vec3(0.333)); c = mix(vec3(l), c, 0.8); gl_FragColor = vec4(max(c - 0.018, 0.0) * uGain, 1.0); }`;

export const starVert = /* glsl */ `
attribute float mag; attribute vec3 tint; uniform float uGain, uSize; uniform mat3 uFromSky; varying vec3 vC;
void main() { float f = pow(10.0, -0.4 * mag); float s = uSize * (1.0 + 0.9 * smoothstep(0.02, 1.0, f)); gl_PointSize = s;
  vC = mix(vec3(dot(tint, vec3(0.333))), tint, 0.85) * uGain * pow(f, 0.86) * (uSize * uSize) / (s * s) ; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (uFromSky * position), 1.0); gl_Position.z = 0.0; }`;
export const starFrag = /* glsl */ `varying vec3 vC; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); gl_FragColor = vec4(vC * exp(-r * 3.5) * step(r, 1.0), 1.0); }`;

export const sunFrag = /* glsl */ `
precision highp float; varying vec2 vP; uniform float uGain;
void main() { float r = length(vP); float m = sqrt(max(1.0 - r * r, 0.0)); float e = smoothstep(1.0, 0.985, r);
  gl_FragColor = vec4(vec3(1.0, 0.965, 0.92) * mix(vec3(0.42, 0.36, 0.28), vec3(1.0), m) * uGain * e, 1.0); }`;

/** Lamps: true point sources. Flux falls with distance squared and never becomes smaller than a pixel. */
export const lampVert = /* glsl */ `
attribute vec3 color; attribute float power; attribute vec3 face; attribute float size; uniform float uPixel, uDpr; varying vec3 vC; varying float vS;
void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); float d = -v.z; vec3 fw = normalize(normalMatrix * face); float a = dot(face, face) > 0.0 ? smoothstep(-0.15, 0.5, dot(fw, normalize(-v.xyz))) : 1.0;
  float core = size / max(d, 0.1) / uPixel; float s = clamp(core * 3.0, 2.6 * uDpr, 256.0); gl_PointSize = s; vS = s;
  float area = max(core * core, 0.02 * inversesqrt(max(core, 1e-4)) * core); vC = color * power * a * min(1.0, area * 9.0 / (s * s) * 2.5); gl_Position = projectionMatrix * v; }`;
export const lampFrag = /* glsl */ `varying vec3 vC; varying float vS; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0) discard; gl_FragColor = vec4(vC * (exp(-r * 5.0) + smoothstep(0.14, 0.05, r) * 2.0 * step(6.0, vS)), 1.0); }`;

export const quadVert = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const downFrag = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uClamp;
vec3 s(vec2 o) { return min(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(uClamp)); }
void main() { vec3 c = s(vec2(0.0)) * 0.25; for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; c += s(vec2(cos(a), sin(a)) * (i % 2 == 0 ? 1.4 : 2.6)) * 0.09375; } gl_FragColor = vec4(c, 1.0); }`;
export const outFrag = /* glsl */ `
precision highp float; varying vec2 vUv;
uniform sampler2D tHdr, tB1, tB2, tB3; uniform float uExposure, uBloom, uGrain, uVignette, uTime, uAspect, uGlare, uContrast, uSaturation, uTele, uSunPx, uGrey, uTear, uDim; uniform vec3 uSunUv; uniform vec2 uRes; uniform bool uLinearOut;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float gauss(vec2 p) { return (hash(p) + hash(p + 17.3) + hash(p + 41.7) - 1.5) * 1.15; }
const mat3 T2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
const mat3 F2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
vec3 agx(vec3 c) { // three.js / Filament AgX (MIT) with a stronger film curve
  const mat3 I = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
  const mat3 O = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
  c = I * (T2020 * c); c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = c * c, x4 = x2 * x2; c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232;
  c = pow(max(c, 0.0) * 1.06, vec3(uContrast)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(l + (c - l) * uSaturation, 0.0);
  c = O * c; c = pow(max(c, 0.0), vec3(2.2)); return clamp(F2020 * c, 0.0, 1.0); }
void main() {
  vec2 uv = vUv; vec2 px = uv * uRes; float tear = 0.0;
  if (uTear > 0.0) { // a link being made: whole bands of the picture slip or stay away
    float t = floor(uTime * 20.0), band = floor(uv.y * 14.0 + hash(vec2(t, 2.0)) * 9.0), h = hash(vec2(band, t)); tear = step(1.0 - uTear * 0.85, h); uv.x = clamp(uv.x + (hash(vec2(band, t + 5.0)) - 0.5) * 0.10 * uTear * step(0.45, h), 0.001, 0.999); }
  if (uTele > 0.5) { // small sensor behind a long tube: coarse pixels, slight tremble of the lines
    vec2 q = floor(px / uTele); float row = hash(vec2(q.y, floor(uTime * 12.0))) - 0.5; uv = (q + 0.5) * uTele / uRes + vec2(row * 0.25 * uTele / uRes.x, 0.0); px = q; }
  vec3 c;
  if (uTele > 0.5) { c = vec3(0.0); vec2 o = uTele * 0.55 / uRes; for (int i = 0; i < 4; i++) c += texture2D(tHdr, uv + o * vec2(i < 2 ? -1.0 : 1.0, i % 2 == 0 ? -1.0 : 1.0)).rgb * 0.25; } else c = texture2D(tHdr, uv).rgb;
  c = min(c, vec3(60000.0));
  c += (texture2D(tB1, uv).rgb * 0.5 + texture2D(tB2, uv).rgb * 0.3 + texture2D(tB3, uv).rgb * 0.2) * uBloom;
  if (uSunUv.z > 0.0) { // glare of the disc itself: scatter in the glass, measured from how much of the disc is really visible
    float r = uSunPx / uRes.y; vec3 vis = vec3(0.0);
    for (int i = 0; i < 12; i++) { float a = float(i) * 2.399963, q = sqrt((float(i) + 0.5) / 12.0) * 0.85; vec2 o = vec2(cos(a) / uAspect, sin(a)) * q * r; vec2 s = uSunUv.xy + o; if (all(greaterThan(s, vec2(0.0))) && all(lessThan(s, vec2(1.0)))) vis += min(texture2D(tHdr, s).rgb / 30000.0, 1.0); }
    vis /= 12.0; vec2 dl = (uv - uSunUv.xy) * vec2(uAspect, 1.0); float dd = max(length(dl), r * 0.8);
    float ang = atan(dl.y, dl.x); float st = pow(abs(cos(ang * 3.0 + 0.35)), 220.0) + 0.5 * pow(abs(cos(ang * 3.0 + 1.1)), 90.0);
    float gl = 0.00016 / (dd * dd) + 0.0022 / dd + 0.004 + st * 0.0016 / (dd + 0.004) * smoothstep(0.55, 0.0, dd);
    c += vis * vec3(1.0, 0.95, 0.88) * gl * uGlare / max(uExposure, 1e-3) * min(uExposure, 2.0); }
  vec2 w = (vUv - 0.5) * vec2(uAspect, 1.0); float vg = 1.0 / pow(1.0 + dot(w, w) * uVignette, 2.0); c *= vg * uExposure;
  float seed = floor(uTime * 24.0);
  if (uTele > 0.5) { float l = dot(c, vec3(0.45, 0.4, 0.15)); l += (sqrt(max(l, 0.0)) * 0.085 + 0.011) * gauss(px + seed * 7.13) + 0.010 * (hash(vec2(px.x, 3.0)) - 0.2) + 0.007; c = vec3(max(l, 0.0)) * vec3(1.0); }
  c = agx(c); 
  if (uLinearOut) { gl_FragColor = vec4(c, 1.0); return; }
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float l = dot(c, vec3(0.333)); float gr = uGrain * (0.35 + 0.65 * sqrt(clamp(l * (1.0 - l) * 4.0, 0.0, 1.0)));
  c += gr * (gauss(px + seed * 3.7) + 0.35 * vec3(gauss(px + 91.0 + seed), gauss(px + 57.0 + seed), gauss(px + 23.0 + seed)));
  if (tear > 0.0) c = mix(c, vec3(0.045, 0.06, 0.08) + vec3(0.13, 0.15, 0.17) * hash(floor(px / vec2(3.0, 1.5)) + seed), 0.82 * uTear);
  c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.93, 0.98, 1.04) * 0.8 + 0.012, uGrey) * uDim;
  gl_FragColor = vec4(c + (hash(px + 5.0) - 0.5) / 255.0, 1.0); }`;
