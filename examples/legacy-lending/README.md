# examples/legacy-lending

A tool library's lending service, written by hand without pickle. Members borrow tools, and pay a
late fee when they keep one too long. It runs on Bun and Postgres, with its own SQL, its own routes
and its rules inside its handlers, the way many services are written.

It is where pickle's reverse path starts
([ADR 0014](../../docs/adr/0014-brownfield-from-a-running-service.md)). pickle reads this
service's tables and routes, a person writes its rules down, and pickle builds
[examples/lending](../lending) on the same tables. A test then sends the same requests to both
services and checks that they agree.

## Run it

You need [Bun](https://bun.sh) and a Postgres database. From the repository's root:

```sh
DATABASE_URL=postgres://user@localhost:5432/library \
  bun examples/legacy-lending/src/main.ts serve --port 8080

# In a second shell:
curl -X POST localhost:8080/members -H 'content-type: application/json' -d '{"name": "Ada"}'
```

The service makes its tables from [schema.sql](schema.sql) when it starts. Each statement is
`CREATE TABLE IF NOT EXISTS`, so it can start again on the same database. It logs one JSON line
with its port. Without `--port`, it listens on 8080. It has no sign-in.

## What it does

| Request | Reply |
| --- | --- |
| `POST /members` `{"name", "email"?}` | 201 `{"id", "name", "email"}`, with a null email when it is left out or null; 400 for a blank name or a blank email |
| `GET /members/:id` | 200 the member; 404 `{"error": "member not found"}` |
| `POST /tools` `{"name", "deposit_cents"?}` | 201 `{"id", "name", "deposit_cents"}`, with a deposit of 0 when it is left out; 400 for a blank name, or a deposit that is not a whole number from 0 |
| `GET /tools/:id` | 200 the tool; 404 `{"error": "tool not found"}` |
| `POST /loans` `{"member_id", "tool_id", "days"}` | 201 the loan, `out`, with a `late_fee_cents` of 0; 400 unless `member_id` and `tool_id` are whole numbers from 1 and `days` is one from 1 to 28; 404 `member not found` or `tool not found`; 409 `tool is out`; 409 `member has 3 tools out` |
| `GET /loans` | 200 every loan, oldest first; with `?member_id=`, only that member's loans |
| `GET /loans/:id` | 200 the loan; 404 `{"error": "loan not found"}` |
| `POST /loans/:id/return` `{"days_kept"}` | 200 the loan, now `returned`, with a late fee of 50 cents for each day kept past its days; 400 unless `days_kept` is a whole number from 0; 404 `loan not found`; 409 `already returned` |

- Every error reply is `{"error": "<message>"}`. A body that is not a JSON object is 400.
- Any other route or method, and an id that is not a whole number from 1, is 404
  `{"error": "not found"}`.
- A lend locks the member's and the tool's rows, and a return locks the loan's row. So two requests
  sent at once cannot both pass the checks.
- An error it did not expect is logged, and answered 500 `{"error": "internal error"}`.

## What pickle has to read from it

These are the parts a reverse path has to cope with:
- `members.email` may hold null. pickle reads it as a field that may hold null, `email?: text`.
- `members.joined_at` is a timestamp the database fills in. pickle has no type for a time, so
  `pickle reverse` leaves it out.
- `loans.status` is text whose CHECK constraint lists its states, `out` and `returned`. Nothing in
  the schema says which moves between them are allowed.
- Money is whole cents, in `*_cents` columns. The service does its sums in JavaScript numbers, which
  no longer hold every whole number past 2^53 - 1.
- The rules live in the handlers. A tool that is out cannot be lent again, and a member has at
  most three tools out. A loan is for 1 to 28 days, and a late fee is charged when a tool comes
  back.
- Its routes are the `routes` object that `Bun.serve` takes. `pickle routes` finds them in the
  syntax tree, as it finds `app.post('/path', handler)` in Express or Hono.

## How it is tested

[legacy-lending-acceptance.test.ts](../../packages/e2e/test/legacy-lending-acceptance.test.ts)
runs the service on a Postgres database of its own. It checks each route and each rule. Ten lends
of one tool sent at once lend it once, and ten lends to one member sent at once leave three tools
out.

A mutant is a copy of the service with one bug put in on purpose. Four mutants each fail the test:
a wrong fee, no check that a tool is out, refusing only past three tools, and no row locks.

```sh
bun tools/with-postgres.ts bun test packages/e2e/test/legacy-lending-acceptance.test.ts
```

`tools/with-postgres.ts` starts a throwaway Postgres for the test, so it needs PostgreSQL's server
programs, `initdb` and `pg_ctl`.
