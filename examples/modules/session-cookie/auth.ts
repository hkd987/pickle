// Signs people in with the session cookie a company's web front end already sets: `session`, a
// JSON payload and its HMAC-SHA256 signature, each base64url, joined by a dot. The payload names
// the person (`sub`), their roles (`roles`, optional) and when it expires (`exp`, in seconds). A
// cookie that is forged, altered or expired signs nobody in. A request with no session cookie goes
// to the sign-in bound before this one.
//
// Secrets: SESSION_SECRET, the key the front end signs with.
import type { Adapters, Auth, Principal, Settings } from '@pickle/runtime';
import { createHmac, timingSafeEqual } from 'node:crypto';

function cookie(header: string | null | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) {
      return value.join('=');
    }
  }
  return undefined;
}

function payloadOf(text: string): Principal & { readonly exp: number } {
  const parsed: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('sub' in parsed) || typeof parsed.sub !== 'string' || !('exp' in parsed) || typeof parsed.exp !== 'number') {
    throw new Error('not a session');
  }
  const roles = 'roles' in parsed && Array.isArray(parsed.roles) ? parsed.roles.filter((r): r is string => typeof r === 'string') : [];
  return { subject: parsed.sub, exp: parsed.exp, ...(roles.length === 0 ? {} : { roles }) };
}

export function auth(_settings: Settings, bound: Adapters): Auth {
  const secret = bound.secrets.get('SESSION_SECRET');
  if (secret === undefined || secret.length < 32) {
    throw new Error('Session cookies need the secret SESSION_SECRET, of at least 32 characters.');
  }
  return {
    authenticate(authorization, request) {
      const session = cookie(request?.headers.get('cookie'), 'session');
      if (session === undefined) {
        return bound.auth.authenticate(authorization, request);
      }
      const [payload = '', signature = ''] = session.split('.');
      const expected = createHmac('sha256', secret).update(payload).digest();
      const given = Buffer.from(signature, 'base64url');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return Promise.resolve(undefined);
      }
      try {
        const { exp, ...principal } = payloadOf(payload);
        return Promise.resolve(exp * 1000 > bound.clock.now() ? principal : undefined);
      } catch {
        return Promise.resolve(undefined);
      }
    },
  };
}
