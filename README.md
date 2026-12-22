# pickle

pickle is a compiler. You write what your software must do as Gherkin feature files, and what
data and operations it has as a shape file. pickle turns them into a TypeScript service or
library that runs on [Bun](https://bun.sh), and checks it before handing it over.

pickle builds most of itself this way, from its own spec in `spec/pickle`.

## How it works

You write two kinds of input:
- **Feature files** (`features/*.feature`) hold rules, and scenarios that show each rule at work.
- **A shape file** (`shape.yaml`) declares a service's entities, state machines, operations and
  jobs, or a library's functions.

A language model (the model) writes only three things:
- the body of each business-logic function;
- a rule tree for each rule: the rule restated as a claim a program can check;
- the step definitions that run the scenarios.

Templates write everything else. Then gates decide whether the model's code is accepted: the
type check, lint, a property check of each rule, and every scenario. When a gate fails, pickle
sends the failure back to the model for a repair, 3 times at most by default. When the model
cannot restate a rule without guessing, the build stops and shows you its question.

Accepted code goes into the project's cache, `.pickle/cache`, which you commit. A release build
reads only the cache and never calls a model. Two checkouts of one commit build the same app,
byte for byte.

## Quick start

You need [Bun](https://bun.sh) 1.5.0. Then:

```sh
bun tools/fetch-deps.ts        # pinned tools: Leadline, code-proof and Lean, TLA+
bun install
bun run pickle build --release --dir examples/hello   # rebuild hello from its cache, no model
bun examples/hello/.pickle/build/app/src/main.ts serve --port 8080
curl -X POST localhost:8080/operations/greet -H 'content-type: application/json' -d '{"name":"Ada"}'
```

The last command answers `{"message":"Hello, Ada!"}`. Open http://localhost:8080/ui/ to call the
same operation from a screen. The service keeps its records in `data.sqlite` in the current folder.

A dev build, which asks a model for what the cache lacks, needs the `claude` command or an
`ANTHROPIC_API_KEY` ([Dev builds](#dev-builds-and-the-model)). Running all of pickle's own checks
needs more ([Checks](#checks)).

## Examples

| example | what it shows |
| --- | --- |
| [`hello`](examples/hello) | The smallest service: one operation anyone may call, and one rule. |
| [`pilot`](examples/pilot) | An entity, a state machine, money, and a rule proved on Leadline's model. |
| [`todo`](examples/todo/README.md) | Four feature files sharing one shape file; Postgres with row-level security; sign-in; cron and queue jobs; its own logger and design. |
| [`team-tracker`](examples/team-tracker/README.md) | Records that link to each other, roles, and a `staff` table that existed before the service. |
| [`notes`](examples/notes/README.md) | A library: pure functions, workflows over a port the importing app provides, and a command line. |
| [`legacy-lending`](examples/legacy-lending/README.md) | A lending service written by hand, without pickle. |
| [`lending`](examples/lending/README.md) | The service pickle builds on `legacy-lending`'s tables, tested against it. |

## Commands

Run them as `bun run pickle <command>`. `--dir` names the project folder.

| command | what it does |
| --- | --- |
| `check [--dir <folder>]` | Lists every problem in the project, with its file and line. Builds nothing and asks no model, so run it after every edit. |
| `build [--release] [--rewrite <pieces>] [--dir <folder>]` | Builds the project and runs the gates. `--release` asks no model. `--rewrite logic/greet` has the current model write that piece again; separate several with commas. When nothing it reads has changed since a build that passed, it prints that build's summary and says so; `PICKLE_ALWAYS_BUILD=1` runs it anyway. |
| `schema [--dir <folder>]` | Reads the tables of the Postgres database `PICKLE_DATABASE_URL` names into `schema.lock.json`. |
| `reverse [--dir <folder>]` | Drafts a shape file from `schema.lock.json`. Needs no database and no model. |
| `routes [--dir <folder>] [--from <file or folder>]` | Reads the routes a service's TypeScript or JavaScript source declares into `routes.lock.json`, and compares them with the shape. |
| `client [--from <file>] [--to <file>]` | Writes a typed client from a service's `contract.json`. |

`schema`, `reverse` and `routes` help you start from a service you already run.
[`examples/lending`](examples/lending/README.md) walks through it, and
[ADR 0014](docs/adr/0014-brownfield-from-a-running-service.md) explains it. `routes` reads
Express, Hono and Fastify routes, and the routes object of `Bun.serve`, from the syntax tree.
It runs none of the file's code.

## What a service build gives you

- **An HTTP service** with a route for each entity call and each operation.
- **A typed client**, `src/client/index.ts`, made from the service's contract. It imports
  nothing, so a UI or another service can copy it. A call never throws: it returns the value or
  the service's reason. A reply that does not match its type is the error `unexpected-reply`.
  ([ADR 0015](docs/adr/0015-a-typed-client-from-the-contract.md))
- **Screens at `/ui/`**: a list, a form and a page for each entity, and a form for each
  operation. They check each form before sending it, and show a refusal in the service's words.
  A project can bind its own design.
  ([ADR 0016](docs/adr/0016-a-design-library-for-a-service-s-screens.md))
- **Jobs** that run an operation on a cron schedule (UTC), or when a record enters a state.
  Several copies of a service share the work. ([ADR 0007](docs/adr/0007-jobs-and-queues.md))
- **Records that belong to one person**, when the shape says `owned: [Todo]`. On Postgres, a
  row-level security policy makes the database refuse other people's rows too.
  ([ADR 0005](docs/adr/0005-authorization.md))
- **Your own modules** for logging, secrets, sign-in, requests, changes or design, named in
  `pickle.json`. [Sixteen of them](examples/modules/README.md) are each run against the real server
  they talk to: Vault, Prometheus, NATS and more.
  ([ADR 0008](docs/adr/0008-adapters-a-project-plugs-in.md),
  [ADR 0022](docs/adr/0022-modules-for-requests-and-changes.md))

## Run a built service

Start it with `bun <app>/src/main.ts serve`. It reads its settings from the environment. A
`settings` mapping in `pickle.json` gives defaults, and the environment overrides each one.

| variable | what it sets |
| --- | --- |
| `PICKLE_PORT` | The port, when `--port` is not given. Default 8080. |
| `PICKLE_DATABASE_URL` | A Postgres database for the records, with row-level security for owned records. |
| `PICKLE_DATABASE` | Without `PICKLE_DATABASE_URL`: the SQLite file. Default `data.sqlite`. |
| `PICKLE_LEAVE_COLUMNS` | Columns no field uses that may be left behind, as `table.column`, separated by commas. |
| `PICKLE_API_TOKENS` | Bearer tokens as `name=token` pairs, separated by commas. `ada:lead+member=token` gives ada two roles. |
| `PICKLE_AUTH_ISSUER` | Sign-in with an identity provider's tokens (OpenID Connect), in place of `PICKLE_API_TOKENS`. Setting both is refused. |
| `PICKLE_AUTH_AUDIENCE` | The audience its tokens must name. Needed with `PICKLE_AUTH_ISSUER`. |
| `PICKLE_AUTH_JWKS_URL` | Where its keys are, when not where its discovery document says. |
| `PICKLE_AUTH_ROLES_CLAIM` | The claim that holds a caller's roles. Default `roles`. |
| `PICKLE_LOG` | `silent` turns logging off, a project's own logger included. |

With neither tokens nor an issuer, nobody is signed in, and only calls open to everyone answer.

A service adds a column for each new field, and never changes or drops one. When you rename or
remove a field, its values stay in the old column. So the service refuses to start, and names the
column. Rename the column to match the new field, or list it in `PICKLE_LEAVE_COLUMNS` to leave
its values behind. ([ADR 0023](docs/adr/0023-a-column-no-field-uses-stops-the-service.md))

## Dev builds and the model

A dev build (`pickle build` without `--release`) asks a model for anything missing from
`.pickle/cache`. `PICKLE_MODEL_PROVIDER` chooses the model:

| value | what it uses |
| --- | --- |
| `claude-cli` (default) | The `claude` command. `PICKLE_CLAUDE_COMMAND` names another command. |
| `anthropic` | Anthropic's API. Needs `ANTHROPIC_API_KEY`, and a full model id such as `claude-sonnet-5-6`. |
| `openai` | Any OpenAI-style API, hosted or your own. Needs `OPENAI_BASE_URL`, up to `/chat/completions`, and `OPENAI_API_KEY` if the server wants one. |
| `none` | No model: anything missing from the cache fails. |

A dev build asks for independent pieces together: every rule tree at once, then every logic body
and step definition. `PICKLE_MODEL_CALLS` sets how many model calls run at once, 4 by default.
Set it to 1 if your provider limits your rate.

`build.model` and `build.testModel` in `pickle.json` name the models, `sonnet` by default. Changing
them keeps every piece already in the cache. The new model writes only what is missing, or what
`--rewrite` names ([ADR 0024](docs/adr/0024-the-model-is-not-in-the-key.md)).

Two more variables apply to `anthropic` and `openai`
([ADR 0025](docs/adr/0025-models-through-an-api-at-a-known-price.md)):

| variable | meaning |
| --- | --- |
| `PICKLE_MODEL_PRICES` | Dollars per million tokens: `{"my-model": {"input": 0.5, "cachedInput": 0.05, "output": 2}}`. pickle knows Anthropic's prices, and refuses to call a model it has no price for. |
| `PICKLE_REASONING` | How hard the model thinks: `low`, `medium`, `high`, `xhigh` or `max`, and for `openai` also `none` or `minimal`. |

Commit `.pickle/cache` after a dev build. Each entry in it is sealed with a digest of its
contents. A build or `pickle check` stops on an entry changed by hand
([docs/trust.md](docs/trust.md)).

## Proofs

A rule tagged `@prove` is checked like any other, and can also be proved for every input. A
project opts in with a `leadline.json` beside `pickle.json`. Once a person approves a rule,
Leadline's proof lane proves it, and the proof is committed under `.leadline/evidence`. Each
build then has Leadline check the committed proofs again with Lean.

A refuted rule fails the build. In `report.json`, each rule that passed is `checked`, or
`proved-on-model` when Leadline proved it on its model of the function
([ADR 0018](docs/adr/0018-proofs-on-the-model.md)). Two rules are proved so far: the pilot's
`discount-never-negative` and lending's `back-late`.

## Writing a project

A project is a folder:

```
pickle.json        name, kind (service or library), features, shape file, profile, adapters, build settings
shape.yaml         a service's entities, state machines, operations and jobs, or a library's functions
features/*.feature rules and scenarios: what must be true
adapters/*.ts      a service's own modules for the ports pickle.json names, such as its logger
.pickle/cache/     rule trees, logic bodies, step definitions and counterexamples (committed)
.pickle/build/     the generated app and report.json (not committed)
```

[docs/projects.md](docs/projects.md) describes each file: the keys of `pickle.json`, a library's
types, tags on rules, and the words feature files may use.

## vinegar: a Claude Code plugin

It takes vinegar to make pickles. [`plugins/vinegar`](plugins/vinegar) teaches an agent to write
feature files, shape files and new projects, to build them, and to read what a failed build
says. Install it in Claude Code:

```sh
/plugin marketplace add hkd987/pickle
/plugin install vinegar@pickle
```

`bun run check` holds the skills to pickle itself. pickle's own loader reads each example, each
route a skill names is one pickle writes, and each word list and problem code is pickle's own.

## The repository

An Nx monorepo built on ports and adapters. `architecture.json` says which package may import
which. `tools/check-architecture.ts` checks it against the Nx project graph, and
`eslint.config.js` turns it into import rules.

| package | role |
| --- | --- |
| `core` | Pure code: the model of specs and shapes, rule trees, plans, prompts and templates. No I/O, no throws. |
| `ports` | The interfaces the compiler needs from the outside world. |
| `compiler` | The build: units, the gate loop, repairs and the cache, over ports only. |
| `adapters` | Ports bound to real things: files, Gherkin, the model, the TypeScript checker, Bun, Leadline. |
| `cli` | Binds pickle's command line, which pickle builds, to the adapters. |
| `runtime` | The request pipeline every generated app runs. Copied into each build. |
| `profile-bun-service` | A generated service's default adapters: SQLite or Postgres, tokens or an identity provider, logging, `Bun.serve` and its screens. |
| `ui` | A service's screens and their default design. Copied into each service build. |
| `testkit` | Property checks (fast-check) and the scenario runner for generated apps. |
| `e2e` | End-to-end tests that run the command line as a separate process. |

## Checks

`bun run check` runs every check, and CI runs it on every push and pull request:
- lint, typecheck and tests, with coverage limits, for every package, the end-to-end tests
  included;
- the architecture check;
- the vinegar check (`tools/check-vinegar.ts`), and `claude plugin validate --strict` when the
  `claude` command is installed;
- the skills check (`tools/check-skills.ts`): the skills in `.claude/skills` and `CLAUDE.md`
  name only paths, scripts and links that exist;
- the docs check (`tools/check-docs.ts`): links resolve, code blocks parse, and prose stays
  readable;
- the TLA+ model check of the build loop ([docs/build-loop-model.md](docs/build-loop-model.md));
- the root typecheck and lint, and `unslop check`.

It needs more than Bun:
- PostgreSQL's server programs, `initdb` and `pg_ctl`, for a throwaway database. They are found
  under `/usr/lib/postgresql`, or in the folder `PICKLE_PG_BIN` names.
- Playwright's Chromium for the screens' tests: `bunx playwright install chromium` in
  `packages/e2e`.
- Java for the TLA+ check. Without Java, the check is skipped.

When the same mistake happens twice, it becomes a check here: a lint rule, a test or a script.

Passing the gates does not prove an app does what was meant. So each example also has a
hand-written acceptance test that drives its release build as a client would.
[docs/acceptance.md](docs/acceptance.md) says what they check and what they found.
[docs/planted-bugs.md](docs/planted-bugs.md) says which bugs planted in the examples the gates miss.
[docs/trust.md](docs/trust.md) says what a passing build claims, what it trusts, and its known
holes.

## Design decisions

Each decision is recorded in [docs/adr](docs/adr). All are built except
[0006](docs/adr/0006-sql-from-a-known-schema.md), which is partly built.

| ADR | decision |
| --- | --- |
| [0001](docs/adr/0001-ports-and-adapters.md) | Ports and adapters |
| [0002](docs/adr/0002-model-writes-three-things.md) | The model writes three things |
| [0003](docs/adr/0003-release-builds-call-no-model.md) | Release builds call no model |
| [0004](docs/adr/0004-runtime-copied-into-each-build.md) | The runtime is copied into each build |
| [0005](docs/adr/0005-authorization.md) | Records that belong to one person, sign-in and roles |
| [0006](docs/adr/0006-sql-from-a-known-schema.md) | SQL from a known schema (partly built: the query language is not) |
| [0007](docs/adr/0007-jobs-and-queues.md) | Jobs and queues |
| [0008](docs/adr/0008-adapters-a-project-plugs-in.md) | Adapters a project plugs in |
| [0009](docs/adr/0009-workflows-over-ports.md) | Workflows over ports |
| [0010](docs/adr/0010-command-lines.md) | Command lines |
| [0011](docs/adr/0011-carrying-bodies-forward.md) | Carrying bodies forward |
| [0012](docs/adr/0012-links-paging-roles-adopted-tables.md) | Links, paging, roles and adopted tables |
| [0013](docs/adr/0013-refusals-reads-guarded-machines-limits.md) | Refusals, reads, guarded machines and limits |
| [0014](docs/adr/0014-brownfield-from-a-running-service.md) | Starting from a running service |
| [0015](docs/adr/0015-a-typed-client-from-the-contract.md) | A typed client |
| [0016](docs/adr/0016-a-design-library-for-a-service-s-screens.md) | Screens and a design library |
| [0017](docs/adr/0017-sealed-cache-entries.md) | Sealed cache entries |
| [0018](docs/adr/0018-proofs-on-the-model.md) | Proofs on Leadline's model of a function, and the prover port |
| [0019](docs/adr/0019-keeping-gate-passes.md) | A gate's pass is kept, and reused while every byte it read is the same |
| [0020](docs/adr/0020-model-calls-at-once.md) | A dev build asks the model for independent pieces at once |
| [0021](docs/adr/0021-kept-builds-and-incremental-types.md) | A build with nothing changed is not run again, and the type check checks only what changed |
| [0022](docs/adr/0022-modules-for-requests-and-changes.md) | Modules for requests and changes, and what sixteen real modules found |
| [0023](docs/adr/0023-a-column-no-field-uses-stops-the-service.md) | A column no field uses stops the service |
| [0024](docs/adr/0024-the-model-is-not-in-the-key.md) | The model is not in the key |
| [0025](docs/adr/0025-models-through-an-api-at-a-known-price.md) | Models through an API, at a known price |

## Done means pickle builds pickle

The compiler is complete when pickle can build itself from its own spec.
[docs/self-hosting.md](docs/self-hosting.md) defines that check and what may stay hand-written.
`packages/e2e/test/self-host.test.ts` holds a test for each rung of the way there.

Rungs 1 to 4 pass. pickle builds `packages/core/src/self` from `spec/pickle`: all of `core` but a
one-line index, including the build loop and pickle's command line. What stays hand-written in
`compiler` and `cli` is wiring: it binds ports to adapters, counts model calls and reads the
cache. Rung 5 is still a todo: pickle rebuilt by
pickle must reproduce its own modules byte for byte and build the pilot the same way.

Never edit `packages/core/src/self` by hand. Change `spec/pickle`, run a dev build there, then
run `bun tools/self-host.ts` to rebuild the folder with no model. The e2e test fails whenever the
folder differs from what pickle builds. The `change-self-hosted` skill in `.claude/skills` walks
through the loop.
