import type { Adapters, Auth, Basics, Clock, EntityStore, HttpServer, LogFields, Logger, OwnAdapters, Page, Random, Secrets, Settings } from '@pickle/runtime';
import { ADMIT_ALL, NO_EVENTS } from '@pickle/runtime';
import { tokenAuth } from './auth.ts';
import { oidcAuth } from './oidc.ts';
import { postgresStore } from './postgres.ts';
import { LEAVE_COLUMNS, leftColumns } from './sql.ts';
import { sqliteStore } from './store.ts';

export { tokenAuth } from './auth.ts';
export { oidcAuth } from './oidc.ts';
export { postgresStore } from './postgres.ts';
export { sqliteStore } from './store.ts';

/** The profile's identity and the port contract version it implements. */
export const PROFILE = { name: 'bun-service', version: '0.3.0', portContract: 4 } as const;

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
    listen(handler, port, pages) {
      // Each page is bundled once, on its first request, and served as built: never rebuilt or hot
      // reloaded. A page at a path that ends in a slash is also reached from that path without it.
      const served = Object.entries(pages).flatMap(([path, page]): (readonly [string, Page | Response])[] =>
        path.length > 1 && path.endsWith('/') ? [[path, page], [path.slice(0, -1), Response.redirect(path, 308)]] : [[path, page]],
      );
      const routes: Record<string, Page | Response> = Object.fromEntries(served);
      const server = Bun.serve({ port, development: false, routes, fetch: handler });
      return Promise.resolve({
        port: server.port ?? port,
        stop: async () => {
          await server.stop();
        },
      });
    },
  };
}

/**
 * The store the settings choose: Postgres at PICKLE_DATABASE_URL when it is set, else SQLite.
 * PICKLE_LEAVE_COLUMNS lists the columns a person has said may be left behind with no field.
 */
export function storeFor(settings: Settings): EntityStore {
  const url = settings['PICKLE_DATABASE_URL'];
  const left = leftColumns(settings[LEAVE_COLUMNS]);
  return url !== undefined && url.length > 0 ? postgresStore(url, left) : sqliteStore(settings['PICKLE_DATABASE'] ?? 'data.sqlite', left);
}

/**
 * How callers sign in: with an identity provider when PICKLE_AUTH_ISSUER is set (its audience in
 * PICKLE_AUTH_AUDIENCE, its keys at PICKLE_AUTH_JWKS_URL or found through its discovery document,
 * and the caller's roles in the claim PICKLE_AUTH_ROLES_CLAIM names, `roles` when it is not set),
 * else with the bearer tokens in PICKLE_API_TOKENS. Never both: a token's name could be a
 * provider's subject, and then one caller could act as another.
 */
export function authFor(settings: Settings, clock: Clock, logger: Logger): Auth {
  const issuer = settings['PICKLE_AUTH_ISSUER'] ?? '';
  const tokens = settings['PICKLE_API_TOKENS'] ?? '';
  if (issuer.length === 0) {
    return tokenAuth(tokens);
  }
  if (tokens.length > 0) {
    throw new Error('Set PICKLE_AUTH_ISSUER or PICKLE_API_TOKENS, not both: a token name could be the same as a subject from the identity provider, and one caller could act as another.');
  }
  const audience = settings['PICKLE_AUTH_AUDIENCE'] ?? '';
  if (audience.length === 0) {
    throw new Error('PICKLE_AUTH_AUDIENCE must name this service when PICKLE_AUTH_ISSUER is set.');
  }
  const jwksUrl = settings['PICKLE_AUTH_JWKS_URL'] ?? '';
  const rolesClaim = settings['PICKLE_AUTH_ROLES_CLAIM'] ?? '';
  return oidcAuth({ issuer, audience, ...(jwksUrl.length === 0 ? {} : { jwksUrl }), ...(rolesClaim.length === 0 ? {} : { rolesClaim }) }, { clock, logger });
}

/**
 * The settings with the two secrets the profile reads, PICKLE_DATABASE_URL and PICKLE_API_TOKENS,
 * taken from the secrets port. A secret the port does not hold comes from the settings.
 */
function withSecrets(settings: Settings, secrets: Secrets): Settings {
  const secret = (name: string): string | undefined => secrets.get(name) ?? settings[name];
  return { ...settings, PICKLE_DATABASE_URL: secret('PICKLE_DATABASE_URL'), PICKLE_API_TOKENS: secret('PICKLE_API_TOKENS') };
}

/**
 * Binds every port to its Bun adapter. PICKLE_DATABASE_URL is a Postgres database to keep records
 * in; without it, PICKLE_DATABASE is the SQLite file (default `data.sqlite`). PICKLE_API_TOKENS are
 * the accepted bearer tokens, or PICKLE_AUTH_ISSUER names an identity provider (see `authFor`), and
 * PICKLE_LOG=silent turns logging off.
 *
 * A project's own modules are bound over these, in the order `OwnAdapters` gives, each awaited.
 * The store and the profile's sign-in come after the project's logger and secrets: they read
 * PICKLE_DATABASE_URL and PICKLE_API_TOKENS through the secrets port, and sign-in logs to the
 * project's logger. PICKLE_LOG=silent is the operator's word, so it holds over a project's own
 * logger too: that logger is not bound at all.
 */
export async function bindPorts(settings: Settings, own: OwnAdapters = {}): Promise<Adapters> {
  const clock = systemClock();
  const silent = settings['PICKLE_LOG'] === 'silent';
  const json = jsonLogger(clock, silent ? () => undefined : (line) => process.stderr.write(line));
  const plain: Basics = { logger: json, secrets: envSecrets(settings), clock, random: cryptoRandom() };
  const logged: Basics = own.logger === undefined || silent ? plain : { ...plain, logger: await own.logger(settings, plain) };
  const basics: Basics = own.secrets === undefined ? logged : { ...logged, secrets: await own.secrets(settings, logged) };
  const kept = withSecrets(settings, basics.secrets);
  // Sign-in first: when its settings are wrong, binding stops before a database is opened.
  const auth = authFor(kept, clock, basics.logger);
  const profile: Adapters = {
    ...basics,
    store: storeFor(kept),
    auth,
    http: bunHttp(),
    requests: ADMIT_ALL,
    events: NO_EVENTS,
  };
  const signed: Adapters = own.auth === undefined ? profile : { ...profile, auth: await own.auth(settings, profile) };
  const heard: Adapters = own.requests === undefined ? signed : { ...signed, requests: await own.requests(settings, signed) };
  return own.events === undefined ? heard : { ...heard, events: await own.events(settings, heard) };
}
