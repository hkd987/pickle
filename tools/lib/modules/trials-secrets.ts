// The secrets modules, each holding the database's address and the API tokens where the service
// must read them: Vault, AWS Secrets Manager (moto stands in for AWS), and a folder of files. The
// service is also given other tokens in its environment, so each trial shows the secret wins.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Kit, Trial } from './kit.ts';
import { call, freePort, need } from './kit.ts';

/** What every secrets trial checks once the service is up on secrets that give ada `token`. */
async function checkServed(kit: Kit, url: string, token: string): Promise<void> {
  const created = await call(`${url}/todos`, { method: 'POST', token, body: { title: 'Kept secret' } });
  kit.check(created.status === 201, `ada's token from the secret store answered ${created.status}: ${JSON.stringify(created.body)}`);
  const rows = await kit.sql.unsafe<{ owner: string }[]>("SELECT owner FROM todo WHERE title = 'Kept secret'");
  kit.check(rows.length === 1 && rows[0]?.owner === 'ada', `Postgres holds ${JSON.stringify(rows)} for the todo, not one row of ada's`);
  const fromEnvironment = await call(`${url}/todos`, { token: 'tok-ada' });
  kit.check(fromEnvironment.status === 401, `the token in the environment answered ${fromEnvironment.status}, though the secret store names others`);
}

/** Runs the service with settings it must refuse, and checks it stops with `said` in its output. */
async function checkRefused(kit: Kit, settings: Readonly<Record<string, string>>, said: string): Promise<void> {
  const run = await kit.runApp(['serve', '--port', String(await freePort())], settings);
  kit.check(run.code === 2 && run.err.includes(said), `with ${JSON.stringify(settings)} the service exited ${run.code} without saying "${said}": ${run.err.slice(-600)}`);
}

const vault: Trial = {
  module: 'vault-secrets',
  port: 'secrets',
  server: 'HashiCorp Vault (dev server, KV v2)',
  needs: ['vault'],
  async run(kit) {
    const port = await freePort();
    const address = `http://127.0.0.1:${port}`;
    await kit.start([need('vault'), 'server', '-dev', '-dev-root-token-id=root', `-dev-listen-address=127.0.0.1:${port}`], {
      env: { VAULT_DISABLE_MLOCK: 'true' },
      ready: async () => (await fetch(`${address}/v1/sys/health`)).ok,
    });
    const seeded = await call(`${address}/v1/secret/data/todos`, { method: 'POST', headers: { 'x-vault-token': 'root' }, body: { data: { PICKLE_DATABASE_URL: kit.database, PICKLE_API_TOKENS: 'ada=vault-ada' } } });
    kit.check(seeded.status === 200, `Vault took the secret with ${seeded.status}`);
    const tokenFile = join(kit.dir, 'vault-token');
    await writeFile(tokenFile, 'root\n');
    const service = await kit.serve({ VAULT_ADDR: address, VAULT_TOKEN_FILE: tokenFile, PICKLE_API_TOKENS: 'ada=tok-ada' });
    await checkServed(kit, service.url, 'vault-ada');
    await checkRefused(kit, { VAULT_ADDR: address, VAULT_TOKEN: 'not-a-token' }, 'Vault answered 403');
    await checkRefused(kit, { VAULT_ADDR: address, VAULT_TOKEN: 'root', VAULT_PATH: 'nothing-here' }, 'Vault answered 404');
    kit.note('the database address and tokens came from Vault; a wrong token and a missing secret stop the service');
  },
};

/** Calls Secrets Manager's JSON API, as the AWS CLI would, with a signature moto does not check. */
async function secretsManager(endpoint: string, action: string, body: unknown): Promise<number> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-amz-json-1.1',
      'x-amz-target': `secretsmanager.${action}`,
      authorization: 'AWS4-HMAC-SHA256 Credential=testing/20260101/us-east-1/secretsmanager/aws4_request, SignedHeaders=host, Signature=0',
    },
    body: JSON.stringify(body),
  });
  await response.text();
  return response.status;
}

const aws: Trial = {
  module: 'aws-secrets',
  port: 'secrets',
  server: 'AWS Secrets Manager (moto server), with the AWS SDK from npm',
  needs: ['moto_server'],
  async run(kit) {
    const port = await freePort();
    const endpoint = `http://127.0.0.1:${port}`;
    await kit.start([need('moto_server'), '-H', '127.0.0.1', '-p', String(port)], { ready: async () => (await fetch(`${endpoint}/moto-api/`)).status > 0 });
    const secret = JSON.stringify({ PICKLE_DATABASE_URL: kit.database, PICKLE_API_TOKENS: 'ada=aws-ada' });
    const created = await secretsManager(endpoint, 'CreateSecret', { Name: 'todos', SecretString: secret });
    kit.check(created === 200, `CreateSecret answered ${created}`);
    const aws = { AWS_ENDPOINT_URL: endpoint, AWS_REGION: 'us-east-1', AWS_ACCESS_KEY_ID: 'testing', AWS_SECRET_ACCESS_KEY: 'testing' };
    const service = await kit.serve({ ...aws, PICKLE_API_TOKENS: 'ada=tok-ada' });
    await checkServed(kit, service.url, 'aws-ada');
    await checkRefused(kit, { ...aws, AWS_SECRET_ID: 'nothing-here' }, "can't find the specified secret");
    kit.note('the SDK from npm read the secret through moto; a missing secret stops the service');
  },
};

const files: Trial = {
  module: 'secret-files',
  port: 'secrets',
  server: 'a folder of secret files, as Kubernetes mounts them',
  needs: [],
  async run(kit) {
    const folder = join(kit.dir, 'secrets');
    await mkdir(folder);
    await writeFile(join(folder, 'PICKLE_DATABASE_URL'), kit.database);
    // Written with a newline at the end, as `echo` and most editors leave one.
    await writeFile(join(folder, 'PICKLE_API_TOKENS'), 'ada=file-ada\n');
    const service = await kit.serve({ SECRETS_DIR: folder, PICKLE_API_TOKENS: 'ada=tok-ada' });
    await checkServed(kit, service.url, 'file-ada');
    await checkRefused(kit, { SECRETS_DIR: join(kit.dir, 'no-such-folder') }, 'which is not a folder');
    kit.note('the database address and tokens came from files; a missing folder stops the service');
  },
};

export const SECRETS_TRIALS: readonly Trial[] = [vault, aws, files];
