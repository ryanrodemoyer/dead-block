// Zero-dependency test aggregator. Run: node tests/run-all.mjs
// 1. `node --check` every .js/.mjs under js/, scripts/, tests/.
// 2. Run tests/sim.test.mjs, tests/sm.test.mjs, tests/fuzz.test.mjs.
// Prints a compact pass/fail table; exits non-zero if anything fails.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dirs = ['js', 'scripts', 'tests'];
const suites = ['tests/sim.test.mjs', 'tests/sm.test.mjs', 'tests/fuzz.test.mjs', 'tests/spotter.test.mjs'];

function collect(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) collect(p, out);
    else if (name.endsWith('.js') || name.endsWith('.mjs')) out.push(p);
  }
  return out;
}
const rel = (p) => relative(root, p).split(sep).join('/');
const run = (args) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

const rows = [];
for (const p of dirs.flatMap((d) => collect(join(root, d)))) {
  const r = run(['--check', p]);
  rows.push({ name: `node --check ${rel(p)}`, ok: r.status === 0, detail: r.status === 0 ? '' : (r.stderr || r.stdout).trim().split('\n')[0] });
}
for (const s of suites) {
  const r = run([s]);
  if (r.status !== 0) console.log(`\n--- output: ${s} ---\n${r.stdout || ''}${r.stderr || ''}`);
  rows.push({ name: s, ok: r.status === 0, detail: r.status === 0 ? '' : `exit ${r.status}` });
}

for (const { name, ok, detail } of rows) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const failed = rows.filter((r) => !r.ok).length;
console.log(`\n${rows.length - failed}/${rows.length} passed${failed ? `, ${failed} FAILED` : ''}`);
process.exitCode = failed ? 1 : 0;
