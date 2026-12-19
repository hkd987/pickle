// Sends the service's log to Fluentd's HTTP input (in_http), which forwards it wherever the
// company's log pipeline goes: Elasticsearch, S3, Loki, Splunk. Lines are sent in batches, at most
// a fifth of a second late; when Fluentd cannot be reached, the batch is written to stderr instead,
// so no line is lost.
//
// Settings: FLUENTD_URL, the input's address (default http://127.0.0.1:9880), and FLUENTD_TAG, the
// tag Fluentd routes on (default pickle.<service>).
import type { Basics, LogFields, Logger, Settings } from '@pickle/runtime';

const FLUSH_MS = 200;
const MAX_BATCH = 500;

export function logger(settings: Settings, bound: Basics): Logger {
  const url = settings['FLUENTD_URL'] ?? 'http://127.0.0.1:9880';
  const tag = settings['FLUENTD_TAG'] ?? 'pickle.todos';
  let batch: Record<string, unknown>[] = [];

  const flush = async (): Promise<void> => {
    if (batch.length === 0) {
      return;
    }
    const sending = batch;
    batch = [];
    try {
      const response = await fetch(`${url}/${tag}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sending) });
      if (!response.ok) {
        throw new Error(`Fluentd answered ${response.status}`);
      }
    } catch {
      for (const line of sending) {
        process.stderr.write(`${JSON.stringify(line)}\n`);
      }
    }
  };
  setInterval(() => void flush(), FLUSH_MS).unref();
  process.on('beforeExit', () => void flush());

  const log =
    (level: 'info' | 'warn' | 'error') =>
    (event: string, fields: LogFields = {}): void => {
      // Fluentd keeps the record as given; the time is in seconds, as its own records hold it.
      batch.push({ ...fields, time: bound.clock.now() / 1000, level, event });
      if (batch.length >= MAX_BATCH) {
        void flush();
      }
    };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}
