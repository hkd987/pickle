import { describe, expect, spyOn, test } from 'bun:test';
import type { Basics, Clock, Incoming, LogFields, Logger, Secrets } from '@pickle/runtime';
import { PORT_CONTRACT_VERSION } from '@pickle/runtime';
import { PROFILE, bindPorts, cryptoRandom, envSecrets, jsonLogger, sqliteStore, systemClock, tokenAuth } from '../src/index.ts';

function parseLine(line: string | undefined): unknown {
  return JSON.parse(line ?? 'null');
}

describe('profile identity', () => {
  test('implements the runtime port contract', () => {
    expect(PROFILE).toEqual({ name: 'bun-service', version: '0.3.0', portContract: PORT_CONTRACT_VERSION });
  });

  test('re-exports the store and auth adapters', async () => {
    expect(typeof sqliteStore).toBe('function');
    expect(await tokenAuth('a=b').authenticate('Bearer b')).toEqual({ subject: 'a' });
  });
});

describe('systemClock', () => {
  test('reads the wall clock in milliseconds', () => {
    const before = Date.now();
    const now = systemClock().now();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
    expect(Number.isInteger(now)).toBe(true);
  });
});

describe('cryptoRandom', () => {
  test('gives unique UUIDs', () => {
    const random = cryptoRandom();
    const ids = Array.from({ length: 100 }, () => random.id());
    expect(new Set(ids).size).toBe(100);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
    }
  });
});

describe('envSecrets', () => {
  test('reads named settings and nothing else', () => {
    const secrets = envSecrets({ STRIPE_KEY: 'sk_test', EMPTY: '' });
    expect(secrets.get('STRIPE_KEY')).toBe('sk_test');
    expect(secrets.get('EMPTY')).toBe('');
    expect(secrets.get('MISSING')).toBeUndefined();
  });
});

describe('jsonLogger', () => {
  const clock: Clock = { now: () => Date.UTC(2026, 0, 2, 3, 4, 5, 678) };

  test('writes one JSON object per line with time, level, event and fields', () => {
    const lines: string[] = [];
    const logger = jsonLogger(clock, (line) => lines.push(line));
    logger.info('request', { requestId: 'r1', status: 200, ok: true, tags: ['a'] });
    logger.warn('slow');
    logger.error('handler-failed', { message: 'line one\nline two' });
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line.endsWith('\n')).toBe(true);
      expect(line.slice(0, -1)).not.toContain('\n');
    }
    expect(lines.map(parseLine)).toEqual([
      { time: '2026-01-02T03:04:05.678Z', level: 'info', event: 'request', requestId: 'r1', status: 200, ok: true, tags: ['a'] },
      { time: '2026-01-02T03:04:05.678Z', level: 'warn', event: 'slow' },
      { time: '2026-01-02T03:04:05.678Z', level: 'error', event: 'handler-failed', message: 'line one\nline two' },
    ]);
  });

  test('reads the clock on every line', () => {
    let time = 0;
    const lines: string[] = [];
    const logger = jsonLogger({ now: () => (time += 1_000) }, (line) => lines.push(line));
    logger.info('a');
    logger.info('b');
    expect(lines.map(parseLine)).toEqual([
      { time: '1970-01-01T00:00:01.000Z', level: 'info', event: 'a' },
      { time: '1970-01-01T00:00:02.000Z', level: 'info', event: 'b' },
    ]);
  });
});

describe('process stderr logging', () => {
  test('bindPorts logs to stderr unless PICKLE_LOG is silent', async () => {
    const { bindPorts } = await import('../src/index.ts');
    const write = spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const loud = await bindPorts({ PICKLE_DATABASE: ':memory:' });
      loud.logger.warn('disk-low', { free: 3 });
      const quiet = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent' });
      quiet.logger.error('hidden');
      expect(write).toHaveBeenCalledTimes(1);
      const first = write.mock.calls[0]?.[0];
      expect(typeof first === 'string' ? parseLine(first) : undefined).toMatchObject({ level: 'warn', event: 'disk-low', free: 3 });
      await loud.store.close();
      await quiet.store.close();
    } finally {
      write.mockRestore();
    }
  });
});

describe("a project's own adapters", () => {
  // No PICKLE_LOG: silent here, since silent means a project's own logger is not started at all.
  const settings = { PICKLE_DATABASE: ':memory:', PICKLE_AUTH_ISSUER: 'https://id.example.test', PICKLE_AUTH_AUDIENCE: 'shop' } as const;

  function recordingLogger(): { readonly logger: Logger; readonly lines: string[] } {
    const lines: string[] = [];
    const log = (level: string) => (event: string, fields?: LogFields) => {
      lines.push(`${level} ${event} ${JSON.stringify(fields ?? {})}`);
    };
    return { logger: { info: log('info'), warn: log('warn'), error: log('error') }, lines };
  }

  test("a project's logger replaces the profile's, and the profile's sign-in logs to it", async () => {
    const own = recordingLogger();
    const given: Basics[] = [];
    const adapters = await bindPorts(settings, {
      logger: (got, bound) => {
        expect(got).toBe(settings);
        given.push(bound);
        return own.logger;
      },
    });
    expect(adapters.logger).toBe(own.logger);
    expect(given.map((bound) => bound.logger)).not.toContain(own.logger);
    expect(await adapters.auth.authenticate('Bearer not-a-token')).toBeUndefined();
    expect(own.lines).toEqual(['info sign-in-refused {"reason":"malformed"}']);
    await adapters.store.close();
  });

  test('secrets are given the project logger, and sign-in the project logger and secrets', async () => {
    const own = recordingLogger();
    const secrets: Secrets = { get: (name) => (name === 'VAULT' ? 'opened' : undefined) };
    const seen: string[] = [];
    const adapters = await bindPorts(settings, {
      auth: (_got, bound) => {
        seen.push(`auth sees ${bound.logger === own.logger ? 'own' : 'profile'} logger and ${String(bound.secrets.get('VAULT'))}`);
        return { authenticate: (header) => Promise.resolve(header === 'Bearer letmein' ? { subject: 'sam' } : undefined) };
      },
      secrets: (_got, bound) => {
        seen.push(`secrets sees ${bound.logger === own.logger ? 'own' : 'profile'} logger`);
        return secrets;
      },
      logger: () => own.logger,
    });
    expect(seen).toEqual(['secrets sees own logger', 'auth sees own logger and opened']);
    expect(adapters.secrets).toBe(secrets);
    expect(await adapters.auth.authenticate('Bearer letmein')).toEqual({ subject: 'sam' });
    await adapters.store.close();
  });

  test('a module may take time to bind: the next is bound once it is ready', async () => {
    const order: string[] = [];
    const adapters = await bindPorts(
      { PICKLE_DATABASE: ':memory:' },
      {
        logger: async () => {
          await Bun.sleep(5);
          order.push('logger');
          return recordingLogger().logger;
        },
        secrets: async () => {
          await Bun.sleep(5);
          order.push('secrets');
          return { get: (name) => (name === 'PICKLE_API_TOKENS' ? 'sam=fetched' : undefined) };
        },
      },
    );
    expect(order).toEqual(['logger', 'secrets']);
    expect(await adapters.auth.authenticate('Bearer fetched')).toEqual({ subject: 'sam' });
    await adapters.store.close();
  });

  test('requests and events are bound last, each given every adapter bound before it', async () => {
    const own = recordingLogger();
    const auth = { authenticate: () => Promise.resolve(undefined) };
    const seen: string[] = [];
    const requests = { admit: () => Promise.resolve(undefined), done: () => undefined };
    const events = { committed: () => Promise.resolve() };
    const adapters = await bindPorts(
      { PICKLE_DATABASE: ':memory:' },
      {
        events: (_got, bound) => {
          seen.push(`events sees ${bound.auth === auth ? 'own' : 'profile'} sign-in and ${bound.requests === requests ? 'own' : 'profile'} requests`);
          return events;
        },
        requests: (_got, bound) => {
          seen.push(`requests sees ${bound.auth === auth ? 'own' : 'profile'} sign-in and ${bound.logger === own.logger ? 'own' : 'profile'} logger`);
          return requests;
        },
        auth: () => auth,
        logger: () => own.logger,
      },
    );
    expect(seen).toEqual(['requests sees own sign-in and own logger', 'events sees own sign-in and own requests']);
    expect(adapters.requests).toBe(requests);
    expect(adapters.events).toBe(events);
    await adapters.store.close();
  });

  test("without the project's own, every request is let through and no change is heard", async () => {
    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent' });
    const request: Incoming = { requestId: 'r', method: 'GET', path: '/', headers: new Headers(), route: undefined };
    expect(await adapters.requests.admit(request)).toBeUndefined();
    await adapters.events.committed([{ table: 't', id: 1, change: 'created', values: {}, subject: undefined }]);
    await adapters.store.close();
  });

  test('a module that fails to bind stops the binding with its reason', async () => {
    const binding = bindPorts({ PICKLE_DATABASE: ':memory:' }, { secrets: () => Promise.reject(new Error('Vault answered 403.')) });
    await expect(binding).rejects.toThrow('Vault answered 403.');
  });

  test('a port the project leaves to the profile keeps its adapter', async () => {
    const plain = await bindPorts(settings);
    const own = await bindPorts(settings, { secrets: () => ({ get: (name) => (name === 'VAULT' ? 'x' : undefined) }) });
    expect(own.secrets.get('VAULT')).toBe('x');
    expect(own.secrets.get('PICKLE_AUTH_AUDIENCE')).toBeUndefined();
    expect(plain.secrets.get('PICKLE_AUTH_AUDIENCE')).toBe('shop');
    expect(await own.auth.authenticate(undefined)).toBeUndefined();
    await plain.store.close();
    await own.store.close();
  });
});
