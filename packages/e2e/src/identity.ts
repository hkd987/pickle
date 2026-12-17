/**
 * An identity provider on this machine for acceptance tests: it publishes a discovery document and
 * one RSA signing key, as a real provider does, and signs tokens for any user a test names. A built
 * service checks those tokens exactly as it would check a provider's in production.
 */
export interface IdentityProvider {
  /** The issuer a service is told to trust: this provider's address. */
  readonly issuer: string;
  /** A signed token for `subject`, valid for an hour unless `claims` say otherwise. */
  tokenFor(subject: string, claims?: Readonly<Record<string, unknown>>): Promise<string>;
  /** A token for `subject` with this provider's header, signed by a key it never published. */
  forgedFor(subject: string): Promise<string>;
  stop(): Promise<void>;
}

const base64url = (bytes: string | Uint8Array): string => Buffer.from(bytes).toString('base64url');

const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' } as const;

async function signWith(key: CryptoKey, kid: string, claims: Readonly<Record<string, unknown>>): Promise<string> {
  const signed = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }))}.${base64url(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign(RSA.name, key, new TextEncoder().encode(signed));
  return `${signed}.${base64url(new Uint8Array(signature))}`;
}

/** Starts a provider whose tokens are for `audience`. */
export async function identityProvider(audience: string): Promise<IdentityProvider> {
  const kid = 'acceptance-key';
  const [published, unpublished] = await Promise.all([crypto.subtle.generateKey(RSA, true, ['sign', 'verify']), crypto.subtle.generateKey(RSA, true, ['sign', 'verify'])]);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', published.publicKey)), kid, alg: 'RS256', use: 'sig' };
  let issuer = '';
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request): Response {
      const path = new URL(request.url).pathname;
      if (path === '/.well-known/openid-configuration') {
        return Response.json({ issuer, jwks_uri: `${issuer}/jwks` });
      }
      return path === '/jwks' ? Response.json({ keys: [jwk] }) : new Response('Not found', { status: 404 });
    },
  });
  issuer = `http://127.0.0.1:${String(server.port)}`;
  const claimsFor = (subject: string, claims: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => {
    const now = Math.floor(Date.now() / 1000);
    return { iss: issuer, aud: audience, sub: subject, iat: now, exp: now + 3600, ...claims };
  };
  return {
    issuer,
    tokenFor: (subject, claims = {}) => signWith(published.privateKey, kid, claimsFor(subject, claims)),
    forgedFor: (subject) => signWith(unpublished.privateKey, kid, claimsFor(subject, {})),
    stop: async () => {
      await server.stop(true);
    },
  };
}
