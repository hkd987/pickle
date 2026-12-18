// Fetches the pinned source dependencies into .deps/ (gitignored). Run before `bun install`, which
// links @leadline/core from .deps/leadline. Idempotent: a checkout already at the pinned commit is kept,
// and so is a file whose checksum matches.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

interface Dep {
  readonly name: string;
  readonly url: string;
  readonly commit: string;
  /** Command run inside the checkout after it is fetched, if any. */
  readonly install?: readonly string[];
  /** Command run inside the checkout on every run, after any install: it must be idempotent. */
  readonly setup?: readonly string[];
}

/** Leadline: the rule catalog, rule identity and the proof lane. Pinned; bump deliberately. */
export const DEPS: readonly Dep[] = [
  {
    name: 'leadline',
    url: 'https://github.com/hkd987/leadline.git',
    commit: 'a361dcb977418168fc2698b23a37b4a256b08597',
    install: ['pnpm', 'install', '--frozen-lockfile', '--prefer-offline'],
  },
  /**
   * code-proof, at the commit the examples' leadline.json pin: Leadline re-checks committed proofs
   * with its Breeze checker and Lean package. Its setup is Leadline's install-lean.sh, which installs
   * elan and the Lean toolchain Breeze pins (into ~/.elan) and builds Breeze's Lean package; it does
   * nothing when they are ready.
   */
  {
    name: 'code-proof',
    url: 'https://github.com/facebookresearch/code-proof.git',
    commit: 'cfc4616452dbd273e2a14286441f40b89d174c9f',
    setup: ['bash', '../leadline/plugin/bin/install-lean.sh', 'skills/code-proof/breeze'],
  },
];

interface FileDep {
  /** Where the file goes, under .deps/. */
  readonly path: string;
  readonly url: string;
  readonly sha256: string;
}

/** The TLA+ tools, for the model check of the build loop in spec/tla. Pinned; bump deliberately. */
export const FILES: readonly FileDep[] = [
  {
    path: 'tla/tla2tools.jar',
    url: 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar',
    sha256: '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88',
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
      setUp(dep, dir);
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
  setUp(dep, dir);
}

function setUp(dep: Dep, dir: string): void {
  if (dep.setup !== undefined) {
    run(dep.setup, dir);
    console.log(`${dep.name}: set up`);
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function fetchFile(dep: FileDep): Promise<void> {
  const path = join(root, '.deps', dep.path);
  if (existsSync(path) && sha256(await readFile(path)) === dep.sha256) {
    console.log(`${dep.path}: at ${dep.sha256.slice(0, 12)}`);
    return;
  }
  const response = await fetch(dep.url);
  if (!response.ok) {
    throw new Error(`${dep.url}: ${String(response.status)} ${response.statusText}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== dep.sha256) {
    throw new Error(`${dep.url}: checksum ${got}, expected ${dep.sha256}`);
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  console.log(`${dep.path}: fetched ${dep.sha256.slice(0, 12)}`);
}

for (const dep of DEPS) {
  fetchDep(dep);
}
for (const file of FILES) {
  await fetchFile(file);
}
