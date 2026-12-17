import { describe, expect, spyOn, test } from 'bun:test';
import type { Clock } from '@pickle/runtime';
import { PORT_CONTRACT_VERSION } from '@pickle/runtime';
import { PROFILE, cryptoRandom, envSecrets, jsonLogger, sqliteStore, systemClock, tokenAuth } from '../src/index.ts';

function parseLine(line: string | undefined): unknown {
  return JSON.parse(line ?? 'null');
}

describe('profile identity', () => {
  test('implements the runtime port contract', () => {
    expect(PROFILE).toEqual({ name: 'bun-service', version: '0.1.0', portContract: PORT_CONTRACT_VERSION });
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
      const loud = bindPorts({ PICKLE_DATABASE: ':memory:' });
      loud.logger.warn('disk-low', { free: 3 });
      const quiet = bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent' });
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
