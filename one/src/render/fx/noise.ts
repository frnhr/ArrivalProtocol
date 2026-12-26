import * as THREE from 'three';

/** Four independent channels of tiling cloud noise. One texture feeds every puff, ring and cable. */
export function makeNoise(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float32Array(size * size);
    for (let octave = 0, cells = 4, amp = 0.5; octave < 5; octave++, cells *= 2, amp *= 0.5) {
      const grid = Float32Array.from({ length: cells * cells }, () => Math.random());
      const at = (i: number, j: number): number => grid[(j % cells) * cells + (i % cells)]!;
      for (let y = 0; y < size; y++) {
        const gy = (y / size) * cells, j = Math.floor(gy), fy = smooth(gy - j);
        for (let x = 0; x < size; x++) {
          const gx = (x / size) * cells, i = Math.floor(gx), fx = smooth(gx - i);
          const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
          const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
          sum[y * size + x]! += (top + (low - top) * fy) * amp;
        }
      }
    }
    let min = Infinity, max = -Infinity;
    for (const v of sum) { if (v < min) min = v; if (v > max) max = v; }
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = ((sum[i]! - min) / (max - min)) * 255;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const smooth = (f: number): number => f * f * (3 - 2 * f);
