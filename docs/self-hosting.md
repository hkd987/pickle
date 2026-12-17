# Done means pickle builds pickle

The compiler is complete when pickle can build pickle. This page defines that check and the path
to it.

## The check

`spec/pickle` holds pickle's own feature files and shape file. The check passes when all of these
hold:

1. **Stage 1.** The pickle in this checkout builds `spec/pickle` in release mode, so with no model,
   from the committed cache. Every gate passes.
2. **Fixed point.** The generated modules are byte-identical to the ones committed in `packages/`.
   Pickle rebuilt by pickle reproduces itself.
3. **Stage 2.** The rebuilt pickle builds the pilot and `spec/pickle` with the same output as the
   pickle that built it.
4. **Full check.** `bun run check` passes with only the generated modules in place.

## What may stay hand-written

Pickle gets the same allowance as any project it builds, and nothing more:
- **The runtime and the testkit.** Pickle ships these into every app it builds: the request
  pipeline, and the property and scenario machinery its gates run.
- **A profile of adapters for the project's declared ports.** For pickle, these are:
  - files, the Gherkin parser and the TypeScript checker;
  - the model providers;
  - the child-process test runner.
- **`tools/`**, the repository's own scripts.

Everything else must be generated from `spec/pickle`:
- `core`: the shape and spec model, parsers, rule trees, plans, prompts, templates;
- `ports`: declared in the shape;
- `compiler`: the build loop, repair and the cache;
- `cli`.

Today that is 4,012 lines of hand-written logic in 166 named functions, and it grows with each milestone.

## The gap

Each missing capability below becomes part of pickle, and then part of pickle's own spec.

| Pickle today describes                                    | Pickle itself is                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| one kind of app: an HTTP service over SQLite              | a CLI                                                                    |
| entities with flat money, int, text and bool fields, plus state machines | nested and recursive data: shapes, features, rule trees, JSON, results |
| operations on one entity, with flat inputs; pure, synchronous logic | about 170 functions over text and trees: parsers, printers, planners |
| numeric properties (bounds, monotonic, conservation …) and HTTP scenarios | properties over text and trees: round trips, idempotence, exact output |
| no I/O in logic                                           | an asynchronous build loop over files, a model, a type checker and processes |
| built-in profiles only                                    | third-party adapters: Gherkin, the TypeScript compiler API, fast-check   |

The missing capabilities:
1. **Value types.** Records, lists, optional fields, maps, tagged unions and recursive types.
2. **Functions.** Pure operations that belong to no entity and no route, built into a library module.
3. **Checks for text and trees.**
   - golden examples (this input gives exactly this output);
   - round trips (parse after print);
   - idempotence and determinism;
   - scenarios that call functions directly instead of over HTTP.
4. **CLI apps.** Commands with arguments, exit codes and output, plus scenarios that run the binary.
5. **Workflows.** Asynchronous operations that may use declared ports and nothing else.
6. **Project profiles.** A project brings adapters for the ports its shape declares.
7. **A single binary** (milestone M2), so stage 1 is a real executable.

## The ladder

Each rung is a deterministic check in `packages/e2e/test/self-host.test.ts`. A rung that does not
pass yet is a `test.todo`, so every test run shows how far self-hosting has come.

| rung | pickle builds                                                                 | needs |
| ---- | ----------------------------------------------------------------------------- | ----- |
| 1    | `core/names`: identifier casing and reserved names                             | 1, 2, 3 |
| 2    | `core/json`, `result`, `reply` and the gate-report decoders                    | recursive types, tagged unions |
| 3    | `core/shape`, `spec`, `config`, `ruletree`, `plan`, `prompts` and the templates | golden examples at scale |
| 4    | `compiler` and `cli`, over pickle's adapters as a profile                      | 4, 5, 6 |
| 5    | the fixed point: all four parts of the check above                             | 7       |

## How a module moves over

While a module exists both hand-written and generated, two things are its oracle:
- the hand-written module's own tests;
- a differential property: the generated module agrees with the hand-written one on random input.

When the generated module fails either:
- Fix the spec: add a missing rule or scenario. Never edit generated code by hand.
- A behaviour the spec cannot state yet is a gap in pickle. Fix it in pickle.

When a rung passes, the hand-written modules are deleted. The generated ones are committed, with a
header naming `spec/pickle`. From then on the fixed-point check keeps them identical to what pickle
generates.
