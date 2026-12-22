// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TableSpec } from '@pickle/runtime';
import { tokenAuth } from '../src/auth.ts';
import { bindPorts, jsonLogger, storeFor } from '../src/index.ts';
import { sqliteStore } from '../src/store.ts';
import { failure, tested } from './store-contract.ts';

describe('update', () => {
  // An update with no columns but the id returned true without looking, even for a missing record.
  test('with nothing to change, says whether the record exists', async () => {
    const store = tested(sqliteStore(':memory:'));
    await store.migrate([{ name: 'carts', columns: [{ name: 'total', kind: 'integer', initial: 0 }] }]);
    const id = await store.insert('carts', { total: 5 });
    expect(await store.update('carts', id, {})).toBe(true);
    expect(await store.update('carts', id, { id })).toBe(true);
    expect(await store.update('carts', 999, {})).toBe(false);
    await store.close();
  });
});

describe('migrate', () => {
  // A field renamed in the shape file was a new column to the store: it started empty, the old
  // values stayed in the old column, and nothing said so.
  test('a renamed field stops the service at start, until its column is renamed or may be left behind', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'pickle-renamed-')), 'data.sqlite');
    const spec = (field: string): readonly TableSpec[] => [{ name: 'todos', columns: [{ name: field, kind: 'text', initial: '' }] }];
    const before = tested(storeFor({ PICKLE_DATABASE: file }));
    await before.migrate(spec('title'));
    await before.insert('todos', { title: 'milk' });
    await before.close();

    const renamed = tested(storeFor({ PICKLE_DATABASE: file }));
    expect((await failure(renamed.migrate(spec('text')))).message).toContain('the table todos holds title (new there: text)');
    await renamed.close();

    const leaving = tested(storeFor({ PICKLE_DATABASE: file, PICKLE_LEAVE_COLUMNS: 'carts.total, todos.title' }));
    await leaving.migrate(spec('text'));
    expect(await leaving.list('todos', 10)).toEqual([{ id: 1, title: 'milk', text: '' }]);
    await leaving.close();
    await rm(dirname(file), { recursive: true, force: true });
  });

  // On SQLite, a table taken out of `owned` in the shape file showed every person's records to
  // every caller. Postgres refused it; SQLite said nothing.
  test('a table that stops being owned is not opened to every caller by itself', async () => {
    const port = sqliteStore(':memory:');
    const todos: TableSpec = { name: 'todos', owned: true, columns: [{ name: 'title', kind: 'text', initial: '' }] };
    await port.migrate([todos]);
    expect((await failure(port.migrate([{ name: 'todos', columns: todos.columns }]))).message).toContain(
      'the table todos holds owner, where owner says whose each record is, so leaving it behind shows every record to every caller',
    );
    await port.close();
  });

  test('a PICKLE_LEAVE_COLUMNS that names no column is refused, not taken for a yes', () => {
    for (const setting of ['title', 'todos.', 'todos.title.x', 'todos title', 'carts.total,*']) {
      expect(() => storeFor({ PICKLE_DATABASE: ':memory:', PICKLE_LEAVE_COLUMNS: setting })).toThrow('PICKLE_LEAVE_COLUMNS must list columns as table.column');
    }
  });
});

describe('tokenAuth', () => {
  // The scheme was matched case-sensitively; RFC 9110 makes it case-insensitive.
  test('accepts any case of the scheme but not of the token', async () => {
    const auth = tokenAuth('ops=s3cret');
    expect(await auth.authenticate('bearer s3cret')).toEqual({ subject: 'ops' });
    expect(await auth.authenticate('BEARER s3cret')).toEqual({ subject: 'ops' });
    expect(await auth.authenticate('Bearer S3CRET')).toBeUndefined();
  });
});

describe('jsonLogger', () => {
  // Fields were spread after time, level and event, so a field named "level" rewrote the level.
  test('a field cannot overwrite the time, level or event', () => {
    const lines: string[] = [];
    const logger = jsonLogger({ now: () => 0 }, (line) => lines.push(line));
    logger.info('request', { level: 'error', event: 'forged', time: 'never', path: '/a' });
    const line: unknown = JSON.parse(lines[0] ?? '');
    expect(line).toEqual({ path: '/a', level: 'info', event: 'request', time: '1970-01-01T00:00:00.000Z' });
  });
});

describe('bindPorts', () => {
  // PICKLE_LOG=silent turned off only the profile's logger: a project that bound its own logger
  // (examples/todo) kept logging every request.
  test('PICKLE_LOG=silent holds over a project\'s own logger', async () => {
    const lines: string[] = [];
    const own = (): { info: (event: string) => void; warn: (event: string) => void; error: (event: string) => void } => ({
      info: (event) => lines.push(event),
      warn: (event) => lines.push(event),
      error: (event) => lines.push(event),
    });
    const quiet = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent' }, { logger: own });
    quiet.logger.error('hidden');
    expect(lines).toEqual([]);
    const loud = await bindPorts({ PICKLE_DATABASE: ':memory:' }, { logger: own });
    loud.logger.info('shown');
    expect(lines).toEqual(['shown']);
    await quiet.store.close();
    await loud.store.close();
  });
});

describe('secrets', () => {
  // A project's secrets module was bound, and the profile never asked it: the store and the API
  // tokens came from the environment, so a vault module could not hold the database's password.
  test("the profile's sign-in reads PICKLE_API_TOKENS through a project's secrets module", async () => {
    const vault = { get: (name: string) => (name === 'PICKLE_API_TOKENS' ? 'ops=from-vault' : undefined) };
    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent', PICKLE_API_TOKENS: 'ops=from-env' }, { secrets: () => vault });
    expect(await adapters.auth.authenticate('Bearer from-vault')).toEqual({ subject: 'ops' });
    expect(await adapters.auth.authenticate('Bearer from-env')).toBeUndefined();
    await adapters.store.close();
  });

  test('a secret the module does not hold comes from the settings', async () => {
    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent', PICKLE_API_TOKENS: 'ops=from-env' }, { secrets: () => ({ get: () => undefined }) });
    expect(await adapters.auth.authenticate('Bearer from-env')).toEqual({ subject: 'ops' });
    await adapters.store.close();
  });
});
