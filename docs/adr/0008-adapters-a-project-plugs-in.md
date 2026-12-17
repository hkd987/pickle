# 8. Adapters a project plugs in: its own logging, sign-in and secrets

Status: accepted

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
  the tests rely on the others.
- The module for a port is `adapters/<port>.ts`. It exports a function named after the port, which
  takes the settings and the profile's own adapters and returns the adapter:

  ```ts
  import type { Adapters, Logger, Settings } from '@pickle/runtime';

  export function logger(settings: Settings, profile: Adapters): Logger { ... }
  ```

  Being given the profile's adapters lets a module wrap one (add fields to every log line, then
  write it the usual way) or use another (a sign-in adapter that logs).
- A module may import `@pickle/runtime` for types, Bun's and Node's built-in modules, and other
  files in the `adapters` folder.

**The build copies the `adapters` folder into the app, and the generated `main.ts` binds each named
module over the profile's adapter.** The copy is byte for byte, so a release build stays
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
  own. A module can still use `fetch` and Bun's built-ins.
