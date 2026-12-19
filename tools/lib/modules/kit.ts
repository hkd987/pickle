// What every module trial uses: building the todo example with one module plugged in, a fresh
// Postgres database, the real servers a module talks to, and the service itself, each stopped when
// the trial ends. A trial records what it found wrong with `check`; a trial with nothing found passes.
import { SQL } from 'bun';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { JsonValue } from '../../../packages/runtime/src/json.ts';
import { isFields, isJsonList, isJsonValue } from '../../../packages/runtime/src/json.ts';

export const REPO = join(import.meta.dir, '..', '..', '..');
const CLI = join(REPO, 'packages', 'cli', 'src', 'bin.ts');

/** The ports a module may bind; each trial plugs one module into one of them. */
export type Port = 'auth' | 'events' | 'logger' | 'requests' | 'secrets';

export interface Started {
  /** Everything the process has written so far, stdout and stderr. */
  output(): string;
  readonly exited: Promise<number>;
  stop(): Promise<void>;
}

export interface Service extends Started {
  readonly url: string;
  readonly port: number;
}

export interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

export interface Kit {
  /** The trial's own scratch folder. */
  readonly dir: string;
  /** The built app, with the module in its `src/adapters`. */
  readonly app: string;
  /** A fresh Postgres database for this trial, and a connection to it. */
  readonly database: string;
  readonly sql: SQL;
  /** The settings every trial's service starts from: the database and two people's tokens, ada and bo. */
  readonly plain: Readonly<Record<string, string>>;
  /** Starts a program, which is stopped when the trial ends; waits until `ready` says it is up. */
  start(command: readonly string[], options?: { readonly env?: Record<string, string>; readonly cwd?: string; readonly ready?: () => Promise<boolean> }): Promise<Started>;
  /** Starts the built service on a free port with these settings, and waits until it answers. */
  serve(env: Readonly<Record<string, string>>): Promise<Service>;
  /** Runs the built service's command line once. */
  runApp(args: readonly string[], env: Readonly<Record<string, string>>): Promise<{ readonly code: number; readonly out: string; readonly err: string }>;
  /** Records a problem when `ok` is false. */
  check(ok: boolean, what: string): void;
  /** Adds a line to the trial's report. */
  note(text: string): void;
}

export interface Trial {
  /** The module's folder under examples/modules. */
  readonly module: string;
  readonly port: Port;
  /** What the module talks to, for the report. */
  readonly server: string;
  /** The programs the trial starts, found on PATH or named by an environment variable such as VAULT_BIN. */
  readonly needs: readonly string[];
  run(kit: Kit): Promise<void>;
}

/** Thrown by a trial when this machine cannot run it, though its programs are installed; the trial is skipped with the reason. */
export class Unavailable extends Error {}

/** A program the trial needs: `<NAME>_BIN` when set, else the name found on PATH. */
export function program(name: string): string | undefined {
  const variable = `${name.toUpperCase().replace(/[^A-Z0-9]/gu, '_')}_BIN`;
  return process.env[variable] ?? Bun.which(name) ?? undefined;
}

export function need(name: string): string {
  const found = program(name);
  if (found === undefined) {
    throw new Error(`${name} is not installed`);
  }
  return found;
}

export async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  return port;
}

export async function waitFor(ready: () => Promise<boolean>, ms: number, what: string): Promise<void> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await ready().catch(() => false)) {
      return;
    }
    await Bun.sleep(100);
  }
  throw new Error(`${what} was not ready after ${ms} ms`);
}

/** Parses JSON text, and fails when it is not JSON. */
export function parsed(text: string): JsonValue {
  const value: unknown = JSON.parse(text);
  if (!isJsonValue(value)) {
    throw new Error(`Not JSON: ${text.slice(0, 200)}`);
  }
  return value;
}

/** A field of a JSON object, or undefined when the value is not an object or lacks it. */
export function field(value: JsonValue | undefined, name: string): JsonValue | undefined {
  return isFields(value) ? value[name] : undefined;
}

/** The items of a JSON list held in `path` of a value, or none. */
export function items(value: JsonValue | undefined, ...path: readonly string[]): readonly JsonValue[] {
  const held = path.reduce<JsonValue | undefined>((at, name) => field(at, name), value);
  return isJsonList(held) ? held : [];
}

/** Whether something takes TCP connections on the port. */
export async function listening(port: number): Promise<boolean> {
  try {
    const socket = await Bun.connect({ hostname: '127.0.0.1', port, socket: { data: () => undefined } });
    socket.end();
    return true;
  } catch {
    return false;
  }
}

/** Sends one request and reads the answer, as JSON when it is JSON. */
export async function call(url: string, init: { readonly method?: string; readonly token?: string; readonly body?: unknown; readonly headers?: Record<string, string> } = {}): Promise<Answer> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(init.token === undefined ? {} : { authorization: `Bearer ${init.token}` }), ...init.headers };
  const response = await fetch(url, { method: init.method ?? 'GET', headers, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: keep the text.
  }
  return { status: response.status, headers: response.headers, body };
}

/** Starts a program and keeps what it writes. */
export function spawn(command: readonly string[], env: Record<string, string>, cwd: string): Started {
  const child = Bun.spawn([...command], { cwd, env, stdout: 'pipe', stderr: 'pipe' });
  let seen = '';
  const keep = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) {
      seen += decoder.decode(chunk, { stream: true });
    }
  };
  void keep(child.stdout);
  void keep(child.stderr);
  return {
    output: () => seen,
    exited: child.exited,
    stop: async () => {
      child.kill();
      await child.exited;
    },
  };
}

/** Runs a program to its end in `cwd`, and fails with what it wrote when it fails. */
export async function exec(command: readonly string[], cwd: string, env: Record<string, string> = {}): Promise<string> {
  const child = spawn(command, { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...env }, cwd);
  const code = await child.exited;
  if (code !== 0) {
    throw new Error(`${command.join(' ')} exited with ${code}:\n${child.output().slice(-2000)}`);
  }
  return child.output();
}

/**
 * The todo example, as a fresh checkout has it, with the module's files in its adapters folder,
 * its package.json beside pickle.json, and its port added to pickle.json's adapters.
 */
export async function project(trial: Trial, dir: string): Promise<string> {
  const source = join(REPO, 'examples', 'todo');
  const to = join(dir, 'todos');
  await cp(source, to, { recursive: true, filter: (path) => !relative(source, path).startsWith(join('.pickle', 'build')) });
  const moduleDir = join(REPO, 'examples', 'modules', trial.module);
  for (const name of await readdir(moduleDir)) {
    if (name.endsWith('.ts')) {
      await cp(join(moduleDir, name), join(to, 'adapters', name));
    } else if (name === 'package.json') {
      await cp(join(moduleDir, name), join(to, name));
    }
  }
  const config = parsed(await readFile(join(to, 'pickle.json'), 'utf8'));
  const listed = field(config, 'adapters');
  if (!isFields(config) || !isJsonList(listed)) {
    throw new Error('examples/todo/pickle.json must list its adapters');
  }
  const adapters = [...new Set([...listed.filter((a) => typeof a === 'string'), trial.port])];
  await writeFile(join(to, 'pickle.json'), `${JSON.stringify({ ...config, adapters }, null, 2)}\n`);
  return to;
}

/** Installs the module's npm packages, when it has any, and builds the project as a release. */
export async function build(projectDir: string): Promise<string> {
  const env = { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' };
  if (await Bun.file(join(projectDir, 'package.json')).exists()) {
    const install = spawn([process.execPath, 'install'], env, projectDir);
    if ((await install.exited) !== 0) {
      throw new Error(`bun install failed:\n${install.output()}`);
    }
  }
  const built = spawn([process.execPath, CLI, 'build', '--release', '--dir', projectDir], { ...env, PICKLE_MODEL_PROVIDER: 'none' }, projectDir);
  if ((await built.exited) !== 0) {
    throw new Error(`The release build failed:\n${built.output().slice(-3000)}`);
  }
  return join(projectDir, '.pickle', 'build', 'app');
}

/** A database of its own on the cluster, dropped by the returned function. */
export async function database(cluster: string): Promise<{ readonly url: string; readonly sql: SQL; drop(): Promise<void> }> {
  const name = `modules_${crypto.randomUUID().replaceAll('-', '')}`;
  const root = new SQL(cluster);
  await root.unsafe(`CREATE DATABASE ${name}`);
  await root.close();
  const parsed = new URL(cluster);
  parsed.pathname = `/${name}`;
  const url = parsed.toString();
  const sql = new SQL({ url, max: 2 });
  return {
    url,
    sql,
    drop: async () => {
      await sql.close();
      const admin = new SQL(cluster);
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.close();
    },
  };
}

export async function scratchDir(root: string, name: string): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  return dir;
}
