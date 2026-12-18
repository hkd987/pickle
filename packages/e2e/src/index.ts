import { cp, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

/** The pickle checkout under test. The gates drive it as a separate process, the way a person would. */
export const REPO = join(import.meta.dir, '..', '..', '..');
export const CLI = join(REPO, 'packages', 'cli', 'src', 'bin.ts');

export interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** A scratch folder, removed by `cleanup`. */
export async function scratch(): Promise<{ readonly dir: string; cleanup(): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'pickle-e2e-'));
  return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** Copies a project as a fresh checkout would have it: sources, the committed cache and proofs, no build output and no proof runs (.code-proof). */
export async function checkout(project: string, to: string): Promise<string> {
  const skipped = ['.pickle/build', '.code-proof'];
  await cp(project, to, { recursive: true, filter: (source) => !skipped.some((dir) => relative(project, source).split(/[\\/]/u).join('/').startsWith(dir)) });
  return to;
}

/** Runs the pickle CLI with only the environment given, so nothing from the caller's shell leaks in. */
export async function pickle(args: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<Run> {
  const child = Bun.spawn([process.execPath, CLI, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, out, err };
}

/** Every file under a folder, by relative path, with its text: for comparing two builds byte for byte. */
export async function tree(dir: string): Promise<ReadonlyMap<string, string>> {
  const names = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  const files = new Map<string, string>();
  for (const name of names.sort()) {
    files.set(relative(dir, name).split('\\').join('/'), await readFile(name, 'utf8'));
  }
  return files;
}

/** What differs between two trees of files: paths only in one of them, and paths whose text differs. */
export function treeDifferences(built: ReadonlyMap<string, string>, committed: ReadonlyMap<string, string>): readonly string[] {
  const paths = [...new Set([...built.keys(), ...committed.keys()])].sort();
  return paths.flatMap((path) => {
    const a = built.get(path);
    const b = committed.get(path);
    if (a === undefined) {
      return [`${path}: committed, but pickle does not generate it`];
    }
    if (b === undefined) {
      return [`${path}: generated, but not committed`];
    }
    return a === b ? [] : [`${path}: the committed file differs from what pickle generates`];
  });
}

/**
 * Pickle's own modules that pickle builds: the spec that describes them, the folder of the built app
 * they come from, and where they are committed. See docs/self-hosting.md.
 */
export const SELF_HOSTED = { spec: 'spec/pickle', from: 'src', to: 'packages/core/src/self' } as const;

/** Modules that were hand-written until pickle built them. Each must stay deleted. */
export const REPLACED_BY_SELF_HOSTING: readonly string[] = [
  // Rung 1.
  'packages/core/src/names.ts',
  // Rung 2.
  'packages/core/src/json.ts',
  'packages/core/src/result.ts',
  'packages/core/src/reply.ts',
  'packages/core/src/gates.ts',
  // Rung 3.
  'packages/core/src/model.ts',
  'packages/core/src/declared.ts',
  'packages/core/src/functions.ts',
  'packages/core/src/shape-types.ts',
  'packages/core/src/config.ts',
  'packages/core/src/ruletree.ts',
  'packages/core/src/lists.ts',
  'packages/core/src/spec.ts',
  'packages/core/src/plan.ts',
  'packages/core/src/shape.ts',
  'packages/core/src/templates/contract.ts',
  'packages/core/src/templates/app.ts',
  'packages/core/src/templates/types.ts',
  'packages/core/src/templates/code.ts',
  'packages/core/src/templates/checks.ts',
  'packages/core/src/templates/routes.ts',
  'packages/core/src/templates/index.ts',
  'packages/core/src/prompts.ts',
];

export interface Service {
  readonly url: string;
  /** Everything the service has written to its log so far. */
  log(): string;
  stop(): Promise<void>;
}

/**
 * The port a log reports in its first line that says "listening" and gives a port, in whichever
 * fields its logger writes them.
 */
function listeningPort(log: string): string | undefined {
  for (const line of log.split('\n')) {
    const port = /"port":(\d+)/u.exec(line);
    if (port !== null && line.includes('"listening"')) {
      return port[1];
    }
  }
  return undefined;
}

/**
 * Starts a built app with `serve --port 0` and waits up to `waitMs` for the port it reports in its
 * `listening` log line, keeping the rest of its log.
 */
export async function serve(appDir: string, env: Readonly<Record<string, string>>, waitMs = 15_000): Promise<Service> {
  const child = Bun.spawn([process.execPath, join(appDir, 'src', 'main.ts'), 'serve', '--port', '0'], {
    cwd: appDir,
    stdout: 'ignore',
    stderr: 'pipe',
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
  });
  const stop = async (): Promise<void> => {
    child.kill();
    await child.exited;
  };
  const reader = child.stderr.getReader();
  const decoder = new TextDecoder();
  let seen = '';
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    // A service that writes nothing must not hold the test past the deadline.
    const next = await Promise.race([reader.read(), Bun.sleep(deadline - Date.now()).then(() => ({ done: true as const, value: undefined }))]);
    if (next.done) {
      break;
    }
    seen += decoder.decode(next.value, { stream: true });
    const digits = listeningPort(seen);
    if (digits !== undefined) {
      // Keep reading the log, so a full pipe never stalls the service and the tests can read it.
      void (async () => {
        for (let more = await reader.read(); !more.done; more = await reader.read()) {
          seen += decoder.decode(more.value, { stream: true });
        }
      })();
      return { url: `http://127.0.0.1:${digits}`, log: () => seen, stop };
    }
  }
  await stop();
  throw new Error(`The service did not report a port. It wrote: ${seen.slice(-2000)}`);
}

/**
 * Copies a project as a fresh checkout would have it, builds it as a release with no model, and
 * returns the built app's folder. Throws with the build's output when the build fails.
 */
export async function releaseBuild(project: string, to: string): Promise<string> {
  const dir = await checkout(project, to);
  const built = await pickle(['build', '--release', '--dir', dir], { PICKLE_MODEL_PROVIDER: 'none' });
  if (built.code !== 0) {
    throw new Error(`The release build of ${project} failed:\n${built.out}${built.err}`);
  }
  return join(dir, '.pickle', 'build', 'app');
}

export interface Reply {
  readonly status: number;
  readonly body: unknown;
}

/** Sends one request to a running service. `token` left out is the client's own; null sends none. */
export type Call = (method: string, path: string, body?: unknown, token?: string | null) => Promise<Reply>;

/** A client for a running service that signs in with `token`, or sends no token when it is null. */
export function client(service: () => Service, token: string | null): Call {
  return async (method, path, body, as = token) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(as === null ? {} : { authorization: `Bearer ${as}` }) };
    const response = await fetch(`${service().url}${path}`, { method, headers, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
    const text = await response.text();
    return { status: response.status, body: text.length === 0 ? null : JSON.parse(text) };
  };
}

/** Runs a built app's command line, `main.ts <args>`, with only the environment given. */
export async function runApp(appDir: string, args: readonly string[], env: Readonly<Record<string, string>>): Promise<Run> {
  const child = Bun.spawn([process.execPath, join(appDir, 'src', 'main.ts'), ...args], {
    cwd: appDir,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env },
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, out, err };
}

/**
 * Whole numbers for acceptance checks, the same each run: mostly spread over [min, max] on a log
 * scale, so small and huge values both turn up, plus both ends of the range and the values next to
 * them. A seeded generator, so a failure names values that fail again.
 */
export function wholeNumbers(min: number, max: number, count: number, seed: number): readonly number[] {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const span = max - min;
  const drawn = Array.from({ length: count }, () => min + Math.min(span, Math.floor(Math.expm1(next() * Math.log1p(span)))));
  return [min, min + 1, max - 1, max, ...drawn].filter((n) => n >= min && n <= max);
}
