// The synthesised sounds: finite, below full scale, without steps at their ends or at the seam of a loop.
import assert from 'node:assert/strict';
import { NAMES, render } from '../src/audio/bank';

const LOOPS = new Set(['hiss', 'suit-fan', 'duct', 'far', 'desk', 'burn']);
let seconds = 0;
for (const name of NAMES) {
  const { takes, rate } = render(name);
  assert.ok(takes.length > 0, name);
  takes.forEach((x, v) => {
    const at = `${name} ${v}`;
    seconds += x.length / rate;
    let peak = 0, sum = 0, step = 0;
    for (let i = 0; i < x.length; i++) {
      const s = x[i]!;
      peak = Math.max(peak, Math.abs(s)); sum += s;
      if (i) step = Math.max(step, Math.abs(s - x[i - 1]!));
    }
    assert.ok(peak <= 0.9 && peak > 0.05, `${at}: peak ${peak}`);
    assert.ok(Math.abs(sum / x.length) < 0.01, `${at}: offset`);
    const seam = Math.abs(x[0]! - x[x.length - 1]!);
    if (LOOPS.has(name)) assert.ok(seam <= step * 1.05, `${at}: seam ${seam}, largest step ${step}`);
    else { assert.ok(Math.abs(x[0]!) < 0.001 && Math.abs(x[x.length - 1]!) < 0.001, `${at}: does not start or end in silence`); }
  });
  const again = render(name).takes[0]!;
  assert.deepEqual(again.slice(0, 500), takes[0]!.slice(0, 500), `${name}: not the same twice`);
}
assert.ok(seconds < 260, `${seconds} s of sound to hold in memory`);
console.log(`${NAMES.length} sounds, ${seconds.toFixed(0)} s`);
