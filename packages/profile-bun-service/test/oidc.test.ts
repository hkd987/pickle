// Sign-in with an identity provider, against real signed tokens and a key server on this machine.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { LogFields } from '@pickle/runtime';
import { bindPorts } from '../src/index.ts';
import { LEEWAY_SECONDS, MAX_SUBJECT_LENGTH, MAX_TOKEN_LENGTH, checkedUrl, oidcAuth } from '../src/oidc.ts';

type Alg = 'RS256' | 'ES256';

interface Signer {
  readonly alg: Alg;
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly jwk: Readonly<Record<string, unknown>>;
}

const b64 = (value: string | Uint8Array): string => Buffer.from(value).toString('base64url');

async function signer(alg: Alg, kid: string, bits = 2048): Promise<Signer> {
  const pair =
    alg === 'RS256'
      ? await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
      : await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { alg, kid, privateKey: pair.privateKey, jwk: { ...exported, kid, alg, use: 'sig' } };
}

async function sign(by: Signer, claims: Readonly<Record<string, unknown>>, header: Readonly<Record<string, unknown>> = {}): Promise<string> {
  const head = b64(JSON.stringify({ alg: by.alg, kid: by.kid, typ: 'JWT', ...header }));
  const body = b64(JSON.stringify(claims));
  const params = by.alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'ECDSA', hash: 'SHA-256' };
  const signature = await crypto.subtle.sign(params, by.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64(new Uint8Array(signature))}`;
}

/** A provider on this machine: its discovery document and its keys, counting each fetch of the keys. */
interface Provider {
  readonly issuer: string;
  keys: readonly Readonly<Record<string, unknown>>[];
  discoveryIssuer: string | undefined;
  down: boolean;
  fetches: number;
  stop(): Promise<void>;
}

function provider(): Provider {
  const state = { keys: [] as readonly Readonly<Record<string, unknown>>[], discoveryIssuer: undefined as string | undefined, down: false, fetches: 0 };
  let issuer = '';
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request): Response {
      const path = new URL(request.url).pathname;
      if (state.down) {
        return new Response('down', { status: 503 });
      }
      if (path === '/.well-known/openid-configuration') {
        return Response.json({ issuer: state.discoveryIssuer ?? issuer, jwks_uri: `${issuer}/keys` });
      }
      if (path === '/keys') {
        state.fetches += 1;
        return Response.json({ keys: state.keys });
      }
      return new Response('no', { status: 404 });
    },
  });
  issuer = `http://127.0.0.1:${String(server.port)}`;
  return Object.assign(state, {
    issuer,
    stop: async () => {
      await server.stop(true);
    },
  });
}

const AUDIENCE = 'todos-api';
let idp: Provider;
let rsa: Signer;
let ec: Signer;

beforeAll(async () => {
  idp = provider();
  rsa = await signer('RS256', 'rsa-1');
  ec = await signer('ES256', 'ec-1');
  idp.keys = [rsa.jwk, ec.jwk];
});

afterAll(async () => {
  await idp.stop();
});

interface Logged {
  readonly event: string;
  readonly fields: LogFields | undefined;
}

/** An adapter for the provider, a clock the test moves, and what it logged. */
function signIn(settings: { readonly jwksUrl?: string; readonly audience?: string; readonly rolesClaim?: string } = {}) {
  const clock = { now: 1_800_000_000_000 };
  const logs: Logged[] = [];
  const log = (event: string, fields?: LogFields): void => {
    logs.push({ event, fields });
  };
  const auth = oidcAuth({ issuer: idp.issuer, audience: settings.audience ?? AUDIENCE, ...(settings.jwksUrl === undefined ? {} : { jwksUrl: settings.jwksUrl }), ...(settings.rolesClaim === undefined ? {} : { rolesClaim: settings.rolesClaim }) }, { clock: { now: () => clock.now }, logger: { info: log, warn: log, error: log } });
  const seconds = (): number => Math.floor(clock.now / 1000);
  const claims = (extra: Readonly<Record<string, unknown>> = {}) => ({ iss: idp.issuer, aud: AUDIENCE, sub: 'user-123', iat: seconds(), exp: seconds() + 300, ...extra });
  const refusals = (): readonly unknown[] => logs.filter((l) => l.event === 'sign-in-refused').map((l) => l.fields?.['reason']);
  return { auth, clock, logs, claims, refusals, seconds };
}

describe('a valid token', () => {
  test.each([['RS256'], ['ES256']])('signed with %s names its subject', async (alg) => {
    const { auth, claims } = signIn();
    const token = await sign(alg === 'RS256' ? rsa : ec, claims());
    expect(await auth.authenticate(`Bearer ${token}`)).toEqual({ subject: 'user-123' });
    expect(await auth.authenticate(`bearer ${token}`)).toEqual({ subject: 'user-123' });
  });

  test('may list several audiences, one of them this service', async () => {
    const { auth, claims } = signIn();
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims({ aud: ['other', AUDIENCE] }))}`)).toEqual({ subject: 'user-123' });
  });

  test('may leave out the key id when the provider has one key for its algorithm', async () => {
    const { auth, claims } = signIn();
    expect(await auth.authenticate(`Bearer ${await sign(ec, claims(), { kid: undefined })}`)).toEqual({ subject: 'user-123' });
  });

  test('is accepted within the leeway of its expiry, and not after', async () => {
    const { auth, claims, seconds, refusals } = signIn();
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims({ exp: seconds() - LEEWAY_SECONDS + 1 }))}`)).toEqual({ subject: 'user-123' });
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims({ exp: seconds() - LEEWAY_SECONDS }))}`)).toBeUndefined();
    expect(refusals()).toEqual(['expired']);
  });
});

describe('roles', () => {
  test('the roles claim lists the roles the caller holds, as a list or as names separated by spaces', async () => {
    const { auth, claims } = signIn();
    const roles = async (claim: unknown) => auth.authenticate(`Bearer ${await sign(rsa, claims({ roles: claim }))}`);
    expect(await roles(['lead', 'member'])).toEqual({ subject: 'user-123', roles: ['lead', 'member'] });
    expect(await roles('lead  member\tlead')).toEqual({ subject: 'user-123', roles: ['lead', 'member'] });
    expect(await roles(['lead', 7, null, { name: 'admin' }, ['admin'], ''])).toEqual({ subject: 'user-123', roles: ['lead'] });
    for (const none of [[], '', '   ', 3, true, { lead: true }, null]) {
      expect(await roles(none)).toEqual({ subject: 'user-123' });
    }
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims())}`)).toEqual({ subject: 'user-123' });
  });

  test('PICKLE_AUTH_ROLES_CLAIM names another claim, read by its exact name, and then the roles claim gives nothing', async () => {
    const { auth, claims } = signIn({ rolesClaim: 'https://team.example/roles' });
    const token = await sign(rsa, claims({ 'https://team.example/roles': ['lead'], roles: ['member'] }));
    expect(await auth.authenticate(`Bearer ${token}`)).toEqual({ subject: 'user-123', roles: ['lead'] });
    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent', PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, PICKLE_AUTH_ROLES_CLAIM: 'groups' });
    const now = Math.floor(Date.now() / 1000);
    const grouped = await sign(rsa, { iss: idp.issuer, aud: AUDIENCE, sub: 'user-9', exp: now + 300, groups: 'lead', roles: ['member'] });
    expect(await adapters.auth.authenticate(`Bearer ${grouped}`)).toEqual({ subject: 'user-9', roles: ['lead'] });
    await adapters.store.close();
  });

  test('roles in a token that fails any check grant nothing', async () => {
    const { auth, claims, seconds } = signIn();
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims({ roles: ['lead'], exp: seconds() - 3600 }))}`)).toBeUndefined();
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims({ roles: ['lead'], aud: 'billing' }))}`)).toBeUndefined();
  });
});

describe('a token that names nobody', () => {
  const cases: readonly (readonly [string, (s: ReturnType<typeof signIn>) => Promise<string>, string])[] = [
    ['from another issuer', (s) => sign(rsa, s.claims({ iss: `${idp.issuer}/` })), 'issuer'],
    ['for another audience', (s) => sign(rsa, s.claims({ aud: 'billing' })), 'audience'],
    ['for no audience', (s) => sign(rsa, s.claims({ aud: [] })), 'audience'],
    ['with no expiry', (s) => sign(rsa, s.claims({ exp: undefined })), 'no-expiry'],
    ['with an expiry that is not a number', (s) => sign(rsa, s.claims({ exp: '9999999999' })), 'no-expiry'],
    ['expired', (s) => sign(rsa, s.claims({ exp: s.seconds() - 3600 })), 'expired'],
    ['not valid yet', (s) => sign(rsa, s.claims({ nbf: s.seconds() + LEEWAY_SECONDS + 5 })), 'not-yet-valid'],
    ['issued in the future', (s) => sign(rsa, s.claims({ iat: s.seconds() + LEEWAY_SECONDS + 5 })), 'issued-in-the-future'],
    ['with no subject', (s) => sign(rsa, s.claims({ sub: undefined })), 'subject'],
    ['with an empty subject', (s) => sign(rsa, s.claims({ sub: '' })), 'subject'],
    ['with a subject that is not text', (s) => sign(rsa, s.claims({ sub: 123 })), 'subject'],
    ['with a subject that is too long', (s) => sign(rsa, s.claims({ sub: 'x'.repeat(MAX_SUBJECT_LENGTH + 1) })), 'subject'],
    ['with alg none', (s) => Promise.resolve(`${b64(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${b64(JSON.stringify(s.claims()))}.`), 'algorithm'],
    [
      'signed with HMAC over the public key, the classic confusion',
      async (s) => {
        const head = b64(JSON.stringify({ alg: 'HS256', kid: 'rsa-1' }));
        const body = b64(JSON.stringify(s.claims()));
        const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(JSON.stringify(rsa.jwk)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${head}.${body}`));
        return `${head}.${body}.${b64(new Uint8Array(mac))}`;
      },
      'algorithm',
    ],
    ['whose payload was changed after signing', async (s) => (await sign(rsa, s.claims())).replace(/\.[^.]+\./u, `.${b64(JSON.stringify(s.claims({ sub: 'admin' })))}.`), 'signature'],
    ['signed by a key the provider does not publish, under its key id', async (s) => sign({ ...(await signer('RS256', 'rsa-1')) }, s.claims()), 'signature'],
    ['with an algorithm its key is not for', (s) => sign(ec, s.claims(), { kid: 'rsa-1' }), 'unknown-key'],
    ['with a key id nobody published', (s) => sign(rsa, s.claims(), { kid: 'gone' }), 'unknown-key'],
    ['with a critical header', (s) => sign(rsa, s.claims(), { crit: ['exp'] }), 'critical-header'],
    ['with a key id that is not text', (s) => sign(rsa, s.claims(), { kid: 7 }), 'malformed'],
    ['in two parts', async (s) => (await sign(rsa, s.claims())).split('.').slice(0, 2).join('.'), 'malformed'],
    ['in four parts', async (s) => `${await sign(rsa, s.claims())}.x`, 'malformed'],
    ['with characters outside base64url', async (s) => `${await sign(rsa, s.claims())}+`, 'malformed'],
    ['whose header is not JSON', (s) => Promise.resolve(`${b64('{alg')}.${b64(JSON.stringify(s.claims()))}.x`), 'malformed'],
    ['whose header is a list', (s) => Promise.resolve(`${b64('["RS256"]')}.${b64(JSON.stringify(s.claims()))}.x`), 'malformed'],
    ['whose claims are not JSON', () => Promise.resolve(`${b64(JSON.stringify({ alg: 'RS256', kid: 'rsa-1' }))}.${b64('nope')}.x`), 'malformed'],
    ['that is too long', (s) => sign(rsa, s.claims({ pad: 'x'.repeat(MAX_TOKEN_LENGTH) })), 'too-long'],
  ];

  test.each(cases)('%s', async (_name, make, reason) => {
    const s = signIn();
    const token = await make(s);
    expect(await s.auth.authenticate(`Bearer ${token}`)).toBeUndefined();
    expect(s.refusals()).toEqual([reason]);
    expect(JSON.stringify(s.logs)).not.toContain(token);
  });

  test.each([[undefined], [''], ['Basic abc'], ['Bearer'], ['Bearer a b']])('a header %p that holds no bearer token names nobody, and is not logged', async (header) => {
    const s = signIn();
    expect(await s.auth.authenticate(header)).toBeUndefined();
    expect(s.refusals()).toEqual([]);
  });
});

describe("the provider's keys", () => {
  test('are found through the discovery document, fetched once, and kept', async () => {
    const before = idp.fetches;
    const { auth, claims } = signIn();
    for (let i = 0; i < 3; i += 1) {
      expect(await auth.authenticate(`Bearer ${await sign(rsa, claims())}`)).toEqual({ subject: 'user-123' });
    }
    expect(idp.fetches - before).toBe(1);
  });

  test('can be named directly instead', async () => {
    const { auth, claims } = signIn({ jwksUrl: `${idp.issuer}/keys` });
    expect(await auth.authenticate(`Bearer ${await sign(ec, claims())}`)).toEqual({ subject: 'user-123' });
  });

  test('are fetched again when a token names a new key, so the provider can rotate them, but at most once a minute', async () => {
    const { auth, claims, clock, refusals } = signIn();
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims())}`)).toEqual({ subject: 'user-123' });
    const rotated = await signer('RS256', 'rsa-2');
    const before = idp.fetches;
    expect(await auth.authenticate(`Bearer ${await sign(rotated, claims())}`)).toBeUndefined();
    idp.keys = [rsa.jwk, ec.jwk, rotated.jwk];
    try {
      expect(await auth.authenticate(`Bearer ${await sign(rotated, claims())}`)).toBeUndefined();
      expect(idp.fetches - before).toBe(0);
      clock.now += 60_000;
      expect(await auth.authenticate(`Bearer ${await sign(rotated, claims())}`)).toEqual({ subject: 'user-123' });
      expect(idp.fetches - before).toBe(1);
      expect(refusals()).toEqual(['unknown-key', 'unknown-key']);
    } finally {
      idp.keys = [rsa.jwk, ec.jwk];
    }
  });

  test('are fetched again once they are an hour old', async () => {
    const { auth, claims, clock } = signIn();
    await auth.authenticate(`Bearer ${await sign(rsa, claims())}`);
    const before = idp.fetches;
    clock.now += 3_600_000;
    expect(await auth.authenticate(`Bearer ${await sign(rsa, claims())}`)).toEqual({ subject: 'user-123' });
    expect(idp.fetches - before).toBe(1);
  });

  test('that are too small, for encryption, or of an unknown kind are never used', async () => {
    const small = await signer('RS256', 'small', 1024);
    const forEncryption = await signer('RS256', 'enc');
    const odd = await signer('ES256', 'odd');
    idp.keys = [small.jwk, { ...forEncryption.jwk, use: 'enc' }, { ...odd.jwk, crv: 'P-384' }, { kty: 'oct', k: 'c2VjcmV0', kid: 'oct' }, 'not a key'] as unknown as readonly Readonly<Record<string, unknown>>[];
    try {
      const { auth, claims, refusals, logs } = signIn();
      for (const by of [small, forEncryption, odd]) {
        expect(await auth.authenticate(`Bearer ${await sign(by, claims())}`)).toBeUndefined();
      }
      expect(refusals()).toEqual(['unknown-key', 'unknown-key', 'unknown-key']);
      expect(logs.find((l) => l.event === 'sign-in-keys-fetched')?.fields).toEqual({ keys: 0 });
    } finally {
      idp.keys = [rsa.jwk, ec.jwk];
    }
  });

  test('when the provider is down, nobody is signed in, and the log says why', async () => {
    idp.down = true;
    try {
      const { auth, claims, logs } = signIn();
      expect(await auth.authenticate(`Bearer ${await sign(rsa, claims())}`)).toBeUndefined();
      expect(logs.some((l) => l.event === 'sign-in-keys-unavailable' && JSON.stringify(l.fields).includes('503'))).toBe(true);
    } finally {
      idp.down = false;
    }
  });

  test("are not trusted when the discovery document names another issuer", async () => {
    idp.discoveryIssuer = 'https://evil.example';
    try {
      const { auth, claims, logs } = signIn();
      expect(await auth.authenticate(`Bearer ${await sign(rsa, claims())}`)).toBeUndefined();
      expect(logs.some((l) => l.event === 'sign-in-keys-unavailable' && JSON.stringify(l.fields).includes('another issuer'))).toBe(true);
    } finally {
      idp.discoveryIssuer = undefined;
    }
  });
});

describe('settings', () => {
  test('addresses must use https, except on this machine', () => {
    expect(checkedUrl('https://login.example.com/', 'x')).toBe('https://login.example.com/');
    expect(checkedUrl('http://localhost:8080/', 'x')).toBe('http://localhost:8080/');
    expect(() => checkedUrl('http://login.example.com/', 'PICKLE_AUTH_ISSUER')).toThrow('PICKLE_AUTH_ISSUER must use https');
    expect(() => checkedUrl('not a url', 'PICKLE_AUTH_ISSUER')).toThrow('is not a URL');
    expect(() => signIn({ jwksUrl: 'http://keys.example.com/' })).toThrow('PICKLE_AUTH_JWKS_URL must use https');
    expect(() => signIn({ audience: '' })).toThrow('PICKLE_AUTH_AUDIENCE must name this service');
  });

  test('bindPorts signs callers in with the provider when PICKLE_AUTH_ISSUER is set', async () => {
    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent', PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE });
    const now = Math.floor(Date.now() / 1000);
    const token = await sign(rsa, { iss: idp.issuer, aud: AUDIENCE, sub: 'user-9', exp: now + 300 });
    expect(await adapters.auth.authenticate(`Bearer ${token}`)).toEqual({ subject: 'user-9' });
    await adapters.store.close();
  });

  test('bindPorts refuses the provider and fixed tokens together, since a token name could pass for a subject', async () => {
    await expect(bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_AUTH_ISSUER: idp.issuer, PICKLE_AUTH_AUDIENCE: AUDIENCE, PICKLE_API_TOKENS: 'user-123=x' })).rejects.toThrow('not both');
    await expect(bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_AUTH_ISSUER: idp.issuer })).rejects.toThrow('PICKLE_AUTH_AUDIENCE');
  });
});
