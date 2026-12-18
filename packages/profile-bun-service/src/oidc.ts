import type { Auth, Clock, JsonFields, JsonValue, Logger, Principal } from '@pickle/runtime';
import { isFields, isJsonList, toJson } from '@pickle/runtime';

/**
 * Sign-in with an identity provider: the caller presents a token the provider signed (an OpenID
 * Connect ID token or a JWT access token), and the service checks it against the provider's
 * published keys. No password or secret is stored. Hand-written and reviewed; never generated.
 */
export interface OidcSettings {
  /** The provider's issuer, matched exactly against the token's `iss`. */
  readonly issuer: string;
  /** This service's audience, which the token's `aud` must name. */
  readonly audience: string;
  /** Where the provider publishes its keys. Without it, the issuer's discovery document says. */
  readonly jwksUrl?: string;
  /** The claim that lists the caller's roles, read by its exact name; `roles` when left out. */
  readonly rolesClaim?: string;
}

export interface OidcOptions {
  readonly clock: Clock;
  readonly logger: Logger;
  /** How keys and the discovery document are fetched; tests give their own. */
  readonly fetch?: (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;
  /** The longest the keys are kept before they are fetched again, in milliseconds. */
  readonly keysMaxAgeMs?: number;
  /** The least time between two fetches of the keys, in milliseconds, so bad tokens cannot flood the provider. */
  readonly refetchAfterMs?: number;
}

/** How far a token's times may be off the service's clock, in seconds. */
export const LEEWAY_SECONDS = 60;
/** The longest token accepted, in characters. */
export const MAX_TOKEN_LENGTH = 16_384;
/** The longest subject accepted: OpenID Connect allows 255 ASCII characters. */
export const MAX_SUBJECT_LENGTH = 255;
const MAX_KEYS_BYTES = 1_000_000;
const FETCH_TIMEOUT_MS = 5_000;

/** The signatures accepted. Anything else, `none` and HMAC above all, is refused before any key is looked at. */
const ALGORITHMS = {
  RS256: { kty: 'RSA', import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verify: { name: 'RSASSA-PKCS1-v1_5' } },
  ES256: { kty: 'EC', import: { name: 'ECDSA', namedCurve: 'P-256' }, verify: { name: 'ECDSA', hash: 'SHA-256' } },
} as const;
type Algorithm = keyof typeof ALGORITHMS;

function isAlgorithm(value: JsonValue | undefined): value is Algorithm {
  return value === 'RS256' || value === 'ES256';
}

interface Key {
  readonly kid: string | undefined;
  readonly alg: Algorithm;
  readonly key: CryptoKey;
}

type Fields = JsonFields;

/** Why a token was refused, for the log. Never the token or its claims. */
class Refused extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = 'Refused';
    this.reason = reason;
  }
}

function refuse(reason: string): never {
  throw new Refused(reason);
}

const BASE64URL = /^[A-Za-z0-9_-]*$/u;

function bytes(part: string): Uint8Array<ArrayBuffer> {
  if (!BASE64URL.test(part)) {
    return refuse('malformed');
  }
  return new Uint8Array(Buffer.from(part, 'base64url'));
}

function json(part: string): Fields {
  let value: JsonValue;
  try {
    value = toJson(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes(part))));
  } catch (error) {
    if (error instanceof Refused) {
      throw error;
    }
    return refuse('malformed');
  }
  return isFields(value) ? value : refuse('malformed');
}

/** Only an https address, or http on this machine, which tests and local providers use. */
export function checkedUrl(text: string, what: string): string {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${what} is not a URL: ${JSON.stringify(text)}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error(`${what} must use https: ${JSON.stringify(text)}`);
  }
  return url.toString();
}

async function importKey(jwk: Fields): Promise<Key | undefined> {
  const alg = jwk['alg'] ?? (jwk['kty'] === 'RSA' ? 'RS256' : jwk['kty'] === 'EC' && jwk['crv'] === 'P-256' ? 'ES256' : undefined);
  const kid = typeof jwk['kid'] === 'string' ? jwk['kid'] : undefined;
  if (!isAlgorithm(alg) || jwk['kty'] !== ALGORITHMS[alg].kty || (jwk['use'] !== undefined && jwk['use'] !== 'sig')) {
    return undefined;
  }
  if (alg === 'RS256' && (typeof jwk['n'] !== 'string' || Buffer.from(jwk['n'], 'base64url').length < 256)) {
    return undefined;
  }
  if (alg === 'ES256' && jwk['crv'] !== 'P-256') {
    return undefined;
  }
  const publicOnly = Object.fromEntries(Object.entries(jwk).flatMap(([k, v]) => (['kty', 'n', 'e', 'crv', 'x', 'y'].includes(k) && typeof v === 'string' ? [[k, v]] : [])));
  try {
    const key = await crypto.subtle.importKey('jwk', publicOnly, ALGORITHMS[alg].import, false, ['verify']);
    return { kid, alg, key };
  } catch {
    return undefined;
  }
}

/** The keys a provider publishes, kept in memory and fetched again when a token names one it does not have. */
function keyRing(settings: OidcSettings, options: OidcOptions): { readonly find: (kid: string | undefined, alg: Algorithm) => Promise<Key | undefined> } {
  const fetchFn = options.fetch ?? ((url, init) => fetch(url, init));
  const maxAge = options.keysMaxAgeMs ?? 3_600_000;
  const gap = options.refetchAfterMs ?? 60_000;
  const state: { keys: readonly Key[]; fetchedAt: number | undefined; pending: Promise<void> | undefined; jwksUrl: string | undefined } = {
    keys: [],
    fetchedAt: undefined,
    pending: undefined,
    jwksUrl: settings.jwksUrl === undefined ? undefined : checkedUrl(settings.jwksUrl, 'PICKLE_AUTH_JWKS_URL'),
  };

  const getJson = async (url: string): Promise<Fields> => {
    const response = await fetchFn(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) {
      throw new Error(`${url} answered ${String(response.status)}`);
    }
    const text = await response.text();
    if (text.length > MAX_KEYS_BYTES) {
      throw new Error(`${url} sent more than ${String(MAX_KEYS_BYTES)} bytes`);
    }
    const value = toJson(JSON.parse(text));
    if (!isFields(value)) {
      throw new Error(`${url} did not send a JSON object`);
    }
    return value;
  };

  const jwksUrl = async (): Promise<string> => {
    if (state.jwksUrl !== undefined) {
      return state.jwksUrl;
    }
    const discovery = await getJson(`${settings.issuer.replace(/\/+$/u, '')}/.well-known/openid-configuration`);
    if (discovery['issuer'] !== settings.issuer) {
      throw new Error("The provider's discovery document names another issuer");
    }
    const uri = discovery['jwks_uri'];
    if (typeof uri !== 'string') {
      throw new Error("The provider's discovery document has no jwks_uri");
    }
    state.jwksUrl = checkedUrl(uri, 'jwks_uri');
    return state.jwksUrl;
  };

  const refresh = async (): Promise<void> => {
    try {
      const set = await getJson(await jwksUrl());
      const listed = set['keys'];
      const entries = isJsonList(listed) ? listed.filter(isFields) : [];
      const keys = (await Promise.all(entries.map(importKey))).filter((k): k is Key => k !== undefined);
      state.keys = keys;
      options.logger.info('sign-in-keys-fetched', { keys: keys.length });
    } catch (error) {
      options.logger.warn('sign-in-keys-unavailable', { message: error instanceof Error ? error.message : String(error) });
    } finally {
      state.fetchedAt = options.clock.now();
    }
  };

  /** Fetches the keys unless they were fetched less than `gap` ago; one fetch at a time. */
  const refetch = async (): Promise<void> => {
    if (state.pending === undefined && (state.fetchedAt === undefined || options.clock.now() - state.fetchedAt >= gap)) {
      state.pending = refresh().finally(() => {
        state.pending = undefined;
      });
    }
    await state.pending;
  };

  const pick = (kid: string | undefined, alg: Algorithm): Key | undefined => {
    const usable = state.keys.filter((k) => k.alg === alg);
    return kid === undefined ? (usable.length === 1 ? usable[0] : undefined) : usable.find((k) => k.kid === kid);
  };

  return {
    async find(kid, alg) {
      if (state.fetchedAt === undefined || options.clock.now() - state.fetchedAt >= maxAge) {
        await refetch();
      }
      const known = pick(kid, alg);
      if (known !== undefined) {
        return known;
      }
      await refetch();
      return pick(kid, alg);
    },
  };
}

function audienceNamed(aud: JsonValue | undefined, audience: string): boolean {
  return aud === audience || (isJsonList(aud) && aud.includes(audience));
}

function numeric(value: JsonValue | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * The roles a claim lists: a list of names, or one text of names separated by white space. Anything
 * else, and any item of a list that is not text, gives no role, so a malformed claim never grants more.
 */
export function rolesIn(claim: JsonValue | undefined): readonly string[] {
  const names = typeof claim === 'string' ? claim.split(/\s+/u) : isJsonList(claim) ? claim.filter((item) => typeof item === 'string') : [];
  return [...new Set(names.filter((name) => name.length > 0))];
}

/** The token's claims, checked: issuer, audience, times and subject; and the roles it gives. */
function checkClaims(claims: Fields, settings: OidcSettings, nowSeconds: number): Principal {
  if (claims['iss'] !== settings.issuer) {
    return refuse('issuer');
  }
  if (!audienceNamed(claims['aud'], settings.audience)) {
    return refuse('audience');
  }
  const exp = claims['exp'];
  if (!numeric(exp)) {
    return refuse('no-expiry');
  }
  if (nowSeconds >= exp + LEEWAY_SECONDS) {
    return refuse('expired');
  }
  const nbf = claims['nbf'];
  if (nbf !== undefined && (!numeric(nbf) || nowSeconds < nbf - LEEWAY_SECONDS)) {
    return refuse('not-yet-valid');
  }
  const iat = claims['iat'];
  if (iat !== undefined && (!numeric(iat) || iat > nowSeconds + LEEWAY_SECONDS)) {
    return refuse('issued-in-the-future');
  }
  const sub = claims['sub'];
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > MAX_SUBJECT_LENGTH) {
    return refuse('subject');
  }
  const roles = rolesIn(claims[settings.rolesClaim ?? 'roles']);
  return roles.length === 0 ? { subject: sub } : { subject: sub, roles };
}

/**
 * Checks a bearer token an identity provider signed: RS256 or ES256 only, with a key the provider
 * publishes; the issuer exactly; this service among the audiences; the expiry, and the not-before
 * and issued-at times when given, with a minute of leeway; and a subject. The subject is the
 * caller, holding the roles its roles claim lists. A token that fails any check names nobody, and the log says which check, never the token.
 */
export function oidcAuth(settings: OidcSettings, options: OidcOptions): Auth {
  checkedUrl(settings.issuer, 'PICKLE_AUTH_ISSUER');
  if (settings.audience.length === 0) {
    throw new Error('PICKLE_AUTH_AUDIENCE must name this service.');
  }
  const keys = keyRing(settings, options);
  return {
    async authenticate(authorization: string | undefined): Promise<Principal | undefined> {
      const token = /^bearer (\S+)$/iu.exec(authorization ?? '')?.[1];
      if (token === undefined) {
        return undefined;
      }
      try {
        if (token.length > MAX_TOKEN_LENGTH) {
          return refuse('too-long');
        }
        const parts = token.split('.');
        const [head, body, signature] = parts;
        if (parts.length !== 3 || head === undefined || body === undefined || signature === undefined) {
          return refuse('malformed');
        }
        const header = json(head);
        const alg = header['alg'];
        if (!isAlgorithm(alg)) {
          return refuse('algorithm');
        }
        if (header['crit'] !== undefined) {
          return refuse('critical-header');
        }
        const kid = header['kid'];
        if (kid !== undefined && typeof kid !== 'string') {
          return refuse('malformed');
        }
        const claims = json(body);
        const key = await keys.find(kid, alg);
        if (key === undefined) {
          return refuse('unknown-key');
        }
        const signed = new TextEncoder().encode(`${head}.${body}`);
        if (!(await crypto.subtle.verify(ALGORITHMS[alg].verify, key.key, bytes(signature), signed))) {
          return refuse('signature');
        }
        return checkClaims(claims, settings, Math.floor(options.clock.now() / 1000));
      } catch (error) {
        options.logger.info('sign-in-refused', { reason: error instanceof Refused ? error.reason : 'error' });
        return undefined;
      }
    },
  };
}
