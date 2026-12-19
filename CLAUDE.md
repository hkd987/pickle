# Working on pickle

`bun run check` must pass before every push. Pushing to main is allowed.

When a mistake happens more than once, turn it into a deterministic check first: a lint rule in
`eslint.config.js`, a test, or a step in `check:root`. Write it here only if no check can catch it.

Each of these was a repeated mistake, and each now has a check. Don't remove a check to get green:
- **Computed-key assignment** (`obj[k] = v`, which lets `__proto__` replace the prototype). A lint
  rule in `eslint.config.js` for hand-written code, and the same rule in the generated-code lint
  (`packages/adapters/src/code.ts`), which caught it in a generated `digestText`. Build objects with
  `Object.fromEntries`.
- **`Array.isArray`** (widens JSON arrays to `any[]`). Lint rule. Use `isJsonArray` in core and
  `isJsonList` in the runtime.
- **A port added to `CompilerPorts` but not wired.** The `PORT_NAMES` type test in ports, plus the CLI
  wiring test.
- **Feature-file line numbers shifted when copying for Leadline.** A core template test. Scenarios are
  matched to rules by line.
- **Docs that grew hard to read.** The prose limits in `tools/check-docs.ts`: lines of 100
  characters, paragraphs of 6 lines, sentences of 35 words. Split the sentence; don't raise a limit.

## Lessons no check can catch

- **A test fails only under Nx or CI: compare the environment before the code.** Nx sets
  `FORCE_COLOR`, so child processes colour their output and string comparisons fail on escape codes.
  Spawned commands inherit the whole environment unless `env` is given.
- **In JavaScript, an explicit `undefined` argument takes the parameter's default.** In a test helper,
  use `null` to mean "leave this out", not `undefined`.
- **Never let a test pin a bug.** When a test-writer finds a source bug, fix it in `src`. Add a test
  to that package's `test/regressions.test.ts`, with a comment saying what used to happen.
- **Keep the model to its three outputs:** logic bodies, rule trees and step definitions. Anything
  else a build needs belongs in a template, written as a feature in `spec/pickle/features` and built
  into `packages/core/src/self`, where it is reviewed once and deterministic. If generated code keeps
  failing the same way, change the template or the prompt. Don't add repair rounds.

Skills for working on pickle are in `.claude/skills`: `change-self-hosted`, `debug-build` and
`evaluate-vinegar`.
- **A release build must never reach a model.** Code that could ask a model takes the provider as a
  port, and a release binds `noModel`. The e2e gate fails a release with an empty cache to prove this.
