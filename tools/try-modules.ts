// Tries each module in examples/modules against the real server it talks to: it builds the todo
// example as a release with the module plugged in, starts the servers and the service, uses the
// service over HTTP, and checks the effect where the server keeps it. A module whose servers are
// not installed is skipped, and the report says so. Run it with the modules' names, or none for all:
//
//   bun tools/try-modules.ts [module...]
//
// A server it needs is found on PATH, or where an environment variable such as VAULT_BIN says.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Kit, Started, Trial } from './lib/modules/kit.ts';
import { build, database, freePort, program, project, scratchDir, spawn, Unavailable, waitFor } from './lib/modules/kit.ts';
import { AUTH_TRIALS } from './lib/modules/trials-auth.ts';
import { LOGGER_TRIALS } from './lib/modules/trials-logger.ts';
import { SECRETS_TRIALS } from './lib/modules/trials-secrets.ts';
import { WATCH_TRIALS } from './lib/modules/trials-watch.ts';
import { startCluster } from './lib/postgres.ts';

const TRIALS: readonly Trial[] = [...LOGGER_TRIALS, ...SECRETS_TRIALS, ...AUTH_TRIALS, ...WATCH_TRIALS];

interface Outcome {
  readonly trial: Trial;
  readonly result: 'passed' | 'failed' | 'skipped';
  readonly lines: readonly string[];
}

async function tryOne(trial: Trial, root: string, cluster: string): Promise<Outcome> {
  const missing = trial.needs.filter((name) => program(name) === undefined);
  if (missing.length > 0) {
    return { trial, result: 'skipped', lines: [`not installed: ${missing.join(', ')}`] };
  }
  const dir = await scratchDir(root, trial.module);
  const problems: string[] = [];
  const notes: string[] = [];
  let unavailable: string | undefined;
  const running: Started[] = [];
  const db = await database(cluster);
  try {
    const app = await build(await project(trial, dir));
    const env = { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' };
    const kit: Kit = {
      dir,
      app,
      database: db.url,
      sql: db.sql,
      plain: { PICKLE_DATABASE_URL: db.url, PICKLE_API_TOKENS: 'ada=tok-ada,bo=tok-bo' },
      start: async (command, options = {}) => {
        const started = spawn(command, { ...env, ...options.env }, options.cwd ?? dir);
        running.push(started);
        if (options.ready !== undefined) {
          const ready = options.ready;
          await Promise.race([
            waitFor(ready, 30_000, command[0] ?? 'server'),
            started.exited.then((code) => {
              throw new Error(`${command[0] ?? 'server'} exited with ${code}:\n${started.output().slice(-2000)}`);
            }),
          ]);
        }
        return started;
      },
      serve: async (settings) => {
        const port = await freePort();
        const started = spawn([process.execPath, join(app, 'src', 'main.ts'), 'serve', '--port', String(port)], { ...env, ...settings }, app);
        running.push(started);
        const url = `http://127.0.0.1:${port}`;
        await Promise.race([
          waitFor(async () => (await fetch(`${url}/todos`)).status > 0, 20_000, 'the service'),
          started.exited.then((code) => {
            throw new Error(`The service exited with ${code}:\n${started.output().slice(-2000)}`);
          }),
        ]);
        return { ...started, url, port };
      },
      runApp: async (args, settings) => {
        const child = spawn([process.execPath, join(app, 'src', 'main.ts'), ...args], { ...env, ...settings }, app);
        // A service that should have stopped, and is serving instead, is stopped after 20 seconds.
        const timer = setTimeout(() => void child.stop(), 20_000);
        const code = await child.exited;
        clearTimeout(timer);
        return { code, out: child.output(), err: child.output() };
      },
      check: (ok, what) => {
        if (!ok) {
          problems.push(what);
        }
      },
      note: (text) => notes.push(text),
    };
    await trial.run(kit);
  } catch (error) {
    if (error instanceof Unavailable) {
      unavailable = error.message;
    } else {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  } finally {
    await Promise.all(running.map((r) => r.stop()));
    await db.drop();
  }
  if (unavailable !== undefined && problems.length === 0) {
    return { trial, result: 'skipped', lines: [`cannot run here: ${unavailable}`] };
  }
  return { trial, result: problems.length === 0 ? 'passed' : 'failed', lines: [...notes, ...problems.map((p) => `FAILED: ${p}`)] };
}

const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !TRIALS.some((t) => t.module === name));
if (unknown.length > 0) {
  process.stderr.write(`No such module: ${unknown.join(', ')}. The modules are: ${TRIALS.map((t) => t.module).join(', ')}.\n`);
  process.exit(2);
}
const chosen = asked.length === 0 ? TRIALS : TRIALS.filter((t) => asked.includes(t.module));
const root = await mkdtemp(join(tmpdir(), 'pickle-modules-'));
const cluster = await startCluster();
const outcomes: Outcome[] = [];
try {
  for (const trial of chosen) {
    process.stdout.write(`${trial.module} (${trial.port}, ${trial.server}) ... `);
    const outcome = await tryOne(trial, root, cluster.url);
    outcomes.push(outcome);
    process.stdout.write(`${outcome.result}\n${outcome.lines.map((l) => `    ${l}\n`).join('')}`);
  }
} finally {
  await cluster.stop();
  await rm(root, { recursive: true, force: true });
}
const count = (result: Outcome['result']): number => outcomes.filter((o) => o.result === result).length;
process.stdout.write(`\n${count('passed')} passed, ${count('failed')} failed, ${count('skipped')} skipped\n`);
// Exits now: a socket or timer a failed trial left open must not keep the check running.
process.exit(count('failed') > 0 ? 1 : 0);
