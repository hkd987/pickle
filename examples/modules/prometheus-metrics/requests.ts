// Counts the service's requests for Prometheus, and serves them at /metrics in Prometheus's text
// format: how many requests each route answered with each status, and how long they took. A
// request no route matches is counted under the route "unmatched", so a scanner cannot add a
// series per path it tries.
//
// Settings: METRICS_PATH (default /metrics). Secrets: METRICS_TOKEN, when set, a bearer token
// that scrapes must send, so the numbers are not public.
import type { Adapters, Incoming, RequestOutcome, Requests, Settings } from '@pickle/runtime';

/** Seconds, as Prometheus's own client libraries bucket an HTTP server's request durations. */
const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;

interface Histogram {
  readonly counts: number[];
  sum: number;
  count: number;
}

/** A label value, escaped as the text format asks. */
function label(value: string): string {
  return value.replace(/[\\"\n]/gu, (c) => (c === '\n' ? '\\n' : `\\${c}`));
}

export function requests(settings: Settings, bound: Adapters): Requests {
  const path = settings['METRICS_PATH'] ?? '/metrics';
  const token = bound.secrets.get('METRICS_TOKEN');
  const totals = new Map<string, number>();
  const durations = new Map<string, Histogram>();

  const exposition = (): string => {
    const lines = ['# HELP pickle_requests_total Requests answered, by method, route and status.', '# TYPE pickle_requests_total counter'];
    for (const [labels, value] of totals) {
      lines.push(`pickle_requests_total{${labels}} ${value}`);
    }
    lines.push('# HELP pickle_request_duration_seconds How long requests took to answer, by route.', '# TYPE pickle_request_duration_seconds histogram');
    for (const [route, h] of durations) {
      BUCKETS.forEach((le, i) => lines.push(`pickle_request_duration_seconds_bucket{route="${route}",le="${le}"} ${h.counts[i] ?? 0}`));
      lines.push(`pickle_request_duration_seconds_bucket{route="${route}",le="+Inf"} ${h.count}`);
      lines.push(`pickle_request_duration_seconds_sum{route="${route}"} ${h.sum}`, `pickle_request_duration_seconds_count{route="${route}"} ${h.count}`);
    }
    return `${lines.join('\n')}\n`;
  };

  return {
    admit(request: Incoming) {
      if (request.method !== 'GET' || request.path !== path) {
        return Promise.resolve(undefined);
      }
      if (token !== undefined && request.headers.get('authorization') !== `Bearer ${token}`) {
        return Promise.resolve(new Response('Scrapes need the metrics token.\n', { status: 401 }));
      }
      return Promise.resolve(new Response(exposition(), { headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' } }));
    },
    done(request: Incoming, outcome: RequestOutcome) {
      if (request.method === 'GET' && request.path === path) {
        return;
      }
      const route = label(request.route ?? 'unmatched');
      const key = `method="${label(request.method)}",route="${route}",status="${outcome.status}"`;
      totals.set(key, (totals.get(key) ?? 0) + 1);
      const h = durations.get(route) ?? { counts: BUCKETS.map(() => 0), sum: 0, count: 0 };
      const seconds = outcome.ms / 1000;
      BUCKETS.forEach((le, i) => {
        if (seconds <= le) {
          h.counts[i] = (h.counts[i] ?? 0) + 1;
        }
      });
      h.sum += seconds;
      h.count += 1;
      durations.set(route, h);
    },
  };
}
