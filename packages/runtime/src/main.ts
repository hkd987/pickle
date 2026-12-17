import type { JsonValue } from './json.ts';
import type { Reply, Route } from './http.ts';
import { buildApp, internalError, toJson } from './http.ts';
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
  readonly out: (text: string) => void;
}

function usage(options: MainOptions, ports: Ports | undefined): string {
  const commands = ports === undefined ? [] : options.commands(ports);
  return [
    `${options.name} ${options.version}`,
    '',
    'Usage:',
    `  ${options.name} serve [--port <n>]     Start the service (PICKLE_PORT, default 8080)`,
    `  ${options.name} run <command> [json]   Run a command and print its result`,
    `  ${options.name} version                 Print the version`,
    '',
    commands.length === 0 ? 'Commands: none' : `Commands:\n${commands.map((c) => `  ${c.name.padEnd(24)} ${c.summary}`).join('\n')}`,
    '',
  ].join('\n');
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
    const ports = options.bind(options.settings);
    await ports.store.migrate(options.tables);
    const app = buildApp(options.routes(ports), ports);
    const listening = await ports.http.listen((request) => app.handle(request), port);
    ports.logger.info('listening', { port: listening.port, service: options.name, version: options.version });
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
    const ports = options.bind(options.settings);
    try {
      const found = options.commands(ports).find((c) => c.name === name);
      if (found === undefined) {
        options.out(usage(options, ports));
        return 2;
      }
      await ports.store.migrate(options.tables);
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
