import { describe, expect, test } from 'bun:test';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BuildReport } from '@pickle/core';
import { buildSummary, clientFile, commandUsage, readContract } from '@pickle/core';
import type { DatabaseSchema } from '@pickle/adapters';
import type { CompilerPorts, ModelProvider } from '@pickle/ports';
import { PORT_NAMES } from '@pickle/ports';
import type { CliIo } from '../src/index.ts';
import { modelCalls, modelProvider, realPorts, runCli } from '../src/index.ts';

const HELLO = join(import.meta.dir, '..', '..', '..', 'examples', 'hello');

interface Captured {
  readonly io: CliIo;
  readonly out: string[];
  readonly err: string[];
}

function capture(
  argv: readonly string[],
  options: { readonly env?: Readonly<Record<string, string>>; readonly cwd?: string; readonly ports?: CliIo['ports']; readonly database?: CliIo['database'] } = {},
): Captured {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    argv,
    env: options.env ?? { PICKLE_MODEL_PROVIDER: 'none' },
    cwd: options.cwd ?? '/nowhere',
    out: (text) => {
      out.push(text);
    },
    err: (text) => {
      err.push(text);
    },
    ...(options.ports === undefined ? {} : { ports: options.ports }),
    ...(options.database === undefined ? {} : { database: options.database }),
  };
  return { io, out, err };
}

const REPORT: BuildReport = {
  service: 'cart-discounts',
  version: '0.0.0+abc',
  mode: 'dev',
  ok: false,
  rounds: 2,
  rules: [
    {
      id: 'never-negative',
      text: 'A discount never makes a total negative',
      level: 'proved',
      operation: 'applyCoupon',
      restated: 'For any call to apply coupon, the total after is at least 0.00.',
      property: { rule: 'never-negative', operation: 'applyCoupon', status: 'passed', runs: 200 },
      scenarios: [
        { feature: 'features/discounts.feature', scenario: 'a', line: 9, status: 'passed' },
        { feature: 'features/discounts.feature', scenario: 'b', line: 12, status: 'failed' },
      ],
      verdict: 'failed',
    },
    { id: 'percent-off', text: 'Percent off', level: 'standard', scenarios: [], verdict: 'verified' },
    { id: 'not-built', text: 'Not built', level: 'standard', scenarios: [], verdict: 'not-built' },
  ],
  units: [
    { kind: 'rule-tree', name: 'never-negative', status: 'reused', attempts: 0 },
    { kind: 'logic', name: 'applyCoupon', status: 'repaired', attempts: 2 },
    { kind: 'steps', name: 'features/discounts.feature', status: 'failed', attempts: 4 },
  ],
  failures: ['steps features/discounts.feature: step undefined'],
  questions: [{ rule: 'percent-off', question: 'Is the total rounded down or to the nearest cent?' }],
  problems: [
    { severity: 'warning', code: 'w', message: 'a warning without a place' },
    { severity: 'error', code: 'e', message: 'an error with a place', location: { file: 'features/discounts.feature', line: 3 } },
  ],
  modelCalls: 5,
  costMicroUsd: 65_100,
  templateLines: 953,
  modelLines: 47,
};

describe('buildSummary, which the CLI prints after a build', () => {
  test('says what was checked, what failed and what to answer', () => {
    const text = buildSummary(REPORT);
    expect(text).toContain('warning: a warning without a place');
    expect(text).toContain('error: features/discounts.feature:3: an error with a place');
    expect(text).toContain('question about rule percent-off: Is the total rounded down or to the nearest cent?');
    expect(text).toContain('cart-discounts 0.0.0+abc');
    expect(text).toContain('  FAIL never-negative [@prove], property passed (200 runs), scenarios 1/2');
    expect(text).toContain('       read as: For any call to apply coupon, the total after is at least 0.00.');
    expect(text).toContain('  ok   percent-off\n');
    expect(text).toContain('  --   not-built\n');
    expect(text).toContain('  failure: steps features/discounts.feature: step undefined');
    expect(text).toContain('rule trees 1 (1 reused, 0 carried, 0 generated, 0 repaired, 0 failed); logic 1 (0 reused, 0 carried, 0 generated, 1 repaired, 0 failed); steps 1 (0 reused, 0 carried, 0 generated, 0 repaired, 1 failed)');
    expect(text).toContain('gate rounds 2; model calls 5 ($0.0651); template share 95.3%');
    expect(text.endsWith('build failed\n')).toBe(true);
  });

  test('a report with nothing built is one line', () => {
    expect(buildSummary({ ...REPORT, ok: true, rules: [], units: [], failures: [], questions: [], problems: [] })).toBe('build verified\n');
  });
});

describe('modelCalls', () => {
  test('a dev build runs the default number of model calls at once unless PICKLE_MODEL_CALLS says how many', () => {
    expect(modelCalls({}, 4)).toBe(4);
    expect(modelCalls({ PICKLE_MODEL_CALLS: '' }, 4)).toBe(4);
    expect(modelCalls({ PICKLE_MODEL_CALLS: '1' }, 4)).toBe(1);
    expect(modelCalls({ PICKLE_MODEL_CALLS: '12' }, 4)).toBe(12);
  });

  test('anything but a whole number from 1 to 999 is explained, not guessed', () => {
    for (const text of ['0', '-2', '1.5', 'four', '1000', ' 3', '08']) {
      expect(modelCalls({ PICKLE_MODEL_CALLS: text }, 4)).toBe(`PICKLE_MODEL_CALLS must be a whole number from 1 to 999, not "${text}".`);
    }
  });
});

describe('modelProvider', () => {
  test('a release build never has a model', () => {
    expect(modelProvider('release', { PICKLE_MODEL_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' })).toMatchObject({ name: 'none' });
  });

  test('a dev build uses the Claude CLI unless told otherwise', () => {
    expect(modelProvider('dev', {})).toMatchObject({ name: 'claude-cli' });
    expect(modelProvider('dev', { PICKLE_CLAUDE_COMMAND: '/opt/claude' })).toMatchObject({ name: 'claude-cli' });
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'none' })).toMatchObject({ name: 'none' });
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' })).toMatchObject({ name: 'anthropic' });
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'openai', OPENAI_BASE_URL: 'https://models.example/v1' })).toMatchObject({ name: 'openai' });
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'openai', OPENAI_BASE_URL: 'https://models.example/v1', OPENAI_API_KEY: 'k', PICKLE_REASONING: 'none', PICKLE_MODEL_PRICES: '{"glimmer": {"input": 1, "output": 2}}' })).toMatchObject({ name: 'openai' });
  });

  test('a misconfigured provider is explained, not guessed', () => {
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'anthropic' })).toBe('PICKLE_MODEL_PROVIDER=anthropic needs ANTHROPIC_API_KEY.');
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'openai', OPENAI_API_KEY: 'k', OPENAI_BASE_URL: '' })).toBe('PICKLE_MODEL_PROVIDER=openai needs OPENAI_BASE_URL, the address of the API up to /chat/completions, such as https://api.example.com/v1.');
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k', PICKLE_REASONING: 'none' })).toBe('PICKLE_REASONING must be one of low, medium, high, xhigh, max for PICKLE_MODEL_PROVIDER=anthropic, not "none".');
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'openai', OPENAI_BASE_URL: 'https://models.example/v1', PICKLE_MODEL_PRICES: '2' })).toStartWith('PICKLE_MODEL_PRICES must be JSON');
    expect(modelProvider('dev', { PICKLE_MODEL_PROVIDER: 'gpt' })).toBe('Unknown PICKLE_MODEL_PROVIDER "gpt": use claude-cli, anthropic, openai or none.');
  });
});

describe('runCli', () => {
  test('help is shown on request, and as a mistake when no command is given', async () => {
    const asked = capture(['help']);
    expect(await runCli(asked.io)).toBe(0);
    expect(asked.out.join('')).toContain('pickle build [--release] [--rewrite <pieces>] [--dir <folder>]');
    expect(asked.out.join('')).toContain('pickle check [--dir <folder>]');
    expect(asked.out.join('')).toContain('PICKLE_MODEL_PROVIDER=claude-cli|anthropic|openai|none');
    const flag = capture(['--help']);
    expect(await runCli(flag.io)).toBe(0);
    const bare = capture([]);
    expect(await runCli(bare.io)).toBe(2);
    expect(bare.out).toEqual([]);
    expect(bare.err.join('')).toContain('Usage:');
  });

  test('the help is the one pickle builds from the command section of spec/pickle/shape.yaml', async () => {
    const asked = capture(['help']);
    expect(await runCli(asked.io)).toBe(0);
    expect(asked.out.join('')).toBe(commandUsage);
  });

  test('an option the command does not take is refused', async () => {
    const c = capture(['check', '--release']);
    expect(await runCli(c.io)).toBe(2);
    expect(c.err.join('')).toBe('pickle check: unknown option "--release".\n');
  });

  test('an unknown command is refused with the usage', async () => {
    const c = capture(['deploy']);
    expect(await runCli(c.io)).toBe(2);
    expect(c.err.join('')).toContain('Unknown command "deploy".');
  });

  test('a misconfigured model stops the build before it starts', async () => {
    const c = capture(['build'], { env: { PICKLE_MODEL_PROVIDER: 'gpt' } });
    expect(await runCli(c.io)).toBe(2);
    expect(c.err.join('')).toContain('Unknown PICKLE_MODEL_PROVIDER');
  });

  test('a number of model calls at once that is not a whole number stops the build before it starts', async () => {
    const c = capture(['build'], { env: { PICKLE_MODEL_PROVIDER: 'none', PICKLE_MODEL_CALLS: '0' } });
    expect(await runCli(c.io)).toBe(2);
    expect(c.err.join('')).toBe('PICKLE_MODEL_CALLS must be a whole number from 1 to 999, not "0".\n');
  });

  test('a build of a folder with no project fails with the reason', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-cli-'));
    try {
      const c = capture(['build', '--release', '--dir', 'empty'], { cwd: dir });
      expect(await runCli(c.io)).toBe(1);
      const text = c.out.join('');
      expect(text).toContain('error: ');
      expect(text).toContain('pickle.json');
      expect(text.endsWith('build failed\n')).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('injected ports replace the real ones and get the chosen model', async () => {
    const seen: string[] = [];
    const ports = (model: ModelProvider, progress: (text: string) => void): CompilerPorts => {
      seen.push(model.name);
      progress('injected');
      return realPorts(model, progress);
    };
    const c = capture(['build'], { cwd: '/definitely/not/here', ports });
    expect(await runCli(c.io)).toBe(1);
    expect(seen).toEqual(['none']);
    expect(c.err.join('')).toContain('injected');
  });
});

describe('pickle check', () => {
  test('a sound project passes, and says what it read', async () => {
    const c = capture(['check', '--dir', HELLO]);
    expect(await runCli(c.io)).toBe(0);
    expect(c.out.join('')).toBe('hello: 1 feature file, 1 rule, 1 operation\ncheck passed\n');
  });

  test('a cache entry changed after pickle wrote it fails the check, and restoring it passes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-check-'));
    try {
      const project = join(dir, 'hello');
      await cp(HELLO, project, { recursive: true, filter: (source) => !source.includes(join('.pickle', 'build')) });
      const entry = join(project, '.pickle', 'cache', 'logic', 'greet.json');
      const original = await readFile(entry, 'utf8');
      await writeFile(entry, original.replace('Hello', 'Goodbye'));
      const changed = capture(['check', '--dir', project]);
      expect(await runCli(changed.io)).toBe(1);
      expect(changed.out.join('')).toBe(
        [
          'error: .pickle/cache/logic/greet.json:1: The cache entry was changed after pickle wrote it: its digest does not match. Restore it from git, or delete it and run a dev build to make it again.',
          'hello: 1 feature file, 1 rule, 1 operation',
          'check failed',
          '',
        ].join('\n'),
      );
      await writeFile(entry, original);
      const restored = capture(['check', '--dir', project]);
      expect(await runCli(restored.io)).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('every problem is listed with its place, and an error fails the check', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-check-'));
    try {
      await mkdir(join(dir, 'features'));
      await writeFile(join(dir, 'pickle.json'), JSON.stringify({ schemaVersion: 1, name: 'shop' }));
      await writeFile(join(dir, 'shape.yaml'), 'operations:\n  greet:\n    input:\n      name: text\n    output:\n      message: text\n');
      await writeFile(
        join(dir, 'features', 'greet.feature'),
        ['Feature: Greetings', '', '  @id:greets', '  Rule: The api greets a visitor by name', '', '  @id:waves', '  Rule: A visitor is waved at', ''].join('\n'),
      );
      const c = capture(['check', '--dir', dir]);
      expect(await runCli(c.io)).toBe(1);
      expect(c.out.join('')).toBe(
        [
          'warning: features/greet.feature:4: Rule "The api greets a visitor by name" has no scenario, so no end-to-end test checks it.',
          'error: features/greet.feature:4: "api" names a technology. Describe what the business needs; the profile decides how.',
          'warning: features/greet.feature:7: Rule "A visitor is waved at" has no scenario, so no end-to-end test checks it.',
          'check failed',
          '',
        ].join('\n'),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a folder with no project fails with the reason, and asks no model', async () => {
    const seen: string[] = [];
    const ports = (model: ModelProvider, progress: (text: string) => void): CompilerPorts => {
      seen.push(model.name);
      return realPorts(model, progress);
    };
    const c = capture(['check'], { cwd: '/definitely/not/here', env: { PICKLE_MODEL_PROVIDER: 'claude-cli' }, ports });
    expect(await runCli(c.io)).toBe(1);
    expect(c.out.join('')).toBe('error: pickle.json:1: There is no pickle.json here. Run pickle in the project\'s folder.\ncheck failed\n');
    expect(seen).toEqual(['none']);
  });
});

describe('pickle build', () => {
  test('--release makes a release build, which asks no model; without it the build is a dev build', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-build-'));
    try {
      const project = join(dir, 'hello');
      for (const part of ['pickle.json', 'shape.yaml', 'features', join('.pickle', 'cache')]) {
        await cp(join(HELLO, part), join(project, part), { recursive: true });
      }
      const modeOf = async (): Promise<unknown> => (JSON.parse(await readFile(join(project, '.pickle', 'build', 'report.json'), 'utf8')) as { mode?: unknown }).mode;
      const seen: string[] = [];
      const ports = (model: ModelProvider, progress: (text: string) => void): CompilerPorts => {
        seen.push(model.name);
        return realPorts(model, progress);
      };
      const release = capture(['build', '--release', '--dir', 'hello'], { cwd: dir, env: { PICKLE_MODEL_PROVIDER: 'claude-cli' }, ports });
      expect(await runCli(release.io)).toBe(0);
      expect(release.out.join('')).toContain('build verified');
      expect(await modeOf()).toBe('release');
      const dev = capture(['build', '--dir', 'hello'], { cwd: dir, ports });
      expect(await runCli(dev.io)).toBe(0);
      expect(await modeOf()).toBe('dev');
      expect(seen).toEqual(['none', 'none']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe('pickle schema', () => {
  test('reads the database PICKLE_DATABASE_URL names into schema.lock.json in the folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-schema-'));
    try {
      const urls: string[] = [];
      const database = (url: string): DatabaseSchema => {
        urls.push(url);
        return { schema: () => Promise.resolve({ ok: true, value: { tables: [{ name: 'tools', columns: [], key: ['id'], links: [] }] } }) };
      };
      const c = capture(['schema', '--dir', 'lending'], { cwd: dir, env: { PICKLE_DATABASE_URL: 'postgres://db/lending' }, database });
      expect(await runCli(c.io)).toBe(0);
      expect(urls).toEqual(['postgres://db/lending']);
      const file = join(dir, 'lending', 'schema.lock.json');
      expect(c.out.join('')).toBe(`wrote ${file}: 1 table\n`);
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ tables: [{ columns: [], key: ['id'], links: [], name: 'tools' }] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('without PICKLE_DATABASE_URL it reads nothing and says why', async () => {
    const urls: string[] = [];
    const database = (url: string): DatabaseSchema => {
      urls.push(url);
      return { schema: () => Promise.resolve({ ok: true, value: { tables: [] } }) };
    };
    const c = capture(['schema'], { database });
    expect(await runCli(c.io)).toBe(2);
    expect(c.err.join('')).toBe('pickle schema reads the database PICKLE_DATABASE_URL names, and it is not set.\n');
    expect(urls).toEqual([]);
  });

  test('no other command connects to a database', async () => {
    const urls: string[] = [];
    const database = (url: string): DatabaseSchema => {
      urls.push(url);
      return { schema: () => Promise.resolve({ ok: true, value: { tables: [] } }) };
    };
    const c = capture(['check', '--dir', HELLO], { env: { PICKLE_MODEL_PROVIDER: 'none', PICKLE_DATABASE_URL: 'postgres://db/x' }, database });
    expect(await runCli(c.io)).toBe(0);
    expect(urls).toEqual([]);
  });
});

describe('pickle routes', () => {
  test("reads a TypeScript file's routes into routes.lock.json, and compares them with the shape", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-routes-'));
    try {
      await mkdir(join(dir, 'club'));
      await writeFile(join(dir, 'club', 'shape.yaml'), 'entities:\n  Member:\n    name: text\n');
      const app = [
        "app.post('/members', async (c) => { const { name } = await c.req.json(); return c.json({ name }, 201); });",
        "app.post('/members/:id/ban', (c) => c.body(null, 204));",
      ].join('\n');
      await writeFile(join(dir, 'app.ts'), app);
      const c = capture(['routes', '--dir', 'club', '--from', 'app.ts'], { cwd: dir });
      expect(await runCli(c.io)).toBe(0);
      const file = join(dir, 'club', 'routes.lock.json');
      expect(c.out.join('')).toBe(
        [
          'POST /members (line 1), body: name',
          '  the shape: Create a Member.',
          'POST /members/:id/ban (line 2)',
          '  the shape has no route for it',
          'only the shape has: GET /members',
          'only the shape has: GET /members/:id',
          `wrote ${file}: 2 routes`,
          '',
        ].join('\n'),
      );
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
        routes: [
          { method: 'POST', path: '/members', line: 1, body: ['name'], query: [], reaches: [] },
          { method: 'POST', path: '/members/:id/ban', line: 2, body: [], query: [], reaches: [] },
        ],
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a file that is not there writes nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-routes-'));
    try {
      const c = capture(['routes', '--from', 'missing.ts'], { cwd: dir });
      expect(await runCli(c.io)).toBe(1);
      expect(c.out.join('')).toBe(`pickle: cannot read the routes of ${join(dir, 'missing.ts')}: there is no file ${join(dir, 'missing.ts')}\n`);
      expect(await Bun.file(join(dir, 'routes.lock.json')).exists()).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('pickle client', () => {
  /** hello's contract, as its build writes it. */
  const HELLO_CONTRACT = {
    service: 'hello',
    money: 'whole cents',
    routes: [],
    records: [],
    calls: [
      {
        group: 'operations',
        name: 'greet',
        method: 'POST',
        path: '/operations/greet',
        access: 'public',
        summary: 'Operation greet.',
        query: [],
        input: [{ name: 'name', type: { kind: 'scalar', scalar: 'text' } }],
        status: 200,
        reply: { kind: 'fields', fields: [{ name: 'message', type: { kind: 'scalar', scalar: 'text' } }] },
        reasons: [],
      },
    ],
  };

  test("writes the client a service build writes, from the service's contract alone, in a folder with no project", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-client-'));
    try {
      await writeFile(join(dir, 'contract.json'), JSON.stringify(HELLO_CONTRACT));
      const c = capture(['client', '--from', 'contract.json', '--to', 'hello-client.ts'], { cwd: dir });
      expect(await runCli(c.io)).toBe(0);
      const file = join(dir, 'hello-client.ts');
      expect(c.out.join('')).toBe(`wrote ${file}: 1 call\n`);
      const contract = readContract(HELLO_CONTRACT);
      expect(contract.ok).toBe(true);
      expect(await readFile(file, 'utf8')).toBe(contract.ok ? clientFile(contract.value) : '');
      expect(await Bun.file(join(dir, '.pickle')).exists()).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('without both files it prints its usage and writes nothing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-client-'));
    try {
      const c = capture(['client', '--to', 'client.ts'], { cwd: dir });
      expect(await runCli(c.io)).toBe(1);
      expect(c.out.join('')).toBe("pickle: pickle client needs --from, a service's contract.json, and --to, the file to write the client to\n");
      expect(await Bun.file(join(dir, 'client.ts')).exists()).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('realPorts', () => {
  test('binds every port', () => {
    const ports = realPorts(modelProvider('release', {}) as ModelProvider, () => undefined);
    expect(Object.keys(ports).sort()).toEqual([...PORT_NAMES]);
    expect(ports.hash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
