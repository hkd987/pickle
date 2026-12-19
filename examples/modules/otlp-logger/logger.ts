// Sends the service's log as OpenTelemetry log records, over OTLP/HTTP with JSON, to a collector:
// the OpenTelemetry Collector, Grafana Alloy, Datadog's or Honeycomb's endpoint. Each line becomes
// a record whose body is the event and whose attributes are its fields. Records are sent in
// batches, at most a fifth of a second late; when the collector cannot be reached, the batch is
// written to stderr instead.
//
// Settings: OTEL_EXPORTER_OTLP_ENDPOINT, the collector's base address (default
// http://127.0.0.1:4318), and OTEL_SERVICE_NAME (default todos).
import type { Basics, LogFields, Logger, Settings } from '@pickle/runtime';

const FLUSH_MS = 200;

/** An OTLP AnyValue. */
type AnyValue =
  | { readonly stringValue: string }
  | { readonly boolValue: boolean }
  | { readonly intValue: string }
  | { readonly doubleValue: number }
  | { readonly arrayValue: { readonly values: readonly AnyValue[] } }
  | { readonly kvlistValue: { readonly values: readonly KeyValue[] } }
  | Record<string, never>;

interface KeyValue {
  readonly key: string;
  readonly value: AnyValue;
}

function anyValue(value: unknown): AnyValue {
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (typeof value === 'boolean') {
    return { boolValue: value };
  }
  if (typeof value === 'number') {
    // OTLP's JSON writes a 64-bit integer as a string.
    return Number.isSafeInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(anyValue) } };
  }
  if (typeof value === 'object' && value !== null) {
    return { kvlistValue: { values: attributes(Object.entries(value)) } };
  }
  return {};
}

function attributes(entries: readonly (readonly [string, unknown])[]): readonly KeyValue[] {
  return entries.map(([key, value]) => ({ key, value: anyValue(value) }));
}

const SEVERITY = { info: [9, 'INFO'], warn: [13, 'WARN'], error: [17, 'ERROR'] } as const;

export function logger(settings: Settings, bound: Basics): Logger {
  const endpoint = settings['OTEL_EXPORTER_OTLP_ENDPOINT'] ?? 'http://127.0.0.1:4318';
  const resource = { attributes: attributes([['service.name', settings['OTEL_SERVICE_NAME'] ?? 'todos']]) };
  let records: unknown[] = [];

  const flush = async (): Promise<void> => {
    if (records.length === 0) {
      return;
    }
    const logRecords = records;
    records = [];
    const body = { resourceLogs: [{ resource, scopeLogs: [{ scope: { name: 'pickle' }, logRecords }] }] };
    try {
      const response = await fetch(`${endpoint}/v1/logs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) {
        throw new Error(`The collector answered ${response.status}`);
      }
    } catch {
      process.stderr.write(`${JSON.stringify(body)}\n`);
    }
  };
  setInterval(() => void flush(), FLUSH_MS).unref();
  process.on('beforeExit', () => void flush());

  const log =
    (level: keyof typeof SEVERITY) =>
    (event: string, fields: LogFields = {}): void => {
      const [severityNumber, severityText] = SEVERITY[level];
      const nanos = (BigInt(Math.round(bound.clock.now())) * 1_000_000n).toString();
      records.push({ timeUnixNano: nanos, observedTimeUnixNano: nanos, severityNumber, severityText, body: { stringValue: event }, attributes: attributes(Object.entries(fields)) });
    };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}
