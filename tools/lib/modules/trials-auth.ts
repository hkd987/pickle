// The sign-in modules, each signing a caller in the way it is meant to and refusing the ways it
// must not: tokens a real authorization server issues and revokes (node-oidc-provider), API keys
// in Postgres, signed session cookies, and client certificates checked by Caddy.
import { createHmac } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Kit, Trial } from './kit.ts';
import { exec, freePort, need } from './kit.ts';

/** Creates a todo with these headers, and gives the answer's status and the owner Postgres keeps. */
async function createAs(kit: Kit, url: string, title: string, headers: Record<string, string>, init: BunFetchRequestInit = {}): Promise<{ readonly status: number; readonly owner: string | undefined }> {
  const response = await fetch(`${url}/todos`, { ...init, method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ title }) });
  await response.text();
  const rows = await kit.sql.unsafe<{ owner: string }[]>('SELECT owner FROM todo WHERE title = $1', [title]);
  return { status: response.status, owner: rows[0]?.owner };
}

function expect(kit: Kit, what: string, got: { readonly status: number; readonly owner: string | undefined }, status: number, owner?: string): void {
  kit.check(got.status === status && got.owner === owner, `${what}: answered ${got.status} with owner ${got.owner ?? 'none'}, not ${status} with owner ${owner ?? 'none'}`);
}

const IDP = `import Provider from 'oidc-provider';
const port = Number(process.argv[2]);
const provider = new Provider('http://127.0.0.1:' + port, {
  clients: [
    { client_id: 'todos-api', client_secret: process.env.API_SECRET, redirect_uris: [], response_types: [], grant_types: [] },
    { client_id: 'robot', client_secret: process.env.ROBOT_SECRET, redirect_uris: [], response_types: [], grant_types: ['client_credentials'], scope: 'todos.write' },
  ],
  scopes: ['openid', 'todos.write'],
  features: { introspection: { enabled: true }, revocation: { enabled: true }, clientCredentials: { enabled: true }, resourceIndicators: { enabled: false }, devInteractions: { enabled: false } },
});
provider.listen(port, '127.0.0.1');
`;

const introspection: Trial = {
  module: 'token-introspection',
  port: 'auth',
  server: 'node-oidc-provider (OAuth 2.0 token introspection and revocation)',
  needs: ['node'],
  async run(kit) {
    const idp = join(kit.dir, 'idp');
    await mkdir(idp);
    await writeFile(join(idp, 'package.json'), '{ "private": true, "type": "module", "dependencies": { "oidc-provider": "9.5.2" } }\n');
    await writeFile(join(idp, 'idp.mjs'), IDP);
    await exec([process.execPath, 'install'], idp);
    const port = await freePort();
    const issuer = `http://127.0.0.1:${port}`;
    const secrets = { API_SECRET: crypto.randomUUID(), ROBOT_SECRET: crypto.randomUUID() };
    const server = await kit.start([need('node'), 'idp.mjs', String(port)], { cwd: idp, env: secrets, ready: async () => (await fetch(`${issuer}/.well-known/openid-configuration`)).ok });
    const robot = `Basic ${btoa(`robot:${secrets.ROBOT_SECRET}`)}`;
    const token = async (): Promise<string> => {
      const answer = await fetch(`${issuer}/token`, { method: 'POST', headers: { authorization: robot, 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials&scope=todos.write' });
      const body: unknown = await answer.json();
      const value = typeof body === 'object' && body !== null && 'access_token' in body && typeof body.access_token === 'string' ? body.access_token : '';
      kit.check(value.length > 0, `the authorization server gave no token: ${JSON.stringify(body)}`);
      return value;
    };
    const service = await kit.serve({
      PICKLE_DATABASE_URL: kit.database,
      INTROSPECTION_URL: `${issuer}/token/introspection`,
      INTROSPECTION_CACHE_SECONDS: '0',
      INTROSPECTION_CLIENT_ID: 'todos-api',
      INTROSPECTION_CLIENT_SECRET: secrets.API_SECRET,
    });
    const first = await token();
    expect(kit, 'a token the server issued', await createAs(kit, service.url, 'Issued', { authorization: `Bearer ${first}` }), 201, 'robot');
    expect(kit, 'a token the server never issued', await createAs(kit, service.url, 'Made up', { authorization: 'Bearer made-up' }), 401);
    const revoked = await fetch(`${issuer}/token/revocation`, { method: 'POST', headers: { authorization: robot, 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${first}` });
    kit.check(revoked.ok, `revocation answered ${revoked.status}`);
    expect(kit, 'a revoked token', await createAs(kit, service.url, 'Revoked', { authorization: `Bearer ${first}` }), 401);
    const second = await token();
    await server.stop();
    expect(kit, 'a good token while the server is down', await createAs(kit, service.url, 'Unreachable', { authorization: `Bearer ${second}` }), 401);
    kit.check(service.output().includes('"introspection-unavailable"'), 'the service did not log that the server was unreachable');
    kit.note('an issued token signs in its client; made-up and revoked tokens, and any token while the server is down, are refused');
  },
};

const apiKeys: Trial = {
  module: 'api-keys',
  port: 'auth',
  server: 'Postgres (the api_keys table)',
  needs: [],
  async run(kit) {
    const hash = (key: string): string => new Bun.CryptoHasher('sha256').update(key).digest('hex');
    await kit.sql.unsafe("CREATE TABLE api_keys (key_sha256 text PRIMARY KEY, subject text NOT NULL, roles text NOT NULL DEFAULT '', revoked_at timestamptz)");
    await kit.sql.unsafe("INSERT INTO api_keys (key_sha256, subject, roles) VALUES ($1, 'robot', 'writer'), ($2, 'retired', '')", [hash('robot-key'), hash('old-key')]);
    await kit.sql.unsafe('UPDATE api_keys SET revoked_at = now() WHERE key_sha256 = $1', [hash('old-key')]);
    const service = await kit.serve(kit.plain);
    expect(kit, 'an issued key', await createAs(kit, service.url, 'By key', { 'x-api-key': 'robot-key' }), 201, 'robot');
    expect(kit, 'a key never issued', await createAs(kit, service.url, 'Wrong key', { 'x-api-key': 'guess' }), 401);
    expect(kit, 'a revoked key', await createAs(kit, service.url, 'Old key', { 'x-api-key': 'old-key' }), 401);
    expect(kit, 'a person with no key', await createAs(kit, service.url, 'By token', { authorization: 'Bearer tok-ada' }), 201, 'ada');
    kit.note('keys sign machines in from Postgres; people still sign in with their tokens');
  },
};

function session(secret: string, payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

const cookies: Trial = {
  module: 'session-cookie',
  port: 'auth',
  server: 'session cookies signed as a web front end signs them',
  needs: [],
  async run(kit) {
    const secret = crypto.randomUUID() + crypto.randomUUID();
    const service = await kit.serve({ ...kit.plain, SESSION_SECRET: secret });
    const hour = Math.floor(Date.now() / 1000) + 3600;
    const good = session(secret, { sub: 'carol', exp: hour });
    expect(kit, 'a signed session', await createAs(kit, service.url, 'From the web', { cookie: `theme=dark; session=${good}` }), 201, 'carol');
    const altered = `${Buffer.from(JSON.stringify({ sub: 'admin', exp: hour })).toString('base64url')}.${good.split('.')[1] ?? ''}`;
    expect(kit, 'an altered session', await createAs(kit, service.url, 'Altered', { cookie: `session=${altered}` }), 401);
    expect(kit, 'a session signed with another key', await createAs(kit, service.url, 'Forged', { cookie: `session=${session('x'.repeat(40), { sub: 'carol', exp: hour })}` }), 401);
    expect(kit, 'an expired session', await createAs(kit, service.url, 'Expired', { cookie: `session=${session(secret, { sub: 'carol', exp: hour - 7200 })}` }), 401);
    expect(kit, 'a person with no session', await createAs(kit, service.url, 'By token', { authorization: 'Bearer tok-ada' }), 201, 'ada');
    const short = await kit.runApp(['serve', '--port', String(await freePort())], { ...kit.plain, SESSION_SECRET: 'short' });
    kit.check(short.code === 2 && short.err.includes('at least 32 characters'), `a short secret: exit ${short.code}, ${short.err.slice(-300)}`);
    kit.note('signed sessions sign in; altered, forged and expired ones do not; a short secret stops the service');
  },
};

/** A certificate authority, a server certificate for localhost and a client certificate, made with openssl. */
async function certificates(dir: string): Promise<void> {
  const openssl = need('openssl');
  const key = (name: string): readonly string[] => ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', `${name}.key`];
  await exec([openssl, 'req', '-x509', ...key('ca'), '-out', 'ca.crt', '-days', '1', '-subj', '/CN=pickle trial CA'], dir);
  await writeFile(join(dir, 'server.ext'), 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n');
  await writeFile(join(dir, 'client.ext'), 'extendedKeyUsage=clientAuth\n');
  for (const [name, subject] of [['server', '/CN=localhost'], ['client', '/OU=writers/CN=billing']] as const) {
    await exec([openssl, 'req', ...key(name), '-out', `${name}.csr`, '-subj', subject], dir);
    await exec([openssl, 'x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', `${name}.crt`, '-days', '1', '-extfile', `${name}.ext`], dir);
  }
}

const mtls: Trial = {
  module: 'mtls-header',
  port: 'auth',
  server: 'Caddy, checking client certificates against a CA made by openssl',
  needs: ['caddy', 'openssl'],
  async run(kit) {
    await certificates(kit.dir);
    const proxySecret = crypto.randomUUID() + crypto.randomUUID();
    const service = await kit.serve({ ...kit.plain, PROXY_SECRET: proxySecret });
    const port = await freePort();
    const caddyfile = join(kit.dir, 'Caddyfile');
    await writeFile(
      caddyfile,
      `{\n  auto_https off\n  admin off\n}\nhttps://localhost:${port} {\n  tls ${kit.dir}/server.crt ${kit.dir}/server.key {\n    client_auth {\n      mode require_and_verify\n      trusted_ca_cert_file ${kit.dir}/ca.crt\n    }\n  }\n  reverse_proxy 127.0.0.1:${service.port} {\n    header_up X-Client-Subject {http.request.tls.client.subject}\n    header_up X-Proxy-Secret ${proxySecret}\n  }\n}\n`,
    );
    const xdg = { XDG_DATA_HOME: join(kit.dir, 'caddy-data'), XDG_CONFIG_HOME: join(kit.dir, 'caddy-config') };
    // Caddy matches a client-certificate site by the name the client asks for (SNI), so not by IP.
    const proxy = `https://localhost:${port}`;
    const ca = await Bun.file(join(kit.dir, 'ca.crt')).text();
    const withCert: BunFetchRequestInit = { tls: { ca, cert: await Bun.file(join(kit.dir, 'client.crt')).text(), key: await Bun.file(join(kit.dir, 'client.key')).text() } };
    await kit.start([need('caddy'), 'run', '--config', caddyfile, '--adapter', 'caddyfile'], { env: xdg, ready: async () => (await fetch(`${proxy}/todos`, withCert)).status > 0 });
    expect(kit, 'a client certificate through the proxy', await createAs(kit, proxy, 'By certificate', {}, withCert), 201, 'billing');
    expect(kit, 'a certificate whose holder adds their own subject header', await createAs(kit, proxy, 'Claimed admin', { 'x-client-subject': 'CN=admin' }, withCert), 201, 'billing');
    const bare = await fetch(`${proxy}/todos`, { tls: { ca } }).then(
      (r) => `answered ${r.status}`,
      () => 'refused',
    );
    kit.check(bare === 'refused', `the proxy, with no client certificate: ${bare}`);
    expect(kit, 'a forged subject straight to the service', await createAs(kit, service.url, 'Forged', { 'x-client-subject': 'CN=billing', 'x-proxy-secret': 'guess' }), 401);
    expect(kit, 'a subject with no proxy secret', await createAs(kit, service.url, 'No secret', { 'x-client-subject': 'CN=billing' }), 401);
    expect(kit, 'a person with a token', await createAs(kit, service.url, 'By token', { authorization: 'Bearer tok-ada' }), 201, 'ada');
    kit.note('Caddy verified the certificate and passed its subject on; forged headers are refused');
  },
};

export const AUTH_TRIALS: readonly Trial[] = [introspection, apiKeys, cookies, mtls];
