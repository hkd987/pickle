import type { Clock, EntityStore, HttpServer, LogFields, Logger, Ports, Random, Secrets, Settings } from '@pickle/runtime';
import { tokenAuth } from './auth.ts';
import { postgresStore } from './postgres.ts';
import { sqliteStore } from './store.ts';

export { tokenAuth } from './auth.ts';
export { postgresStore } from './postgres.ts';
export { sqliteStore } from './store.ts';

/** The profile's identity and the port contract version it implements. */
export const PROFILE = { name: 'bun-service', version: '0.1.0', portContract: 1 } as const;

export function systemClock(): Clock {
  return { now: () => Date.now() };
}

export function cryptoRandom(): Random {
  return { id: () => crypto.randomUUID() };
}

export function envSecrets(settings: Settings): Secrets {
  return { get: (name) => settings[name] };
}

/** One JSON object per line. */
export function jsonLogger(clock: Clock, write: (line: string) => void): Logger {
  const log =
    (level: string) =>
    (event: string, fields?: LogFields): void => {
      // The line's own keys come last, so a field can never pass itself off as the time, level or event.
      write(`${JSON.stringify({ ...fields, time: new Date(clock.now()).toISOString(), level, event })}\n`);
    };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

export function bunHttp(): HttpServer {
  return {
    listen(handler, port) {
      const server = Bun.serve({ port, fetch: handler });
      return Promise.resolve({
        port: server.port ?? port,
        stop: async () => {
          await server.stop();
        },
      });
    },
  };
}

/** The store the settings choose: Postgres at PICKLE_DATABASE_URL when it is set, else SQLite. */
export function storeFor(settings: Settings): EntityStore {
  const url = settings['PICKLE_DATABASE_URL'];
  return url !== undefined && url.length > 0 ? postgresStore(url) : sqliteStore(settings['PICKLE_DATABASE'] ?? 'data.sqlite');
}

/**
 * Binds every port to its Bun adapter. PICKLE_DATABASE_URL is a Postgres database to keep records
 * in; without it, PICKLE_DATABASE is the SQLite file (default `data.sqlite`). PICKLE_API_TOKENS are
 * the accepted bearer tokens, and PICKLE_LOG=silent turns logging off.
 */
export function bindPorts(settings: Settings): Ports {
  const clock = systemClock();
  const silent = settings['PICKLE_LOG'] === 'silent';
  return {
    store: storeFor(settings),
    auth: tokenAuth(settings['PICKLE_API_TOKENS']),
    logger: jsonLogger(clock, silent ? () => undefined : (line) => process.stderr.write(line)),
    secrets: envSecrets(settings),
    clock,
    random: cryptoRandom(),
    http: bunHttp(),
  };
}
