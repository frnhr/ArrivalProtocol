/** Integer-hash gradient noise: no texture, no visible grid, the same on every GPU. */
export const NOISE = /* glsl */ `
uvec3 pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 hash33(vec3 cell) { return vec3(pcg3(uvec3(ivec3(cell) + 4096))) * (1.0 / 4294967295.0); }
vec3 grad3(vec3 cell) { return hash33(cell) * 2.0 - 1.0; }
float noise(vec3 p) {
  vec3 i = floor(p), f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 e = vec2(0.0, 1.0);
  return 1.25 * mix(
    mix(mix(dot(grad3(i), f), dot(grad3(i + e.yxx), f - e.yxx), u.x),
        mix(dot(grad3(i + e.xyx), f - e.xyx), dot(grad3(i + e.yyx), f - e.yyx), u.x), u.y),
    mix(mix(dot(grad3(i + e.xxy), f - e.xxy), dot(grad3(i + e.yxy), f - e.yxy), u.x),
        mix(dot(grad3(i + e.xyy), f - e.xyy), dot(grad3(i + e.yyy), f - e.yyy), u.x), u.y), u.z);
}
float fbm(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < octaves; i++) { sum += amp * noise(p); p = p * 2.03 + 17.1; amp *= 0.5; }
  return sum;
}
/** Sharp crests: mountain chains, lava cracks, cloud streets. */
float ridged(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < octaves; i++) { float n = 1.0 - abs(noise(p)) * 2.0; sum += amp * n * n; p = p * 2.07 + 9.7; amp *= 0.5; }
  return sum;
}
`;

/** One triangle that covers the screen, cheaper than a quad and with no seam. */
export const FULLSCREEN_VERTEX = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
