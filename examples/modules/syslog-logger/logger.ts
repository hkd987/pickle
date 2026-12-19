// Sends the service's log to a syslog server, such as rsyslog or syslog-ng, as RFC 5424 messages
// over UDP: what many companies' log collection still starts from. Each event is the message id,
// the request id travels as structured data, and the fields are the message, as JSON. Over UDP a
// line the server does not take is lost, and the service carries on.
//
// Settings: SYSLOG_HOST (default 127.0.0.1), SYSLOG_PORT (default 514), SYSLOG_APP_NAME (default
// todos) and SYSLOG_FACILITY, a number (default 16, local0).
import type { Basics, LogFields, Logger, Settings } from '@pickle/runtime';
import { hostname } from 'node:os';

/** RFC 5424's severities. */
const SEVERITY = { error: 3, warn: 4, info: 6 } as const;

/** A header field: printable US-ASCII without spaces, at most `max` characters, or `-` when empty. */
function headerField(text: string, max: number): string {
  const kept = text.replace(/[^\x21-\x7e]/gu, '_').slice(0, max);
  return kept.length === 0 ? '-' : kept;
}

/** A structured-data value, escaped as RFC 5424 asks. */
function sdValue(text: string): string {
  return text.replace(/[\\"\]]/gu, (c) => `\\${c}`);
}

export async function logger(settings: Settings, bound: Basics): Promise<Logger> {
  const host = settings['SYSLOG_HOST'] ?? '127.0.0.1';
  const port = Number(settings['SYSLOG_PORT'] ?? '514');
  const app = headerField(settings['SYSLOG_APP_NAME'] ?? 'todos', 48);
  const facility = Number(settings['SYSLOG_FACILITY'] ?? '16');
  const machine = headerField(hostname(), 255);
  // UDP promises no delivery: when the server is down, the system reports each refused datagram as
  // an error on the socket. Unhandled, that error would stop the service; a lost line must not.
  const socket = await Bun.udpSocket({ socket: { error: () => undefined } });

  const log =
    (level: keyof typeof SEVERITY) =>
    (event: string, fields: LogFields = {}): void => {
      const { requestId, ...rest } = fields;
      const data = typeof requestId === 'string' ? `[pickle@32473 requestId="${sdValue(requestId)}"]` : '-';
      const time = new Date(bound.clock.now()).toISOString();
      const line = `<${facility * 8 + SEVERITY[level]}>1 ${time} ${machine} ${app} ${process.pid} ${headerField(event, 32)} ${data} ${JSON.stringify(rest)}`;
      socket.send(line, port, host);
    };
  return { info: log('info'), warn: log('warn'), error: log('error') };
}
