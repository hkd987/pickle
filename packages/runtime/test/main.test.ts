import { describe, expect, test } from 'bun:test';
import type { JsonValue } from '../src/json.ts';
import type { Reply } from '../src/http.ts';
import { reply } from '../src/http.ts';
import type { Job, Running } from '../src/jobs.ts';
import { JOB_TABLES, jobFailed, MESSAGE_TABLE } from '../src/jobs.ts';
import type { Command, MainOptions } from '../src/main.ts';
import { runMain } from '../src/main.ts';
import type { Adapters, Handler, LogFields, OwnAdapters, Settings, TableSpec } from '../src/ports.ts';
import { ADMIT_ALL, NO_EVENTS } from '../src/own-ports.ts';
import { memoryStore } from './memory-store.ts';

interface Recorder {
  readonly events: string[];
  readonly out: string[];
  readonly logs: { readonly event: string; readonly fields: LogFields | undefined }[];
  readonly inputs: (JsonValue | undefined)[];
  readonly migrated: (readonly TableSpec[])[];
  readonly binds: Settings[];
  handler: Handler | undefined;
  port: number | undefined;
}

const tables: readonly TableSpec[] = [{ name: 'carts', columns: [{ name: 'total', kind: 'integer', initial: 0 }] }];

function notUsed(): Promise<never> {
  return Promise.reject(new Error('not used by these tests'));
}

/** A fake binding: listen records the handler and reports port 4321 when asked for port 0. */
function fakePorts(r: Recorder): Adapters {
  return {
    store: {
      transaction: notUsed,
      migrate: (specs) => {
        r.events.push('migrate');
        r.migrated.push(specs);
        // A binding given FAIL_MIGRATE stands for a store that cannot hold the records.
        return r.binds.at(-1)?.['FAIL_MIGRATE'] === undefined ? Promise.resolve() : Promise.reject(new Error('The table staff cannot hold them.'));
      },
      close: () => {
        r.events.push('close');
        return Promise.resolve();
      },
    },
    auth: { authenticate: () => Promise.resolve(undefined) },
    logger: {
      info: (event, fields) => r.logs.push({ event, fields }),
      warn: (event, fields) => r.logs.push({ event, fields }),
      error: (event, fields) => r.logs.push({ event, fields }),
    },
    secrets: { get: () => undefined },
    clock: { now: () => 0 },
    random: { id: () => 'req' },
    http: {
      listen: (handler, port) => {
        r.events.push('listen');
        r.handler = handler;
        r.port = port;
        return Promise.resolve({ port: port === 0 ? 4321 : port, stop: () => Promise.resolve() });
      },
    },
    requests: ADMIT_ALL,
    events: NO_EVENTS,
  };
}

function commands(r: Recorder): readonly Command[] {
  const run =
    (status: number) =>
    (input: JsonValue | undefined): Promise<Reply> => {
      r.events.push('run');
      r.inputs.push(input);
      return Promise.resolve(reply(status, { got: input ?? null }));
    };
  return [
    { name: 'echo', summary: 'Echo the input', run: run(200) },
    { name: 'redirect', summary: 'Highest success status', run: run(399) },
    { name: 'refuse', summary: 'Always refuses', run: run(422) },
  ];
}

async function main(argv: readonly string[], settings: Settings = {}, withCommands = true, jobs: readonly Job[] = []) {
  const r: Recorder = { events: [], out: [], logs: [], inputs: [], migrated: [], binds: [], handler: undefined, port: undefined };
  const options: MainOptions = {
    name: 'shop',
    version: '1.2.3',
    argv,
    settings,
    bind: (s) => {
      r.binds.push(s);
      return Promise.resolve(fakePorts(r));
    },
    routes: () => [{ method: 'GET', path: '/ping', policy: { access: 'public', reason: 'health' }, handle: () => Promise.resolve(reply(200, 'pong')) }],
    commands: () => (withCommands ? commands(r) : []),
    tables,
    jobs,
    out: (text) => r.out.push(text),
  };
  const code = await runMain(options);
  return { code, r, text: r.out.join('') };
}

describe('version and help', () => {
  test.each([['version'], ['--version']])('%s prints the version and exits 0 without binding', async (arg) => {
    const { code, r, text } = await main([arg]);
    expect(code).toBe(0);
    expect(text).toBe('1.2.3\n');
    expect(r.binds).toHaveLength(0);
  });

  test.each([['help'], ['--help']])('%s prints usage and exits 0', async (arg) => {
    const { code, r, text } = await main([arg]);
    expect(code).toBe(0);
    expect(text).toContain('shop 1.2.3');
    expect(text).toContain('Usage:');
    expect(text).toContain('shop serve [--port <n>]');
    expect(text).toContain('Commands: none');
    expect(r.binds).toHaveLength(0);
  });

  test('no command prints usage and exits 2', async () => {
    const { code, text } = await main([]);
    expect(code).toBe(2);
    expect(text).toContain('Usage:');
  });

  test('an unknown command prints usage and exits 2 without binding', async () => {
    const { code, r, text } = await main(['frobnicate']);
    expect(code).toBe(2);
    expect(text).toContain('Usage:');
    expect(r.binds).toHaveLength(0);
  });
});

describe('serve', () => {
  test('binds with the settings, migrates, then listens on the default port 8080', async () => {
    const settings = { PICKLE_LOG: 'silent' };
    const { code, r } = await main(['serve'], settings);
    expect(code).toBe(0);
    expect(r.binds).toEqual([settings]);
    expect(r.events).toEqual(['migrate', 'listen']);
    expect(r.migrated).toEqual([tables]);
    expect(r.migrated[0]).toBe(tables);
    expect(r.port).toBe(8080);
  });

  test('reads PICKLE_PORT', async () => {
    expect((await main(['serve'], { PICKLE_PORT: '9000' })).r.port).toBe(9000);
  });

  test('--port wins over PICKLE_PORT, and port 0 is allowed', async () => {
    expect((await main(['serve', '--port', '0'], { PICKLE_PORT: '9000' })).r.port).toBe(0);
    expect((await main(['serve', '--port', '65535'])).r.port).toBe(65_535);
  });

  test('logs the port the server actually listens on', async () => {
    const { r } = await main(['serve', '--port', '0']);
    expect(r.logs).toEqual([{ event: 'listening', fields: { port: 4321, service: 'shop', version: '1.2.3' } }]);
  });

  test.each([[['--port', '65536']], [['--port', '-1']], [['--port', 'abc']], [['--port', '80.5']], [['--port']]])(
    'refuses %p with exit 2 before binding',
    async (args) => {
      const { code, r, text } = await main(['serve', ...args]);
      expect(code).toBe(2);
      expect(text).toBe('The port must be a whole number from 0 to 65535.\n');
      expect(r.binds).toHaveLength(0);
    },
  );

  test('a store that cannot hold the records stops the service before it listens, logging why, and exits 1', async () => {
    const { code, r, text } = await main(['serve'], { FAIL_MIGRATE: 'yes' });
    expect(code).toBe(1);
    expect(r.events).toEqual(['migrate', 'close']);
    expect(r.logs).toEqual([{ event: 'migrate-failed', fields: { message: 'The table staff cannot hold them.' } }]);
    expect(text).toBe('');
  });

  test('refuses a PICKLE_PORT that is not a number', async () => {
    expect((await main(['serve'], { PICKLE_PORT: 'http' })).code).toBe(2);
  });

  test('the handler given to listen serves the routes through the pipeline', async () => {
    const { r } = await main(['serve']);
    const handler = r.handler;
    if (handler === undefined) {
      throw new Error('listen was not called');
    }
    const ok = await handler(new Request('http://localhost/ping'));
    expect(ok.status).toBe(200);
    const body: unknown = await ok.json();
    expect(body).toBe('pong');
    expect(ok.headers.get('x-request-id')).toBe('req');
    expect((await handler(new Request('http://localhost/nope'))).status).toBe(404);
    expect(r.logs.filter((l) => l.event === 'request')).toHaveLength(2);
  });
});

describe('run', () => {
  test('runs a command with JSON input, prints its body and closes the store', async () => {
    const { code, r, text } = await main(['run', 'echo', '{"a":[1,2]}']);
    expect(code).toBe(0);
    expect(text).toBe('{"got":{"a":[1,2]}}\n');
    expect(r.inputs).toEqual([{ a: [1, 2] }]);
    expect(r.events).toEqual(['migrate', 'run', 'close']);
  });

  test('passes an empty object when no input is given', async () => {
    const { code, r } = await main(['run', 'echo']);
    expect(code).toBe(0);
    expect(r.inputs).toEqual([{}]);
  });

  test('accepts any JSON value as input', async () => {
    expect((await main(['run', 'echo', '5'])).text).toBe('{"got":5}\n');
    expect((await main(['run', 'echo', '"x"'])).text).toBe('{"got":"x"}\n');
  });

  test('bad JSON prints a message, exits 2 and does not run the command', async () => {
    const { code, r, text } = await main(['run', 'echo', '{"a":']);
    expect(code).toBe(2);
    expect(text).toBe('The input must be valid JSON.\n');
    expect(r.inputs).toHaveLength(0);
  });

  test('exits 0 below status 400 and 1 from 400 up', async () => {
    expect((await main(['run', 'redirect'])).code).toBe(0);
    const refused = await main(['run', 'refuse', '{}']);
    expect(refused.code).toBe(1);
    expect(refused.text).toBe('{"got":{}}\n');
    expect(refused.r.events).toEqual(['migrate', 'run', 'close']);
  });

  test('an unknown command prints usage listing the commands and exits 2', async () => {
    const { code, r, text } = await main(['run', 'nope', '{}']);
    expect(code).toBe(2);
    expect(text).toContain('Commands:\n');
    expect(text).toContain(`  ${'echo'.padEnd(24)} Echo the input`);
    expect(text).toContain('refuse');
    expect(r.inputs).toHaveLength(0);
  });

  test('a missing command name prints usage and exits 2', async () => {
    const { code, text } = await main(['run']);
    expect(code).toBe(2);
    expect(text).toContain('Usage:');
  });

  test('a service with no commands says so', async () => {
    const { code, text } = await main(['run', 'echo'], {}, false);
    expect(code).toBe(2);
    expect(text).toContain('Commands: none');
  });
});

describe('jobs', () => {
  const everyMinute = { text: '* * * * *', seconds: [0], minutes: [], hours: [], days: [], months: [], weekdays: [] };
  const counts: Job = {
    kind: 'schedule',
    table: 'carts',
    name: 'countCarts',
    summary: 'Count the carts',
    schedule: everyMinute,
    run: async (tx) => ({ carts: (await tx.list('carts', 100)).length }),
  };
  const breaks: Job = {
    kind: 'schedule',
    table: 'carts',
    name: 'breaks',
    summary: 'Always fails',
    schedule: everyMinute,
    run: async (tx) => {
      await tx.insert('carts', { total: 1 });
      return jobFailed('invariant-broken', { operation: 'tally' });
    },
  };
  const consumes: Job = { kind: 'queue', name: 'announce', summary: 'Announce a cart', table: 'carts', field: 'status', state: 'paid', run: () => Promise.resolve(null) };

  async function withStore(argv: readonly string[], jobs: readonly Job[]) {
    const store = memoryStore();
    const out: string[] = [];
    const logs: { readonly event: string; readonly fields: LogFields | undefined }[] = [];
    const migrated: (readonly TableSpec[])[] = [];
    let running: Running | undefined;
    const code = await runMain({
      name: 'shop',
      version: '1.2.3',
      argv,
      settings: {},
      bind: () =>
        Promise.resolve({
        ...fakePorts({ events: [], out: [], logs, inputs: [], migrated: [], binds: [], handler: undefined, port: undefined }),
        store: {
          ...store,
          migrate: (specs) => {
            migrated.push(specs);
            return store.migrate(specs);
          },
        },
      }),
      routes: () => [],
      commands: () => [],
      tables,
      jobs,
      out: (text) => out.push(text),
      jobOptions: { pollMs: 250, napMs: 1000, sleep: () => new Promise((resolve) => setTimeout(resolve, 1)) },
      started: (r) => {
        running = r;
      },
    });
    await running?.stop();
    return { code, text: out.join(''), logs, migrated, store };
  }

  test('usage lists the jobs, with the schedule of each scheduled one', async () => {
    const { text } = await main(['help'], {}, true, [counts, consumes]);
    expect(text).toContain(`Jobs:\n  ${'countCarts'.padEnd(24)} at "* * * * *": Count the carts\n  ${'announce'.padEnd(24)} from its queue: Announce a cart\n`);
  });

  test('usage of a service with no jobs has no jobs section', async () => {
    expect((await main(['help'])).text).not.toContain('Jobs:');
  });

  test('serve migrates the runtime tables too, starts the jobs and logs it', async () => {
    const { code, logs, migrated } = await withStore(['serve'], [counts, consumes]);
    expect(code).toBe(0);
    expect(migrated).toEqual([[...tables, ...JOB_TABLES]]);
    expect(logs.find((l) => l.event === 'jobs-started')?.fields).toEqual({ jobs: ['countCarts', 'announce'] });
  });

  test('serve with no jobs starts none', async () => {
    const { logs, migrated } = await withStore(['serve'], []);
    expect(migrated).toEqual([tables]);
    expect(logs.find((l) => l.event === 'jobs-started')).toBeUndefined();
  });

  test('run <job> runs a scheduled job now and prints what it did', async () => {
    const { code, text, store } = await withStore(['run', 'countCarts'], [counts]);
    expect(code).toBe(0);
    expect(text).toBe('{"carts":0}\n');
    expect(store.rows(MESSAGE_TABLE)).toEqual([]);
  });

  test('run <job> of a job that fails exits 1, keeps none of its writes and logs why', async () => {
    const { code, text, logs, store } = await withStore(['run', 'breaks'], [breaks]);
    expect(code).toBe(1);
    expect(text).toBe('{"error":"job-failed","message":"Job breaks failed, and none of its changes were kept."}\n');
    expect(store.rows('carts')).toEqual([]);
    expect(logs.at(-1)).toEqual({ event: 'job-failed', fields: { job: 'breaks', reason: 'invariant-broken', operation: 'tally' } });
  });

  test('run <queue job> says it runs from its queue and exits 2', async () => {
    const { code, text } = await withStore(['run', 'announce'], [consumes]);
    expect(code).toBe(2);
    expect(text).toBe('announce runs from its queue while the service serves; it cannot be run by hand.\n');
  });

  test('a command wins over a job of the same name', async () => {
    const shadow: Job = { ...counts, name: 'echo' };
    const { code, text } = await main(['run', 'echo', '1'], {}, true, [shadow]);
    expect(code).toBe(0);
    expect(text).toBe('{"got":1}\n');
  });
});

describe('settings the profile refuses', () => {
  test.each([[['serve']], [['run', 'echo']]])('%p prints why and exits 2, opening nothing', async (argv) => {
    const out: string[] = [];
    const code = await runMain({
      name: 'shop',
      version: '1',
      argv,
      settings: {},
      bind: () => {
        throw new Error('PICKLE_AUTH_AUDIENCE must name this service when PICKLE_AUTH_ISSUER is set.');
      },
      routes: () => [],
      commands: () => [],
      tables: [],
      jobs: [],
      out: (text) => out.push(text),
    });
    expect(code).toBe(2);
    expect(out.join('')).toBe('PICKLE_AUTH_AUDIENCE must name this service when PICKLE_AUTH_ISSUER is set.\n');
  });
});

describe("a project's own adapters", () => {
  test('the profile is given them with the settings, for serve and for run', async () => {
    const own: OwnAdapters = { logger: (_settings, bound) => bound.logger };
    for (const argv of [['serve'], ['run', 'echo']]) {
      const given: unknown[] = [];
      await runMain({
        name: 'shop',
        version: '1',
        argv,
        settings: { REGION: 'eu' },
        bind: (settings, ownGiven) => {
          given.push(settings, ownGiven);
          throw new Error('stop here');
        },
        own,
        routes: () => [],
        commands: () => [],
        tables: [],
        jobs: [],
        out: () => undefined,
      });
      expect(given).toEqual([{ REGION: 'eu' }, own]);
    }
  });
});
