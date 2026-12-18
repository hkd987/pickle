# 5. Who may call what: sign-in is a port, ownership is declared and the database enforces it

Status: accepted, and built: ownership, row-level security, identity-provider sign-in, and roles
(`allow`, built as part of [ADR 0012](0012-links-paging-roles-adopted-tables.md)).

## Context

A generated service knows two things about a caller. The `Auth` port in `packages/runtime` turns
the Authorization header into a `Principal` with a `subject`, or into nobody, and each route is
either public or needs someone signed in. Until now, every signed-in caller could read and change
every record.

Real services need to know whose record it is, and they need that answer to hold even when the
code has a bug. The question is how much of that pickle can work out, and what must be supplied.

There are two questions, and they get different answers:
- **Who is calling (authentication).** Checking a signature or an identity provider's token is
  security code with exact standards. A model must never write it, and a template should not
  reinvent it.
- **May this caller do this (authorization).** This is the service's own behaviour, and it can be
  written down: who owns a record, which roles may call an operation, and when.

## Decision

**Authentication stays a port, bound to an adapter.** pickle never generates it. The profile
offers two adapters, and a project can plug in its own (ADR 8):
- bearer tokens from `PICKLE_API_TOKENS`, for services called by other services and for tests;
- **an identity provider's signed tokens** (OpenID Connect ID or access tokens, which are JWTs).
  The adapter fetches the provider's published keys (JWKS) at run time, never at build time. It
  accepts RS256 and ES256 signatures only, and checks the issuer exactly, the audience, the expiry
  and not-before times with a minute of leeway, and the key id. An unknown key id fetches the keys
  again, at most once a minute, so a provider can rotate its keys. The token's `sub` claim is the
  caller's subject. No passwords are stored.

`authenticate` returns a promise, because checking a token can mean fetching keys. That changed
the port contract, so its version is 2.

**Ownership is declared in the shape, and the database enforces it.** The model writes none of it.

```yaml
owned: [Todo, Digest, Notice]
```

- A record of an owned entity belongs to the subject who created it. The store keeps the owner in
  an `owner` column that generated code never sees, so an owned entity may not have a field named
  `owner`.
- A signed-in caller sees and changes only their own records. Another owner's record answers 404,
  exactly like a record that does not exist, so a record's existence does not leak. A list shows
  only the caller's records.
- An owned entity cannot be in `public`, and neither can an operation on one: a caller who has not
  signed in owns no records.
- `owned` lists entities only, each a declared one. pickle reports what is wrong with it in plain
  words, with the codes `bad-owned`, `unknown-owned`, `owned-public`, `owner-field` and
  `job-ownership` (features/ownership.feature in spec/pickle).

**On Postgres, row-level security does the enforcing, not the generated code.** `migrate` turns on
row-level security for each owned table, forced so that it applies to the table's owner too, with
one policy:

```sql
USING (current_setting('pickle.scope', true) = 'all'
       OR owner = NULLIF(current_setting('pickle.subject', true), ''))
WITH CHECK (the same)
```

Every transaction the store opens sets `pickle.scope` and `pickle.subject` for that transaction
only. A connection that never set them sees no owned record at all. Superusers and roles with
BYPASSRLS skip every policy, even a forced one, so when the service connects as one of those (as a
developer often does), each transaction first runs `SET LOCAL ROLE pickle_rls`. That role cannot
log in and has only the table privileges the service needs; `migrate` creates it. When the service
connects as an ordinary user that owns its tables, the forced policies apply to it directly, and no
role is needed. A connection that skips row-level security and cannot create the role is refused at
start, with a message that says what to grant.

The SQLite store, which serves development and tests, filters by owner in its queries instead. It
is held to the same store contract tests, but only Postgres enforces ownership below the code.

**The runtime decides each transaction's scope, and generated code never does.** A scope is one of:
- `owner`: a signed-in caller. The store sees and writes only that subject's records of owned
  tables, and a record it creates gets that owner.
- `none`: nobody signed in (a public route), or a command run by hand. No owned record is visible.
- `all`: the runtime's own work on its job tables, and finding which owners have records.

The request pipeline sets the scope from the principal before the handler runs, so the route
templates did not change. A job over an owned entity runs once for each owner, in that owner's
scope, inside the job's one transaction: its records are only that owner's, and what it makes
belongs to that owner. A digest made every minute is one digest per owner. A queue message
remembers the owner whose change sent it, and its job runs in that owner's scope.

pickle refuses a job whose `into` entity's ownership differs from its `each` entity's. A job that
read owned records into an unowned record would show every owner's data to everyone, and one that
read unowned records into an owned record would have no owner to give it.

**Rules that depend on a record's state stay rules.** "A member may cancel only an open cart" is a
rule in a feature file, about the operation, with scenarios. The model writes its logic like any
other, and the gates check it.

**Not built yet: roles.** `roles` at the top of the shape, `Principal.roles` filled from the
token's claims, and `allow: [admin]` on an operation, are still the plan. So are hygiene scenarios
that templates add for each operation (nobody signed in answers 401, another owner's record answers
404); today the store contract tests and each example's acceptance tests prove those.

## Consequences

- One line in the shape makes a service's records private to their owners, and a bug in generated
  or hand-written code cannot show one owner another's records on Postgres, because the database
  refuses the rows.
- The identity-provider adapter is ordinary code in `profile-bun-service`, reviewed once and tested
  against real signed tokens and a key server. Projects with unusual sign-in plug in an adapter
  (ADR 8), not generated code.
- Every store call is a transaction with a scope. A call outside a transaction is one transaction
  of its own, in the scope of the request that made it.
- Records shared by a group (an organization rather than one person) need an owner that is a group.
  That is not part of this decision.
