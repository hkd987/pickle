// Logs through pino, the logger many Node and Bun teams already run, so the service's lines have
// the shape their pipeline expects: numeric levels, `msg`, `pid` and `hostname`. pino comes from
// npm: the project's own package.json lists it, and `bun install` in the project's folder fetches
// it. Each event is pino's message, and its fields are the line's fields.
//
// Settings: LOG_LEVEL, the lowest level written (default info).
import type { Basics, LogFields, Logger, Settings } from '@pickle/runtime';
import pino from 'pino';

export function logger(settings: Settings, _bound: Basics): Logger {
  // pino writes to stdout by default; a service's log goes to stderr, where pickle's own goes.
  const log = pino({ level: settings['LOG_LEVEL'] ?? 'info', base: { pid: process.pid, hostname: 'todos' } }, pino.destination(2));
  return {
    info: (event: string, fields: LogFields = {}) => {
      log.info(fields, event);
    },
    warn: (event: string, fields: LogFields = {}) => {
      log.warn(fields, event);
    },
    error: (event: string, fields: LogFields = {}) => {
      log.error(fields, event);
    },
  };
}
