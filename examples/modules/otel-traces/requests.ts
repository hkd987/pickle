// Traces each request as an OpenTelemetry server span, sent over OTLP/HTTP with JSON to a
// collector: the OpenTelemetry Collector, Jaeger, Tempo, Honeycomb or Datadog. A request that
// carries a W3C `traceparent` joins its caller's trace, so a call through several services is one
// trace. The span is named after the route, and holds the method, path, status and caller. Spans
// are sent in batches, at most half a second late; a batch the collector does not take is dropped
// and logged, since a trace is not worth slowing requests for.
//
// Settings: OTEL_EXPORTER_OTLP_ENDPOINT, the collector's base address (default
// http://127.0.0.1:4318), and OTEL_SERVICE_NAME (default todos).
import type { Adapters, Incoming, RequestOutcome, Requests, Settings } from '@pickle/runtime';

const FLUSH_MS = 500;
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/u;

function hex(bytes: number): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('hex');
}

function attribute(key: string, value: string | number): { readonly key: string; readonly value: Record<string, string> } {
  return { key, value: typeof value === 'number' ? { intValue: String(value) } : { stringValue: value } };
}

export function requests(settings: Settings, bound: Adapters): Requests {
  const endpoint = settings['OTEL_EXPORTER_OTLP_ENDPOINT'] ?? 'http://127.0.0.1:4318';
  const resource = { attributes: [attribute('service.name', settings['OTEL_SERVICE_NAME'] ?? 'todos')] };
  let spans: unknown[] = [];

  const flush = async (): Promise<void> => {
    if (spans.length === 0) {
      return;
    }
    const sending = spans;
    spans = [];
    const body = { resourceSpans: [{ resource, scopeSpans: [{ scope: { name: 'pickle' }, spans: sending }] }] };
    try {
      const response = await fetch(`${endpoint}/v1/traces`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) {
        throw new Error(`The collector answered ${response.status}`);
      }
    } catch (error) {
      bound.logger.warn('traces-dropped', { spans: sending.length, message: error instanceof Error ? error.message : String(error) });
    }
  };
  setInterval(() => void flush(), FLUSH_MS).unref();

  return {
    admit: () => Promise.resolve(undefined),
    done(request: Incoming, outcome: RequestOutcome) {
      const parent = TRACEPARENT.exec(request.headers.get('traceparent') ?? '');
      const end = BigInt(Math.round(bound.clock.now())) * 1_000_000n;
      const start = end - BigInt(Math.round(outcome.ms * 1_000_000));
      spans.push({
        traceId: parent?.[1] ?? hex(16),
        spanId: hex(8),
        ...(parent === null ? {} : { parentSpanId: parent[2] }),
        name: request.route ?? `${request.method} unmatched`,
        kind: 2,
        startTimeUnixNano: start.toString(),
        endTimeUnixNano: end.toString(),
        attributes: [
          attribute('http.request.method', request.method),
          attribute('url.path', request.path),
          ...(request.route === undefined ? [] : [attribute('http.route', request.route.slice(request.route.indexOf(' ') + 1))]),
          attribute('http.response.status_code', outcome.status),
          attribute('pickle.request_id', request.requestId),
          ...(outcome.subject === undefined ? [] : [attribute('enduser.id', outcome.subject)]),
        ],
        status: { code: outcome.status >= 500 ? 2 : 0 },
      });
    },
  };
}
