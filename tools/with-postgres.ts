// Runs a command with a throwaway Postgres cluster: `bun tools/with-postgres.ts <command> [args...]`.
// The command sees the cluster's URL in PICKLE_TEST_POSTGRES_URL; each test makes its own database in
// it. When PICKLE_TEST_POSTGRES_URL is already set (a CI service, say), that server is used instead.
import { startCluster } from './lib/postgres.ts';

const command = process.argv.slice(2);
if (command.length === 0) {
  console.error('usage: bun tools/with-postgres.ts <command> [args...]');
  process.exit(2);
}

const given = process.env['PICKLE_TEST_POSTGRES_URL'];
const cluster = given === undefined || given.length === 0 ? await startCluster() : undefined;
const exited = Bun.spawn(command, { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, PICKLE_TEST_POSTGRES_URL: cluster?.url ?? given ?? '' } }).exited;
const code = await exited.finally(() => cluster?.stop());
process.exit(code);
