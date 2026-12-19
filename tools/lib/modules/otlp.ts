// An OTLP/HTTP receiver for the OpenTelemetry trials. With OTELCOL_BIN set, it is a real
// OpenTelemetry Collector whose file exporter keeps what it takes. Otherwise it is
// otlp-receiver.py, which checks each request against the official protobuf definitions; it needs
// OTLP_PYTHON_BIN, a Python with the opentelemetry-proto package.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { JsonValue } from '../../../packages/runtime/src/json.ts';
import type { Kit } from './kit.ts';
import { field, freePort, parsed, program } from './kit.ts';

export interface Receiver {
  readonly endpoint: string;
  /** Which receiver this is, for the report. */
  readonly what: string;
  /** Every export request taken so far for `logs` or `traces`. */
  taken(kind: 'logs' | 'traces'): Promise<readonly JsonValue[]>;
  /** Why each refused request was refused (the Python receiver only). */
  refused(): Promise<readonly string[]>;
  stop(): Promise<void>;
}

/** The programs a trial needs for a receiver: a collector when one is named, else the Python. */
export function receiverNeeds(): readonly string[] {
  return program('otelcol') === undefined ? ['otlp-python'] : ['otelcol'];
}

async function lines(path: string): Promise<readonly JsonValue[]> {
  const file = Bun.file(path);
  const text = (await file.exists()) ? await file.text() : '';
  return text
    .split('\n')
    .filter((l) => l.length > 0)
    .map((l) => parsed(l));
}

const present = (value: JsonValue | undefined): readonly JsonValue[] => (value === undefined ? [] : [value]);

const ready = (port: number) => async (): Promise<boolean> => (await fetch(`http://127.0.0.1:${port}/v1/logs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).ok;

export async function startReceiver(kit: Kit): Promise<Receiver> {
  const port = await freePort();
  const out = join(kit.dir, 'otlp.jsonl');
  const collector = program('otelcol');
  if (collector !== undefined) {
    const config = join(kit.dir, 'otelcol.yaml');
    const pipeline = (kind: string): string => `    ${kind}:\n      receivers: [otlp]\n      exporters: [file]\n`;
    await writeFile(config, `receivers:\n  otlp:\n    protocols:\n      http:\n        endpoint: 127.0.0.1:${port}\nexporters:\n  file:\n    path: ${out}\n    flush_interval: 100ms\nservice:\n  pipelines:\n${pipeline('logs')}${pipeline('traces')}`);
    const server = await kit.start([collector, '--config', config], { ready: ready(port) });
    return {
      stop: () => server.stop(),
      endpoint: `http://127.0.0.1:${port}`,
      what: 'an OpenTelemetry Collector',
      taken: async (kind) => (await lines(out)).filter((l) => field(l, kind === 'logs' ? 'resourceLogs' : 'resourceSpans') !== undefined),
      refused: () => Promise.resolve([]),
    };
  }
  const python = program('otlp-python') ?? 'python3';
  const server = await kit.start([python, '-I', join(import.meta.dir, 'otlp-receiver.py'), String(port), out], { ready: ready(port) });
  return {
    stop: () => server.stop(),
    endpoint: `http://127.0.0.1:${port}`,
    what: 'the official OTLP protobuf definitions (opentelemetry-proto), not a running Collector',
    taken: async (kind) => (await lines(out)).flatMap((l) => (field(l, 'kind') === kind ? present(field(l, 'request')) : [])),
    refused: async () => (await lines(out)).flatMap((l) => present(field(l, 'refused'))).map((r) => JSON.stringify(r)),
  };
}
