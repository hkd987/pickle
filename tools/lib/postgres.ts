// A throwaway Postgres cluster for tests: its own data folder, port and socket folder, no password,
// fsync off, removed when stopped. It needs the Postgres server binaries (initdb, pg_ctl), which
// GitHub's Ubuntu runners have under /usr/lib/postgresql. As root, the server runs as the postgres
// user, since Postgres refuses to run as root.
import { chown, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Cluster {
  /** A URL for the cluster's `postgres` database, as the superuser `pickle`. */
  readonly url: string;
  stop(): Promise<void>;
}

/** The folder of initdb and pg_ctl: PICKLE_PG_BIN, else the newest under /usr/lib/postgresql. */
async function binaries(): Promise<string> {
  const given = process.env['PICKLE_PG_BIN'];
  if (given !== undefined && given.length > 0) {
    return given;
  }
  const root = '/usr/lib/postgresql';
  const versions = existsSync(root) ? (await readdir(root)).filter((v) => /^\d+$/u.test(v)).sort((a, b) => Number(b) - Number(a)) : [];
  for (const version of versions) {
    const bin = join(root, version, 'bin');
    if (existsSync(join(bin, 'initdb'))) {
      return bin;
    }
  }
  throw new Error('No Postgres server binaries: install PostgreSQL, or set PICKLE_PG_BIN to the folder that holds initdb and pg_ctl.');
}

/** The uid and gid of the postgres user, from /etc/passwd. */
async function postgresUser(): Promise<{ readonly uid: number; readonly gid: number }> {
  const line = (await Bun.file('/etc/passwd').text()).split('\n').find((l) => l.startsWith('postgres:'));
  const [, , uid, gid] = line?.split(':') ?? [];
  if (uid === undefined || gid === undefined) {
    throw new Error('Running as root, but there is no postgres user to run the server as.');
  }
  return { uid: Number(uid), gid: Number(gid) };
}

async function run(command: readonly string[], asPostgres: boolean): Promise<void> {
  const argv = asPostgres ? ['runuser', '-u', 'postgres', '--', ...command] : [...command];
  const child = Bun.spawn(argv, { stdout: 'pipe', stderr: 'pipe', env: { PATH: process.env['PATH'] ?? '', LC_ALL: 'C' } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) {
    throw new Error(`${command.join(' ')} failed (${String(code)}):\n${out}${err}`);
  }
}

/** A port nothing listens on now. */
function freePort(): number {
  const server = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => undefined } });
  const { port } = server;
  server.stop(true);
  return port;
}

export async function startCluster(): Promise<Cluster> {
  const bin = await binaries();
  const asPostgres = process.getuid?.() === 0;
  const dir = await mkdtemp(join(tmpdir(), 'pickle-pg-'));
  if (asPostgres) {
    const { uid, gid } = await postgresUser();
    await chown(dir, uid, gid);
  }
  const data = join(dir, 'data');
  const port = freePort();
  try {
    await run([join(bin, 'initdb'), '-D', data, '-U', 'pickle', '--auth=trust', '-E', 'UTF8', '--no-locale', '--no-sync'], asPostgres);
    const options = `-p ${String(port)} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200`;
    await run([join(bin, 'pg_ctl'), '-D', data, '-o', options, '-l', join(dir, 'server.log'), '-w', 'start'], asPostgres);
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
  return {
    url: `postgres://pickle@127.0.0.1:${String(port)}/postgres`,
    stop: async () => {
      try {
        await run([join(bin, 'pg_ctl'), '-D', data, '-m', 'immediate', '-w', 'stop'], asPostgres);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
