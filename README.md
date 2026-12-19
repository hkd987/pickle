# pickle

Pickle is a compiler. You give it Gherkin feature files and a shape file. It gives back a working,
verified TypeScript service on Bun, with screens a person can use, or a library of functions that
can also run as a command line. pickle builds itself this way.

The model writes only three things:
- the bodies of the business-logic functions,
- the rule trees: each rule restated as a claim that can be checked,
- the step definitions.

Templates write everything else. Deterministic gates decide whether the generated code is accepted:
type check, lint, property checks and every scenario, and each rule's scenarios must call the
operation or function its tree names. When a gate fails, pickle repairs the code within
a fixed number of rounds. When it cannot decide something alone, it asks the spec owner a question in
plain words.

A release build calls no model. It rebuilds from the committed cache, so two checkouts of the same
commit build the same app byte for byte.

## Quick start

You need [Bun](https://bun.sh) 1.4.4. `bun run check` also needs PostgreSQL's server programs
(`initdb` and `pg_ctl`, found under `/usr/lib/postgresql` or in `PICKLE_PG_BIN`) to start a
throwaway database; Playwright's Chromium for the screens' tests (`bunx playwright install
chromium` in `packages/e2e`); and Java for the TLA+ model check, which it skips when Java is
missing. A dev build needs a model:
the `claude` command, or an `ANTHROPIC_API_KEY` (see below). A release build needs none.

```sh
bun tools/fetch-deps.ts        # pinned dependencies (Leadline, code-proof and Lean, the TLA+ tools)
bun install
bun run pickle build --release --dir examples/hello   # rebuild hello from its cache, no model
bun examples/hello/.pickle/build/app/src/main.ts serve --port 8080
curl -X POST localhost:8080/operations/greet -H 'content-type: application/json' -d '{"name":"Ada"}'
```

Then open http://localhost:8080/ui/ for the same operation on a screen.

`examples/hello` is the smallest service: one operation that needs no sign-in, and one rule.
`examples/pilot` adds an entity, a state machine, money and a proved rule. `examples/todo` is a
todo list that keeps its records in Postgres when `PICKLE_DATABASE_URL` is set, with two cron jobs
and a queue job. Its four feature files share one shape file, and
[its README](examples/todo/README.md) shows how they connect. `examples/team-tracker` keeps projects, members, tasks and comments that link to each other: the
service refuses a link that names no record, each list filters by its links, and only a lead may
start a project or move a task to another one. Its members are the rows of a `staff` table that
existed before the service ([its README](examples/team-tracker/README.md)). `examples/notes` is a library: pure
functions read a note's title and tags, and workflows index a folder of notes through a `files`
port that the importing app provides. [Its README](examples/notes/README.md) shows how.
`examples/legacy-lending` is a lending service written by hand, without pickle, and
`examples/lending` is the service pickle builds on its tables: a differential test runs both and
checks that they agree, and names what pickle cannot say yet ([its README](examples/lending/README.md)).

`pickle check --dir <project>` lists every problem in pickle.json, the shape file and the feature
files, with its file and line. It builds nothing and asks no model, so run it after every edit.

To start from a service you already run ([ADR 0014](docs/adr/0014-brownfield-from-a-running-service.md)),
`pickle schema --dir <project>` reads the tables, keys and foreign keys of the Postgres database
`PICKLE_DATABASE_URL` names into the project's `schema.lock.json`. Then `pickle reverse --dir <project>`
drafts a shape file from it, with no database and no model: an entity that adopts each table, with
its links, money and states, each field held to what its column holds, and a list of what it could
not keep. A service built from the draft
reads and writes the same rows as the old one. `pickle routes --dir <project> --from <file>` reads
the routes a TypeScript file declares (Express, Hono, Fastify, or the routes object of `Bun.serve`)
from its syntax tree, running nothing in it, into `routes.lock.json`, with the body and query
fields each handler reads and the functions it calls. It lists each one beside the route the shape
gives it, or says the shape has none: those are the operations left to write.

Every service build also writes a typed client, `src/client/index.ts`, from the service's contract
([ADR 0015](docs/adr/0015-a-typed-client-from-the-contract.md)). It imports nothing, so a UI or
another service can copy it. `createClient({ url, token })` gives a group of calls for each entity
and `operations` for the operations of their own, typed as the shape says, and a call never
throws: it gives back the value, or the error and the reason the service gave. It checks each
reply against the call's types before giving it back, so a reply that does not fit, from a proxy
or another version of the service, is the error `unexpected-reply`. `pickle client
--from <contract.json> --to <file>` writes the same client from a contract alone, for a caller
who has the contract but not the project.

Every service with at least one call also serves screens at `/ui/`
([ADR 0016](docs/adr/0016-a-design-library-for-a-service-s-screens.md)). Each entity gets a list,
a form and a page for one record. Each operation gets a form, and there is a box to sign in with a
token when a call needs a signed-in caller. pickle's UI library (`packages/ui`) draws them from the
contract. They call the service through the typed client, check each form against the fields'
settings before they send it, and show a refusal in the service's own words. A project changes how
they look by binding its own design: `"adapters": ["design"]` in pickle.json, and
`adapters/design.ts` exporting a `Design`. [examples/todo](examples/todo) has one.

## Running a service

A built service runs with `bun <app>/src/main.ts serve`, and reads its settings from the
environment:

| variable | what it sets |
| --- | --- |
| `PICKLE_PORT` | the port, when `--port` is not given; 8080 when neither is |
| `PICKLE_DATABASE_URL` | a Postgres database to keep the records in, with row-level security for owned records |
| `PICKLE_DATABASE` | without `PICKLE_DATABASE_URL`, the SQLite file to keep them in; `data.sqlite` when not set |
| `PICKLE_API_TOKENS` | bearer tokens, as `name=token` pairs separated by commas; `ada:lead+member=token` gives ada two roles |
| `PICKLE_AUTH_ISSUER` | sign-in with an identity provider's signed tokens (OpenID Connect) instead of `PICKLE_API_TOKENS`; setting both is refused |
| `PICKLE_AUTH_AUDIENCE` | the audience its tokens must name; needed with `PICKLE_AUTH_ISSUER` |
| `PICKLE_AUTH_JWKS_URL` | where its keys are, when not where its discovery document says |
| `PICKLE_AUTH_ROLES_CLAIM` | the claim that holds a caller's roles; `roles` when not set |
| `PICKLE_LOG` | `silent` writes no log |

With neither tokens nor an issuer set, nobody is signed in, and only the calls open to everyone
answer.

A dev build (`pickle build` without `--release`) asks a model for anything missing from
`.pickle/cache`. Choose the model with `PICKLE_MODEL_PROVIDER`:

| value                | what it uses                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `claude-cli` (default) | the `claude` command; the build's `model` setting is passed through |
| `anthropic`          | the Messages API; needs `ANTHROPIC_API_KEY`                         |
| `none`               | no model: anything not in the cache fails                           |

`PICKLE_CLAUDE_COMMAND` names another command to run in place of `claude`. Commit `.pickle/cache`
after a dev build. A release build reads only that folder. Each entry in it is sealed with a digest
of its contents, and a build or `pickle check` stops on an entry changed by hand
([docs/trust.md](docs/trust.md)).

## vinegar: a Claude Code plugin

It takes vinegar to make pickles. [`plugins/vinegar`](plugins/vinegar) teaches an agent to write
pickle's inputs: feature files, shape files and new projects, and to build them and read what a
failed build says. Install it in Claude Code:

```sh
/plugin marketplace add hkd987/pickle
/plugin install vinegar@pickle
```

`bun run check` holds every example and claim in its skills to pickle itself: each example is read
by pickle's own loader, each route it names is one pickle writes, and its word lists and problem
codes are pickle's own.

## A project

```
pickle.json        name, kind (service or library), features, shape file, profile, adapters, subject words, build settings
shape.yaml         a service's entities, state machines, operations and jobs, or a library's functions
features/*.feature rules and scenarios: what must be true
adapters/*.ts      a service's own logger, sign-in, secrets or design module, when pickle.json names one
.pickle/cache/     rule trees, logic bodies, step definitions and counterexamples (committed)
.pickle/build/     the generated app and report.json (not committed)
```

A service's jobs run an operation without a caller: on a cron schedule in UTC, or each time a
record's machine field enters a state. `serve` runs them, keeping their state in the database, so
several copies of a service share the work. [ADR 0007](docs/adr/0007-jobs-and-queues.md) says how.

```yaml
jobs:
  countTodos:
    each: Todo            # the records it reads
    schedule: "* * * * *" # or enters: { status: done }
    into: Digest          # optional: the record it makes; without it, it changes the records read
    run: tally            # the operation it runs
```

A service's records can each belong to the person who created them. `owned: [Todo]` in the shape
file is all it takes: the service shows each person only their own todos, and on Postgres a
row-level security policy makes the database refuse everyone else's rows too. Jobs then work for
each owner on their own. Callers sign in with bearer tokens, or with an identity provider's signed
tokens (OpenID Connect), and a project can plug in its own logger, sign-in or secrets module.
[ADR 0005](docs/adr/0005-authorization.md) and [ADR 0008](docs/adr/0008-adapters-a-project-plugs-in.md)
say how; [examples/todo](examples/todo) shows all of it.

A library declares functions in its shape file. Each function lists its parameters in order and its
result type, which may be:
- `text`, `int`, `money` or `bool`;
- `json`, any JSON value;
- a machine, or a record, enum or union declared under `types:`, where a record field written
  `name?` is optional;
- `result<value, error>`, a value or the reason there is none;
- a list of any of these, such as `text[]`.

A union is an object whose `kind` names its variant, and each variant lists its own fields:

```yaml
types:
  Expr:
    union:
      num: { value: int }
      add: { left: Expr, right: Expr }
      sum: { terms: 'Expr[]' }   # quoted: inside { }, a bare [ starts a list
      zero: {}
```

A variant may also name a declared record instead of listing fields: `add: Add`. The record `Add`
then always carries `"kind": "add"`, wherever it is used.

A type may contain itself, as `Expr` does, if it has a finite value: every cycle passes through an
optional field, a list, or a union with a variant that leaves it. Parameters, functions, and the
fields of entities and operations may not be JavaScript keywords; a declared type's fields may, since
they are only read as properties. A function may not be named `check`, `calls`, `ok`, `err`,
`isObject` or `isJsonArray`, which the generated library uses, and a parameter may not share a name
with its function or a function it uses.

A function can also list the other functions it may call (`uses`) and be marked `internal`, which
keeps it out of the library's exports. A function may also be a workflow: it runs over the ports
the shape declares, which the importing app provides ([ADR 0009](docs/adr/0009-workflows-over-ports.md)).
A library with workflows can be run from a shell: its shape's `command` names each command and the
workflow it runs ([ADR 0010](docs/adr/0010-command-lines.md)). Scenarios call functions through
`world.call`. A Scenario Outline's Examples table is a list of golden cases, and the model sees
every row. `spec/pickle` is a library: pickle's own spec, whose command line is pickle's.

Feature files describe behaviour, so technology words such as JSON or HTTP are refused in them. A
project whose subject is a technology lists those words in `subjectWords` in `pickle.json`. Pickle
lists json, typescript, javascript, yaml, bun, http and database, because its subject is a compiler
that reads JSON and YAML and writes TypeScript services for Bun.

Write the tags on the line above `Rule:`. Put the rule's `Assumes:` lines in its description. For
example, `@id:discount-never-negative @prove @pattern:bounds`. A rule tagged `@prove` is checked
like any other, and once its gates pass the build asks the prover port for a proof that it holds
for every input. The command line binds Leadline: a project opts in with a `leadline.json` beside
`pickle.json` (see `examples/pilot`), and Leadline re-checks the proofs committed under
`.leadline/evidence`. A refuted rule fails the build. Each rule that passed has an `assurance` in
`report.json`: `checked`, or `proved-on-model` when Leadline proved it on its model of the function
([ADR 0018](docs/adr/0018-proofs-on-the-model.md)). The pilot's `discount-never-negative` and
lending's `back-late` are proved this way, and their builds print `proof: proved on the model`.
Re-checking a proof needs Lean and code-proof, which `bun tools/fetch-deps.ts` installs.

## Layout

The repository is an Nx monorepo built on ports and adapters. `architecture.json` is the single
source of truth for which module may import what:
- `tools/check-architecture.ts` checks it against the Nx project graph.
- `eslint.config.js` generates the import rules from it.

| package               | role                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------- |
| `core`                | pure: the spec and shape model, rule trees, plans, prompts, templates. No I/O, no throw |
| `ports`               | the interfaces the compiler needs from the outside world                               |
| `compiler`            | the build: units, the gate loop, repair and the cache, over ports only                 |
| `adapters`            | ports bound to real things: files, Gherkin, the model, the TypeScript checker, Bun      |
| `cli`                 | binds pickle's own command line, which pickle builds, to the adapters                  |
| `runtime`             | the request pipeline every generated app runs; copied into each build                  |
| `profile-bun-service` | the default adapters for a generated app: SQLite or Postgres, tokens or an identity provider, logging, Bun.serve and its screens |
| `ui`                  | the screens of a service and their default design; copied into each service build     |
| `testkit`             | property checks (fast-check) and the scenario runner for generated apps                |
| `e2e`                 | milestone exit gates, run against the CLI as a separate process                        |

## Checks

`bun run check` runs:
- lint, typecheck and tests (with coverage thresholds) for every package, including the e2e gates,
  with a throwaway Postgres cluster (`tools/with-postgres.ts`) for the tests that need one;
- the architecture check;
- the vinegar check (`tools/check-vinegar.ts`), and `claude plugin validate --strict` when the
  `claude` command is installed;
- the skills check (`tools/check-skills.ts`): the skills for working on pickle, in `.claude/skills`,
  and CLAUDE.md name only paths, `bun run` scripts and links that exist;
- the TLA+ model check of the build loop (`tools/check-tla.ts`, when Java is installed): TLC checks
  `spec/tla` against its properties, as [docs/build-loop-model.md](docs/build-loop-model.md)
  describes;
- the root typecheck and lint;
- `unslop check`.

CI runs the same command on every push and pull request. When the same mistake happens more than
once, it becomes a check here: a lint rule, a test or a script.

Passing the gates doesn't prove an app does what was meant, so each example also has a
hand-written acceptance test that drives its release build as a client would:
[docs/acceptance.md](docs/acceptance.md) says what they check and what they found.
[docs/trust.md](docs/trust.md) says in one place what a passing build guarantees, what it
trusts, and its known holes.

Design decisions are recorded in [docs/adr](docs/adr), and all but one are built:
- [0001](docs/adr/0001-ports-and-adapters.md) ports and adapters;
  [0002](docs/adr/0002-model-writes-three-things.md) the model writes three things;
  [0003](docs/adr/0003-release-builds-call-no-model.md) release builds call no model;
  [0004](docs/adr/0004-runtime-copied-into-each-build.md) the runtime is copied into each build;
- [0005](docs/adr/0005-authorization.md) records that belong to one person, sign-in and roles;
  [0007](docs/adr/0007-jobs-and-queues.md) jobs and queues;
  [0008](docs/adr/0008-adapters-a-project-plugs-in.md) adapters a project plugs in;
- [0009](docs/adr/0009-workflows-over-ports.md) workflows over ports;
  [0010](docs/adr/0010-command-lines.md) command lines;
  [0011](docs/adr/0011-carrying-bodies-forward.md) carrying bodies forward;
- [0012](docs/adr/0012-links-paging-roles-adopted-tables.md) links, paging, roles and adopted tables;
  [0013](docs/adr/0013-refusals-reads-guarded-machines-limits.md) refusals, reads, guarded machines
  and limits;
- [0014](docs/adr/0014-brownfield-from-a-running-service.md) starting from a running service;
  [0015](docs/adr/0015-a-typed-client-from-the-contract.md) a typed client;
  [0016](docs/adr/0016-a-design-library-for-a-service-s-screens.md) screens and a design library;
- [0017](docs/adr/0017-sealed-cache-entries.md) sealed cache entries.
- [0018](docs/adr/0018-proofs-on-the-model.md) proofs stay on Leadline's model of a function; the prover port.

[0006, SQL from a known schema](docs/adr/0006-sql-from-a-known-schema.md), is a proposal, not yet
built.

## Done means pickle builds pickle

The compiler is complete when pickle can build itself from its own spec. [docs/self-hosting.md](docs/self-hosting.md)
defines that check, what may stay hand-written, and the ladder of rungs toward it. Each rung is
registered in `packages/e2e/test/self-host.test.ts` and shows as a todo until it passes.

Rungs 1 to 4 pass: pickle builds `packages/core/src/self`, which is all of `core` but a one-line
index, from `spec/pickle`, and that includes the compiler's build loop and pickle's command line.
What stays hand-written in `compiler` and `cli` only binds ports to adapters. Rung 5, the fixed
point run as a single binary, is still a todo: pickle does not build one yet. Never edit that folder. Change `spec/pickle`, run a dev build there,
then run `bun tools/self-host.ts` to rebuild the folder with no model. The e2e test fails whenever
the folder differs from what pickle builds. The `change-self-hosted` skill in `.claude/skills` walks
through the whole loop.
