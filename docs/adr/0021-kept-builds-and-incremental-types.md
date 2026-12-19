# 21. A build with nothing changed is not run again, and the type check checks only what changed

Status: accepted.

## Context

With every gate's pass kept ([ADR 0019](0019-keeping-gate-passes.md)), a release of pickle's own
spec with nothing changed took 1.4 s. That went on writing the app's 1,103 files from the cache
again, and hashing them again for each gate's key, only to find that nothing had changed. A small
example took 0.15 to 0.2 s.

The type check had a second cost. It is one program over the whole app, so it cannot be split by
file the way the property checks are. Any change, even to one logic body, ran it in full: about
5 s on pickle's own app. A dev build runs it once per round, so a round that rewrote one body
paid the whole 5 s again.

## Decision

**A build whose every input is unchanged is not run again.** `pickle build` hashes, before it
builds:
- every file in the project's folder, but for `.pickle/build`, `.pickle/releases`,
  `.pickle/tmp` and any `node_modules` or `.git` folder;
- every file of pickle's own source, under `packages/*/src`, and each package's `package.json`;
- `bun.lock`, and the `package.json` installed for each package pickle's packages name;
- Bun's version, the platform, the project's path and the build's mode;
- the variables a build reads: `PICKLE_MODEL_PROVIDER`, `PICKLE_CLAUDE_COMMAND`,
  `PICKLE_MODEL_CALLS`, `PATH` and `HOME`, and whether `ANTHROPIC_API_KEY` is set, not its value.

A build that passed, asked no model, and left that hash the same is kept in
`.pickle/build/gates/build.json`, with its summary and a hash of what it wrote. The next build
with the same hash prints that summary and a line saying it did not run. It runs anyway when:
- anything it wrote was changed or removed since;
- `PICKLE_ALWAYS_BUILD=1` is set;
- or the project has a `leadline.json`.

Leadline re-checks proofs with a Lean toolchain that pickle cannot hash, so a project with proofs
always builds. The command line keeps builds. The compiler as a module does not, and nor does a
test that binds its own ports.

**The type check is incremental.** It uses TypeScript's own incremental mode, as
`tsc --incremental` does. The state sits in `.pickle/build/gates/types.tsbuildinfo`: each file's
hash, the shape of what it exports, and its errors. A check then checks again:
- the files that changed;
- the files that import a file whose exports changed;
- and every file, if a global declaration changed.

The pass memo from ADR 0019 still skips the check when nothing changed. Within one process, as
in a dev build's rounds, a file whose text is unchanged is not parsed again.

**A damaged state file means a full check.** TypeScript ignores a state file from another
version. One it cannot read makes pickle say so and check every file. A checker built with
`memo: false` never uses the state.

## Consequences

- Times on a 4-core machine. "Warm" is a build that runs, with every gate's pass kept:

  | Release of | Warm | Kept build |
  | --- | --- | --- |
  | pickle's own spec | 1.4 s | 0.11 s |
  | team-tracker | 0.2 s | 0.06 s |
  | hello | 0.15 to 0.19 s | 0.07 s |

  Before ADR 0019, these builds took 23.6 s for pickle's own spec and 1.6 to 5.6 s for a small
  example.
- The type check of pickle's own app after one logic body changed:

  | Where | Full | Incremental |
  | --- | --- | --- |
  | A new process, as in the next build | 4.8 to 5.1 s | 1.7 s, or 3.0 s the first time that file changes |
  | The same process, as in a repair round | 2.5 to 3.7 s | 0.1 to 0.2 s; 0.8 s the first time; 1.5 to 2.1 s if a shared type changed |

  The first change to a file costs more because TypeScript does not yet know the shape of its
  exports, so it checks every file that imports it.
- A differential test made 90 random edits to a copy of pickle's own app and checked after each,
  both ways. The edits changed shared types, removed files, and added an import before the file it
  names. The incremental and full checks reported the same errors every time.
- A kept build trusts its hash, and the hash does not look inside `node_modules` folders. For
  pickle's own, it covers the version each installed package declares, so an edit that keeps the
  version is not seen. For one in the project's folder, which the app's imports can reach, it
  covers only the project's own files, such as its lock file. [docs/trust.md](../trust.md) lists
  this hole.
- The incremental type check trusts TypeScript to check again every file a change can reach. A
  fresh checkout has no state file, so CI checks every file.
- A kept build prints its summary again, but not the gates' progress lines, since no gate ran.
