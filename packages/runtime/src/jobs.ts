import type { JsonValue } from './json.ts';
import type { EntityStore, EntityStoreTx, LogFields, Ports, Row, TableSpec } from './ports.ts';

/**
 * A cron schedule in UTC, already read by pickle when it checked the shape file, so the runtime
 * never parses cron. Each list holds the values its field allows; an empty list allows any value.
 * Weekdays run from 0 (Sunday) to 6. When both days and weekdays are restricted, a day that
 * matches either counts, as in classic cron.
 */
export interface Schedule {
  readonly text: string;
  readonly seconds: readonly number[];
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly days: readonly number[];
  readonly months: readonly number[];
  readonly weekdays: readonly number[];
}

/** The records a job reads: read a page at a time for a schedule, or the one a message names. */
export type Rows = AsyncIterable<Row> | Iterable<Row>;

/**
 * What every job has: the table of the records it reads, and its work, which reads those records
 * from `rows` and does everything inside the one transaction it is given.
 */
interface JobBody {
  readonly name: string;
  readonly summary: string;
  readonly table: string;
  readonly run: (tx: EntityStoreTx, rows: Rows) => Promise<JsonValue>;
}

/** A job its schedule starts. It reads every record of its table. */
export interface ScheduledJob extends JobBody {
  readonly kind: 'schedule';
  readonly schedule: Schedule;
}

/**
 * A job its queue starts. A message joins its queue whenever a record of its table moves into
 * `state` in the text column `field`; the job then reads that one record.
 */
export interface QueueJob extends JobBody {
  readonly kind: 'queue';
  readonly field: string;
  readonly state: string;
}

export type Job = ScheduledJob | QueueJob;

/** The runtime's own tables: the last slot each scheduled job ran for, and the queue. */
export const JOB_TABLE = 'pickle_job';
export const MESSAGE_TABLE = 'pickle_message';
export const JOB_TABLES: readonly TableSpec[] = [
  {
    name: JOB_TABLE,
    columns: [
      { name: 'name', kind: 'text', initial: '' },
      { name: 'slot', kind: 'integer', initial: 0 },
    ],
  },
  {
    name: MESSAGE_TABLE,
    columns: [
      { name: 'job', kind: 'text', initial: '' },
      { name: 'record', kind: 'integer', initial: 0 },
      { name: 'state', kind: 'text', initial: 'pending' },
      { name: 'attempts', kind: 'integer', initial: 0 },
      { name: 'error', kind: 'text', initial: '' },
    ],
  },
];

/** A message that fails this many times is marked failed and kept, and never tried again. */
export const MAX_ATTEMPTS = 5;

/** Thrown by generated job code to stop a run; the run's writes are rolled back. */
export class JobFailure extends Error {
  readonly event: string;
  readonly fields: LogFields;

  constructor(event: string, fields: LogFields) {
    super(`${event}: ${JSON.stringify(fields)}`);
    this.name = 'JobFailure';
    this.event = event;
    this.fields = fields;
  }
}

/** Stops the job run that calls it. */
export function jobFailed(event: string, fields: LogFields): never {
  throw new JobFailure(event, fields);
}

/** Every row of a table in id order, read a page at a time. */
export async function* everyRow(tx: EntityStoreTx, table: string, page = 100): AsyncGenerator<Row> {
  let after = 0;
  for (;;) {
    const rows = await tx.list(table, page, after);
    for (const row of rows) {
      yield row;
    }
    const last = rows.at(-1);
    if (rows.length < page || last === undefined) {
      return;
    }
    after = Number(last['id']);
  }
}

/** Adds a message to a queue job's queue, inside the transaction that changed the record. */
export async function enqueue(tx: EntityStoreTx, job: string, id: number): Promise<void> {
  await tx.insert(MESSAGE_TABLE, { job, record: id, state: 'pending', attempts: 0, error: '' });
}

function watchingTx(tx: EntityStoreTx, queued: readonly QueueJob[]): EntityStoreTx {
  return {
    ...tx,
    async update(table, id, values) {
      const watchers = queued.filter((job) => job.table === table && values[job.field] === job.state);
      const before = watchers.length === 0 ? undefined : await tx.get(table, id);
      const changed = await tx.update(table, id, values);
      for (const job of watchers) {
        if (before !== undefined && before[job.field] !== job.state) {
          await enqueue(tx, job.name, id);
        }
      }
      return changed;
    },
  };
}

/**
 * The store as generated code sees it when there are queue jobs: every update that moves a record
 * into a state a queue job watches adds a message to that job's queue, in the same transaction.
 * Creating a record is not a move, so it adds none.
 */
export function watchStore(store: EntityStore, jobs: readonly Job[]): EntityStore {
  const queued = jobs.filter((j): j is QueueJob => j.kind === 'queue');
  if (queued.length === 0) {
    return store;
  }
  return {
    ...store,
    update: (table, id, values) => store.transaction((tx) => watchingTx(tx, queued).update(table, id, values)),
    transaction: (work) => store.transaction((tx) => work(watchingTx(tx, queued))),
  };
}

const DAY = 86_400_000;
/** Far enough to find a 29 February that falls in a listed month, past the century years that skip one. */
const SEARCH_DAYS = 366 * 9;

function allows(values: readonly number[], value: number): boolean {
  return values.length === 0 || values.includes(value);
}

function dayAllowed(schedule: Schedule, date: Date): boolean {
  if (!allows(schedule.months, date.getUTCMonth() + 1)) {
    return false;
  }
  const byDay = schedule.days.includes(date.getUTCDate());
  const byWeekday = schedule.weekdays.includes(date.getUTCDay());
  if (schedule.days.length > 0 && schedule.weekdays.length > 0) {
    return byDay || byWeekday;
  }
  return allows(schedule.days, date.getUTCDate()) && allows(schedule.weekdays, date.getUTCDay());
}

function range(values: readonly number[], least: number, most: number): readonly number[] {
  return values.length > 0 ? [...values].sort((a, b) => a - b) : Array.from({ length: most - least + 1 }, (_, i) => least + i);
}

/**
 * The first whole second after `after` (milliseconds since the epoch) that the schedule allows, in
 * milliseconds; undefined when no second in the next nine years is allowed.
 */
export function nextSlot(schedule: Schedule, after: number): number | undefined {
  const start = Math.floor(after / 1000) * 1000 + 1000;
  const firstDay = Math.floor(start / DAY) * DAY;
  const hours = range(schedule.hours, 0, 23);
  const minutes = range(schedule.minutes, 0, 59);
  const seconds = range(schedule.seconds, 0, 59);
  for (let day = firstDay; day < firstDay + SEARCH_DAYS * DAY; day += DAY) {
    if (!dayAllowed(schedule, new Date(day))) {
      continue;
    }
    for (const hour of hours) {
      for (const minute of minutes) {
        for (const second of seconds) {
          const at = day + ((hour * 60 + minute) * 60 + second) * 1000;
          if (at >= start) {
            return at;
          }
        }
      }
    }
  }
  return undefined;
}

export type Sleep = (ms: number) => Promise<void>;

function failureFields(error: unknown): LogFields {
  if (error instanceof JobFailure) {
    return { reason: error.event, ...error.fields };
  }
  return { reason: 'error', message: error instanceof Error ? error.message : String(error) };
}

/**
 * Runs a scheduled job in one transaction. With a slot, it first claims the slot in pickle_job and
 * does nothing when the job has already run for it or a later one, so when several copies of a
 * service share a database, each slot runs once. Without a slot (`run <job>`), it just runs.
 * Undefined means the slot was already taken.
 */
export async function runScheduled(job: ScheduledJob, ports: Ports, slot?: number): Promise<JsonValue | undefined> {
  return ports.store.transaction(async (tx) => {
    if (slot !== undefined) {
      const [claim] = await tx.find(JOB_TABLE, { name: job.name }, 1);
      if (claim === undefined) {
        await tx.insert(JOB_TABLE, { name: job.name, slot });
      } else if (Number(claim['slot']) >= slot) {
        return undefined;
      } else {
        await tx.update(JOB_TABLE, Number(claim['id']), { slot });
      }
    }
    return job.run(tx, everyRow(tx, job.table));
  });
}

/** What the worker did with one poll: worked a message, or found none. */
export type Worked = 'worked' | 'idle';

/**
 * Takes the oldest pending message and works it: in one transaction, the job runs and the message
 * is deleted. When the job fails, a second transaction counts the attempt, and after MAX_ATTEMPTS
 * marks the message failed with the error.
 */
export async function workOne(jobs: readonly QueueJob[], ports: Ports): Promise<Worked> {
  type Outcome = { readonly kind: 'none' } | { readonly kind: 'done'; readonly job: string; readonly record: number; readonly result: JsonValue };
  let taken: Row | undefined;
  try {
    const outcome = await ports.store.transaction(async (tx): Promise<Outcome> => {
      const [message] = await tx.find(MESSAGE_TABLE, { state: 'pending' }, 1);
      taken = message;
      if (message === undefined) {
        return { kind: 'none' };
      }
      const name = String(message['job']);
      const record = Number(message['record']);
      const job = jobs.find((j) => j.name === name);
      if (job === undefined) {
        return jobFailed('no-such-job', { job: name });
      }
      const row = await tx.get(job.table, record);
      const result = row === undefined ? { missing: true } : await job.run(tx, [row]);
      await tx.remove(MESSAGE_TABLE, Number(message['id']));
      return { kind: 'done', job: name, record, result };
    });
    if (outcome.kind === 'none') {
      return 'idle';
    }
    ports.logger.info('job-ran', { job: outcome.job, record: outcome.record, result: outcome.result });
    return 'worked';
  } catch (error) {
    if (taken === undefined) {
      throw error;
    }
    const message = taken;
    const fields = failureFields(error);
    const attempts = Number(message['attempts']) + 1;
    const state = attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
    await ports.store.transaction((tx) => tx.update(MESSAGE_TABLE, Number(message['id']), { attempts, state, error: JSON.stringify(fields) }));
    ports.logger.error('job-failed', { job: String(message['job']), record: Number(message['record']), attempts, state, ...fields });
    return 'worked';
  }
}

export interface JobOptions {
  /** How long the worker waits before looking again when the queue is empty, in milliseconds. */
  readonly pollMs: number;
  /** The longest single sleep, so stopping never waits long and a changed clock is noticed. */
  readonly napMs: number;
  readonly sleep: Sleep;
}

export const JOB_DEFAULTS: JobOptions = {
  pollMs: 250,
  napMs: 1000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export interface Running {
  /** Stops the schedule and the worker, and resolves once each has finished what it was doing. */
  stop(): Promise<void>;
}

/**
 * Starts the schedule of every scheduled job and, when there are queue jobs, one worker. A failed
 * run is logged and the schedule goes on; a missed slot is not made up.
 */
export function startJobs(jobs: readonly Job[], ports: Ports, options: JobOptions = JOB_DEFAULTS): Running {
  const state = { stopped: false };
  /** A call, not a read, so the check after an await is not narrowed away. */
  const stopped = (): boolean => state.stopped;
  const nap = async (until: number): Promise<void> => {
    while (!stopped() && ports.clock.now() < until) {
      await options.sleep(Math.min(options.napMs, until - ports.clock.now()));
    }
  };

  const schedule = async (job: ScheduledJob): Promise<void> => {
    let after = ports.clock.now();
    while (!stopped()) {
      const slot = nextSlot(job.schedule, after);
      if (slot === undefined) {
        ports.logger.error('job-never-runs', { job: job.name, schedule: job.schedule.text });
        return;
      }
      await nap(slot);
      if (stopped()) {
        return;
      }
      try {
        const result = await runScheduled(job, ports, slot);
        if (result === undefined) {
          ports.logger.info('job-skipped', { job: job.name, slot, reason: 'another copy ran this slot' });
        } else {
          ports.logger.info('job-ran', { job: job.name, slot, result });
        }
      } catch (error) {
        ports.logger.error('job-failed', { job: job.name, slot, ...failureFields(error) });
      }
      after = Math.max(slot, ports.clock.now());
    }
  };

  const work = async (queued: readonly QueueJob[]): Promise<void> => {
    while (!stopped()) {
      let worked: Worked = 'idle';
      try {
        worked = await workOne(queued, ports);
      } catch (error) {
        ports.logger.error('queue-failed', failureFields(error));
      }
      if (worked === 'idle') {
        await nap(ports.clock.now() + options.pollMs);
      }
    }
  };

  const scheduled = jobs.filter((j): j is ScheduledJob => j.kind === 'schedule');
  const queued = jobs.filter((j): j is QueueJob => j.kind === 'queue');
  const loops = [...scheduled.map(schedule), ...(queued.length > 0 ? [work(queued)] : [])];
  return {
    stop: async () => {
      state.stopped = true;
      await Promise.all(loops);
    },
  };
}
