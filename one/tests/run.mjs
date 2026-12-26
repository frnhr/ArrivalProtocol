// Runs every tests/*.test.ts in its own process, two at a time, and fails if any of them does.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tsx = join(here, '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const only = process.argv[2] ?? '';
const queue = readdirSync(here).filter((f) => f.endsWith('.test.ts') && f.includes(only));
if (!queue.length) { console.error(`no test file matches "${only}"`); process.exit(1); }
let failed = 0;

const runOne = (file) => new Promise((done) => {
  const t = Date.now();
  const child = spawn(process.execPath, [tsx, join(here, file)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => {
    if (code !== 0) failed++;
    console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${file} ${((Date.now() - t) / 1000).toFixed(1)}s\n${out}`);
    done();
  });
});
const worker = async () => { for (let f = queue.shift(); f; f = queue.shift()) await runOne(f); };
await Promise.all([worker(), worker()]);
process.exit(failed ? 1 : 0);
