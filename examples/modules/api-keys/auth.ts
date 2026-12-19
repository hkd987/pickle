// Signs machines in with an API key in the X-Api-Key header, looked up in a table of the service's
// own Postgres database, where an operator issues and revokes keys. Only each key's SHA-256 is
// stored, so a copy of the table signs nobody in. A request with no X-Api-Key goes to the sign-in
// bound before this one, so people keep signing in as they did.
//
//   CREATE TABLE api_keys (key_sha256 text PRIMARY KEY, subject text NOT NULL,
//     roles text NOT NULL DEFAULT '', revoked_at timestamptz);
//
// A key's roles are its `roles`, separated by spaces. The database is the store's own:
// PICKLE_DATABASE_URL, read through the secrets port.
import type { Adapters, Auth, Settings } from '@pickle/runtime';
import { SQL } from 'bun';

export function auth(settings: Settings, bound: Adapters): Auth {
  const url = bound.secrets.get('PICKLE_DATABASE_URL') ?? settings['PICKLE_DATABASE_URL'];
  if (url === undefined || url.length === 0) {
    throw new Error('API keys are kept in Postgres: set PICKLE_DATABASE_URL.');
  }
  const db = new SQL({ url, max: 4 });
  return {
    async authenticate(authorization, request) {
      const key = request?.headers.get('x-api-key');
      if (key === null || key === undefined) {
        return bound.auth.authenticate(authorization, request);
      }
      const hash = new Bun.CryptoHasher('sha256').update(key).digest('hex');
      const rows: unknown = await db`SELECT subject, roles FROM api_keys WHERE key_sha256 = ${hash} AND revoked_at IS NULL`;
      const row: unknown = Array.isArray(rows) ? rows[0] : undefined;
      if (typeof row !== 'object' || row === null || !('subject' in row) || typeof row.subject !== 'string') {
        return undefined;
      }
      const roles = 'roles' in row && typeof row.roles === 'string' ? row.roles.split(' ').filter((r) => r.length > 0) : [];
      return { subject: row.subject, ...(roles.length === 0 ? {} : { roles }) };
    },
  };
}
