# 5. Who may call what: authentication is a port, authorization is declared

Status: proposed

## Context

A generated service knows two things about a caller today. The `Auth` port in `packages/runtime`
turns the Authorization header into a `Principal` with a `subject`, or into nobody, and each route
is either public or needs someone signed in. `packages/profile-bun-service` binds the port to
bearer tokens from `PICKLE_API_TOKENS`.

That is enough for a demo and not for a real service. Real services need to know whose record it
is, what role the caller has, and sometimes whether this caller may do this to this record now.
The question is how much of that pickle can work out, and what must be supplied.

There are two different questions, and they get different answers:
- **Who is calling (authentication).** Checking a signature, a session or an identity provider's
  token is security code with exact standards. A model must never write it, and a template should
  not reinvent it.
- **May this caller do this (authorization).** This is the service's own behaviour, and it can be
  written down: who owns a record, which roles may call an operation, and when.

## Decision

**Authentication stays a port, bound to an adapter the project chooses.** pickle never generates
it. The profile offers adapters: the bearer tokens of today, and verification of an identity
provider's signed tokens (issuer, audience and keys in pickle.json, keys fetched at start, not at
build). A project may supply its own adapter module implementing `Auth`. `Principal` grows a
`roles` list, filled by the adapter from the token's claims.

**Authorization is declared in the shape, and templates enforce it.** The model writes none of it.
- `owned: true` on an entity: a record stores its creator's subject; operations `on` it, and its
  reads and lists, see only the caller's own records. Another caller's record answers 404, so a
  record's existence does not leak.
- `roles` at the top of the shape, and `allow: [admin]` on an operation or an entity's routes.
  Ownership and roles combine: `allow: [owner, admin]`.
- Enforcement runs in the request pipeline before the codec and the logic, and denies by default:
  a route with no declaration needs a signed-in caller, as today.

**Rules that depend on a record's state stay rules.** "A member may cancel only an open cart" is a
rule in a feature file, about the operation, with scenarios. The model writes its logic like any
other, and the gates check it. It runs after the declared checks, so it can only narrow them.

**Every declaration gets scenarios from templates.** For each operation, a build adds hygiene
scenarios that no model writes: nobody signed in answers 401, a role not allowed answers 403, and
another owner's record answers 404. A project cannot pass its build with an operation open by
mistake.

## Consequences

- A user writes a line in the shape for each access decision and a rule for each that depends on
  data. pickle checks that every operation is covered.
- The adapter for an identity provider is ordinary code in `profile-bun-service`, reviewed once and
  tested against real tokens. Projects with unusual sign-in write an adapter, not generated code.
- Role names are checked like other names. A role that no operation allows is a warning.
- Multi-tenant data (records shared by an organization rather than owned by one person) needs an
  `owner` that is a group. It is not part of this proposal.
