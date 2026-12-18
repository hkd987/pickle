import { describe, expect, test } from 'bun:test';
import type { JsonValue, PortSpec, WorkflowCall } from '@pickle/runtime';
import { isFields, isJsonList } from '@pickle/runtime';
import type { FakePort } from '../src/ports.ts';
import { BrokenFake } from '../src/ports.ts';
import type { CommandLineUnderTest, ServiceUnderTest } from '../src/world.ts';
import { AssertionFailure, createWorld, nothingReached } from '../src/world.ts';
import { rejection, thrown } from './helpers.ts';

/** The ports of a notes library: files may have no text for a path, and writing answers nothing. */
const PORTS: readonly PortSpec[] = [
  {
    name: 'files',
    methods: [
      { name: 'list', params: ['dir'], output: { kind: 'list', of: { kind: 'text' } }, optional: false },
      { name: 'readText', params: ['path'], output: { kind: 'text' }, optional: true },
      { name: 'writeText', params: ['path', 'content'], optional: false },
    ],
  },
  { name: 'clock', methods: [{ name: 'now', params: [], output: { kind: 'ref', name: 'Stamp' }, optional: false }] },
];

type Ports = Readonly<Record<string, FakePort>>;

/** Calls a fake port's method, failing the test when the workflow was not given it. */
function method(ports: Ports, port: string, name: string): (...args: readonly unknown[]) => Promise<JsonValue | undefined> {
  const found = ports[port]?.[name];
  if (found === undefined) {
    throw new Error(`the workflow was not given ${port}.${name}`);
  }
  return found;
}

const textOf = (input: JsonValue, key: string): string => {
  const value = isFields(input) ? input[key] : undefined;
  return typeof value === 'string' ? value : '';
};

/** Reads each file the folder lists, writes their texts joined to "all.txt", and gives the count. */
const gather: WorkflowCall<JsonValue, JsonValue, Ports> = {
  name: 'gather',
  params: ['dir'],
  ports: ['files'],
  input: { kind: 'object', fields: { dir: { kind: 'text' } } },
  output: { kind: 'int', min: 0, max: 1000 },
  run: async (ports, input) => {
    const dir = textOf(input, 'dir');
    if (dir === 'boom') {
      throw new Error('exploded');
    }
    const names = await method(ports, 'files', 'list')(dir);
    const texts: string[] = [];
    for (const name of isJsonList(names) ? names : []) {
      const text = await method(ports, 'files', 'readText')(`${dir}/${typeof name === 'string' ? name : ''}`);
      if (typeof text === 'string') {
        texts.push(text);
      }
    }
    await method(ports, 'files', 'writeText')(`${dir}/all.txt`, texts.join('\n'));
    return dir === 'wrong' ? 'many' : texts.length;
  },
};

/** Gives the clock's answer back, to show the types a ref names. */
const stamp: WorkflowCall<JsonValue, JsonValue, Ports> = {
  name: 'stamp',
  params: [],
  ports: ['clock'],
  input: { kind: 'object', fields: {} },
  output: { kind: 'ref', name: 'Stamp' },
  types: { Stamp: { kind: 'object', fields: { at: { kind: 'int', min: 0, max: 1_000_000 } } } },
  run: async (ports) => (await method(ports, 'clock', 'now')()) ?? null,
};

const library: ServiceUnderTest = {
  handle: () => Promise.resolve(new Response(null, { status: 404 })),
  close: () => Promise.resolve(),
  calls: [],
  workflows: [gather, stamp],
  ports: PORTS,
};

function messageOf(error: unknown): string {
  if (!(error instanceof Error)) {
    throw new Error(`expected an Error, got ${String(error)}`);
  }
  return error.message;
}

describe('running a workflow on fake ports', () => {
  test('answers come in the order they were set, the last one repeating, and calls are recorded', async () => {
    const world = createWorld(library, 't');
    world.answer('files', 'list', ['a.md', 'b.md', 'c.md']);
    world.answer('files', 'readText', 'first');
    world.answer('files', 'readText', 'second');
    expect(await world.run('gather', ['notes'])).toBe(3);
    expect(world.calls('files', 'readText')).toEqual([['notes/a.md'], ['notes/b.md'], ['notes/c.md']]);
    expect(world.calls('files', 'writeText')).toEqual([['notes/all.txt', 'first\nsecond\nsecond']]);
  });

  test('an answer for exact arguments comes before the others', async () => {
    const world = createWorld(library, 't');
    world.answer('files', 'list', ['a.md', 'b.md']);
    world.answer('files', 'readText', 'any');
    world.answer('files', 'readText', 'just b', ['notes/b.md']);
    await world.run('gather', ['notes']);
    expect(world.calls('files', 'writeText')).toEqual([['notes/all.txt', 'any\njust b']]);
  });

  test('a method that may answer nothing answers nothing until told, and null answers nothing', async () => {
    const world = createWorld(library, 't');
    world.answer('files', 'list', ['a.md', 'b.md']);
    expect(await world.run('gather', ['notes'])).toBe(0);
    world.answer('files', 'readText', null);
    world.answer('files', 'readText', 'b');
    expect(await world.run('gather', ['notes'])).toBe(1);
  });

  test('each world starts with fresh fakes', async () => {
    const first = createWorld(library, 't');
    first.answer('files', 'list', ['a.md']);
    await first.run('gather', ['x']);
    const second = createWorld(library, 't');
    expect(second.calls('files', 'list')).toEqual([]);
    expect(messageOf(await rejection(second.run('gather', ['x'])))).toContain('files.list was called with ["x"], but no answer was set for it');
  });

  test('answers are checked against the declared types, with the refs they name', async () => {
    const world = createWorld(library, 't');
    world.answer('clock', 'now', { at: 5 });
    expect(await world.run('stamp', [])).toEqual({ at: 5 });
    expect(messageOf(thrown(() => {
      world.answer('clock', 'now', { at: 'noon' });
    }))).toBe(
      'The answer set for clock.now is of the wrong type: the answer.at must be a whole number, at most 999999999999999 either way from zero, got "noon"',
    );
  });

  test('what the steps get wrong is a broken test, not a failure of the code', async () => {
    const world = createWorld(library, 't');
    for (const [work, message] of [
      [() => { world.answer('disk', 'list', []); }, 'There is no port named "disk"; the ports are files, clock.'],
      [() => { world.answer('files', 'delete', []); }, 'The port files has no method named "delete"; its methods are list, readText, writeText.'],
      [() => { world.answer('files', 'writeText', 'done'); }, 'files.writeText answers nothing, so it takes no answer.'],
      [() => { world.answer('files', 'list', null); }, 'The answer set for files.list is of the wrong type: the answer must be a list, got null'],
      [() => { world.answer('files', 'readText', 'x', ['a', 'b']); }, 'files.readText takes 1 argument(s) (path); the answer was set for 2.'],
      [() => { world.calls('files', 'move'); }, 'The port files has no method named "move"; its methods are list, readText, writeText.'],
      [() => { world.call('gather', ['x']); }, "gather is a workflow: run it with await world.run('gather', [<arguments in order>])."],
    ] as const) {
      const error = thrown(work);
      expect(error).not.toBeInstanceOf(AssertionFailure);
      expect(messageOf(error)).toBe(message);
    }
    for (const [name, args, message] of [
      ['nope', [], 'There is no workflow named "nope"; the workflows are gather, stamp.'],
      ['gather', [], 'gather takes 1 argument(s) (dir); the step passed 0.'],
      ['gather', [3], 'gather was run with the wrong arguments: the arguments.dir must be text, got 3'],
      ['gather', ['x'], 'files.list was called with ["x"], but no answer was set for it: set one with world.answer(\'files\', \'list\', <answer>).'],
    ] as const) {
      const error = await rejection(world.run(name, args));
      expect(error).not.toBeInstanceOf(AssertionFailure);
      expect(messageOf(error)).toBe(message);
    }
    expect(await rejection(world.run('gather', ['x']))).toBeInstanceOf(BrokenFake);
  });

  test('a workflow that throws or returns the wrong type fails the scenario', async () => {
    const world = createWorld(library, 't');
    world.answer('files', 'list', []);
    const threw = await rejection(world.run('gather', ['boom']));
    expect(threw).toBeInstanceOf(AssertionFailure);
    expect(messageOf(threw)).toBe('gather threw: exploded');
    const wrong = await rejection(world.run('gather', ['wrong']));
    expect(wrong).toBeInstanceOf(AssertionFailure);
    expect(messageOf(wrong)).toBe('gather returned a value of the wrong type: the result must be a whole number, at most 999999999999999 either way from zero, got "many"');
  });

  test('a library with no workflows says so', async () => {
    const world = createWorld({ ...library, workflows: [], ports: [] }, 't');
    expect(messageOf(await rejection(world.run('gather', [])))).toBe('There are no workflows to run here, so none named "gather".');
    expect(messageOf(thrown(() => {
      world.answer('files', 'list', []);
    }))).toBe('There are no ports here, so none named "files".');
  });
});

/** A command line like the one a template writes: `gather --dir <folder>` runs gather; `boom` throws. */
const commandLine: CommandLineUnderTest = async (argv, bind, io) => {
  if (argv[0] === 'boom') {
    throw new Error('exploded');
  }
  if (argv[0] !== 'gather') {
    io.err(`Unknown command "${argv[0] ?? ''}".\n`);
    return 2;
  }
  const bound = await bind();
  const names = await method(bound.value, 'files', 'list')(argv[2] ?? '');
  io.out(`${isJsonList(names) ? names.length : 0} files\n`);
  return 0;
};

describe('running a command line on fake ports', () => {
  test('it gives the exit code and what the command line wrote, and its calls are recorded', async () => {
    const world = createWorld({ ...library, command: commandLine }, 't');
    world.answer('files', 'list', ['a.md', 'b.md']);
    expect(await world.command(['gather', '--dir', 'notes'])).toEqual({ exit: 0, out: '2 files\n', err: '' });
    expect(world.calls('files', 'list')).toEqual([['notes']]);
    expect(await world.command(['deploy'])).toEqual({ exit: 2, out: '', err: 'Unknown command "deploy".\n' });
  });

  test('a fake used wrongly is a broken test, and a throw fails the scenario', async () => {
    const world = createWorld({ ...library, command: commandLine }, 't');
    expect(await rejection(world.command(['gather', '--dir', 'notes']))).toBeInstanceOf(BrokenFake);
    const threw = await rejection(world.command(['boom']));
    expect(threw).toBeInstanceOf(AssertionFailure);
    expect(messageOf(threw)).toBe('The command line threw: exploded');
  });

  test('a library with no command line says so', async () => {
    const error = await rejection(createWorld(library, 't').command(['gather']));
    expect(error).not.toBeInstanceOf(AssertionFailure);
    expect(messageOf(error)).toBe('This library has no command line: its shape file declares no command.');
  });
});

// The build's misbound-rules gate reads what each scenario reached (spec/pickle/features/rule-reports.feature).
describe('what a scenario reached', () => {
  test('running a workflow adds its name; an unknown one adds nothing', async () => {
    const reached = nothingReached();
    const world = createWorld(library, 't', () => 't', reached);
    world.answer('files', 'list', []);
    await world.run('gather', ['notes']);
    await rejection(world.run('scatter', ['notes']));
    await world.run('gather', ['more']);
    expect(reached).toEqual({ names: ['gather'], commanded: false });
  });

  test('running the command line marks the scenario as commanded', async () => {
    const reached = nothingReached();
    const world = createWorld({ ...library, command: commandLine }, 't', () => 't', reached);
    world.answer('files', 'list', []);
    await world.command(['gather', 'notes']);
    expect(reached.commanded).toBe(true);
  });
});
