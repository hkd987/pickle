// Stage 2: builds examples as releases, once with the committed pickle (HEAD, in a git worktree) and
// once with the working tree's, then compares the apps they write, their reports and their logs. Run
// it after a change to the compiler, core or templates, before committing. Differences are printed
// for review; the exit code is 1 only when the working tree's release build fails where HEAD's
// passed. Both build the working tree's examples. After a change to the cache's keys HEAD cannot
// read their cache, so its build is run again with the cache HEAD committed.
//
//   bun tools/stage2.ts [example ...]     (default: every project in examples/)
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPO = join(import.meta.dir, '..');

function run(cmd: readonly string[], cwd: string): { readonly code: number; readonly out: string } {
  const result = Bun.spawnSync([...cmd], { cwd, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
  const out = `${result.stdout.toString()}${result.stderr.toString()}`;
  // A command a signal stopped has no exit code, and did not succeed.
  return result.exitCode === null ? { code: -1, out: `${out}\n(stopped by ${String(result.signalCode)})` } : { code: result.exitCode, out };
}

function must(cmd: readonly string[], cwd: string): void {
  const result = run(cmd, cwd);
  if (result.code !== 0) {
    throw new Error(`${cmd.join(' ')} failed in ${cwd}:\n${result.out}`);
  }
}

/** Copies an example without its build output, so both builds start from its sources and cache. */
function copyExample(name: string, to: string): void {
  cpSync(join(REPO, 'examples', name), to, { recursive: true, filter: (source) => !source.includes(join('.pickle', 'build')) });
}

const examples = process.argv.slice(2).length > 0 ? process.argv.slice(2) : readdirSync(join(REPO, 'examples'))
        .filter((name) => existsSync(join(REPO, 'examples', name, 'pickle.json')))
        .sort();
const work = mkdtempSync(join(tmpdir(), 'pickle-stage2-'));
const old = join(work, 'head');
let worse = false;
try {
  must(['git', 'worktree', 'add', '--quiet', '--detach', old, 'HEAD'], REPO);
  symlinkSync(join(REPO, '.deps'), join(old, '.deps'));
  must(['bun', 'install', '--silent'], old);
  for (const name of examples) {
    const dirs = { head: join(work, `${name}-head`), tree: join(work, `${name}-tree`) };
    copyExample(name, dirs.head);
    copyExample(name, dirs.tree);
    const buildHead = (): ReturnType<typeof run> => run(['bun', 'packages/cli/src/bin.ts', 'build', '--release', '--dir', dirs.head], old);
    let head = buildHead();
    const committed = join(old, 'examples', name, '.pickle', 'cache');
    if (head.code !== 0 && existsSync(committed)) {
      rmSync(join(dirs.head, '.pickle'), { recursive: true, force: true });
      cpSync(committed, join(dirs.head, '.pickle', 'cache'), { recursive: true });
      console.log(`${name}: HEAD cannot build it from the working tree's cache, so it is given the cache HEAD committed`);
      head = buildHead();
    }
    const tree = run(['bun', 'packages/cli/src/bin.ts', 'build', '--release', '--dir', dirs.tree], REPO);
    const apps = run(['diff', '-rq', join(dirs.head, '.pickle', 'build', 'app'), join(dirs.tree, '.pickle', 'build', 'app')], work);
    const logs = [head.out.replaceAll(dirs.head, '<dir>'), tree.out.replaceAll(dirs.tree, '<dir>')];
    console.log(`${name}: HEAD exit ${String(head.code)}, working tree exit ${String(tree.code)}`);
    console.log(apps.code === 0 ? '  app identical' : `  app differs:\n${apps.out.replaceAll(`${work}/`, '').trimEnd().replace(/^/gmu, '    ')}`);
    const reports = run(['diff', join(dirs.head, '.pickle', 'build', 'report.json'), join(dirs.tree, '.pickle', 'build', 'report.json')], work);
    console.log(reports.code === 0 ? '  report identical' : `  report differs:\n${reports.out.trimEnd().replace(/^/gmu, '    ')}`);
    if (logs[0] === logs[1]) {
      console.log('  log identical');
    } else {
      const a = join(work, `${name}-head.log`);
      const b = join(work, `${name}-tree.log`);
      await Bun.write(a, logs[0] ?? '');
      await Bun.write(b, logs[1] ?? '');
      console.log(`  log differs:\n${run(['diff', a, b], work).out.trimEnd().replace(/^/gmu, '    ')}`);
    }
    if (head.code === 0 && tree.code !== 0) {
      worse = true;
    }
  }
} finally {
  run(['git', 'worktree', 'remove', '--force', old], REPO);
  run(['git', 'worktree', 'prune'], REPO);
  rmSync(work, { recursive: true, force: true });
}
process.exit(worse ? 1 : 0);
