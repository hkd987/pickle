// Signs machines in by the client certificate they presented to the proxy in front of the service,
// which checks it against the company's certificate authority and passes its subject on in a
// header: Caddy, Envoy, nginx and most service meshes can. The caller is the subject's common name
// (CN) and their roles are its organizational units (OU). The header is believed only with the
// proxy's shared secret beside it, so a caller who reaches the service some other way cannot
// forge one. A request with neither header goes to the sign-in bound before this one.
//
// The proxy sets X-Client-Subject to the certificate's subject, such as "CN=billing,OU=readers",
// and X-Proxy-Secret to the secret PROXY_SECRET.
import type { Adapters, Auth, Principal, Settings } from '@pickle/runtime';
import { timingSafeEqual } from 'node:crypto';

/** The parts of a distinguished name, such as CN and OU, in order. */
function parts(subject: string): readonly (readonly [string, string])[] {
  return subject.split(/,(?=\s*[A-Za-z]+=)/u).flatMap((part) => {
    const at = part.indexOf('=');
    return at < 0 ? [] : [[part.slice(0, at).trim().toUpperCase(), part.slice(at + 1).trim()] as const];
  });
}

function principalOf(subject: string): Principal | undefined {
  const named = parts(subject);
  const cn = named.find(([key]) => key === 'CN')?.[1];
  const roles = named.filter(([key]) => key === 'OU').map(([, value]) => value);
  return cn === undefined || cn.length === 0 ? undefined : { subject: cn, ...(roles.length === 0 ? {} : { roles }) };
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function auth(_settings: Settings, bound: Adapters): Auth {
  const secret = bound.secrets.get('PROXY_SECRET');
  if (secret === undefined || secret.length < 32) {
    throw new Error('Client certificates through a proxy need the secret PROXY_SECRET, of at least 32 characters.');
  }
  return {
    authenticate(authorization, request) {
      const subject = request?.headers.get('x-client-subject');
      const proof = request?.headers.get('x-proxy-secret');
      if ((subject === null || subject === undefined) && (proof === null || proof === undefined)) {
        return bound.auth.authenticate(authorization, request);
      }
      if (subject === null || subject === undefined || proof === null || proof === undefined || !same(proof, secret)) {
        bound.logger.warn('client-certificate-refused', { requestId: request?.requestId ?? '' });
        return Promise.resolve(undefined);
      }
      return Promise.resolve(principalOf(subject));
    },
  };
}
