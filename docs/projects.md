# Writing a pickle project

A pickle project is a folder with three inputs: `pickle.json`, a shape file and feature files.
This page describes each one. The [vinegar](../plugins/vinegar) skills hold the full reference,
with every key and every problem `pickle check` can report.

```
pickle.json        name, kind (service or library), features, shape file, profile, adapters, build settings
shape.yaml         a service's entities, state machines, operations and jobs, or a library's functions
features/*.feature rules and scenarios: what must be true
adapters/*.ts      a service's own modules for the ports pickle.json names, such as its logger
.pickle/cache/     rule trees, logic bodies, step definitions and counterexamples (committed)
.pickle/build/     the generated app and report.json (not committed)
```

Run `bun run pickle check --dir <project>` after every edit. It lists every problem with its file
and line, builds nothing, and asks no model.

## pickle.json

```json
{
  "schemaVersion": 1,
  "name": "todos",
  "shape": "shape.yaml",
  "adapters": ["logger", "design"],
  "build": { "propertyRuns": 200 }
}
```

| key | what it holds | when left out |
| --- | --- | --- |
| `schemaVersion` | Always `1`. | A problem. |
| `name` | Lowercase letters, digits and hyphens, starting with a letter. | A problem. |
| `kind` | `service` or `library`. | `service` |
| `features` | Globs of feature files. | `["features/**/*.feature"]` |
| `shape` | The path of the shape file. | `shape.yaml` |
| `profile` | Where a service's default adapters come from: `{ "source": "builtin:bun-service" }`, or `"path:<folder>"` as the source. A library has none. | `builtin:bun-service` |
| `adapters` | The ports a service binds itself, from `auth`, `design`, `events`, `logger`, `requests` and `secrets`. Each needs `adapters/<name>.ts`. | none |
| `subjectWords` | Technology words this project's feature files may use (see [Feature files](#feature-files)). | none |
| `build` | `repairRetries` (0 to 10), `model`, `testModel`, `propertyRuns` (10 to 100000) and `targets`. | 3 repairs, the model `sonnet`, 200 property runs, `bun-linux-x64` |
| `settings` | A service's default settings: names mapped to text. A name is a letter followed by letters, digits and underscores. The environment overrides each one. Never put a secret here: `pickle.json` is committed. A library has none. | none |

## The shape file of a service

A service's shape file declares its entities (the records it keeps), the state machines their
fields follow, its operations, and its jobs. `examples/todo/shape.yaml` uses each part, with
comments that explain them.

### Jobs

A job runs an operation without a caller. It runs on a cron schedule in UTC, or each time a
record's machine field enters a state. `serve` runs the jobs and keeps their state in the
database, so several copies of a service share the work.
[ADR 0007](adr/0007-jobs-and-queues.md) explains them.

```yaml
jobs:
  countTodos:
    each: Todo            # the records it reads
    schedule: "* * * * *" # or enters: { status: done }
    into: Digest          # optional: the record it makes; without it, it changes the records read
    run: tally            # the operation it runs
```

### Records that belong to one person

`owned: [Todo]` makes each todo belong to the person who created them. The service shows each
person only their own todos. On Postgres, a row-level security policy makes the database refuse
everyone else's rows too, and jobs work for each owner on their own.
[ADR 0005](adr/0005-authorization.md) explains sign-in and roles, and
[ADR 0008](adr/0008-adapters-a-project-plugs-in.md) the modules a project plugs in.
[examples/modules](../examples/modules/README.md) has sixteen of them, each run against its server.

## The shape file of a library

A library declares functions. Each lists its parameters in order and its result type. A type is
one of:
- `text`, `int`, `money` or `bool`;
- `json`, any JSON value;
- a machine, or a record, enum or union declared under `types:`;
- `result<value, error>`, a value or the reason there is none;
- a list of any of these, such as `text[]`.

A record field written `name?` is optional.

### Unions

A union is an object whose `kind` names its variant. Each variant lists its own fields:

```yaml
types:
  Expr:
    union:
      num: { value: int }
      add: { left: Expr, right: Expr }
      sum: { terms: 'Expr[]' }   # quoted: inside { }, a bare [ starts a list
      zero: {}
```

A variant may name a declared record in place of its fields: `add: Add`. The record `Add` then
always carries `"kind": "add"`, wherever it is used.

A type may contain itself, as `Expr` does, if it has a finite value. Every cycle must pass through
an optional field, a list, or a union with a variant that leaves the cycle.

### Names

- Parameters, functions, and the fields of entities and operations may not be JavaScript
  keywords. A declared type's fields may, since they are only read as properties.
- A function may not be named `check`, `calls`, `ok`, `err`, `isObject` or `isJsonArray`. The
  generated library uses those names itself.
- A parameter may not share a name with its function or with a function it uses.

### Calls, workflows and command lines

- `uses` lists the other functions a function may call.
- `internal: true` keeps a function out of the library's exports.
- A workflow is a function that runs over ports the shape declares. The importing app provides
  them. ([ADR 0009](adr/0009-workflows-over-ports.md))
- `command` names a library's shell commands and the workflow each runs.
  ([ADR 0010](adr/0010-command-lines.md))

`examples/notes` shows all four. `spec/pickle` is a library too: pickle's own spec, whose command
line is pickle's.

## Feature files

A feature file holds rules. Each rule has scenarios: examples that show the rule at work.

```gherkin
  @id:discount-never-negative @prove @pattern:bounds
  Rule: A discount never makes the cart total negative and never raises it
    Assumes: the cart total is zero or greater
    Assumes: the percent is from 0 to 100

    Scenario: a full discount
      Given a cart with a total of 50.00
      When the shopper applies a 100 percent coupon
      Then the cart total is 0.00
```

- **Tags** go on the line above `Rule:`. `@id:` names the rule. `@prove` asks for a proof, and
  needs a `@pattern:`: one of `bounds`, `conservation`, `round-trip`, `idempotent`, `monotonic`
  or `total`. Do not write `@proves:`: pickle adds it for you.
- **`Assumes:` lines** go under the rule. They say what the rule takes for granted. A service
  checks them before it runs the operation, and the property check draws only inputs that meet
  them.
- **Every rule needs a scenario.** Without one, nothing tests the rule end to end, and
  `pickle check` warns.
- **In a library**, the step definitions call functions through `world.call`. A Scenario
  Outline's Examples table is a list of golden cases, and the model sees every row.

Feature files describe behaviour, so they may not name technology: words such as JSON or HTTP
are refused. A project whose subject is a technology lists those words in `subjectWords`. pickle's
own spec lists json, typescript, javascript, yaml, bun, http and database, because pickle is a
compiler that reads JSON and YAML and writes TypeScript services for Bun.
