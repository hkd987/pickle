import { createHash, timingSafeEqual } from 'node:crypto';
import type { Auth, Principal } from '@pickle/runtime';

function digest(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

interface Entry {
  readonly subject: string;
  readonly token: Buffer;
}

/**
 * Bearer tokens from PICKLE_API_TOKENS: `name=token` pairs separated by commas. Tokens are compared
 * by digest in constant time. With no tokens configured, nobody is signed in.
 */
export function tokenAuth(setting: string | undefined): Auth {
  const entries: Entry[] = [];
  for (const pair of (setting ?? '').split(',')) {
    const trimmed = pair.trim();
    const at = trimmed.indexOf('=');
    if (at > 0 && at < trimmed.length - 1) {
      entries.push({ subject: trimmed.slice(0, at), token: digest(trimmed.slice(at + 1)) });
    }
  }
  return {
    authenticate(authorization: string | undefined): Promise<Principal | undefined> {
      // RFC 9110: the scheme name is case-insensitive; the token is not.
      const presented = /^bearer (\S+)$/iu.exec(authorization ?? '')?.[1];
      if (presented === undefined) {
        return Promise.resolve(undefined);
      }
      const given = digest(presented);
      let found: Principal | undefined;
      for (const entry of entries) {
        if (timingSafeEqual(entry.token, given)) {
          found = { subject: entry.subject };
        }
      }
      return Promise.resolve(found);
    },
  };
}
