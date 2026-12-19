// Signs callers in by asking the authorization server about their bearer token (OAuth 2.0 Token
// Introspection, RFC 7662): for opaque tokens, or to see a token revoked before it expires. Keycloak,
// Ory Hydra, Okta, Auth0 and node-oidc-provider all answer it. The caller is the token's `sub`, or
// its client when it has none, and their roles are its scopes. An answer is kept for up to 30
// seconds, never past the token's expiry; when the server cannot be reached, the caller is refused.
//
// Settings: INTROSPECTION_URL, the endpoint, and INTROSPECTION_CACHE_SECONDS, how long an answer is
// kept (default 30; 0 asks every time, so a revoked token is refused at once). Secrets:
// INTROSPECTION_CLIENT_ID and INTROSPECTION_CLIENT_SECRET, the service's own client at the server.
import type { Adapters, Auth, Principal, Settings } from '@pickle/runtime';

const MAX_KEPT = 10_000;

interface Kept {
  readonly principal: Principal | undefined;
  readonly until: number;
}

function principalOf(answer: unknown): { readonly principal: Principal | undefined; readonly expires: number | undefined } {
  if (typeof answer !== 'object' || answer === null || !('active' in answer) || answer.active !== true) {
    return { principal: undefined, expires: undefined };
  }
  const subject = 'sub' in answer && typeof answer.sub === 'string' ? answer.sub : 'client_id' in answer && typeof answer.client_id === 'string' ? answer.client_id : undefined;
  const scope = 'scope' in answer && typeof answer.scope === 'string' ? answer.scope : '';
  const expires = 'exp' in answer && typeof answer.exp === 'number' ? answer.exp * 1000 : undefined;
  const roles = scope.split(' ').filter((s) => s.length > 0);
  return { principal: subject === undefined ? undefined : { subject, ...(roles.length === 0 ? {} : { roles }) }, expires };
}

function digest(token: string): string {
  return new Bun.CryptoHasher('sha256').update(token).digest('hex');
}

export function auth(settings: Settings, bound: Adapters): Auth {
  const endpoint = settings['INTROSPECTION_URL'];
  const id = bound.secrets.get('INTROSPECTION_CLIENT_ID');
  const secret = bound.secrets.get('INTROSPECTION_CLIENT_SECRET');
  if (endpoint === undefined || id === undefined || secret === undefined) {
    throw new Error('Token introspection needs INTROSPECTION_URL, and the secrets INTROSPECTION_CLIENT_ID and INTROSPECTION_CLIENT_SECRET.');
  }
  const basic = `Basic ${btoa(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`)}`;
  const keepMs = Number(settings['INTROSPECTION_CACHE_SECONDS'] ?? '30') * 1000;
  const kept = new Map<string, Kept>();

  return {
    async authenticate(authorization) {
      const match = /^Bearer ([^\s]+)$/iu.exec(authorization ?? '');
      if (match === null) {
        return undefined;
      }
      const token = match[1] ?? '';
      const key = digest(token);
      const now = bound.clock.now();
      const known = kept.get(key);
      if (known !== undefined && known.until > now) {
        return known.principal;
      }
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { authorization: basic, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
          body: new URLSearchParams({ token, token_type_hint: 'access_token' }),
        });
        if (!response.ok) {
          bound.logger.warn('introspection-refused', { status: response.status });
          return undefined;
        }
        const { principal, expires } = principalOf(await response.json());
        if (kept.size >= MAX_KEPT) {
          kept.clear();
        }
        kept.set(key, { principal, until: Math.min(now + keepMs, expires ?? Number.POSITIVE_INFINITY) });
        return principal;
      } catch (error) {
        bound.logger.warn('introspection-unavailable', { message: error instanceof Error ? error.message : String(error) });
        return undefined;
      }
    },
  };
}
