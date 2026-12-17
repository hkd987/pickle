// Model-checks the TLA+ specs in spec/tla with TLC: each <Module>-<name>.cfg checks the module named
// before the first hyphen. Configs ending .full.cfg take minutes and run only with --full.
// Skipped when java is not installed; the TLA+ tools come from `bun run deps`.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SPECS = join(import.meta.dir, '..', 'spec', 'tla');
const JAR = join(import.meta.dir, '..', '.deps', 'tla', 'tla2tools.jar');
const full = process.argv.includes('--full');

if (Bun.which('java') === null) {
  console.log('java is not installed: skipped the TLA+ check');
  process.exit(0);
}
if (!(await Bun.file(JAR).exists())) {
  console.error(`${JAR} is missing: run bun run deps`);
  process.exit(1);
}

const configs = readdirSync(SPECS)
  .filter((name) => name.endsWith('.cfg') && (full || !name.endsWith('.full.cfg')))
  .sort();
const passed: string[] = [];
let failed = false;
for (const config of configs) {
  const module = config.slice(0, config.indexOf('-'));
  const meta = mkdtempSync(join(tmpdir(), 'pickle-tlc-'));
  const run = Bun.spawnSync(['java', '-XX:+UseParallelGC', '-cp', JAR, 'tlc2.TLC', '-workers', 'auto', '-deadlock', '-metadir', meta, '-config', config, module], { cwd: SPECS, stdout: 'pipe', stderr: 'pipe' });
  rmSync(meta, { recursive: true, force: true });
  const out = run.stdout.toString();
  const states = /^\d+ states generated, (\d+) distinct states found, 0 states left on queue\.$/mu.exec(out)?.[1];
  if (run.exitCode === 0 && out.includes('Model checking completed. No error has been found.') && states !== undefined) {
    passed.push(`${config.replace(/\.cfg$/u, '')} (${Number(states).toLocaleString('en-US')} states)`);
  } else {
    failed = true;
    const from = out.indexOf('Error:');
    console.error(`${config}: TLC found a problem or could not run:\n${from >= 0 ? out.slice(from) : out}${run.stderr.toString()}`);
  }
}
if (failed) {
  process.exit(1);
}
console.log(`TLA+ check passed: ${passed.join(', ')}`);
