// The todo service's own logger, standing in for the one an enterprise already runs: one JSON
// object per line on stderr, with the field names its log pipeline expects, and the service's name
// and environment on every line. pickle.json names it ("adapters": ["logger"]); the build copies
// this folder into the app, and the profile binds this module in place of its own logger, so every
// line the service writes comes through here. See docs/adr/0008-adapters-a-project-plugs-in.md.
import type { Adapters, LogFields, Logger, Settings } from '@pickle/runtime';

export function logger(settings: Settings, bound: Adapters): Logger {
  const service = { name: 'todos', environment: settings['TODOS_ENVIRONMENT'] ?? 'development' };
  const write =
    (level: 'info' | 'warn' | 'error') =>
    (event: string, fields: LogFields = {}): void => {
      const line = { '@timestamp': new Date(bound.clock.now()).toISOString(), 'log.level': level, message: event, service, pickle: fields };
      process.stderr.write(`${JSON.stringify(line)}\n`);
    };
  return { info: write('info'), warn: write('warn'), error: write('error') };
}
