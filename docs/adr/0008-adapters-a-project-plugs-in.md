# 8. Adapters a project plugs in: its own logging, sign-in and secrets

Status: accepted. Amended by [ADR 0022](0022-modules-for-requests-and-changes.md), port contract 4:
binding is async, the profile reads its secrets through the secrets port, sign-in sees the whole
request, and two more ports, `requests` and `events`, may be bound. What follows is kept as decided,
with the amendments marked.

## Context

A generated service reaches the world only through ports (ADR 1), and the profile binds each port to
an adapter: JSON lines on stderr for logging, bearer tokens or an identity provider for sign-in,
environment variables for secrets. An enterprise usually has its own: a logging library that ships
to its own collector with its own fields, a sign-in scheme the profile does not offer, a secrets
vault. It must be able to use them without forking pickle or editing generated code, and the build
must stay deterministic and offline (ADR 3).

## Decision

**A project names the ports it binds itself in pickle.json, and writes one module for each in its
`adapters` folder.**

```json
{ "adapters": ["logger"] }
```

- The ports a project may bind are `auth`, `logger` and `secrets`. The store, the clock, the random
  source and the HTTP server stay the profile's: the store carries row-level security (ADR 5), and
  the tests rely on the others. (Amended: `design` came with ADR 16, and `requests` and `events`
  with ADR 22.)
- The module for a port is `adapters/<port>.ts`. It exports a function named after the port, which
  takes the settings and the adapters bound before it, and returns the adapter:

  ```ts
  import type { Adapters, Logger, Settings } from '@pickle/runtime';

  export function logger(settings: Settings, bound: Adapters): Logger { ... }
  ```

  The profile binds its own adapters first, then the project's modules in a fixed order: the
  logger, given the profile's adapters; secrets, given those with the project's logger; sign-in,
  given those with the project's secrets too. (Amended by ADR 22: the logger and secrets are given
  only the `Basics`, since the store and sign-in read the secrets and are bound after them. A
  module may be async.) Being given what is bound lets a module wrap an adapter (add fields to
  every log line, then write it the usual way) or use another (a sign-in adapter that logs). When
  the project binds its own logger, the profile's own sign-in logs to it, so every line the service
  writes goes through the project's logger.
- The runtime's `BindPorts` takes the project's modules as `OwnAdapters`, and a profile must bind
  them this way: it is part of port contract version 2. (Now version 4, ADR 22.)
- A module may import `@pickle/runtime` for types, Bun's and Node's built-in modules, and other
  files in the `adapters` folder. (Amended by ADR 22: and packages the project installs from npm.)

**The build copies the `adapters` folder into the app's `src/adapters`, and the generated `main.ts`
hands each named module to the profile.** The copy is byte for byte, so a release build stays
reproducible, and the app's typecheck gate refuses a module that does not fit its port. pickle
reads nothing in the folder but its file names; the model never sees it.

`pickle check` refuses a name that is not one of the ports above, a name given twice, and a name
whose module is missing.

## Consequences

- An enterprise's logging, sign-in and secrets are its own reviewed code, kept in its project and
  versioned with it, and a release build uses them without asking anyone.
- The scenarios a build runs use the profile's adapters, not the project's: scenarios check what
  the service does, not how it logs or signs people in. A project proves its own adapters in its
  own tests; the todo example does in its acceptance tests.
- An adapter that needs a package from npm cannot have one yet: the app has no dependencies of its
  own. A module can still use `fetch` and Bun's built-ins. (Wrong, ADR 22 found: the project lists
  the package in its own `package.json` and installs it, and the app finds it there.)
