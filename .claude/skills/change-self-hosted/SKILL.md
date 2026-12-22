---
name: change-self-hosted
description: Change one of pickle's self-hosted modules by editing spec/pickle, rebuilding packages/core/src/self, and proving the swap. Use when a change touches anything pickle builds from its own spec (types, rule trees, plans, prompts, templates, the codec, generated app files), when hand-written code needs a new function or type from src/self, or when `bun tools/self-host.ts --check` fails.
---

# Changing a self-hosted module

`packages/core/src/self` is never edited by hand. pickle builds it from `spec/pickle`, and
`bun tools/self-host.ts --check` fails when the committed files differ from what a release build
writes. The background is in [docs/self-hosting.md](../../../docs/self-hosting.md); this is the loop.

## The loop

1. **Edit the spec.** A rule and its scenarios go in a feature under `spec/pickle/features`; a new
   function's signature, with its `uses`, goes in `spec/pickle/shape.yaml`. Write the rule so a
   reader with no code can apply it: the model gets the rule and its scenarios, nothing else.
   The feature's description is not in the prompt, so a term defined only there is a guess: define
   it in each rule that uses it. When the function replaces hand-written code, take every value a
   scenario expects from running that code: a wrong expectation gets a body bent to fit it. When it
   is new, check the expected values against a reference written apart from the spec.
2. **Check it:** `bun run pickle check --dir spec/pickle`. Fix every problem it lists, warnings
   too: `bun tools/self-host.ts --check` fails on any. Keep every scenario inside a rule, or its
   feature's steps see every function and are written again whenever one is added.
3. **Dev build:** `bun run pickle build --dir spec/pickle`. It asks a model only for what
   `spec/pickle/.pickle/cache` does not hold.
4. **Read what came back.** Read each regenerated body under `spec/pickle/.pickle/build/app/src/logic`
   and the `read as:` line of each rule you touched. A body that special-cases one scenario's
   values, or catches a failure and returns a default, means the rule is loose: tighten the rule
   and build again. Never edit generated code.
   Read every steps file a `repair: steps` line names too. A repaired step that leaves out or
   rewrites part of what the function returned before comparing hides a scenario that expects the
   wrong thing: fix the scenario.
   A change of behaviour must reach every scenario that pins the old output, in every feature. A
   scenario left stale makes the model work around the change: a body that filters out a file you
   added, or strips quotes you meant it to respect. Before the build, grep `spec/pickle/features`
   for the old output; after it, read every body that was repaired.
5. **Differential test.** Write a throwaway script in `packages/testkit` that runs the old module
   (`packages/core/src/self`) and the new one (`spec/pickle/.pickle/build/app/src`) on thousands of
   random inputs against an oracle, and counts the outputs that changed. Every change must be one
   the edit intends. Have it print which outcomes its inputs reached: a differential that never
   reaches a path says nothing about it. Delete the script afterwards: unslop fails on leftover
   files.
6. **Swap:** `rm -rf packages/core/src/self && cp -r spec/pickle/.pickle/build/app/src packages/core/src/self`.
7. **Reproduce it without a model:** `bun tools/self-host.ts --check`. A release build must write
   the same files byte for byte.
8. **Stage 2:** `bun tools/stage2.ts`. It builds each example as a release with HEAD's pickle and
   with the working tree's, and prints every difference in the apps they write, their reports and
   their logs. Each difference must follow from the edit.
9. **`bun run check`**, then commit the spec, its `.pickle/cache` and `packages/core/src/self`
   together.

## Generate first, import after

Both builds run the working tree's pickle, and that pickle cannot start while hand-written code
imports something `src/self` does not define yet.
- **A new type or enum:** declare it in `spec/pickle/shape.yaml`, run `bun tools/self-host.ts`
  (types need no model), and only then use it in hand-written code.
- **A new function:** write its feature, run the dev build, and do the swap. Then point the
  hand-written code at it, and run `bun tools/self-host.ts --check`.
- **A template fix the spec itself needs:** the dev build writes spec/pickle's own app with the
  templates in `src/self`, so it fails until the fix is swapped in. Hold back the part of
  `spec/pickle/shape.yaml` that needs the fix, build and swap the fix, then put the part back.

## When the dev build struggles

- **The same `repair:` twice.** Read the rejected files under the spec's `.pickle/build/rejected`
  folder (one folder per round, with every failure) before you change anything else: the log line
  shows only the first failure. Then fix the rule, or the template or prompt in the spec. Do not add
  repair rounds.
- **The log asks for logic of a function you did not touch** (`model: logic for readType`). A rule
  is read as the function its words sound like, and neither its scenarios nor its subject overrule
  that: "A type at a path P is read from..." went to `readType`, and so did "Reading a contract
  reads a type at a path P from...". Stop the build before it rewrites that function. Give each
  such rule a function of its own, named for exactly what it reads (`readContractType` for "A
  contract type at a path P is read from..."), used by the function the scenarios call. Check the
  `read as:` lines once it passes.
- **"rule ...: none of its scenarios calls ...".** The rule's tree names a function its scenarios
  never reach, directly or through a function that uses it. Any build that finds this, a release
  too, marks the rule's cache entry, and the next dev build asks for the tree again with what the
  scenarios called. If it comes back, the rule does not open with its subject: reword it so the
  first words name the function, as `ruleReports`' rule now does.
- **`cache-entry` errors.** Every entry in `.pickle/cache` is sealed with a digest of what it
  holds. An entry restored by hand from an old commit is fine; one edited by hand is refused. Never
  reseal an entry with a script to get past the error: restore it from git, or delete it and let
  the dev build make it again. A tool that must rewrite every entry (a migration such as the one
  that added `digest`) seals each with the generated `sealEntry` and the real hash adapter, and
  says so in its commit.
- **A body keeps failing the same way across functions.** The prompt or a template is at fault.
  Prompts are built from the `prompt` features in `spec/pickle/features`; change them there and go
  round the loop again.
- **The cache key.** A logic body's key holds its stage, the prompt and port versions, the
  hashes of what it reads, and its rules' hashes and trees. It holds neither the prompt's text nor
  the model (ADR 24), so changing either reuses every cached body. To have pieces written again, name
  them: `pickle build --rewrite logic/greet,steps/greetings`. To have every piece written again, bump
  the version in `spec/pickle/features/cache-keys.feature`.
- **Bodies you did not touch are asked again.** A port is a unit that a workflow reads, so a method
  added to a port changes the key of every workflow that reaches it. Diff each body asked again
  against `packages/core/src/self` before the swap.

For any other failure, use the `debug-build` skill.
