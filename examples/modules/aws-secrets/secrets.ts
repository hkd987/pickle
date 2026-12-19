// Reads the service's secrets from AWS Secrets Manager once, when the service starts, with AWS's
// own SDK from npm. The secret holds a JSON object of names and values, as the console writes one:
// PICKLE_DATABASE_URL, PICKLE_API_TOKENS and any other secret the project's modules ask for. The
// SDK finds credentials the usual way: environment, profile, or the role of the machine it runs on.
//
// Settings: AWS_SECRET_ID, the secret's name or ARN (default todos); AWS_REGION (default
// us-east-1); and AWS_ENDPOINT_URL, only to reach somewhere other than AWS itself.
import type { Basics, Secrets, Settings } from '@pickle/runtime';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

export async function secrets(settings: Settings, _bound: Basics): Promise<Secrets> {
  const endpoint = settings['AWS_ENDPOINT_URL'];
  const client = new SecretsManagerClient({ region: settings['AWS_REGION'] ?? 'us-east-1', ...(endpoint === undefined ? {} : { endpoint }) });
  const id = settings['AWS_SECRET_ID'] ?? 'todos';
  const answer = await client.send(new GetSecretValueCommand({ SecretId: id }));
  const parsed: unknown = JSON.parse(answer.SecretString ?? 'null');
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`The secret ${id} must hold a JSON object of names and values.`);
  }
  const values = new Map(Object.entries(parsed).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value] as const] : [])));
  client.destroy();
  return { get: (name) => values.get(name) };
}
