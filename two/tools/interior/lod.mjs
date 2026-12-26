// Lighter versions of every kit piece, as shorter index lists over the same vertices: node two/tools/interior/lod.mjs
// Run it again whenever kit.glb changes. Writes public/assets/interior/kit_lod.bin: [u32 header bytes][header JSON][u16 indices].
//   near: a material of a piece for the tactical view (faults under about 10 mm: about than a pixel from there)
//   mid:  the same for the lowest quality and the helmet picture (about 22 mm)
//   far:  a whole piece, all solid materials together, for shadow maps only (about 30 mm)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder } from 'meshoptimizer';
import { MeshoptSimplifier as S } from 'meshoptimizer';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

globalThis.self ??= globalThis;
await S.ready;
const dir = join(dirname(fileURLToPath(import.meta.url)), '../../public/assets/interior');
const file = readFileSync(join(dir, 'kit.glb')), loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
gltf.scene.updateMatrixWorld(true);
const pieces = new Map(), v = new THREE.Vector3();
gltf.scene.traverse((o) => {
  if (!o.isMesh) return;
  let name = o.name; if (o.parent && o.parent !== gltf.scene && o.parent.name) name = o.parent.name;
  const P = o.geometry.getAttribute('position'), N = o.geometry.getAttribute('normal'), n = P.count, pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(pos, i * 3); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nrm, i * 3); }
  const p = { mat: o.material.name, pos, nrm, idx: Uint32Array.from(o.geometry.index.array) };
  if (pieces.has(name)) pieces.get(name).push(p); else pieces.set(name, [p]);
});
const head = {}, out = []; let at = 0;
const put = (a) => { const r = [at, a.length]; out.push(Uint16Array.from(a)); at += a.length; return r; };
const sum = { full: 0, near: 0, mid: 0, far: 0 };
for (const [name, prims] of pieces) {
  const mid = prims.map((p) => {
    const [q] = S.simplifyWithAttributes(p.idx, p.pos, 3, p.nrm, 3, [0.004, 0.004, 0.004], null, 0, 0.022, ['ErrorAbsolute', 'Prune', 'Permissive']);
    sum.mid += q.length / 3;
    return put(q);
  });
  const near = prims.map((p) => {
    sum.full += p.idx.length / 3;
    const [q] = S.simplifyWithAttributes(p.idx, p.pos, 3, p.nrm, 3, [0.004, 0.004, 0.004], null, 0, 0.01, ['ErrorAbsolute', 'Prune', 'Permissive']);
    sum.near += q.length / 3;
    return put(q.length ? q : p.idx.slice(0, 3));
  });
  const solid = prims.filter((p) => p.mat !== 'decal' && p.mat !== 'glass'), nv = solid.reduce((s, p) => s + p.pos.length, 0), pos = new Float32Array(nv), idx = [];
  let b = 0; for (const p of solid) { pos.set(p.pos, b); for (const i of p.idx) idx.push(i + b / 3); b += p.pos.length; }
  if (nv / 3 > 65535) throw new Error(name);
  const all = Uint32Array.from(idx), size = S.getScale(pos, 3);
  let [far] = S.simplify(all, pos, 3, 0, 0.03, ['ErrorAbsolute', 'Prune', 'Permissive']);
  // Bolts and slats keep a careful simplifier busy; a coarse one welds them into the big shapes.
  if (far.length > 900) { const [f2] = S.simplifySloppy(far, pos, 3, null, 0, 0.022 / size); if (f2.length > 100 && f2.length < far.length) far = f2; }
  sum.far += far.length / 3;
  head[name] = { near, mid, far: put(far) };
  console.log(name.padEnd(36), idx.length / 3, near.reduce((s, q) => s + q[1] / 3, 0), far.length / 3);
}
let json = JSON.stringify(head); while ((json.length + 4) % 4) json += ' ';
const h = Buffer.alloc(4); h.writeUInt32LE(json.length);
writeFileSync(join(dir, 'kit_lod.bin'), Buffer.concat([h, Buffer.from(json), ...out.map((a) => Buffer.from(a.buffer))]));
console.log(sum, `${((4 + json.length + at * 2) / 1024).toFixed(0)} KB`);
