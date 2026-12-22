---
name: build
description: Check and build a pickle project, run what it builds, and work out why a build failed. Use when asked to build, verify or run a pickle project, when a pickle build fails or asks a question, or when deciding what to commit after a build.
---

# Building a pickle project

Run these from a checkout of the pickle repository, where `bun run pickle` runs the compiler. Pass
the project's folder with `--dir`.

| command                                       | what it does                                                        |
| --------------------------------------------- | ------------------------------------------------------------------- |
| `bun run pickle check --dir <project>`        | lists every problem in pickle.json, the shape file and the feature files; builds nothing and asks no model |
| `bun run pickle build --dir <project>`        | a dev build: asks a model for whatever is not in `.pickle/cache`, then verifies everything |
| `bun run pickle build --rewrite logic/greet --dir <project>` | a dev build that has the model write that piece again; separate several with commas |
| `bun run pickle build --release --dir <project>` | a release build: asks no model and builds from `.pickle/cache` alone |

Always run `check` before a build, and fix its errors: they are free to find, and a build stops on
them anyway.

## Dev builds

A dev build asks a model for three things only: a rule tree for each rule, the logic of each
operation or function, and the step definitions of each feature. Templates write everything else.
Gates then decide: the type check, lint, each rule's property on random inputs, and every scenario.
A failing piece goes back to the model with its failures, for a fixed number of rounds.

When only what a body reads changed (a new field on its entity, say) and its rules did not, a dev
build tries the cached body first and asks the model only if the gates fail it. The report counts
such a body as `carried`. A release build never does this: it needs the cache to hold every piece
under its exact key, so run a dev build after any change and commit the cache it writes.

`PICKLE_MODEL_PROVIDER` chooses the model: `claude-cli`, the default, runs the `claude` command;
`anthropic` calls Anthropic's API and needs `ANTHROPIC_API_KEY` and a full model id; `openai` calls
any OpenAI-style API at `OPENAI_BASE_URL`, and needs the model's prices in `PICKLE_MODEL_PRICES`;
`none` asks no model, so anything not cached fails. Changing the model in `pickle.json` keeps every
cached piece: use `--rewrite` for the ones the new model should write. `PICKLE_MODEL_CALLS` sets how many calls run at once (4 by default); set it to 1
when the provider limits your rate.

**After a dev build that passes, commit `.pickle/cache`.** It holds every rule tree, logic body and
step definition the build accepted. A release build reads only that folder, so two checkouts of
one commit build the same app, byte for byte. Never commit `.pickle/build`. Never edit an entry
in `.pickle/cache` by hand: each is sealed with a digest, and pickle refuses one that was changed.

## Reading the output

While it runs, a build prints what it asks for and what goes back:
- `model: logic for applyCoupon`: a request to the model.
- `gates: round 2`: a round of checks.
- `repair: logic for tableRow: Scenario "no cells" ... failed. ...`: a piece going back to the
  model, with the failure it must fix.
- `wait: logic for describe until area pass`: a function held back until the functions it calls
  pass.
- `pickle: nothing this build reads has changed since the last one, ...`: no gate ran. The last
  build passed, and no file of the project or of pickle has changed since, so its summary is shown
  again. Set `PICKLE_ALWAYS_BUILD=1` to run the build anyway.

At the end, a line for each rule:

```text
  ok   discount-never-negative [@prove], property passed (200 runs), scenarios 1/1
       read as: For any call to apply coupon where the percent is at least 0, ...
       proof: proved on the model: Leadline re-checked the proof on its model of applyCoupon in ...
```

`ok` is verified, `FAIL` failed, and `--` was not built. **Read every `read as:` line.** It is the
rule tree read back in words: what pickle actually checks for the rule. When it is not what the
rule means, reword the rule. A rule tagged `@prove` also has a `proof:` line: `proved on the
model`, `refuted`, or `not proved` with the reason. A project opts in to proofs with a
`leadline.json` beside `pickle.json`; without one, every such rule is `not proved`, and the build
still passes. Re-checking a proof needs Lean: Leadline's `install-lean.sh` installs it. In `.pickle/build/report.json`, each rule that passed has an `assurance`: `checked`,
or `proved-on-model` when Leadline proved it. Then come any `failure:` lines, the count of what was reused, carried,
generated and repaired, the model calls and their cost, and `build verified` or `build failed`. The same
report is in `.pickle/build/report.json`.

## When a build fails

- **`error:` lines before any rule.** The project has a problem `check` would show. Fix it first.
- **"Function ... has no rule" or "Operation ... has no rule".** No rule went to it. Write a rule
  that opens with its subject, or reword one that went to the wrong function.
- **"rule ...: none of its scenarios calls ...".** The rule's tree names one operation or
  function, but the rule's scenarios passed without calling it, or a function that uses it. The
  next dev build asks for the tree again and says what the scenarios called. If the line comes
  back, open the rule with the subject its scenarios test, or move the scenarios to the rule they
  test.
- **"rule ...: the prover refuted it: ...".** Leadline's proof attempt found an input that breaks
  the rule. Read the reason: either the rule is wrong for that input, so add the `Assumes:` line
  it needs, or the code is, so add a scenario for that input and build again.
- **`question about rule ...`.** The model found the rule unclear. Make the rule exact, then build
  again.
- **The same `repair:` failure twice.** The model keeps reading the rule or a step the same wrong
  way. Read the failing scenario and the generated body, in
  `.pickle/build/app/src/logic/<name>.ts`, between its `body` markers. Usually the rule is loose:
  say the case outright, and add a scenario for it. If a step's value lost its white space, move
  the value to a doc string. Pieces that went back to the model are kept, with their failures,
  under `.pickle/build/rejected/round-<n>/`.
- **"A release build calls no model, and ... is not in the cache."** Something changed since the
  last dev build. Run a dev build and commit `.pickle/cache`.
- **`cache-entry`: "The cache entry was changed after pickle wrote it" or "has no digest".** An
  entry in `.pickle/cache` was edited by hand or by a merge. Restore it from git, or delete the
  file and run a dev build to make it again. Never work the digest out by hand to make it pass.

Never edit generated code. Everything under `.pickle/build` is written again by the next build.
Change the feature files or the shape file instead.

## Running a service

```sh
bun <project>/.pickle/build/app/src/main.ts serve --port 8080
```

- `PICKLE_DATABASE_URL` is a Postgres database to keep records in, such as
  `postgres://user@host:5432/name`. The service makes its tables at start. Without it, records go
  in the SQLite file `PICKLE_DATABASE`, which is `data.sqlite` by default.
- `PICKLE_API_TOKENS` lists the accepted sign-in tokens as `name=token` pairs, separated by commas.
- `PICKLE_LOG=silent` turns logging off.
- `PICKLE_LEAVE_COLUMNS` lists columns whose field is gone and whose values may stay behind, as
  `table.column`, separated by commas. Without it, a service whose table has a column no field uses
  logs `migrate-failed` and stops, since a renamed field would start empty. Ask the person which they
  meant: renamed (then they rename the column too, and keep the values) or removed (then this
  setting). Never set it to get past the message.

`.pickle/build/app/contract.md` lists every route, with its body, its reply and its errors.
`.pickle/build/app/src/client/index.ts` is a typed client for those routes, which a UI or another
service can copy: it imports nothing. `pickle client --from <contract.json> --to <file>` writes the
same client from the service's `contract.json` alone, with no project and no model.
