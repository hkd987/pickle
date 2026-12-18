# legacy-lending: an existing service, written without pickle

A tool library's lending service, written by hand in TypeScript on Bun and Postgres, the way many
services are: its own SQL, its own routes, and its rules in its handlers. pickle did not build it.
It is the service pickle's reverse path starts from
([ADR 0014](../../docs/adr/0014-brownfield-from-a-running-service.md)): pickle reads its database
and its code, drafts a shape and feature files, and builds a service that is then compared with
this one.

```sh
DATABASE_URL=postgres://... bun src/main.ts serve --port 8080
```

It makes its tables from [schema.sql](schema.sql) when it starts.

## What it does

| Request | Reply |
| --- | --- |
| `POST /members` `{"name", "email"?}` | 201 `{"id", "name", "email"}`; 400 for a blank name |
| `GET /members/:id` | 200 the member; 404 `{"error": "member not found"}` |
| `POST /tools` `{"name", "deposit_cents"?}` | 201 `{"id", "name", "deposit_cents"}`, no deposit unless given; 400 below zero |
| `GET /tools/:id` | 200 the tool; 404 |
| `POST /loans` `{"member_id", "tool_id", "days"}` | 201 the loan, `out` with no late fee; 404 for a missing member or tool; 400 unless days is 1 to 28; 409 `tool is out`; 409 `member has 3 tools out` |
| `GET /loans?member_id=` | 200 the member's loans, oldest first |
| `GET /loans/:id` | 200 the loan; 404 |
| `POST /loans/:id/return` `{"days_kept"}` | 200 the loan, `returned`, with 50 cents for each day kept past its days; 409 `already returned`; 404 |

A lend locks the member's and the tool's rows, so two lends at once cannot both pass the checks.
Any other route or method, and an id that is not a whole number from 1, is 404
`{"error": "not found"}`. Its routes are the `routes` object that `Bun.serve` takes, which pickle's
route reader finds in the syntax tree, as it finds `app.post('/path', handler)` in Express or Hono.

## What a reverse path has to cope with

- `members.email` may hold null, and `members.joined_at` is a timestamp the database fills in.
  pickle has neither a field that holds null nor a time.
- `status` is text whose CHECK constraint lists its states, `out` and `returned`; nothing in the
  schema says which moves are allowed.
- Money is in `*_cents` columns, as whole cents.
- The rules live in the handlers: a tool out cannot be lent again, a member has at most three
  tools out, days are 1 to 28, and a late fee is charged when a tool comes back.

## Proof

[legacy-lending-acceptance.test.ts](../../packages/e2e/test/legacy-lending-acceptance.test.ts)
runs it on a Postgres database of its own and checks each route, each rule, and that lends sent at
once never lend a tool twice or give a member a fourth tool. Four mutants each fail it: a wrong
fee, no check that a tool is out, refusing only past three tools, and no row locks.
