// Keeps an audit trail: every record the service creates, updates or removes, who it belonged to
// and when, as a row of an append-only table in the service's own Postgres database. Auditors read
// the table; the service never reads or changes a row once it is written. The row is written once
// the change has committed, so a failed request leaves none.
//
//   CREATE TABLE audit_log (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
//     subject text, record_table text NOT NULL, record_id bigint NOT NULL, change text NOT NULL,
//     record_values jsonb NOT NULL);
//
// The module creates the table when it is missing. The database is the store's own:
// PICKLE_DATABASE_URL, read through the secrets port.
import type { Adapters, Events, Settings } from '@pickle/runtime';
import { SQL } from 'bun';

export async function events(settings: Settings, bound: Adapters): Promise<Events> {
  const url = bound.secrets.get('PICKLE_DATABASE_URL') ?? settings['PICKLE_DATABASE_URL'];
  if (url === undefined || url.length === 0) {
    throw new Error('The audit trail is kept in Postgres: set PICKLE_DATABASE_URL.');
  }
  const db = new SQL({ url, max: 2 });
  await db`CREATE TABLE IF NOT EXISTS audit_log (
    id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), subject text,
    record_table text NOT NULL, record_id bigint NOT NULL, change text NOT NULL, record_values jsonb NOT NULL)`;
  return {
    async committed(changes) {
      const rows = changes.map((c) => ({ subject: c.subject ?? null, record_table: c.table, record_id: c.id, change: c.change, record_values: c.values }));
      await db`INSERT INTO audit_log ${db(rows, 'subject', 'record_table', 'record_id', 'change', 'record_values')}`;
    },
  };
}
