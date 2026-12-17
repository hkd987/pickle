// Rebuilds pickle's own modules from spec/pickle in release mode (no model), and writes them where
// they are committed. With --check, writes nothing and fails when the committed modules differ.
// The e2e self-host test runs the same check on a fresh checkout. See docs/self-hosting.md.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pickle, REPO, SELF_HOSTED, tree, treeDifferences } from '../packages/e2e/src/index.ts';

const check = process.argv.includes('--check');
const spec = join(REPO, SELF_HOSTED.spec);
const target = join(REPO, SELF_HOSTED.to);

// Pickle's own spec keeps no warnings. Each costs something later: a scenario outside a rule, for
// one, lets its feature's steps see every function, so every new function writes them again.
const checked = await pickle(['check', '--dir', spec]);
const warnings = `${checked.out}${checked.err}`.split('\n').filter((line) => line.startsWith('warning: '));
if (checked.code !== 0 || warnings.length > 0) {
  console.error(`pickle check of ${SELF_HOSTED.spec} must pass with no warnings:\n${warnings.length > 0 ? warnings.join('\n') : `${checked.out}${checked.err}`}`);
  process.exit(1);
}

const run = await pickle(['build', '--release', '--dir', spec]);
if (run.code !== 0) {
  console.error(`The release build of ${SELF_HOSTED.spec} failed:\n${run.out}${run.err}`);
  const missing = /Export named '([^']+)' not found in module '[^']*\/self\/index\.ts'/u.exec(`${run.out}${run.err}`);
  if (missing !== null) {
    console.error(
      `Hand-written code imports ${missing[1] ?? ''} from ${SELF_HOSTED.to}, which does not define it yet, so this pickle cannot start. ` +
        'Generate it before code imports it: see "Changing a self-hosted module" in docs/self-hosting.md.',
    );
  }
  process.exit(1);
}
const built = await tree(join(spec, '.pickle', 'build', 'app', SELF_HOSTED.from));

if (check) {
  const differences = treeDifferences(built, await tree(target).catch(() => new Map<string, string>()));
  if (differences.length > 0) {
    console.error(`${SELF_HOSTED.to} is not what pickle builds from ${SELF_HOSTED.spec}:\n${differences.map((d) => `  ${d}`).join('\n')}\nRun bun tools/self-host.ts to rebuild it.`);
    process.exit(1);
  }
  console.log(`${SELF_HOSTED.to} is what pickle builds from ${SELF_HOSTED.spec} (${built.size} files).`);
} else {
  await rm(target, { recursive: true, force: true });
  for (const [path, content] of built) {
    await mkdir(dirname(join(target, path)), { recursive: true });
    await writeFile(join(target, path), content, 'utf8');
  }
  console.log(`Wrote ${built.size} files to ${SELF_HOSTED.to} from ${SELF_HOSTED.spec}.`);
}
