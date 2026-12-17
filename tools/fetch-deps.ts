// Fetches the pinned source dependencies into .deps/ (gitignored). Run before `bun install`, which
// links @leadline/core from .deps/leadline. Idempotent: a checkout already at the pinned commit is kept.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

interface Dep {
  readonly name: string;
  readonly url: string;
  readonly commit: string;
  /** Command run inside the checkout after it is fetched, if any. */
  readonly install?: readonly string[];
}

/** Leadline: the rule catalog, rule identity and the proof lane. Pinned; bump deliberately. */
export const DEPS: readonly Dep[] = [
  {
    name: 'leadline',
    url: 'https://github.com/hkd987/leadline.git',
    commit: 'a361dcb977418168fc2698b23a37b4a256b08597',
    install: ['pnpm', 'install', '--frozen-lockfile', '--prefer-offline'],
  },
];

const root = join(import.meta.dir, '..');

function run(cmd: readonly string[], cwd: string): string {
  const result = Bun.spawnSync([...cmd], { cwd, stdout: 'pipe', stderr: 'pipe' });
  if (result.exitCode !== 0) {
    throw new Error(`${cmd.join(' ')} failed in ${cwd}:\n${result.stderr.toString()}`);
  }
  return result.stdout.toString().trim();
}

function fetchDep(dep: Dep): void {
  const dir = join(root, '.deps', dep.name);
  if (existsSync(join(dir, '.git'))) {
    const head = run(['git', 'rev-parse', 'HEAD'], dir);
    if (head === dep.commit) {
      console.log(`${dep.name}: at ${dep.commit.slice(0, 12)}`);
      return;
    }
    run(['git', 'fetch', '--quiet', 'origin', dep.commit], dir);
  } else {
    run(['git', 'init', '--quiet', dir], root);
    run(['git', 'remote', 'add', 'origin', dep.url], dir);
    run(['git', 'fetch', '--quiet', '--depth', '1', 'origin', dep.commit], dir);
  }
  run(['git', 'checkout', '--quiet', '--detach', dep.commit], dir);
  if (dep.install !== undefined) {
    run(dep.install, dir);
  }
  console.log(`${dep.name}: fetched ${dep.commit.slice(0, 12)}`);
}

for (const dep of DEPS) {
  fetchDep(dep);
}
