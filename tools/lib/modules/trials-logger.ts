// The logger modules, each checked where its log lands: Fluentd's output, an OpenTelemetry
// Collector's file, the service's own stderr in pino's shape, and rsyslog's file.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { JsonValue } from '../../../packages/runtime/src/json.ts';
import type { Kit, Trial } from './kit.ts';
import { call, field, freePort, items, need, parsed, Unavailable, waitFor } from './kit.ts';
import { receiverNeeds, startReceiver } from './otlp.ts';

/** Creates a todo as ada, checks it was created, and gives the request id the service answered with. */
async function createTodo(kit: Kit, url: string, title: string): Promise<string> {
  const created = await call(`${url}/todos`, { method: 'POST', token: 'tok-ada', body: { title } });
  kit.check(created.status === 201, `POST /todos answered ${created.status}, not 201: ${JSON.stringify(created.body)}`);
  return created.headers.get('x-request-id') ?? '';
}

async function fileText(path: string): Promise<string> {
  const file = Bun.file(path);
  return (await file.exists()) ? file.text() : '';
}

/** Passes the Ruby gem folders on, for a Fluentd installed as a gem outside the system's. */
function rubyEnv(): Record<string, string> {
  return Object.fromEntries(['GEM_HOME', 'GEM_PATH'].flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name] ?? '']])));
}

const fluentd: Trial = {
  module: 'fluentd-logger',
  port: 'logger',
  server: 'Fluentd (in_http)',
  needs: ['fluentd'],
  async run(kit) {
    const port = await freePort();
    const config = join(kit.dir, 'fluent.conf');
    await writeFile(config, `<system>\n  log_level warn\n</system>\n<source>\n  @type http\n  port ${port}\n  bind 127.0.0.1\n</source>\n<match pickle.**>\n  @type stdout\n</match>\n`);
    const server = await kit.start([need('fluentd'), '-c', config, '--no-supervisor'], {
      env: rubyEnv(),
      ready: async () => (await fetch(`http://127.0.0.1:${port}/ready.check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).ok,
    });
    const service = await kit.serve({ ...kit.plain, FLUENTD_URL: `http://127.0.0.1:${port}` });
    const id = await createTodo(kit, service.url, 'Ship logs');
    await waitFor(() => Promise.resolve(server.output().includes(id)), 5000, 'the request line in Fluentd').catch(() => undefined);
    const line = server.output().split('\n').find((l) => l.includes(id) && l.includes('"event":"request"')) ?? '';
    kit.check(line.includes('pickle.todos:') && line.includes('"status":201') && line.includes('"path":"/todos"'), `Fluentd did not output the request line: ${server.output().slice(-1500)}`);
    kit.check(!service.output().includes(id), 'the request line also went to the service stderr');
    await server.stop();
    const later = await createTodo(kit, service.url, 'Fluentd is away');
    await waitFor(() => Promise.resolve(service.output().includes(later)), 5000, 'the line on stderr').catch(() => undefined);
    kit.check(service.output().includes(later), 'with Fluentd stopped, the request line went nowhere');
    kit.note(`Fluentd: ${line.trim().slice(0, 160)}; with Fluentd stopped, lines go to stderr`);
  },
};

const otlpLogs: Trial = {
  module: 'otlp-logger',
  port: 'logger',
  server: 'OpenTelemetry (OTLP/HTTP JSON)',
  needs: receiverNeeds(),
  async run(kit) {
    const receiver = await startReceiver(kit);
    const service = await kit.serve({ ...kit.plain, OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint });
    const id = await createTodo(kit, service.url, 'Ship records');
    const records = async (): Promise<readonly JsonValue[]> =>
      (await receiver.taken('logs')).flatMap((r) => items(r, 'resourceLogs')).flatMap((r) => items(r, 'scopeLogs')).flatMap((s) => items(s, 'logRecords'));
    const isRequest = (r: JsonValue): boolean => JSON.stringify(r).includes(id) && JSON.stringify(field(r, 'body')) === '{"stringValue":"request"}';
    await waitFor(async () => (await records()).some(isRequest), 5000, 'the request record').catch(() => undefined);
    const record = (await records()).find(isRequest);
    const text = JSON.stringify(record ?? null);
    kit.check(record !== undefined, `the receiver took no record of the request; refused: ${(await receiver.refused()).join('; ')}`);
    kit.check(field(record, 'severityText') === 'INFO' && text.includes('{"key":"status","value":{"intValue":"201"}}'), `the record lacks its severity or status: ${text}`);
    kit.check((await receiver.refused()).length === 0, `the receiver refused: ${(await receiver.refused()).join('; ')}`);
    await receiver.stop();
    const later = await createTodo(kit, service.url, 'Collector is away');
    await waitFor(() => Promise.resolve(service.output().includes(later)), 5000, 'the record on stderr').catch(() => undefined);
    kit.check(service.output().includes(later), 'with the receiver stopped, the record went nowhere');
    kit.note(`checked by ${receiver.what}; ${(await records()).length} records, the request's: ${text.slice(0, 180)}; with the receiver stopped, records go to stderr`);
  },
};

const pino: Trial = {
  module: 'pino-logger',
  port: 'logger',
  server: 'pino, from npm',
  needs: [],
  async run(kit) {
    const service = await kit.serve(kit.plain);
    const id = await createTodo(kit, service.url, 'Log with pino');
    await waitFor(() => Promise.resolve(service.output().includes(id)), 3000, 'the request line').catch(() => undefined);
    const line = service.output().split('\n').find((l) => l.includes(id)) ?? '';
    const logged = line.length === 0 ? {} : parsed(line);
    const ok = field(logged, 'level') === 30 && field(logged, 'msg') === 'request' && typeof field(logged, 'hostname') === 'string' && field(logged, 'status') === 201;
    kit.check(ok, `no pino line for the request: ${service.output().slice(-1500)}`);
    kit.note(`pino: ${line.slice(0, 160)}`);
  },
};

const syslog: Trial = {
  module: 'syslog-logger',
  port: 'logger',
  server: 'rsyslog (imudp, RFC 5424)',
  needs: ['rsyslogd'],
  async run(kit) {
    const port = await freePort();
    const out = join(kit.dir, 'syslog.out');
    const config = join(kit.dir, 'rsyslog.conf');
    await writeFile(
      config,
      [
        `global(workDirectory="${kit.dir}")`,
        'module(load="imudp")',
        `input(type="imudp" address="127.0.0.1" port="${port}")`,
        'template(name="fields" type="string" string="%app-name%|%msgid%|%structured-data%|%msg%\\n")',
        `*.* action(type="omfile" file="${out}" template="fields")`,
        '',
      ].join('\n'),
    );
    // Until rsyslog listens, the probe's datagrams are refused, which is what it waits through.
    const probe = await Bun.udpSocket({ socket: { error: () => undefined } });
    const server = await kit
      .start([need('rsyslogd'), '-n', '-f', config, '-i', join(kit.dir, 'rsyslog.pid')], {
        ready: async () => {
          probe.send('<14>1 - - probe - - - ready', port, '127.0.0.1');
          return (await fileText(out)).includes('ready');
        },
      })
      .catch((error: unknown) => {
        // Ubuntu's AppArmor profile lets the system rsyslogd read only its own configuration.
        if (error instanceof Error && error.message.includes('could not open config file')) {
          throw new Unavailable('rsyslogd may not read a configuration of its own here (on Ubuntu, AppArmor confines it)');
        }
        throw error;
      })
      .finally(() => {
        probe.close();
      });
    const service = await kit.serve({ ...kit.plain, SYSLOG_PORT: String(port) });
    const id = await createTodo(kit, service.url, 'Send to syslog');
    await waitFor(async () => (await fileText(out)).includes(id), 5000, 'the request message').catch(() => undefined);
    const line = (await fileText(out)).split('\n').find((l) => l.includes(id)) ?? '';
    kit.check(line.startsWith(`todos|request|[pickle@32473 requestId="${id}"]|`) && line.includes('"status":201'), `rsyslog did not keep the request message as RFC 5424: ${(await fileText(out)).slice(-1500)}`);
    await server.stop();
    await createTodo(kit, service.url, 'Logged to nobody');
    await Bun.sleep(300);
    kit.check((await call(`${service.url}/todos`, { token: 'tok-ada' })).status === 200, `with rsyslog stopped the service no longer answers: ${service.output().slice(-800)}`);
    kit.note(`rsyslog: ${line.slice(0, 160)}; with rsyslog stopped the service still answers`);
  },
};

export const LOGGER_TRIALS: readonly Trial[] = [fluentd, otlpLogs, pino, syslog];
