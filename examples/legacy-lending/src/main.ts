// A tool library's lending service, written by hand without pickle: the "existing service" that
// pickle's reverse path starts from (docs/adr/0014-brownfield-from-a-running-service.md).
//
// Run it with DATABASE_URL set: `bun src/main.ts serve --port 8080`. It makes its tables from
// schema.sql when it starts, and logs one JSON line saying where it listens.
import { SQL } from 'bun';
import { join } from 'node:path';

const MAX_OPEN_LOANS = 3;
const LONGEST_LOAN_DAYS = 28;
const LATE_FEE_CENTS_PER_DAY = 50;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Body = Readonly<Record<string, unknown>>;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function send(status: number, body: Json): Response {
  return Response.json(body, { status });
}

/** Rows with BIGINT columns come back as bigint; the API speaks plain numbers. */
function plain(row: Record<string, unknown>): { [key: string]: Json } {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'bigint' ? Number(value) : (value as Json)]));
}

async function readBody(request: Request): Promise<Body> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'body must be JSON');
  }
  if (typeof body !== 'object' || body === null || body instanceof Array) {
    throw new HttpError(400, 'body must be a JSON object');
  }
  return body as Body;
}

function text(body: Body, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${key} must be a non-empty string`);
  }
  return value;
}

function whole(body: Body, key: string, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const value = body[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${key} must be a whole number from ${min}${max === Number.MAX_SAFE_INTEGER ? '' : ` to ${max}`}`);
  }
  return value;
}

function id(text: string | undefined): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) {
    throw new HttpError(404, 'not found');
  }
  return value;
}

const MEMBER = 'id, name, email';
const TOOL = 'id, name, deposit_cents';
const LOAN = 'id, member_id, tool_id, days, status, late_fee_cents';

export function routes(sql: SQL): (request: Request) => Promise<Response> {
  async function one(query: Promise<Record<string, unknown>[]>, what: string): Promise<Response> {
    const [row] = await query;
    if (row === undefined) {
      throw new HttpError(404, `${what} not found`);
    }
    return send(200, plain(row));
  }

  async function createMember(request: Request): Promise<Response> {
    const body = await readBody(request);
    const name = text(body, 'name');
    const email = body['email'] === undefined || body['email'] === null ? null : text(body, 'email');
    const [row] = await sql.unsafe(`INSERT INTO members (name, email) VALUES ($1, $2) RETURNING ${MEMBER}`, [name, email]);
    return send(201, plain(row));
  }

  async function createTool(request: Request): Promise<Response> {
    const body = await readBody(request);
    const name = text(body, 'name');
    const deposit = body['deposit_cents'] === undefined ? 0 : whole(body, 'deposit_cents', 0);
    const [row] = await sql.unsafe(`INSERT INTO tools (name, deposit_cents) VALUES ($1, $2) RETURNING ${TOOL}`, [name, deposit]);
    return send(201, plain(row));
  }

  /** Lends a tool: the member and the tool rows are locked, so two lends cannot both pass the checks. */
  async function lend(request: Request): Promise<Response> {
    const body = await readBody(request);
    const memberId = whole(body, 'member_id', 1);
    const toolId = whole(body, 'tool_id', 1);
    const days = whole(body, 'days', 1, LONGEST_LOAN_DAYS);
    const row = await sql.begin(async (tx) => {
      const [member] = await tx.unsafe('SELECT id FROM members WHERE id = $1 FOR UPDATE', [memberId]);
      if (member === undefined) {
        throw new HttpError(404, 'member not found');
      }
      const [tool] = await tx.unsafe('SELECT id FROM tools WHERE id = $1 FOR UPDATE', [toolId]);
      if (tool === undefined) {
        throw new HttpError(404, 'tool not found');
      }
      const [toolOut] = await tx.unsafe("SELECT count(*)::int AS n FROM loans WHERE tool_id = $1 AND status = 'out'", [toolId]);
      if (toolOut.n > 0) {
        throw new HttpError(409, 'tool is out');
      }
      const [memberOut] = await tx.unsafe("SELECT count(*)::int AS n FROM loans WHERE member_id = $1 AND status = 'out'", [memberId]);
      if (memberOut.n >= MAX_OPEN_LOANS) {
        throw new HttpError(409, `member has ${MAX_OPEN_LOANS} tools out`);
      }
      const [loan] = await tx.unsafe(`INSERT INTO loans (member_id, tool_id, days) VALUES ($1, $2, $3) RETURNING ${LOAN}`, [memberId, toolId, days]);
      return loan;
    });
    return send(201, plain(row));
  }

  /** Takes a tool back, charging for each day kept past the loan's days. */
  async function giveBack(request: Request, loanId: number): Promise<Response> {
    const body = await readBody(request);
    const daysKept = whole(body, 'days_kept', 0);
    const row = await sql.begin(async (tx) => {
      const [loan] = await tx.unsafe(`SELECT ${LOAN} FROM loans WHERE id = $1 FOR UPDATE`, [loanId]);
      if (loan === undefined) {
        throw new HttpError(404, 'loan not found');
      }
      if (loan.status !== 'out') {
        throw new HttpError(409, 'already returned');
      }
      const fee = Math.max(0, daysKept - loan.days) * LATE_FEE_CENTS_PER_DAY;
      const [returned] = await tx.unsafe(`UPDATE loans SET status = 'returned', late_fee_cents = $2 WHERE id = $1 RETURNING ${LOAN}`, [loanId, fee]);
      return returned;
    });
    return send(200, plain(row));
  }

  async function loansOf(url: URL): Promise<Response> {
    const member = url.searchParams.get('member_id');
    const rows =
      member === null
        ? await sql.unsafe(`SELECT ${LOAN} FROM loans ORDER BY id`)
        : await sql.unsafe(`SELECT ${LOAN} FROM loans WHERE member_id = $1 ORDER BY id`, [id(member)]);
    return send(200, rows.map(plain));
  }

  return async (request) => {
    const url = new URL(request.url);
    const [, first, second, third] = url.pathname.split('/');
    const method = request.method;
    try {
      if (first === 'members' && second === undefined && method === 'POST') return await createMember(request);
      if (first === 'members' && second !== undefined && third === undefined && method === 'GET') return await one(sql.unsafe(`SELECT ${MEMBER} FROM members WHERE id = $1`, [id(second)]), 'member');
      if (first === 'tools' && second === undefined && method === 'POST') return await createTool(request);
      if (first === 'tools' && second !== undefined && third === undefined && method === 'GET') return await one(sql.unsafe(`SELECT ${TOOL} FROM tools WHERE id = $1`, [id(second)]), 'tool');
      if (first === 'loans' && second === undefined && method === 'POST') return await lend(request);
      if (first === 'loans' && second === undefined && method === 'GET') return await loansOf(url);
      if (first === 'loans' && second !== undefined && third === undefined && method === 'GET') return await one(sql.unsafe(`SELECT ${LOAN} FROM loans WHERE id = $1`, [id(second)]), 'loan');
      if (first === 'loans' && second !== undefined && third === 'return' && method === 'POST') return await giveBack(request, id(second));
      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) {
        return send(error.status, { error: error.message });
      }
      console.error(JSON.stringify({ level: 'error', msg: 'request failed', error: String(error) }));
      return send(500, { error: 'internal error' });
    }
  };
}

if (import.meta.main) {
  const [command, flag, value] = process.argv.slice(2);
  const url = process.env['DATABASE_URL'];
  if (command !== 'serve' || (flag !== undefined && flag !== '--port') || url === undefined) {
    console.error('usage: DATABASE_URL=<postgres url> bun src/main.ts serve [--port <port>]');
    process.exit(2);
  }
  const sql = new SQL({ url, max: 4, bigint: true });
  await sql.unsafe(await Bun.file(join(import.meta.dir, '..', 'schema.sql')).text());
  const server = Bun.serve({ port: Number(value ?? 8080), fetch: routes(sql) });
  console.error(JSON.stringify({ level: 'info', msg: 'listening', port: server.port }));
}
