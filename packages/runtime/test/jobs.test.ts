import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import type { JsonValue } from '../src/json.ts';
import type { Job, QueueJob, Rows, ScheduledJob } from '../src/jobs.ts';
import type { Schedule } from '../src/schedule.ts';
import { nextSlot } from '../src/schedule.ts';
import { enqueue, everyRow, JOB_DEFAULTS, JOB_TABLE, watchStore, JOB_TABLES, jobFailed, MAX_ATTEMPTS, MESSAGE_TABLE, runScheduled, startJobs, workOne } from '../src/jobs.ts';
import type { JobPorts } from '../src/jobs.ts';
import type { EntityStoreTx, LogFields, Scope, TableSpec } from '../src/ports.ts';
import { ALL, scopedStore } from '../src/scope.ts';
import type { MemoryStore } from './memory-store.ts';
import { memoryStore } from './memory-store.ts';

const ANY: Schedule = { text: '* * * * * *', seconds: [], minutes: [], hours: [], days: [], months: [], weekdays: [] };
const at = (iso: string): number => Date.parse(iso);

const todos: TableSpec = {
  name: 'todo',
  columns: [
    { name: 'title', kind: 'text', initial: '' },
    { name: 'status', kind: 'text', initial: 'open' },
  ],
};

interface Logged {
  readonly level: string;
  readonly event: string;
  readonly fields: LogFields | undefined;
}

interface World {
  readonly store: MemoryStore;
  readonly ports: JobPorts;
  readonly logs: Logged[];
  readonly clock: { now: number };
}

async function world(start = at('2026-01-01T00:00:00Z')): Promise<World> {
  const store = memoryStore();
  await store.migrate([todos, ...JOB_TABLES]);
  const logs: Logged[] = [];
  const clock = { now: start };
  const log =
    (level: string) =>
    (event: string, fields?: LogFields): void => {
      logs.push({ level, event, fields });
    };
  const ports: JobPorts = {
    store,
    logger: { info: log('info'), warn: log('warn'), error: log('error') },
    clock: { now: () => clock.now },
  };
  return { store, ports, logs, clock };
}

/** The naive answer: try every second, checking each field with Date's getters. */
function bruteForce(schedule: Schedule, after: number, limitSeconds: number): number | undefined {
  const allows = (values: readonly number[], value: number): boolean => values.length === 0 || values.includes(value);
  const start = Math.floor(after / 1000) * 1000 + 1000;
  for (let i = 0; i < limitSeconds; i += 1) {
    const t = start + i * 1000;
    const d = new Date(t);
    const days = schedule.days.length > 0 && schedule.weekdays.length > 0 ? schedule.days.includes(d.getUTCDate()) || schedule.weekdays.includes(d.getUTCDay()) : allows(schedule.days, d.getUTCDate()) && allows(schedule.weekdays, d.getUTCDay());
    if (allows(schedule.seconds, d.getUTCSeconds()) && allows(schedule.minutes, d.getUTCMinutes()) && allows(schedule.hours, d.getUTCHours()) && allows(schedule.months, d.getUTCMonth() + 1) && days) {
      return t;
    }
  }
  return undefined;
}

describe('nextSlot', () => {
  test('every second gives the next whole second', () => {
    expect(nextSlot(ANY, at('2026-01-01T00:00:00Z'))).toBe(at('2026-01-01T00:00:01Z'));
    expect(nextSlot(ANY, at('2026-01-01T00:00:00.999Z'))).toBe(at('2026-01-01T00:00:01Z'));
    expect(nextSlot(ANY, at('2026-01-01T00:00:00.001Z'))).toBe(at('2026-01-01T00:00:01Z'));
  });

  test('a five-field schedule runs at second 0 of each minute it allows', () => {
    const everyMinute: Schedule = { ...ANY, text: '* * * * *', seconds: [0] };
    expect(nextSlot(everyMinute, at('2026-01-01T10:00:00Z'))).toBe(at('2026-01-01T10:01:00Z'));
    expect(nextSlot(everyMinute, at('2026-01-01T10:00:59.5Z'))).toBe(at('2026-01-01T10:01:00Z'));
    const hourly: Schedule = { ...ANY, text: '0 * * * *', seconds: [0], minutes: [0] };
    expect(nextSlot(hourly, at('2026-01-01T10:00:00Z'))).toBe(at('2026-01-01T11:00:00Z'));
    expect(nextSlot(hourly, at('2026-12-31T23:30:00Z'))).toBe(at('2027-01-01T00:00:00Z'));
  });

  test('a day of the month that only some months have is found in the next month that has it', () => {
    const thirtyFirst: Schedule = { ...ANY, text: '0 0 31 * *', seconds: [0], minutes: [0], hours: [0], days: [31] };
    expect(nextSlot(thirtyFirst, at('2026-02-01T00:00:00Z'))).toBe(at('2026-03-31T00:00:00Z'));
    const leapDay: Schedule = { ...ANY, text: '0 0 29 2 *', seconds: [0], minutes: [0], hours: [0], days: [29], months: [2] };
    expect(nextSlot(leapDay, at('2026-03-01T00:00:00Z'))).toBe(at('2028-02-29T00:00:00Z'));
    expect(nextSlot(leapDay, at('2096-03-01T00:00:00Z'))).toBe(at('2104-02-29T00:00:00Z'));
  });

  test('when both day fields are restricted, either one is enough', () => {
    const firstOrMonday: Schedule = { ...ANY, text: '0 0 1 * 1', seconds: [0], minutes: [0], hours: [0], days: [1], weekdays: [1] };
    // 2026-01-01 is a Thursday; the next Monday is the 5th, before the first of February.
    expect(nextSlot(firstOrMonday, at('2026-01-01T00:00:00Z'))).toBe(at('2026-01-05T00:00:00Z'));
    expect(nextSlot(firstOrMonday, at('2026-01-26T00:00:00Z'))).toBe(at('2026-02-01T00:00:00Z'));
  });

  test('a schedule no day can meet has no next slot', () => {
    const never: Schedule = { ...ANY, text: '0 0 30 2 *', seconds: [0], minutes: [0], hours: [0], days: [30], months: [2] };
    expect(nextSlot(never, at('2026-01-01T00:00:00Z'))).toBeUndefined();
  });

  test('agrees with trying every second', () => {
    const some = (least: number, most: number) => fc.uniqueArray(fc.integer({ min: least, max: most }), { maxLength: 4 });
    fc.assert(
      fc.property(
        fc.record({ seconds: some(0, 59), minutes: some(0, 59), hours: some(0, 23), days: some(1, 31), weekdays: some(0, 6) }),
        fc.integer({ min: at('2000-01-01T00:00:00Z'), max: at('2100-01-01T00:00:00Z') }),
        (fields, after) => {
          const schedule: Schedule = { ...ANY, ...fields, months: [] };
          const window = 40 * 86_400;
          const expected = bruteForce(schedule, after, window);
          const actual = nextSlot(schedule, after);
          if (expected === undefined) {
            expect(actual === undefined || actual >= Math.floor(after / 1000) * 1000 + 1000 + window * 1000).toBe(true);
          } else {
            expect(actual).toBe(expected);
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('everyRow and enqueue', () => {
  test('everyRow reads every row once, in id order, a page at a time', async () => {
    const { store } = await world();
    for (let i = 0; i < 7; i += 1) {
      await store.all.insert('todo', { title: `t${String(i)}` });
    }
    const pages: number[] = [];
    const seen = await store.all.transaction(async (tx) => {
      const counting: EntityStoreTx = {
        ...tx,
        list: (table, limit, after) => {
          pages.push(after ?? 0);
          return tx.list(table, limit, after);
        },
      };
      const titles: string[] = [];
      for await (const row of everyRow(counting, 'todo', 3)) {
        titles.push(String(row['title']));
      }
      return titles;
    });
    expect(seen).toEqual(['t0', 't1', 't2', 't3', 't4', 't5', 't6']);
    expect(pages).toEqual([0, 3, 6]);
  });

  test('everyRow of a table whose rows fill the last page exactly asks once more and stops', async () => {
    const { store } = await world();
    for (let i = 0; i < 4; i += 1) {
      await store.all.insert('todo', {});
    }
    const count = await store.all.transaction(async (tx) => {
      let n = 0;
      for await (const row of everyRow(tx, 'todo', 2)) {
        n += row['id'] === undefined ? 0 : 1;
      }
      return n;
    });
    expect(count).toBe(4);
  });

  test('enqueue adds a pending message for the job and the record', async () => {
    const { store } = await world();
    await store.all.transaction((tx) => enqueue(tx, 'announce', 7));
    expect(store.rows(MESSAGE_TABLE)).toEqual([{ id: 1, job: 'announce', record: 7, state: 'pending', attempts: 0, error: '', subject: '' }]);
  });
});

type Run = (tx: EntityStoreTx, rows: Rows) => Promise<JsonValue>;

function scheduled(name: string, run: Run, schedule: Schedule = ANY): ScheduledJob {
  return { kind: 'schedule', name, summary: name, table: 'todo', schedule, run };
}

/** A job that adds a todo each run and reports how many there are. */
const adds = scheduled('adds', async (tx) => {
  await tx.insert('todo', { title: 'made' });
  return (await tx.list('todo', 1000)).length;
});

describe('watchStore', () => {
  const announce = queued('announce', () => Promise.resolve(null));
  const reopened = queued('reopened', () => Promise.resolve(null), 'open');

  async function watched() {
    const w = await world();
    return { ...w, watching: scopedStore(watchStore(w.store, [adds, announce, reopened]), ALL) };
  }

  const queue = (w: World) => w.store.rows(MESSAGE_TABLE).map((m) => [m['job'], m['record']]);

  test('a store with no queue jobs is the store itself', async () => {
    const { store } = await world();
    expect(watchStore(store, [adds])).toBe(store);
  });

  test('moving a record into a watched state sends one message to each job that watches it', async () => {
    const w = await watched();
    const id = await w.watching.insert('todo', { title: 'a', status: 'open' });
    expect(queue(w)).toEqual([]);
    await w.watching.transaction((tx) => tx.update('todo', id, { status: 'done' }));
    expect(queue(w)).toEqual([['announce', id]]);
    await w.watching.transaction((tx) => tx.update('todo', id, { status: 'open' }));
    expect(queue(w)).toEqual([
      ['announce', id],
      ['reopened', id],
    ]);
  });

  test('a write that leaves the record in the state it was in sends nothing', async () => {
    const w = await watched();
    const id = await w.watching.insert('todo', { status: 'done' });
    await w.watching.transaction((tx) => tx.update('todo', id, { status: 'done', title: 'renamed' }));
    await w.watching.transaction((tx) => tx.update('todo', id, { title: 'again' }));
    expect(queue(w)).toEqual([]);
  });

  test('creating a record in a watched state is not a move, so it sends nothing', async () => {
    const w = await watched();
    await w.watching.transaction((tx) => tx.insert('todo', { status: 'done' }));
    expect(queue(w)).toEqual([]);
  });

  test('an update outside a transaction is watched too', async () => {
    const w = await watched();
    const id = await w.watching.insert('todo', { status: 'open' });
    expect(await w.watching.update('todo', id, { status: 'done' })).toBe(true);
    expect(queue(w)).toEqual([['announce', id]]);
  });

  test('an update of a record that does not exist sends nothing', async () => {
    const w = await watched();
    expect(await w.watching.update('todo', 9, { status: 'done' })).toBe(false);
    expect(queue(w)).toEqual([]);
  });

  test('other tables are not watched', async () => {
    const w = await world();
    await w.store.migrate([{ name: 'other', columns: [{ name: 'status', kind: 'text', initial: 'open' }] }]);
    const watching = scopedStore(watchStore(w.store, [announce]), ALL);
    const id = await watching.insert('other', {});
    await watching.update('other', id, { status: 'done' });
    expect(queue(w)).toEqual([]);
  });

  test('when the transaction fails, its messages go with it', async () => {
    const w = await watched();
    const id = await w.watching.insert('todo', { status: 'open' });
    await expect(
      w.watching.transaction(async (tx) => {
        await tx.update('todo', id, { status: 'done' });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    await w.store.all.transaction(() => Promise.resolve());
    expect(queue(w)).toEqual([]);
    expect((await w.store.all.get('todo', id))?.['status']).toBe('open');
  });
});

describe('runScheduled', () => {
  test('gives the job every row of its table', async () => {
    const { store } = await world();
    for (const title of ['a', 'b', 'c']) {
      await store.all.insert('todo', { title });
    }
    const titles = scheduled('titles', async (_tx, rows) => {
      const seen: string[] = [];
      for await (const row of rows) {
        seen.push(String(row['title']));
      }
      return seen;
    });
    expect(await runScheduled(titles, store)).toEqual(['a', 'b', 'c']);
  });

  test('without a slot, runs the job and gives its result', async () => {
    const { store } = await world();
    expect(await runScheduled(adds, store)).toBe(1);
    expect(await runScheduled(adds, store)).toBe(2);
    expect(store.rows(JOB_TABLE)).toEqual([]);
  });

  test('with a slot, runs once for that slot and never for an earlier one', async () => {
    const { store } = await world();
    expect(await runScheduled(adds, store, 1000)).toBe(1);
    expect(await runScheduled(adds, store, 1000)).toBeUndefined();
    expect(await runScheduled(adds, store, 500)).toBeUndefined();
    expect(await runScheduled(adds, store, 2000)).toBe(2);
    expect(store.rows(JOB_TABLE)).toEqual([{ id: 1, name: 'adds', slot: 2000 }]);
    expect(store.rows('todo')).toHaveLength(2);
  });

  test('each job keeps its own slot', async () => {
    const { store } = await world();
    const other = scheduled('other', () => Promise.resolve('ok'));
    expect(await runScheduled(adds, store, 1000)).toBe(1);
    expect(await runScheduled(other, store, 1000)).toBe('ok');
    expect(store.rows(JOB_TABLE)).toEqual([
      { id: 1, name: 'adds', slot: 1000 },
      { id: 2, name: 'other', slot: 1000 },
    ]);
  });

  test('a failed run keeps none of its writes, not even the claim of its slot', async () => {
    const { store } = await world();
    const fails = scheduled('fails', async (tx) => {
      await tx.insert('todo', { title: 'half' });
      return jobFailed('invariant-broken', { operation: 'archive' });
    });
    await expect(runScheduled(fails, store, 1000)).rejects.toThrow('invariant-broken');
    await store.all.transaction(() => Promise.resolve());
    expect(store.rows('todo')).toEqual([]);
    expect(store.rows(JOB_TABLE)).toEqual([]);
  });
});

function queued(name: string, run: Run, state = 'done'): QueueJob {
  return { kind: 'queue', name, summary: name, table: 'todo', field: 'status', state, run };
}

/** A queue job that adds "!" to the title of the record its message names. */
const shout = queued('shout', async (tx, rows) => {
  const ids: number[] = [];
  for await (const row of rows) {
    const id = Number(row['id']);
    ids.push(id);
    await tx.update('todo', id, { title: `${String(row['title'])}!` });
  }
  return { records: ids };
});

describe('workOne', () => {
  test('an empty queue is idle', async () => {
    const { ports } = await world();
    expect(await workOne([shout], ports)).toBe('idle');
  });

  test('works the oldest message: the job runs and the message is deleted, in one transaction', async () => {
    const { store, ports, logs } = await world();
    const a = await store.all.insert('todo', { title: 'a' });
    const b = await store.all.insert('todo', { title: 'b' });
    await store.all.transaction(async (tx) => {
      await enqueue(tx, 'shout', b);
      await enqueue(tx, 'shout', a);
    });
    expect(await workOne([shout], ports)).toBe('worked');
    expect((await store.all.get('todo', b))?.['title']).toBe('b!');
    expect((await store.all.get('todo', a))?.['title']).toBe('a');
    expect(store.rows(MESSAGE_TABLE).map((m) => m['record'])).toEqual([a]);
    expect(await workOne([shout], ports)).toBe('worked');
    expect(await workOne([shout], ports)).toBe('idle');
    expect(store.rows(MESSAGE_TABLE)).toEqual([]);
    expect(logs.filter((l) => l.event === 'job-ran').map((l) => l.fields)).toEqual([
      { job: 'shout', record: b, result: { records: [b] } },
      { job: 'shout', record: a, result: { records: [a] } },
    ]);
  });

  test('a failure keeps none of the job writes, counts the attempt and keeps the message pending', async () => {
    const { store, ports, logs } = await world();
    const breaks = queued('breaks', async (tx, rows) => {
      for await (const row of rows) {
        await tx.update('todo', Number(row['id']), { title: 'changed' });
      }
      return jobFailed('transition-not-allowed', { from: 'open', to: 'archived' });
    });
    const id = await store.all.insert('todo', { title: 'kept' });
    await store.all.transaction((tx) => enqueue(tx, 'breaks', id));
    expect(await workOne([breaks], ports)).toBe('worked');
    expect((await store.all.get('todo', id))?.['title']).toBe('kept');
    const [message] = store.rows(MESSAGE_TABLE);
    expect(message?.['state']).toBe('pending');
    expect(message?.['attempts']).toBe(1);
    expect(JSON.parse(String(message?.['error']))).toEqual({ reason: 'transition-not-allowed', from: 'open', to: 'archived' });
    expect(logs.at(-1)).toEqual({ level: 'error', event: 'job-failed', fields: { job: 'breaks', record: id, attempts: 1, state: 'pending', reason: 'transition-not-allowed', from: 'open', to: 'archived' } });
  });

  test(`a message that fails ${String(MAX_ATTEMPTS)} times is marked failed, kept, and no longer taken`, async () => {
    const { store, ports } = await world();
    const throws = queued('throws', () => Promise.reject(new Error('boom')));
    const id = await store.all.insert('todo', {});
    await store.all.transaction(async (tx) => {
      await enqueue(tx, 'throws', id);
      await enqueue(tx, 'shout', id);
    });
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
      expect(await workOne([throws, shout], ports)).toBe('worked');
    }
    expect(store.rows(MESSAGE_TABLE)).toEqual([
      { id: 1, job: 'throws', record: id, state: 'failed', attempts: MAX_ATTEMPTS, error: '{"reason":"error","message":"boom"}', subject: '' },
      { id: 2, job: 'shout', record: id, state: 'pending', attempts: 0, error: '', subject: '' },
    ]);
    expect(await workOne([throws, shout], ports)).toBe('worked');
    expect((await store.all.get('todo', id))?.['title']).toBe('!');
    expect(await workOne([throws, shout], ports)).toBe('idle');
  });

  test('a message whose record is gone is worked without running the job', async () => {
    const { store, ports, logs } = await world();
    let ran = false;
    const notes = queued('notes', () => {
      ran = true;
      return Promise.resolve(null);
    });
    await store.all.transaction((tx) => enqueue(tx, 'notes', 41));
    expect(await workOne([notes], ports)).toBe('worked');
    expect(ran).toBe(false);
    expect(store.rows(MESSAGE_TABLE)).toEqual([]);
    expect(logs.at(-1)?.fields).toEqual({ job: 'notes', record: 41, result: { missing: true } });
  });

  test('a message for a job the service does not have fails like any other', async () => {
    const { store, ports } = await world();
    await store.all.transaction((tx) => enqueue(tx, 'gone', 1));
    expect(await workOne([shout], ports)).toBe('worked');
    expect(store.rows(MESSAGE_TABLE)[0]?.['error']).toBe('{"reason":"no-such-job","job":"gone"}');
  });

  test('a store that fails before any message is taken fails the poll', async () => {
    const { store, ports } = await world();
    const broken: JobPorts = { ...ports, store: { ...store, transaction: () => Promise.reject(new Error('connection lost')) } };
    await expect(workOne([shout], broken)).rejects.toThrow('connection lost');
  });
});

describe('startJobs', () => {
  /** A sleep that moves the fake clock instead of waiting, then lets other work run. */
  function fakeSleep(w: World) {
    return async (ms: number): Promise<void> => {
      w.clock.now += ms;
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
  }

  async function until(check: () => boolean): Promise<void> {
    for (let i = 0; i < 2000 && !check(); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(check()).toBe(true);
  }

  test('runs a scheduled job at each slot of its schedule and logs what it did', async () => {
    const w = await world(at('2026-01-01T00:00:30Z'));
    const everyMinute: Schedule = { ...ANY, text: '* * * * *', seconds: [0] };
    const running = startJobs([scheduled('adds', adds.run, everyMinute)], w.ports, { pollMs: 250, napMs: 1000, sleep: fakeSleep(w) });
    await until(() => w.store.rows('todo').length >= 3);
    await running.stop();
    const ran = w.logs.filter((l) => l.event === 'job-ran').slice(0, 3);
    expect(ran.map((l) => l.fields?.['slot'])).toEqual([at('2026-01-01T00:01:00Z'), at('2026-01-01T00:02:00Z'), at('2026-01-01T00:03:00Z')]);
    expect(ran.map((l) => l.fields?.['result'])).toEqual([1, 2, 3]);
  });

  test('a failed run is logged and the schedule goes on', async () => {
    const w = await world(at('2026-01-01T00:00:00Z'));
    let runs = 0;
    const flaky = scheduled('flaky', async (tx) => {
      runs += 1;
      if (runs === 1) {
        return jobFailed('invariant-broken', { operation: 'tally' });
      }
      await tx.insert('todo', {});
      return runs;
    });
    const running = startJobs([flaky], w.ports, { pollMs: 250, napMs: 1000, sleep: fakeSleep(w) });
    await until(() => runs >= 2);
    await running.stop();
    expect(w.logs.find((l) => l.event === 'job-failed')).toEqual({ level: 'error', event: 'job-failed', fields: { job: 'flaky', slot: at('2026-01-01T00:00:01Z'), reason: 'invariant-broken', operation: 'tally' } });
    expect(w.store.rows('todo')).toHaveLength(1);
  });

  test('two copies sharing a store run each slot once', async () => {
    const w = await world(at('2026-01-01T00:00:00Z'));
    const sleep = fakeSleep(w);
    const options = { pollMs: 250, napMs: 1000, sleep: (ms: number) => sleep(ms / 2) };
    const job = scheduled('adds', adds.run, { ...ANY, text: '*/10 * * * * *', seconds: [0, 10, 20, 30, 40, 50] });
    const first = startJobs([job], w.ports, options);
    const second = startJobs([job], w.ports, options);
    await until(() => w.store.rows('todo').length >= 4);
    await Promise.all([first.stop(), second.stop()]);
    const slots = w.logs.filter((l) => l.event === 'job-ran').map((l) => l.fields?.['slot']);
    expect(new Set(slots).size).toBe(slots.length);
    expect(w.store.rows('todo')).toHaveLength(slots.length);
  });

  test('a schedule that can never run is logged once and given up', async () => {
    const w = await world();
    const never = scheduled('never', adds.run, { ...ANY, text: '0 0 30 2 *', seconds: [0], minutes: [0], hours: [0], days: [30], months: [2] });
    const running = startJobs([never], w.ports, { pollMs: 250, napMs: 1000, sleep: fakeSleep(w) });
    await running.stop();
    expect(w.logs).toEqual([{ level: 'error', event: 'job-never-runs', fields: { job: 'never', schedule: '0 0 30 2 *' } }]);
  });

  test('the worker works every message as it arrives, and waits when there are none', async () => {
    const w = await world();
    const id = await w.store.all.insert('todo', { title: 'a' });
    const jobs: readonly Job[] = [shout];
    const running = startJobs(jobs, w.ports, { pollMs: 250, napMs: 1000, sleep: fakeSleep(w) });
    await w.store.all.transaction((tx) => enqueue(tx, 'shout', id));
    await until(() => w.store.rows(MESSAGE_TABLE).length === 0);
    await w.store.all.transaction(async (tx) => {
      await enqueue(tx, 'shout', id);
      await enqueue(tx, 'shout', id);
    });
    await until(() => w.store.rows(MESSAGE_TABLE).length === 0);
    await running.stop();
    expect((await w.store.all.get('todo', id))?.['title']).toBe('a!!!');
  });

  test('the worker survives a store that fails, and logs it', async () => {
    const w = await world();
    let failures = 0;
    const flaky: JobPorts = {
      ...w.ports,
      store: {
        ...w.store,
        transaction: (scope, work) => {
          failures += 1;
          return failures <= 2 ? Promise.reject(new Error('connection lost')) : w.store.transaction(scope, work);
        },
      },
    };
    const id = await w.store.all.insert('todo', { title: 'a' });
    await w.store.all.transaction((tx) => enqueue(tx, 'shout', id));
    const running = startJobs([shout], flaky, { pollMs: 250, napMs: 1000, sleep: fakeSleep(w) });
    await until(() => w.store.rows(MESSAGE_TABLE).length === 0);
    await running.stop();
    expect(w.logs.filter((l) => l.event === 'queue-failed')).toEqual([
      { level: 'error', event: 'queue-failed', fields: { reason: 'error', message: 'connection lost' } },
      { level: 'error', event: 'queue-failed', fields: { reason: 'error', message: 'connection lost' } },
    ]);
    expect((await w.store.all.get('todo', id))?.['title']).toBe('a!');
  });

  test('the default sleep waits for real time', async () => {
    const started = performance.now();
    await JOB_DEFAULTS.sleep(5);
    expect(performance.now() - started).toBeGreaterThanOrEqual(4);
  });

  test('stop ends the schedule and the worker', async () => {
    const w = await world();
    const running = startJobs([adds, shout], w.ports, { pollMs: 250, napMs: 1000, sleep: fakeSleep(w) });
    await running.stop();
    const after = w.store.rows('todo').length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(w.store.rows('todo')).toHaveLength(after);
  });
});

describe('owned tables', () => {
  const notes: TableSpec = { name: 'note', owned: true, columns: [{ name: 'status', kind: 'text', initial: 'open' }] };
  const tallies: TableSpec = { name: 'tally', owned: true, columns: [{ name: 'count', kind: 'integer', initial: 0 }] };
  const alice: Scope = { kind: 'owner', subject: 'alice' };
  const bob: Scope = { kind: 'owner', subject: 'bob' };

  async function owned(): Promise<World> {
    const w = await world();
    await w.store.migrate([notes, tallies]);
    return w;
  }

  /** Counts the notes it is given into a new tally. */
  const counts: ScheduledJob = {
    kind: 'schedule',
    name: 'counts',
    summary: 'counts',
    table: 'note',
    schedule: ANY,
    run: async (tx, rows) => {
      let count = 0;
      for await (const row of rows) {
        count += row['id'] === undefined ? 0 : 1;
      }
      await tx.insert('tally', { count });
      return count;
    },
  };

  test("a scheduled job over an owned table runs once for each owner, on that owner's records, and what it makes is theirs", async () => {
    const { store } = await owned();
    for (const scope of [alice, bob, alice]) {
      await scopedStore(store, scope).insert('note', {});
    }
    expect(await runScheduled(counts, store)).toEqual({ owners: 2, results: [2, 1] });
    expect(store.rows('tally').map((r) => [r['owner'], r['count']])).toEqual([
      ['alice', 2],
      ['bob', 1],
    ]);
    expect(await scopedStore(store, bob).list('tally', 10)).toEqual([{ id: 2, count: 1 }]);
  });

  test('with no owners, the job does not run at all', async () => {
    const { store } = await owned();
    expect(await runScheduled(counts, store, 1000)).toEqual({ owners: 0, results: [] });
    expect(store.rows('tally')).toEqual([]);
    expect(store.rows(JOB_TABLE)).toEqual([{ id: 1, name: 'counts', slot: 1000 }]);
  });

  test('a failure for one owner keeps nothing for any owner', async () => {
    const { store } = await owned();
    await scopedStore(store, alice).insert('note', {});
    await scopedStore(store, bob).insert('note', {});
    let runs = 0;
    const second = { ...counts, run: async (tx: EntityStoreTx, rows: Rows) => {
      runs += 1;
      return runs === 2 ? jobFailed('invariant-broken', { operation: 'count' }) : counts.run(tx, rows);
    } };
    await expect(runScheduled(second, store, 1000)).rejects.toThrow('invariant-broken');
    await store.all.transaction(() => Promise.resolve());
    expect(store.rows('tally')).toEqual([]);
    expect(store.rows(JOB_TABLE)).toEqual([]);
  });

  test("a move made by an owner sends a message that names them, and its job runs in that owner's scope", async () => {
    const w = await owned();
    const makesTally: QueueJob = {
      kind: 'queue',
      name: 'done-tally',
      summary: 'done-tally',
      table: 'note',
      field: 'status',
      state: 'done',
      run: async (tx, rows) => {
        const seen: number[] = [];
        for await (const row of rows) {
          seen.push(Number(row['id']));
          await tx.insert('tally', { count: Number(row['id']) });
        }
        return { seen, visible: (await tx.list('note', 10)).length };
      },
    };
    const watching = watchStore(w.store, [makesTally]);
    const mine = await scopedStore(watching, alice).insert('note', {});
    await scopedStore(watching, bob).insert('note', {});
    await scopedStore(watching, alice).update('note', mine, { status: 'done' });
    expect(w.store.rows(MESSAGE_TABLE).map((m) => [m['job'], m['record'], m['subject']])).toEqual([['done-tally', mine, 'alice']]);
    expect(await workOne([makesTally], { ...w.ports, store: watching })).toBe('worked');
    expect(w.logs.at(-1)?.fields).toEqual({ job: 'done-tally', record: mine, result: { seen: [mine], visible: 1 } });
    expect(w.store.rows('tally').map((r) => [r['owner'], r['count']])).toEqual([['alice', mine]]);
  });

  test('a move made after changing scope in a transaction names the owner it was made as', async () => {
    const w = await owned();
    const watching = watchStore(w.store, [queued('noted', () => Promise.resolve(null))].map((j) => ({ ...j, table: 'note' })));
    const b = await scopedStore(watching, bob).insert('note', {});
    await watching.transaction(ALL, async (tx) => {
      await tx.actAs(bob);
      await tx.update('note', b, { status: 'done' });
    });
    expect(w.store.rows(MESSAGE_TABLE).map((m) => m['subject'])).toEqual(['bob']);
  });
});
