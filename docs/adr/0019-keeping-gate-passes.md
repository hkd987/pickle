# 19. A gate's pass is kept, and reused while every byte it read is the same

Status: accepted.

## Context

A release build of pickle's own spec took 23.6 seconds on a 4-core machine, with nothing changed
since the last build. Almost all of it was the gates:
- the property checks: 13.8 s, 474 checks of 200 runs each, in one process, one after another;
- the type check: 3.7 s, a fresh TypeScript program over the whole app;
- the scenarios: 1.3 s;
- the lints, and loading the TypeScript compiler to run them: about 0.3 s.

A small example's release took 1.6 to 2.9 seconds, nearly all of it the type check. A short command
such as `pickle reverse` took about 0.27 s, of which loading the TypeScript compiler was 0.18 s,
though it checks no code.

The TRD asks for builds whose cost follows the size of the change, not the size of the app. The
model's outputs were already cached by key. The gates were not: each build ran every gate again on
code that had already passed them.

Each gate is deterministic:
- a property check runs with a fixed seed for its rule, and logic may not read time, randomness
  or I/O;
- a scenario runs against a fresh in-memory store;
- the type check and the lints read only files.

So a gate run that reads the same bytes gives the same verdict.

## Decision

**A gate's pass is kept in the build folder, `.pickle/build/gates`, under a key that hashes every
byte the run reads.** A later run with the same key reuses the pass and does not run.
- **A property check's** key covers its check file and every file its imports reach at run time,
  as Bun resolves them. It also covers the testkit and what the testkit imports, the runner's own
  code, and Bun's version and path. A package in `node_modules` stands for itself by its
  `package.json`. So a change to one logic body runs again only the checks that reach it.
- **The scenarios'** key covers every file of the app, the features and steps asked for, the
  testkit and the runner. Any change to the app runs them all again.
- **The type check's** key covers every file of the app, every file outside it that the last
  passing program read, the compiler's version, the type roots and the checker's own code.
- **A lint's** key covers its kind, the file's path and content, the lint's own code and the
  compiler's version.

**Only passes are kept.** A failure runs again every time, so its report is always fresh.

**A fresh checkout keeps nothing.** CI and the end-to-end tests that copy a project leave out
`.pickle/build`, so they run every gate. Deleting `.pickle/build/gates` does the same locally.

**The property checks that do run are split across one process per core.** Each process runs its
share in the order given, and the results are put back in the order asked.

**Generated code is asked to look things up once.** Three bodies searched one list inside a loop
over another. `ruleReports` alone made 870,000 such searches for pickle's 511 rules, 1.2 s of a
3 s build. The logic prompt now asks for a `Map` built once, before the loop. A body written before
keeps its old form until its rules change.

**The TypeScript compiler is loaded only when a check needs it.** The lints and the type check
load it on first use, and `pickle routes` loads it to read a file. Other commands never load it.

## Consequences

- On the same machine, with nothing changed since the last build:

  | Command | Before | Kept passes | No kept passes |
  | --- | --- | --- | --- |
  | Release of pickle's own spec | 23.6 s | 1.9 s | 12.7 s |
  | Release of a small example | 1.6 to 5.6 s | 0.1 to 0.3 s | 1.6 to 2.4 s |
  | `pickle reverse` | 0.27 s | 0.07 s | 0.07 s |

  The last column is a fresh checkout, or a build after deleting `.pickle/build/gates`.
- `pickle reverse` cannot get much faster. Bun itself starts in 5 ms, and loading pickle's core
  module takes about 35 ms.
- The first build after a change pays for what the change reaches. A change to one body runs its
  property checks, the type check, the scenarios and that file's lint. It does not run the
  property checks of the other bodies.
- A clean build of pickle's own spec is faster too, since the property checks run on every core.
- A kept pass trusts the key. A file a run reads that the key leaves out could change the verdict
  without changing the key. The keys were made from what each runner reads, and logic may not do
  I/O. But a check that reads a file by a name the import scanner cannot see would be such a hole.
  [docs/trust.md](../trust.md) lists it.
- A scenario that passes only sometimes, if it passed once, is not run again locally until the app
  changes. A fresh checkout runs it.
