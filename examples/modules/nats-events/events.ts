// Tells other services about every record the service changes, by publishing each change to NATS
// once its transaction has committed, with NATS's own client from npm. A change to a todo is
// published on `pickle.todos.todo.created` (or `updated`, `removed`) as JSON: the table, the
// record's id, the values written and the subject they belong to. Subscribers pick the subjects
// they want, such as `pickle.todos.>` for everything. NATS delivers at most once: a change that
// must reach another service belongs in a queue job, which commits with the change itself.
//
// Settings: NATS_URL (default nats://127.0.0.1:4222), NATS_PREFIX (default pickle.todos), and
// NATS_FLUSH_TIMEOUT_MS, how long a request waits for NATS to confirm its changes (default 500).
import type { Adapters, Events, Settings } from '@pickle/runtime';
import { connect, JSONCodec } from 'nats';

export async function events(settings: Settings, bound: Adapters): Promise<Events> {
  const prefix = settings['NATS_PREFIX'] ?? 'pickle.todos';
  const waitMs = Number(settings['NATS_FLUSH_TIMEOUT_MS'] ?? '500');
  const nc = await connect({ servers: settings['NATS_URL'] ?? 'nats://127.0.0.1:4222', name: prefix });
  const codec = JSONCodec();
  bound.logger.info('events-connected', { server: nc.getServer() });
  return {
    async committed(changes) {
      for (const change of changes) {
        nc.publish(`${prefix}.${change.table}.${change.change}`, codec.encode(change));
      }
      // The request waits until the server has every change, so a caller that reads the stream
      // right after its answer finds them; but never long, as NATS may be away. The client keeps
      // what it could not send and sends it if NATS comes back while it is still reconnecting.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`NATS did not confirm ${changes.length} changes within ${waitMs} ms`)), waitMs);
      });
      try {
        await Promise.race([nc.flush(), late]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
