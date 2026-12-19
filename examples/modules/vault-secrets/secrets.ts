// Reads the service's secrets from HashiCorp Vault's key-value store (version 2) once, when the
// service starts: the database's address with its password, the API tokens, and any other secret
// the project's own modules ask for. The service does not start when Vault refuses, and says why.
//
// Settings: VAULT_ADDR (default http://127.0.0.1:8200); VAULT_TOKEN, or VAULT_TOKEN_FILE naming a
// file that holds it, as a Vault agent writes one; VAULT_MOUNT (default secret) and VAULT_PATH, the
// secret that holds the service's values (default todos).
import type { Basics, Secrets, Settings } from '@pickle/runtime';

async function tokenOf(settings: Settings): Promise<string> {
  const file = settings['VAULT_TOKEN_FILE'];
  const token = file === undefined ? settings['VAULT_TOKEN'] : (await Bun.file(file).text()).trim();
  if (token === undefined || token.length === 0) {
    throw new Error('Set VAULT_TOKEN, or VAULT_TOKEN_FILE to a file that holds it, so the service can read its secrets from Vault.');
  }
  return token;
}

export async function secrets(settings: Settings, _bound: Basics): Promise<Secrets> {
  const address = settings['VAULT_ADDR'] ?? 'http://127.0.0.1:8200';
  const secret = `${settings['VAULT_MOUNT'] ?? 'secret'}/data/${settings['VAULT_PATH'] ?? 'todos'}`;
  const response = await fetch(`${address}/v1/${secret}`, { headers: { 'x-vault-token': await tokenOf(settings) } });
  if (!response.ok) {
    throw new Error(`Vault answered ${response.status} for ${secret}.`);
  }
  const body: unknown = await response.json();
  const data = typeof body === 'object' && body !== null && 'data' in body && typeof body.data === 'object' && body.data !== null && 'data' in body.data ? body.data.data : undefined;
  if (typeof data !== 'object' || data === null) {
    throw new Error(`Vault's answer for ${secret} holds no data.`);
  }
  const values = new Map(Object.entries(data).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value] as const] : [])));
  return { get: (name) => values.get(name) };
}
