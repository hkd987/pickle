import type { JsonValue } from './json.ts';
import type { Reply, Route } from './http.ts';
import { buildApp, internalError, toJson } from './http.ts';
import type { Job, JobOptions, Running, ScheduledJob } from './jobs.ts';
import { JOB_DEFAULTS, JOB_TABLES, JobFailure, runScheduled, startJobs, watchStore } from './jobs.ts';
import type { BindPorts, Ports, Settings, TableSpec } from './ports.ts';

/** A standalone operation run from the command line: `<binary> run <name> '<json>'`. */
export interface Command {
  readonly name: string;
  readonly summary: string;
  readonly run: (input: JsonValue | undefined) => Promise<Reply>;
}

export interface MainOptions {
  readonly name: string;
  readonly version: string;
  readonly argv: readonly string[];
  readonly settings: Settings;
  readonly bind: BindPorts;
  readonly routes: (ports: Ports) => readonly Route[];
  readonly commands: (ports: Ports) => readonly Command[];
  readonly tables: readonly TableSpec[];
  /** The jobs `serve` runs on their schedules and queues; `run <job>` runs a scheduled one now. */
  readonly jobs: readonly Job[];
  readonly out: (text: string) => void;
  /** How the jobs sleep and poll; the defaults suit a service. */
  readonly jobOptions?: JobOptions;
  /** Given the running jobs once `serve` has started them, so whoever started the service can stop them. */
  readonly started?: (running: Running) => void;
}

function usage(options: MainOptions, ports: Ports | undefined): string {
  const commands = ports === undefined ? [] : options.commands(ports);
  return [
    `${options.name} ${options.version}`,
    '',
    'Usage:',
    `  ${options.name} serve [--port <n>]     Start the service (PICKLE_PORT, default 8080)`,
    `  ${options.name} run <command> [json]   Run a command, or a job on a schedule, and print its result`,
    `  ${options.name} version                 Print the version`,
    '',
    commands.length === 0 ? 'Commands: none' : `Commands:\n${commands.map((c) => `  ${c.name.padEnd(24)} ${c.summary}`).join('\n')}`,
    ...(options.jobs.length === 0 ? [] : ['', `Jobs:\n${options.jobs.map((j) => `  ${j.name.padEnd(24)} ${j.kind === 'schedule' ? `at "${j.schedule.text}"` : 'from its queue'}: ${j.summary}`).join('\n')}`]),
    '',
  ].join('\n');
}

/** The ports, with a store that sends queue jobs their messages when there are any. */
function bindPorts(options: MainOptions): Ports {
  const ports = options.bind(options.settings);
  return { ...ports, store: watchStore(ports.store, options.jobs) };
}

/** The tables to migrate: the shape's, and the runtime's own when there are jobs. */
function tablesOf(options: MainOptions): readonly TableSpec[] {
  return options.jobs.length === 0 ? options.tables : [...options.tables, ...JOB_TABLES];
}

/** Runs a scheduled job once, now, and prints what it did or why it failed. */
async function runJob(job: ScheduledJob, ports: Ports, out: (text: string) => void): Promise<number> {
  try {
    const result = await runScheduled(job, ports);
    out(`${JSON.stringify(result ?? null)}\n`);
    return 0;
  } catch (error) {
    const fields = error instanceof JobFailure ? { reason: error.event, ...error.fields } : { reason: 'error', message: error instanceof Error ? error.message : String(error) };
    ports.logger.error('job-failed', { job: job.name, ...fields });
    out(`${JSON.stringify({ error: 'job-failed', message: `Job ${job.name} failed, and none of its changes were kept.` })}\n`);
    return 1;
  }
}

/** The port: `--port`, else PICKLE_PORT unless empty, else 8080. Decimal digits only. */
function portFrom(argv: readonly string[], settings: Settings): number | undefined {
  const flag = argv.indexOf('--port');
  const setting = settings['PICKLE_PORT'];
  const text = flag >= 0 ? argv[flag + 1] ?? '' : setting === undefined || setting.length === 0 ? '8080' : setting;
  if (!/^[0-9]{1,5}$/u.test(text)) {
    return undefined;
  }
  const port = Number(text);
  return port <= 65_535 ? port : undefined;
}

/**
 * The entry point of every generated binary. Returns the exit code; `serve` keeps running until the
 * process is stopped.
 */
export async function runMain(options: MainOptions): Promise<number> {
  const [command, ...rest] = options.argv;
  if (command === 'version' || command === '--version') {
    options.out(`${options.version}\n`);
    return 0;
  }
  if (command === undefined || command === 'help' || command === '--help') {
    options.out(usage(options, undefined));
    return command === undefined ? 2 : 0;
  }
  if (command === 'serve') {
    const port = portFrom(rest, options.settings);
    if (port === undefined) {
      options.out('The port must be a whole number from 0 to 65535.\n');
      return 2;
    }
    const ports = bindPorts(options);
    await ports.store.migrate(tablesOf(options));
    const app = buildApp(options.routes(ports), ports);
    const listening = await ports.http.listen((request) => app.handle(request), port);
    ports.logger.info('listening', { port: listening.port, service: options.name, version: options.version });
    if (options.jobs.length > 0) {
      const running = startJobs(options.jobs, ports, options.jobOptions ?? JOB_DEFAULTS);
      options.started?.(running);
      ports.logger.info('jobs-started', { jobs: options.jobs.map((j) => j.name) });
    }
    return 0;
  }
  if (command === 'run') {
    const [name, text] = rest;
    let input: JsonValue | undefined;
    try {
      const parsed: unknown = text === undefined ? {} : JSON.parse(text);
      input = toJson(parsed);
    } catch {
      options.out('The input must be valid JSON.\n');
      return 2;
    }
    const ports = bindPorts(options);
    try {
      const found = options.commands(ports).find((c) => c.name === name);
      const job = found === undefined ? options.jobs.find((j) => j.name === name) : undefined;
      if (job?.kind === 'queue') {
        options.out(`${job.name} runs from its queue while the service serves; it cannot be run by hand.\n`);
        return 2;
      }
      if (found === undefined && job === undefined) {
        options.out(usage(options, ports));
        return 2;
      }
      await ports.store.migrate(tablesOf(options));
      if (found === undefined) {
        return job === undefined ? 2 : await runJob(job, ports, options.out);
      }
      const result = await found.run(input);
      options.out(`${JSON.stringify(result.body)}\n`);
      return result.status < 400 ? 0 : 1;
    } catch (error) {
      ports.logger.error('command-failed', { command: name ?? '', message: error instanceof Error ? error.message : String(error) });
      options.out(`${JSON.stringify(internalError().body)}\n`);
      return 1;
    } finally {
      await ports.store.close();
    }
  }
  options.out(usage(options, undefined));
  return 2;
}
