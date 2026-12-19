# Done means pickle builds pickle

pickle is complete when it can build itself. Its own spec is in `spec/pickle`. Feature files
state its rules, with scenarios that show each rule at work. A shape file declares its functions,
types and ports. pickle builds that spec into `packages/core/src/self`, and the rest of pickle runs
on what it built.

This page says how that is checked, what may stay hand-written, and how to change a module that
pickle builds. [self-hosting-log.md](self-hosting-log.md) records how each module moved over, rung
by rung.

Words this page uses:
- **The model** is the language model that writes code during a dev build.
- A **dev build** (`pickle build`) asks the model for anything the project's cache lacks.
- A **release build** (`pickle build --release`) reads only the cache and never asks a model.
- The **cache** is the project's `.pickle/cache` folder. It holds what the model wrote and the
  gates accepted, and you commit it.
- The **gates** decide whether code is accepted: the type check, lint, a property check of each
  rule, and every scenario.

## Why pickle builds itself

When this work began, pickle could describe far less than pickle is:

| pickle could describe                                                    | pickle itself is                                                             |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| one kind of app: an HTTP service over SQLite                             | a command line                                                               |
| entities with flat money, int, text and bool fields, plus state machines | nested and recursive data: shapes, features, rule trees, JSON, results       |
| operations on one entity, with flat inputs; pure, synchronous logic      | hundreds of functions over text and trees: parsers, printers, planners       |
| numeric properties such as bounds, monotonic and conservation, and HTTP scenarios | properties over text and trees: round trips, idempotence, exact output       |
| no I/O in logic                                                          | an asynchronous build loop over files, a model, a type checker and processes |
| built-in profiles only                                                   | third-party adapters: Gherkin, the TypeScript compiler API, fast-check       |

Each capability pickle lacked became part of pickle, and then part of pickle's own spec. The
[ladder](#the-ladder) shows the order.

## The check

pickle is complete when all four of these hold:

| part        | what must hold                                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Stage 1     | The pickle in this checkout builds `spec/pickle` as a release build, so with no model and only from the committed cache. Every gate passes. |
| Fixed point | The modules that build writes are byte for byte the ones committed in `packages/core/src/self`.                                  |
| Stage 2     | pickle, running on the modules it built, builds the pilot (`examples/pilot`) and `spec/pickle` with the same output as the pickle that built them. |
| Full check  | `bun run check` passes with only the generated modules in place.                                                                 |

Four things check these today:
- **`packages/e2e/test/self-host.test.ts`** checks stage 1 and the fixed point. It copies
  `spec/pickle` without its build output and runs a release build. The build must print
  `build verified` and `model calls 0`. The modules it writes must match `packages/core/src/self`
  file for file.
- **`bun tools/self-host.ts --check`** runs the same release build in your checkout. It lists each
  file that differs, and writes nothing. It also fails when `pickle check` finds any warning in
  `spec/pickle`. Without `--check`, it writes the built modules into `packages/core/src/self`.
- **`bun tools/stage2.ts`** runs a stage 2 by hand. It builds each example in `examples/` as a
  release twice: with HEAD's pickle and with the working tree's. It prints every difference in the
  apps, reports and logs. It fails only when the working tree's build fails where HEAD's passed.
- **`bun run check`** runs every package's lint, type check and tests, the e2e tests included,
  and the repository's own checks.

No check yet runs all four parts together on a rebuilt pickle. That is rung 5 of the
[ladder](#the-ladder).

## What may stay hand-written

pickle gets the same allowance as any project it builds, and nothing more:
- **The runtime libraries.** pickle copies the runtime into every app it builds. A service also
  gets its profile and the design library. The testkit runs the property checks and scenarios of
  every build's gates.
- **A profile of adapters** for the ports the project declares.
- **`tools/`**, the repository's own scripts.

Everything else must come from `spec/pickle`: `core`, `ports`, `compiler` and `cli`.

Here is where each package stands:

| package                                       | written by                   | what it holds                                                                                                                                                                   |
| --------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`                                        | pickle, from `spec/pickle`   | `src/self`: the types of shapes, features and rule trees, the readers, the templates, the prompts, the build's workflows and the command line. `src/index.ts` only re-exports it. |
| `compiler`                                    | hand                         | Wiring. It wraps the adapters' answers as the promises the workflows take, counts the model's calls and cost, and reads and writes the cache's files.                           |
| `cli`                                         | hand                         | Wiring. For each command it binds the adapters: a model only for a dev build, the shell the process runs in, a database only for `pickle schema`, and a TypeScript route reader for `pickle routes`. |
| `ports`                                       | hand                         | The interfaces the adapters implement. The ports pickle's own workflows take are declared in `spec/pickle/shape.yaml` and built into `core`.                                    |
| `adapters`                                    | hand (allowed)               | pickle's profile: files, YAML and JSON, hashing, Leadline (for rule ids and for re-checking proofs), the Gherkin parser, the TypeScript checker and route reader, the model providers, the child-process test runner, the Postgres schema reader. |
| `runtime`, `profile-bun-service`, `ui`        | hand (allowed)               | The runtime, the built-in service profile and the design library, which pickle copies into the apps it builds.                                                                  |
| `testkit`                                     | hand (allowed)               | The property and scenario machinery the gates run.                                                                                                                              |

To see the split, count the lines:

```sh
find packages/core/src/self -name '*.ts' | xargs cat | wc -l
cat packages/compiler/src/*.ts packages/cli/src/*.ts | wc -l
```

## The ladder

Each rung is a test in `packages/e2e/test/self-host.test.ts`. A rung that does not pass yet is a
`test.todo`, so every test run shows how far self-hosting has come.

| rung | pickle builds                                                                                               | what pickle had to learn                                                                                                                 | status |
| ---- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1    | `core/names`: identifier casing and reserved names                                                          | libraries; functions that belong to no entity or route; golden examples; the idempotent pattern; scenarios that call functions directly | done   |
| 2    | `core/json`, `result`, `reply` and the gate-report decoders                                                 | `json` and `result` types; records and enums declared in the shape file                                                                  | done   |
| 3    | `core/shape`, `spec`, `config`, `ruletree`, `plan`, `prompts` and the templates: all of `core` but its index | tagged unions, recursive types, golden examples at scale                                                                                 | done   |
| 4    | `compiler` and `cli`: every decision and workflow, from loading a project to the command line                | command lines ([ADR 0010](adr/0010-command-lines.md)), workflows over ports ([ADR 0009](adr/0009-workflows-over-ports.md)), project profiles | done   |
| 5    | the fixed point: rebuilt pickle reproduces the committed modules byte for byte and builds the pilot the same way | a single binary, so stage 1 runs a real executable                                                                                   | todo   |

pickle does not build a single binary of itself yet, so rung 5 stays a `test.todo`.

## How a module moves over

While a module exists both hand-written and generated, two things are its oracle:
- the hand-written module's own tests;
- a differential test: the generated module agrees with the hand-written one on random input.

When the generated module fails either:
- Fix the spec: add the missing rule or scenario. Never edit generated code by hand.
- A behaviour the spec cannot state yet is a gap in pickle. Fix it in pickle.

Most moves in the [log](self-hosting-log.md) took these steps:
1. Reshape the hand-written module so the shape language can state it. For example, the shape
   language has lists but no maps.
2. Write the feature and the shape entries. Check every scenario against the hand-written module
   before any model runs.
3. Run a dev build, and read each body the model wrote against its rule.
4. Run the differential. Each difference is a loose rule or a bug, so fix the one it is.
5. Delete the hand-written module and commit the generated one.
6. Check the swap: `bun tools/self-host.ts --check` for stage 1, then `bun tools/stage2.ts`.

Each generated file starts with a header that says pickle generated it and not to edit it.
`REPLACED_BY_SELF_HOSTING` in `packages/e2e/src/index.ts` lists the deleted modules, and an e2e
test fails if one comes back.

## Changing a self-hosted module

Never edit `packages/core/src/self` by hand. The loop:
1. Edit `spec/pickle`: a rule and its scenarios go in a feature, and a function's signature goes in
   `shape.yaml`.
2. Check it: `bun run pickle check --dir spec/pickle`. Fix every problem, warnings included.
3. Run a dev build there: `bun run pickle build --dir spec/pickle`.
4. Rebuild the folder with no model: `bun tools/self-host.ts`.
5. Run `bun run check`. Commit the spec, its `.pickle/cache` and `packages/core/src/self`
   together.

The `change-self-hosted` skill
([.claude/skills/change-self-hosted/SKILL.md](../.claude/skills/change-self-hosted/SKILL.md)) has
the whole loop, with the differential and stage 2.

### Generate first, import after

The dev build and `self-host.ts` both run the pickle in the working tree. That pickle cannot start
while hand-written code imports something `src/self` does not define yet. When that happens,
`bun tools/self-host.ts` names the missing export and points to this section. So generate first,
and import after:
- **A new type or enum.** Declare it in `shape.yaml` and run `bun tools/self-host.ts`. A release
  build needs no model for types. Hold back functions that are not in the cache yet. Only then
  change the hand-written code to use the type.
- **A new function.** Write its feature, run the dev build, and copy the build's `src` to
  `packages/core/src/self`. Then point the hand-written code at it. Run
  `bun tools/self-host.ts --check` to check that a release build reproduces the copy byte for byte.
- **A template fix the spec itself needs.** A dev build writes spec/pickle's own app with the
  templates in `src/self`, not with the ones it is building. The loader's ports needed such a fix
  ([4b, part 2a](self-hosting-log.md#4b-part-2a-the-project-loader)). First build and swap the fix,
  with the part of the shape that needs it held back. Then add that part back.

### When a dev build repeats a repair

When a dev build sends the same kind of body back more than once, read the rejected files first.
They are under `spec/pickle/.pickle/build/rejected/`, one folder per round, with every failure
beside each file. The log's line shows only the first failure, by line number.

### What checks `src/self`

The repository's lint (`eslint.config.js`) and core's line coverage skip `packages/core/src/self`.
pickle's own gates check that code on every build. The e2e test checks that the committed files are
what the build writes. unslop's limit of 400 lines a file does apply (`bun run unslop`, part of
`bun run check`). That is why each declared type has a file of its own.
