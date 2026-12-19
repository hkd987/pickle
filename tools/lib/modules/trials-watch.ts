// The modules that watch requests and changes: Prometheus scraping the service's metrics, request
// spans in OpenTelemetry, a rate limit counted in Redis, changes published on NATS, and an audit
// table in Postgres.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { JsonValue } from '../../../packages/runtime/src/json.ts';
import type { Kit, Service, Started, Trial } from './kit.ts';
import { call, field, freePort, items, listening, need, parsed, waitFor } from './kit.ts';
import { receiverNeeds, startReceiver } from './otlp.ts';

/** Creates a todo as ada and gives its id. */
async function created(kit: Kit, service: Service, title: string, extra: Record<string, string> = {}): Promise<number> {
  const answer = await call(`${service.url}/todos`, { method: 'POST', token: 'tok-ada', body: { title }, headers: extra });
  kit.check(answer.status === 201, `POST /todos answered ${answer.status}: ${JSON.stringify(answer.body)}`);
  const id = typeof answer.body === 'object' && answer.body !== null && 'id' in answer.body ? answer.body.id : undefined;
  return typeof id === 'number' ? id : 0;
}

/** Asks Prometheus for an instant query and gives the first sample's value. */
async function sample(prometheus: string, query: string): Promise<string | undefined> {
  const answer = parsed(await (await fetch(`${prometheus}/api/v1/query?query=${encodeURIComponent(query)}`)).text());
  const [first] = items(answer, 'data', 'result');
  const [, value] = items(first, 'value');
  return typeof value === 'string' ? value : undefined;
}

const prometheus: Trial = {
  module: 'prometheus-metrics',
  port: 'requests',
  server: 'Prometheus, scraping every second',
  needs: ['prometheus', 'promtool'],
  async run(kit) {
    const token = crypto.randomUUID();
    const service = await kit.serve({ ...kit.plain, METRICS_TOKEN: token });
    await created(kit, service, 'Counted');
    await call(`${service.url}/todos/999999`, { token: 'tok-ada' });
    await call(`${service.url}/no/such/path`, { token: 'tok-ada' });
    await call(`${service.url}/todos`);
    const unscraped = await fetch(`${service.url}/metrics`);
    kit.check(unscraped.status === 401, `a scrape with no token answered ${unscraped.status}`);
    const exposition = await (await fetch(`${service.url}/metrics`, { headers: { authorization: `Bearer ${token}` } })).text();
    await writeFile(join(kit.dir, 'metrics.txt'), exposition);
    const lint = Bun.spawn([need('promtool'), 'check', 'metrics'], { stdin: Bun.file(join(kit.dir, 'metrics.txt')), stdout: 'pipe', stderr: 'pipe' });
    const linted = (await lint.exited) === 0;
    kit.check(linted, `promtool refused the metrics: ${await new Response(lint.stderr).text()}${await new Response(lint.stdout).text()}`);
    const port = await freePort();
    const config = join(kit.dir, 'prometheus.yml');
    await writeFile(config, `global:\n  scrape_interval: 1s\nscrape_configs:\n  - job_name: todos\n    authorization:\n      credentials: ${token}\n    static_configs:\n      - targets: ['127.0.0.1:${service.port}']\n`);
    const address = `http://127.0.0.1:${port}`;
    await kit.start([need('prometheus'), `--config.file=${config}`, `--storage.tsdb.path=${join(kit.dir, 'tsdb')}`, `--web.listen-address=127.0.0.1:${port}`], { ready: async () => (await fetch(`${address}/-/ready`)).ok });
    const created201 = 'pickle_requests_total{route="POST /todos",status="201"}';
    await waitFor(async () => (await sample(address, created201)) === '1', 15_000, 'the scraped count').catch(() => undefined);
    kit.check((await sample(address, 'up{job="todos"}')) === '1', 'Prometheus does not see the service up');
    kit.check((await sample(address, created201)) === '1', `Prometheus holds ${String(await sample(address, created201))} for ${created201}`);
    kit.check((await sample(address, 'pickle_requests_total{route="GET /todos/:id",status="404"}')) === '1', 'the 404 for a missing todo is not counted under its route');
    kit.check((await sample(address, 'pickle_requests_total{route="unmatched"}')) === '1', 'the unmatched path is not counted as "unmatched"');
    const totals = exposition.split('\n').filter((l) => l.startsWith('pickle_requests_total{'));
    // Two: this trial's request with no token, and the one kit.serve sends to see the service is up.
    kit.check((await sample(address, 'pickle_requests_total{route="GET /todos",status="401"}')) === '2', `the requests with no token are not counted as 401: ${totals.join(' | ')}`);
    kit.note(`promtool passed the exposition; Prometheus scraped ${exposition.split('\n').length} lines with the token`);
  },
};

const traces: Trial = {
  module: 'otel-traces',
  port: 'requests',
  server: 'OpenTelemetry (OTLP/HTTP JSON traces)',
  needs: receiverNeeds(),
  async run(kit) {
    const receiver = await startReceiver(kit);
    const service = await kit.serve({ ...kit.plain, OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint });
    const traceId = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex');
    const parent = Buffer.from(crypto.getRandomValues(new Uint8Array(8))).toString('hex');
    const id = await created(kit, service, 'Traced', { traceparent: `00-${traceId}-${parent}-01` });
    await call(`${service.url}/todos/${id}`, { token: 'tok-ada' });
    const spans = async (): Promise<readonly JsonValue[]> =>
      (await receiver.taken('traces')).flatMap((r) => items(r, 'resourceSpans')).flatMap((r) => items(r, 'scopeSpans')).flatMap((s) => items(s, 'spans'));
    await waitFor(async () => (await spans()).length >= 2, 5000, 'two spans').catch(() => undefined);
    const all = await spans();
    const joined = all.find((s) => field(s, 'traceId') === traceId);
    const text = JSON.stringify(joined ?? null);
    kit.check(field(joined, 'parentSpanId') === parent && field(joined, 'name') === 'POST /todos', `no span joined the caller's trace: ${JSON.stringify(all)}`);
    kit.check(text.includes('{"key":"http.response.status_code","value":{"intValue":"201"}}') && text.includes('{"key":"enduser.id","value":{"stringValue":"ada"}}'), `the span lacks its status or caller: ${text}`);
    const read = all.find((s) => field(s, 'name') === 'GET /todos/:id');
    kit.check(read !== undefined && field(read, 'traceId') !== traceId && field(read, 'parentSpanId') === undefined, `the read without a traceparent did not start a trace of its own: ${JSON.stringify(read ?? null)}`);
    kit.check((await receiver.refused()).length === 0, `the receiver refused: ${(await receiver.refused()).join('; ')}`);
    await receiver.stop();
    const started = Date.now();
    await created(kit, service, 'Traced to nobody');
    const ms = Date.now() - started;
    await waitFor(() => Promise.resolve(service.output().includes('"traces-dropped"')), 5000, 'the dropped spans').catch(() => undefined);
    kit.check(ms < 1000 && service.output().includes('"traces-dropped"'), `with the receiver stopped, a request took ${ms} ms and the drop was ${service.output().includes('"traces-dropped"') ? '' : 'not '}logged`);
    kit.note(`checked by ${receiver.what}; ${all.length} spans; with the receiver stopped, spans are dropped and logged`);
  },
};

const redis: Trial = {
  module: 'redis-rate-limit',
  port: 'requests',
  server: 'Redis',
  needs: ['redis-server'],
  async run(kit) {
    const port = await freePort();
    const redisServer = (): Promise<Started> => kit.start([need('redis-server'), '--port', String(port), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no'], { ready: () => listening(port) });
    const server = await redisServer();
    const service = await kit.serve({ ...kit.plain, REDIS_URL: `redis://127.0.0.1:${port}`, RATE_LIMIT: '3', RATE_WINDOW_SECONDS: '3600' });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      statuses.push((await call(`${service.url}/todos`, { token: 'tok-ada' })).status);
    }
    kit.check(JSON.stringify(statuses) === '[200,200,200,429]', `ada's four reads answered ${JSON.stringify(statuses)}, not three then 429`);
    const limited = await call(`${service.url}/todos`, { token: 'tok-ada' });
    kit.check(limited.status === 429 && Number(limited.headers.get('retry-after')) > 0 && limited.headers.get('x-request-id') !== null, `the limited answer lacks retry-after or its request id: ${limited.status}`);
    kit.check((await call(`${service.url}/todos`, { token: 'tok-bo' })).status === 200, "bo was limited by ada's requests");
    await server.stop();
    const started = Date.now();
    const down = await fetch(`${service.url}/todos`, { headers: { authorization: 'Bearer tok-bo' }, signal: AbortSignal.timeout(20_000) }).then(
      (r) => r.status,
      () => 0,
    );
    const ms = Date.now() - started;
    kit.check(down === 200 && ms < 2000, `with Redis down, a read answered ${down === 0 ? 'nothing within 20 s' : `${down} after ${ms} ms`}`);
    kit.check(service.output().includes('"rate-limit-unavailable"'), 'the service did not log that it is not limiting');
    await redisServer();
    await Bun.sleep(1200);
    await call(`${service.url}/todos`, { token: 'tok-bo' });
    const back = await waitFor(async () => (await call(`${service.url}/todos`, { token: 'tok-bo' })).status === 429, 10_000, 'the limit').then(
      () => 'limits again',
      () => 'never limits again',
    );
    kit.check(back === 'limits again', 'once Redis was back, the service never limited bo');
    kit.note(`three then 429 for ada, bo unaffected; with Redis down the read answered ${down} in ${ms} ms; with Redis back, the service ${back}`);
  },
};

/** Subscribes to a NATS subject over the plain-text protocol, keeping every message's payload. */
async function subscribe(port: number, subject: string): Promise<{ readonly messages: () => readonly JsonValue[]; readonly close: () => void }> {
  let seen = '';
  const socket = await Bun.connect({
    hostname: '127.0.0.1',
    port,
    socket: {
      data: (_s, chunk) => {
        seen += chunk.toString();
      },
    },
  });
  socket.write(`CONNECT {"verbose":false}\r\nSUB ${subject} 1\r\nPING\r\n`);
  await waitFor(() => Promise.resolve(seen.includes('PONG')), 5000, 'the NATS subscription');
  const messages = (): readonly JsonValue[] =>
    [...seen.matchAll(/MSG \S+ 1 (\d+)\r\n/gu)].map((m) => parsed(seen.slice(m.index + m[0].length, m.index + m[0].length + Number(m[1]))));
  return { messages, close: () => socket.end() };
}

const nats: Trial = {
  module: 'nats-events',
  port: 'events',
  server: 'NATS, with the nats client from npm',
  needs: ['nats-server'],
  async run(kit) {
    const port = await freePort();
    const server = await kit.start([need('nats-server'), '-a', '127.0.0.1', '-p', String(port)], { ready: () => listening(port) });
    const subscriber = await subscribe(port, 'pickle.todos.>');
    const service = await kit.serve({ ...kit.plain, NATS_URL: `nats://127.0.0.1:${port}` });
    const id = await created(kit, service, 'Published');
    const moved = await call(`${service.url}/todos/${id}/status`, { method: 'POST', token: 'tok-ada', body: { to: 'done' } });
    kit.check(moved.status === 200, `moving the todo answered ${moved.status}`);
    const refused = await call(`${service.url}/todos`, { method: 'POST', token: 'tok-ada', body: {} });
    kit.check(refused.status === 400, `a todo with no title answered ${refused.status}`);
    await waitFor(() => Promise.resolve(subscriber.messages().some((m) => field(m, 'table') === 'notice')), 5000, 'the notice').catch(() => undefined);
    const messages = subscriber.messages();
    subscriber.close();
    const todo = messages.filter((m) => field(m, 'table') === 'todo');
    kit.check(JSON.stringify(todo.map((m) => [field(m, 'change'), field(m, 'id'), field(m, 'subject')])) === JSON.stringify([['created', id, 'ada'], ['updated', id, 'ada']]), `the todo's messages were ${JSON.stringify(todo)}`);
    kit.check(field(field(todo[1], 'values'), 'status') === 'done', `the update did not carry the new status: ${JSON.stringify(todo[1] ?? null)}`);
    await server.stop();
    const started = Date.now();
    const away = await fetch(`${service.url}/todos`, { method: 'POST', headers: { authorization: 'Bearer tok-ada', 'content-type': 'application/json' }, body: '{"title":"NATS is away"}', signal: AbortSignal.timeout(20_000) }).then(
      (r) => r.status,
      () => 0,
    );
    const ms = Date.now() - started;
    kit.check(away === 201 && ms < 1000, `with NATS stopped, a new todo answered ${away === 0 ? 'nothing within 20 s' : `${away} after ${ms} ms`}`);
    kit.check(service.output().includes('"events-failed"'), 'with NATS stopped, the service did not log the changes it could not tell');
    kit.note(`with NATS stopped, a new todo answered ${away} in ${ms} ms`);
    kit.note(`${messages.length} messages: ${messages.map((m) => `${JSON.stringify(field(m, 'table') ?? null)}.${JSON.stringify(field(m, 'change') ?? null)}`).join(', ')}; the refused request published nothing`);
  },
};

const audit: Trial = {
  module: 'audit-table',
  port: 'events',
  server: 'Postgres (the audit_log table)',
  needs: [],
  async run(kit) {
    const service = await kit.serve(kit.plain);
    const id = await created(kit, service, 'Audited');
    await call(`${service.url}/todos/${id}/status`, { method: 'POST', token: 'tok-ada', body: { to: 'done' } });
    await call(`${service.url}/todos`, { method: 'POST', token: 'tok-ada', body: {} });
    const rows = await kit.sql.unsafe<{ subject: string | null; record_table: string; record_id: string; change: string; title: string | null; status: string | null }[]>(
      "SELECT subject, record_table, record_id::text AS record_id, change, record_values->>'title' AS title, record_values->>'status' AS status FROM audit_log WHERE record_table = 'todo' ORDER BY id",
    );
    const seen = rows.map((r) => [r.subject, r.record_id, r.change, r.title, r.status]);
    const wanted = [
      ['ada', String(id), 'created', 'Audited', 'open'],
      ['ada', String(id), 'updated', null, 'done'],
    ];
    kit.check(JSON.stringify(seen) === JSON.stringify(wanted), `audit_log holds ${JSON.stringify(seen)}, not ${JSON.stringify(wanted)}`);
    const kinds = await kit.sql.unsafe<{ kind: string }[]>("SELECT DISTINCT jsonb_typeof(record_values) AS kind FROM audit_log");
    kit.check(kinds.length === 1 && kinds[0]?.kind === 'object', `record_values are stored as ${JSON.stringify(kinds)}, not JSON objects`);
    kit.note(`audit_log holds ${rows.length} rows for the todo, as JSON objects; the refused request left none`);
  },
};

export const WATCH_TRIALS: readonly Trial[] = [prometheus, traces, redis, nats, audit];
