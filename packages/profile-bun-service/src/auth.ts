import { createHash, timingSafeEqual } from 'node:crypto';
import type { Auth, Principal } from '@pickle/runtime';

function digest(text: string): Buffer {
  return createHash('sha256').update(text).digest();
}

interface Entry {
  readonly principal: Principal;
  readonly token: Buffer;
}

/** The caller a token's name gives: `name`, or `name:lead+member` with the roles they hold. */
function principalOf(name: string): Principal | undefined {
  const colon = name.indexOf(':');
  const subject = (colon < 0 ? name : name.slice(0, colon)).trim();
  const roles = colon < 0 ? [] : name.slice(colon + 1).split('+').map((role) => role.trim()).filter((role) => role.length > 0);
  if (subject.length === 0) {
    return undefined;
  }
  return roles.length === 0 ? { subject } : { subject, roles };
}

/**
 * Bearer tokens from PICKLE_API_TOKENS: `name=token` pairs separated by commas, where a name may
 * list the caller's roles, as in `ada:lead+member=token`. Tokens are compared by digest in constant
 * time. With no tokens configured, nobody is signed in.
 */
export function tokenAuth(setting: string | undefined): Auth {
  const entries: Entry[] = [];
  for (const pair of (setting ?? '').split(',')) {
    const trimmed = pair.trim();
    const at = trimmed.indexOf('=');
    const principal = principalOf(trimmed.slice(0, Math.max(at, 0)));
    if (at > 0 && at < trimmed.length - 1 && principal !== undefined) {
      entries.push({ principal, token: digest(trimmed.slice(at + 1)) });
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
          found = entry.principal;
        }
      }
      return Promise.resolve(found);
    },
  };
}
