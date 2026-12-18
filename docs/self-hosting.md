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

After rung 4c, pickle builds all of `core` but its index, with the project loader, the build loop
and the command line. What stays hand-written in `compiler` and `cli` binds ports to adapters,
which is the profile's job:
- `compiler` turns the adapters' answers into the promises the workflows take, and counts what the
  model was asked.
- `cli` chooses the model provider and binds the shell.

`ports` keeps the interfaces the adapters implement. The ports the workflows take are declared in
`spec/pickle/shape.yaml`. To see the split, count the lines in `packages/core/src/self`, which
pickle builds, and in `packages/compiler/src` and `packages/cli/src`, which it does not.

## The gap

When this work began, pickle described far less than pickle is. Each missing capability became part
of pickle, and then part of pickle's own spec:

| Pickle described                                          | Pickle itself is                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| one kind of app: an HTTP service over SQLite              | a command line                                                           |
| entities with flat money, int, text and bool fields, plus state machines | nested and recursive data: shapes, features, rule trees, JSON, results |
| operations on one entity, with flat inputs; pure, synchronous logic | hundreds of functions over text and trees: parsers, printers, planners |
| numeric properties (bounds, monotonic, conservation …) and HTTP scenarios | properties over text and trees: round trips, idempotence, exact output |
| no I/O in logic                                           | an asynchronous build loop over files, a model, a type checker and processes |
| built-in profiles only                                    | third-party adapters: Gherkin, the TypeScript compiler API, fast-check   |

The capabilities, and where each stands:
1. **Value types.** Records, lists, optional fields, maps, tagged unions and recursive types. Built.
2. **Functions.** Pure operations that belong to no entity and no route, built into a library
   module. Built.
3. **Checks for text and trees.** Built:
   - golden examples (this input gives exactly this output);
   - round trips (parse after print);
   - idempotence and determinism;
   - scenarios that call functions directly instead of over HTTP.
4. **Command lines.** Commands with arguments, exit codes and output, plus scenarios that run them.
   Built ([ADR 0010](adr/0010-command-lines.md)).
5. **Workflows.** Asynchronous operations that may use declared ports and nothing else. Built
   ([ADR 0009](adr/0009-workflows-over-ports.md)).
6. **Project profiles.** A project brings adapters for the ports its shape declares. Built.
7. **A single binary** (milestone M2), so stage 1 is a real executable. Not built.

## The ladder

Each rung is a deterministic check in `packages/e2e/test/self-host.test.ts`. A rung that does not
pass yet is a `test.todo`, so every test run shows how far self-hosting has come.

| rung | pickle builds                                                                 | needs |
| ---- | ----------------------------------------------------------------------------- | ----- |
| 1 ✓  | `core/names`: identifier casing and reserved names                             | 1, 2, 3 |
| 2 ✓  | `core/json`, `result`, `reply` and the gate-report decoders                    | json, results, records, enums |
| 3 ✓  | `core/shape`, `spec`, `config`, `ruletree`, `plan`, `prompts` and the templates | tagged unions, recursive types, golden examples at scale |
| 4 ✓  | `compiler` and `cli`, over pickle's adapters as a profile                      | 4, 5, 6 |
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

## Rung 1: done

Pickle builds its names module from `spec/pickle`:
- the shape declares 11 functions;
- `features/names.feature` has 13 rules, with 137 golden examples in Scenario Outlines.

The output is committed in `packages/core/src/self`, and the hand-written `names.ts` is deleted.

The capabilities that rung 1 added to pickle:
- **Libraries.** `"kind": "library"` in `pickle.json`. A library has no profile and no routes.
- **Functions.** Each has positional parameters, list types and `uses`, and the template imports
  the functions it uses.
- **Checks for text.** These are:
  - property checks on values that are not records;
  - the idempotent pattern for functions: `f(f(x)) = f(x)`;
  - scenarios that call functions through `world.call`;
  - Examples tables in the logic prompt.

How it was verified:
1. Before any model ran, every example row was checked against the hand-written module.
2. The first dev build passed in two gate rounds, after the model repaired two functions. It made
   27 model calls and cost $0.28.
3. **Differential.** On 20,000 random inputs per function, the generated module agreed with the
   hand-written one. The inputs included Unicode, control characters and emoji. Then `names.ts` was
   deleted.
4. **Stage 1.** A release build reproduces the module byte for byte from the cache, with no model.
   The e2e test `rung 1` checks this on a fresh checkout. It also checks that `names.ts` stays
   deleted.
5. **Stage 2.** The pickle that runs on the generated module builds the pilot and `spec/pickle`
   byte for byte as the hand-written pickle did.

## Rung 2: done

Pickle builds its JSON, reply and report modules, and the types they use, from `spec/pickle`:
- the shape adds 7 functions and 6 declared types (records and enums);
- `features/json.feature`, `replies.feature` and `reports.feature` add 10 rules, checked by 173
  scenario runs, most of them golden examples in Scenario Outlines.

The hand-written `json.ts`, `result.ts`, `reply.ts` and `gates.ts` are deleted. Core imports
`Json`, `Result`, the report types and the functions from `src/self`. Only `isStringArray` stays
hand-written, in `lists.ts`, built on the generated `isJsonArray`.

The capabilities that rung 2 added to pickle:
- **Value types.** `json`, `result<value, error>`, and records and enums declared under `types:` in
  the shape. Record fields may be optional (`name?`). Recursive types were refused until step 3a.
- **The types module as `T`.** A function whose signature uses the types module imports it as
  `import * as T`, so no import is ever unused.
- **Doc strings.** A step's doc string reaches the prompts and the rule hash, and outlines may put
  placeholders in it, so an example can be many lines long.
- **Subject words.** `subjectWords` in `pickle.json` lists the technology words a project is about.
  Pickle's features talk about JSON, TypeScript, JavaScript, YAML, Bun and HTTP; any other
  technology word is still refused.

How it was verified:
1. Before any model ran, the hand-written modules were aligned with the spec: `prettyJson` sorts keys
   like `canonicalJson`, the decoders accept only safe integers, and `bodyBlock` reads the function
   name literally. Each fix has a test in `core/test/regressions.test.ts`. Then every one of the 173
   scenario runs was checked against the hand-written modules.
2. The first dev build passed in two gate rounds, with one function repaired by the model. It made
   22 model calls and cost $0.52.
3. **Differential.** On 50,000 random inputs per function, the generated modules agreed with the
   hand-written ones. The inputs included replies assembled from fences, line breaks and function
   headers, and reports with near-valid items. The first run found one disagreement: a language
   asked for in upper case. The rule now says that languages match ignoring letter case, with
   examples, and a second dev build regenerated `codeBlock`. Then the hand-written modules were
   deleted.
4. **Stage 1.** The e2e test `rung 2` checks a release build with no model from a fresh checkout,
   and that it reproduces `src/self` byte for byte.
5. **Stage 2.** The pickle that runs on the generated modules builds the pilot byte for byte as the
   hand-written pickle did.

## Rung 3: done

Rung 3 moves the model and the modules that read the shape and the features. It goes in steps, each
committed on its own:

| step | what moves                                                                     | status |
| ---- | ------------------------------------------------------------------------------ | ------ |
| 3a   | the shape language gains tagged unions and recursive types; `isKeyword`        | ✓      |
| 3b   | `core/model`: pickle's own types are declared in `spec/pickle` and generated    | ✓      |
| 3c   | `shape-types`, `declared`, `functions`, `shape` and `config`                   | ✓      |
| 3d   | `ruletree`, `spec` and `plan`, with the ports as inputs                        | ✓      |
| 3e   | the helpers that write types ✓, names and field code ✓, the contract ✓, the app's own files ✓, the types module ✓, logic files and the codec ✓, value specs and check files ✓, routes ✓, the whole app ✓, `prompts` ✓ | ✓      |

### 3a: unions, recursion and names

The capabilities that step 3a added to pickle:
- **Tagged unions.** A type declared as `{ union: { variant: { field: type } } }` is an object
  whose `kind` names its variant. A variant may have no fields. Variant names are lower case words
  joined by hyphens, and no variant may declare a field named `kind`. The types module writes a
  union as a TypeScript union of object types, and the logic prompt tells the model to switch on
  `kind`.
- **Recursive types.** A type may contain itself, through other types too, as long as it has a
  finite value: a cycle must pass through an optional field, a list, or a union with a variant that
  leaves it. Otherwise the shape is refused with `no-finite-value`, naming the cycle.
- **Named value specs.** The checks name declared types (`{ kind: 'ref', name }`) and share one
  `test/value-types.ts`, so a recursive type is written once. The testkit generates recursive
  values to a fixed depth, then falls back to each type's smallest value.
- **Names.** A parameter, a function, or a field of an entity or operation may not be a JavaScript
  keyword, as `isKeyword` in `features/names.feature` defines it. A declared type's fields may be,
  since they are only read as properties. Words such as `type`, `error` and `fields` are allowed, since
  pickle's own model uses them. A function may not take a name the generated library uses (`check`,
  `calls`, `ok`, `err`, `isObject`, `isJsonArray`), and a parameter may not share a name with its
  function or a function it uses.

How it was verified:
1. Every keyword example was checked against JavaScript itself, in strict mode: 62 rows, no
   difference. The dev build passed in one gate round, with 6 model calls for $0.23.
2. The testkit conformance tests generate unions and recursive types, and check that every
   generated value conforms and that wrong values are named precisely.
3. `adapters/test/generated-recursive-library.test.ts` builds a library over a recursive expression
   type and runs it through the real gates: type check, lint, properties and scenarios. A body that
   returns an unknown variant fails with a message naming it.

### 3b: the model

`spec/pickle/shape.yaml` declares pickle's model: the shape, the features and the rule trees, in
32 types. The generated types module replaces `core/src/model.ts`, which is deleted, and core imports
the model from `src/self`. Comments in the shape file now carry what the model's doc comments said.

The capabilities that step 3b added to pickle:
- **A union's variant may name a declared record.** `Callable: { union: { operation: Operation,
  function: Fn } }` makes `Operation` and `Fn` records that always carry their `kind`, wherever they
  are used, so `Shape` can list operations and functions on their own. A record has one kind: two
  unions that name it must give it the same variant name.
- **Bounds are tagged.** A bound in memory is `{ kind: 'value', value }` or `{ kind: 'ref', ref }`.
  The model still writes `{"value": 3}` and the cache keeps that form, so no cached tree or hash
  changed.
- **The steps contract shows only the types functions reach.** Declaring a type that no function
  uses changes no steps. Pickle's model is such a type today, so declaring it cost one dev build of
  the four steps files and nothing else.

What changed in the code:
- the enum constants follow the generated names: `SCALAR_TYPE_VALUES`, `PATTERN_VALUES` and
  `ASSURANCE_LEVEL_VALUES`;
- `FieldPath` is now plain `string`, because the shape language has no aliases.

How it was verified:
1. The dev build passed in one gate round: 4 model calls for $0.21, all of them steps.
2. Core type-checks against the generated model, and every test passes. A new test checks that a
   tree's bounds encode to the form the cache keeps and decode back to the same tree.
3. **Stage 1.** The e2e test `rung 3b` checks the release build's types module, and the fixed point
   holds for all 21 files in `src/self`.
4. **Stage 2.** The pickle on the generated model builds the pilot byte for byte as the pickle
   before it did.

### 3c, part 1: names and types

`features/types.feature` specifies how pickle reads and prints the types the shape file writes, and
checks names. It has 8 rules and 102 scenario runs. Pickle builds the 7 functions from it:
- `typeText`, which prints a type;
- `readValueType` and its helper `splitTopLevel`, which read a type in a signature or a declared type;
- `readType` and `readFields`, which read the flat fields of entities and operations;
- `checkForm` and `checkName`, which check how a name is written and that code can use it.

Before the spec was written, the hand-written readers became pure functions with the same
signatures the spec declares:
- they return a result or their problems instead of pushing to a list;
- a name's form is the enum `NameForm` instead of a predicate;
- a scope lists its names instead of holding sets.

Only `problem` and `entries` stay hand-written in `shape-types.ts`, for the readers that move next.

How it was verified:
1. Every one of the 102 scenario runs was checked against the hand-written readers before any model
   ran.
2. The dev build passed in three gate rounds, with `readFields` and one steps file repaired. It made
   23 model calls and cost $0.69. The new functions use pickle's model types, so the steps contract
   grew and every feature's steps were written again.
3. **Differential.** On 50,000 random inputs per function, the generated readers agreed with the
   hand-written ones. The inputs included printed types with white space around them, fragments of
   the type grammar glued together, and any JSON value. Every branch was reached, including results
   with problems on both sides.
4. **Stage 1.** The e2e test `rung 3c` checks the release build, and the fixed point holds for all
   28 files in `src/self`.
5. **Stage 2.** The pickle on the generated readers builds the pilot byte for byte as the pickle
   before it did.

### Each feature's steps see only their functions

Part 1 of step 3c wrote every feature's steps again, only because new functions widened the one
contract all steps prompts shared. Now each feature of a library has its own steps contract: the
functions its rules' trees name, and the declared types those reach. A feature with scenarios
outside any rule, or a rule with no tree yet, sees every function. A service's steps still see its
whole contract. A new function now costs the steps of its own feature, and nothing else.

### 3c, part 2: declared types

`features/declared.feature` specifies how pickle reads the `types` section of the shape file and
what it then asks of the types. It has 14 rules and 119 scenario runs. Pickle builds 14 functions
from it:
- `readEnumValues`, `readRecordFields`, `readVariants` and `readDecl`, which read one declaration;
- `tagRecords`, which gives each record a union names its variant's kind;
- `readTypes`, which reads the whole section and checks its names;
- `namedIn`, `machinesIn`, `declFields` and `typeUses`, which list what a type refers to;
- `cycleFrom`, `finiteTypes` and `checkFinite`, which find the types no finite value can have;
- `reachableTypes`, which finds the types some types reach.

`signatureTypes`, `functionTypes` and `functionView` stayed in `declared.ts` and moved with the
functions in part 3.

Before the spec was written, `declared.ts` became pure functions with the signatures the spec
declares. Each reader returns what it read with its problems, `cycleFrom` returns an empty chain
for a type that does not contain itself, and `finiteTypes` returns a list in declaration order.

Three things were wrong, and each was fixed where it was:
- **Writing the spec** showed that a kind clash named the last variant that agreed on a record's
  kind, not the first. It now names the first. Core's regression test covers it.
- **The differential** showed the finite-types rule left out how a union's variant counts. The
  generated code followed the record a variant names, so a union whose variant names itself had no
  finite value: a second report of a mistake already reported as `bad-union`. The rule now says a
  variant is judged by the fields it holds, with examples before and after tagging.
- **The build report** counted 28 scenarios for a rule with 7. A rule's report took every scenario
  run on one of its lines, in any feature. `ruleOfScenario` now compares feature paths in the form
  the harness writes them, and the compiler's regression test covers it.

How it was verified:
1. Every one of the 119 scenario runs was checked against the hand-written readers before any model
   ran.
2. The first dev build passed in three gate rounds, with 45 model calls for $1.41. The two rule
   changes above took two more builds, with 11 calls for $0.80.
3. **Differential.** On 50,000 random inputs per check, the generated functions agreed with the
   hand-written ones in all 17 checks. The inputs were random `types` sections: enums with repeats
   and empty values; records with optional, repeated and `kind` fields; unions whose variants name
   records, themselves, other unions or nothing declared; and any JSON value. The queries ran on
   both tagged and untagged declarations. Every line of the 14 functions ran, except one guard that
   cannot be reached.
4. **Stage 1.** The e2e test `rung 3c` checks the release build, and the fixed point holds for all
   42 files in `src/self`.
5. **Stage 2.** The pickle on the generated readers builds the pilot byte for byte as the pickle
   before it did.

### 3c, part 3: functions

`features/functions.feature` specifies how pickle reads a function in the shape file, checks how
functions use each other, and checks what the shape declares for the kind of app it builds. It also
specifies the part of the shape a function's body works with, which the logic prompt shows and the
cache key reads. It has 10 rules and 67 scenario runs. Pickle builds 6 functions from it:
`readFunction`, `checkUses`, `kindProblems`, `signatureTypes`, `functionTypes` and `functionView`.
`functions.ts` and `declared.ts` are deleted. `AppKind` is now declared in `spec/pickle`, so the
generated `kindProblems` can take it.

Before the spec was written, `readFunction` and `checkUses` became pure: they return what they read
with their problems, instead of pushing to a list.

How it was verified:
1. Every one of the 67 scenario runs was checked against the hand-written functions before any
   model ran. All matched the first time.
2. The dev build passed in three gate rounds, with `readFunction` and one steps file repaired. It
   made 20 model calls and cost $0.79.
3. **Differential.** On 50,000 random inputs per function, the generated functions agreed with the
   hand-written ones. The inputs were functions with any keys and values; names the library uses,
   reserved names and keywords; lists of functions that use themselves, each other and undeclared
   names; and shapes with random functions, machines and declared types. Every line ran, except a
   guard for a value no JSON object can hold.
4. **Stage 1.** The e2e test `rung 3c` checks the release build, and the fixed point holds for all
   48 files in `src/self`.
5. **Stage 2.** The pickle on the generated functions builds the pilot byte for byte as the pickle
   before it did.

### 3c, part 4: the shape file

Three features specify how pickle reads the whole shape file:
- `features/machines.feature`: a machine's states, transitions and what each state requires;
- `features/operations.feature`: an operation's entity, input, output and the fields it changes;
- `features/shape.feature`: the file's keys and sections, which names may clash, what is public,
  and the units the cache key hashes.

Together they have 18 rules and 99 scenario runs. Pickle builds 4 functions from them: `readMachine`,
`readOperation`, `readShape` and `shapeUnits`. `shape.ts` keeps only the finders over a read shape,
such as `findEntity` and `callables`, until step 3e builds those too. `shape-types.ts` is deleted,
because nothing hand-written reads the shape file any more.

Before the spec was written, the readers became pure:
- `readMachine`, `readOperation` and `readShape` return what they read with their problems;
- `readOperation` takes the entities as a list;
- `shapeUnits` returns a list of units instead of a map.

How it was verified:
1. Every scenario run was checked against the hand-written readers before any model ran. Two
   examples used reserved words as names ("items" and "Broken") and were renamed.
2. The first dev build passed in three gate rounds. It made 32 model calls and cost $1.33.
3. **Differential.** The generated readers agreed with the hand-written ones on 50,000 random
   inputs per check, except `readMachine` and `readShape`. They reported a bad state and a repeated
   state in a different order. The spec had not said which comes first, so `machine-states` now
   says each state is checked for both before the next, with an example that tells the two orders
   apart. The second dev build regenerated `readMachine` and `readShape`, in two gate rounds, with
   7 model calls, for $0.47. Then all 5 checks agreed.
4. **Coverage.** A probe showed three paths the random inputs never reached:
   - a transition repeated exactly;
   - a list of required states holding something other than text;
   - a valid shape with operations.

   Two targeted checks added inputs for these paths, and they also agreed on 50,000 inputs each.
   After that every line ran, except a guard the code before it makes unreachable.
5. **Stage 1.** The e2e test `rung 3c` checks the release build, and the fixed point holds for all
   52 files in `src/self`.
6. **Stage 2.** The pickle on the generated readers builds the pilot byte for byte as the pickle
   before it did.

### 3c, part 5: pickle.json

`features/config.feature` specifies how pickle reads a project's `pickle.json`, and
`features/config-sections.feature` how it reads the profile and the build settings in it. Together
they have 21 rules and 165 scenario runs. Pickle builds `decodeConfig`, `readProfile` and
`readBuild` from them, and the types `Config`, `ProfileSource`, `Setting` and `BuildSettings` are
declared in `spec/pickle`. `config.ts` is deleted. The name of the file, `pickle.json`, moved to the
compiler, which is the only part that reads it.

Before the spec was written, the hand-written module was changed in four ways:
- **The technology words are an input.** `decodeConfig` takes them, so the list stays with the
  feature-file checks that use it.
- **The settings are a list** of names and values, because the shape language has no maps.
- **Null is a value, never a default.** A key left out takes its default. A key given, null
  included, must be valid. Before, null took the default for features, shape, kind and settings,
  but was refused for profile, build and subjectWords.
- **Build problems come in the order of the settings.** Before, a bad `targets` came first.

Two core regression tests cover the last two changes. Pickle's own `subjectWords` gained yaml and
bun, which the rules about the shape file's default name and the release targets must use.

How it was verified:
1. Every one of the 165 scenario runs was checked against the hand-written module before any model
   ran. All matched the first time.
2. The dev build passed in two gate rounds, with both steps files repaired once. It made 28 model
   calls and cost $0.74.
3. **Differential.** On 50,000 random inputs per check, the generated functions agreed with the
   hand-written ones. The inputs were profiles with every kind of source and stray keys, build
   settings with numbers at and around each bound, whole files with any keys and values, and valid
   files, so the read config is compared too. Every line ran.
4. **Stage 1.** The e2e test `rung 3c` checks the release build, and the fixed point holds for all
   55 files in `src/self`.
5. **Stage 2.** The pickle on the generated reader builds the pilot byte for byte as the pickle
   before it did.

### 3d, part 1: signatures and restating

`features/signatures.feature` specifies the paths of a signature that rule trees name, with their
types, sides and words; an operation's output fields; and the parameter an idempotent function's
result is fed back into. `features/restating.feature` specifies how a rule tree and its assumptions
read back in plain words. Together they have 14 rules and 65 scenario runs. Pickle builds
`signatureFields`, `outputFields`, `idempotentParam`, `describeAssumption` and `restate` from them,
and `ruletree.ts` keeps only the decoder and encoder of rule trees, which move next.

Before the spec was written, two functions changed to fit the shape language:
- `idempotentParam` returns the parameter's name, or empty text when there is not exactly one,
  because a function's output cannot be optional;
- `encodeRuleTree` returns JSON.

How it was verified:
1. Every one of the 65 scenario runs was checked against the hand-written functions before any
   model ran. All matched the first time.
2. **A rule went to the wrong function.** The first dev build failed after four gate rounds. The rule
   about how a signature spaces a name never said "signature", so the extractor gave it to `words`,
   an older function about splitting names. Two things followed. The prompt for `signatureFields`
   lacked the rule, so the model guessed, and wrote "ABc" as "a bc". And `words` was rebuilt with
   the extra rule, which overwrote its cache entry. The rule now starts "The words of a signature".
   Restoring the committed cache entry for `words` gave back the committed `words`, byte for byte.
   The lesson, for writing rules: name what the rule is about in its first words.
3. **Differential.** `outputFields` disagreed with the hand-written one on an entity that repeats a
   field name. It took every field with a changed name, while `signatureFields` took the first.
   No shape pickle reads repeats a field name, but the two functions should agree. The hand-written
   one now takes the first, and the rule says so; a core regression test covers it. After that the
   generated functions agreed on 50,000 random inputs per function. The inputs were:
   - raw shapes with any names, repeats included;
   - shapes `readShape` read from random service and library files;
   - assumptions and rule trees of every pattern, with amounts up to the largest safe integers, and
     paths the signature has and does not have.

   Every line ran.
4. The dev builds cost $1.37 in all, $0.93 of it in the failed first build.
5. **Stage 1.** The e2e test `rung 3d` checks the release build, and the fixed point holds for all
   60 files in `src/self`.
6. **Stage 2.** The pickle on the generated functions builds the pilot byte for byte as the pickle
   before it did. The pilot's generated checks and its rule reports use these functions.

### 3d, part 2: rule trees

`features/rule-trees.feature` specifies how pickle reads the rule tree a model writes for a rule,
against the rule and the shape, and how it writes a rule tree back as JSON for the cache. It has 16
rules and 110 scenario runs: the operation, the fields a tree may name and on which side, each
pattern, the bounds, the assumptions, the questions, the order of the problems, and the round trip.
Pickle builds `decodeRuleTree` and `encodeRuleTree` from it. `ruletree.ts` is deleted, and so is
`lists.ts`, because nothing used `isStringArray` any more.

Before the spec was written, the hand-written module changed in two ways:
- `decodeRuleTree` takes JSON, not any value, and the compiler passes it null for a cache entry
  with no tree;
- `encodeRuleTree` builds the JSON part by part. It used to copy the tree through
  `JSON.stringify` and `JSON.parse`.

How it was verified:
1. Every one of the 110 scenario runs was checked against the hand-written module before any model
   ran. All matched the first time.
2. The dev build passed in 2 rounds, with 24 model calls, for $0.99. The extractor gave 15 rules to
   `decodeRuleTree` and the last to `encodeRuleTree`.
3. **Differential.** The first run found that the two encoders disagreed on -0. The copy through
   JSON wrote it as 0; the generated encoder keeps it, so the tree reads back as it was. Both print
   as 0, so no cache key changes. After the hand-written encoder was rewritten to match, the
   generated functions agreed with it on 50,000 random inputs per check:
   - `decodeRuleTree` on random replies against random shapes and rules: 49 in 5,000 read cleanly;
   - `decodeRuleTree` on trees built to be valid, with a few fields broken: 1,603 in 5,000 read
     cleanly;
   - `encodeRuleTree` on every pattern and bound;
   - reading the encoded JSON back gives the same tree.

   Every line of both generated functions ran.
4. **Stage 1.** The e2e test `rung 3d` checks the release build, and the fixed point holds for all
   62 files in `src/self`.
5. **Stage 2.** The pickle on the generated functions builds the pilot byte for byte as the pickle
   before it did. That build reads every cached rule tree of the pilot with the new decoder, and
   keys the cache with the new encoder.

### 3d, part 3: feature files

Four feature files specify how pickle reads feature files, with 27 rules and 127 scenario runs:
- `technology-words.feature`: the technology words, and how one is found in a text;
- `wordings.feature`: the texts Leadline is asked about, and how its answers are looked up;
- `rule-blocks.feature`: how a Rule: block is read, with its id, pattern, level and problems;
- `feature-files.feature`: how steps, scenarios and whole files are read, in which order, with which
  problems, and which rule a scenario run belongs to.

Pickle builds `technologyWords`, `technologyWord`, `wordingTexts`, `wordingOf`, `readStep`,
`readScenario`, `readRule`, `readSpec` and `ruleOfScenario` from them, and `spec.ts` is deleted.

**The RuleIdentity port as data.** Rule ids must match Leadline's exactly, so they come from
Leadline's library through a port. The shape language has no function-typed inputs, so `readSpec`
cannot take the port's functions. The port is now one function from a text to Leadline's wording of
it: the text normalized, the slug of the normalized text, whether the text is a rule id, and its
Assumes: lines. `wordingTexts` lists the texts to ask about. The compiler asks the port about each,
and passes the answers to `readSpec` as data. The adapter composes Leadline's four functions, as
before. The hasher port of `plan` can take the same form.

Before the spec was written, the hand-written reader was split into the nine functions and changed
in these ways:
- `technologyWord` takes the technology words as input, and `technologyWords()` replaces the
  constant;
- only the 26 letters a to z match in either case, so the long s and the Kelvin sign no longer
  match s and k; a word in the list that is not lowercase letters and digits, in groups joined by
  single spaces, is never found;
- every text is checked for technology words as Leadline normalizes it;
- `ruleOfScenario` returns a list holding the rule, or none, and compares paths without one leading
  `features/`.

How it was verified:
1. **A bug found while writing the examples.** `readRule` looked up the slug by the rule's normalized
   text, but the port is asked about the name as written. A name with extra white space found no
   wording and took its own text as its id. The fix and a core regression test went in first.
2. Every one of the 127 scenario runs was checked against the hand-written functions before any
   model ran. All matched the first time.
3. **A template bug.** The first dev build stopped after one round. `technologyWords` is pickle's
   first function with no parameters, and its check called it through `(input) => technologyWords()`.
   That declares a parameter it never reads, so the type gate refused the template's own output,
   which the model cannot repair. Checks now call such a function through `() => f()`. An adapters
   regression test type-checks a generated library with one.
4. The second dev build passed in 2 rounds, with 13 model calls, for $0.17; both builds cost $1.28.
   Every rule went to the function it was written for: each rule starts with the words of its
   subject, as part 1 taught.
5. **Differential.** The generated functions agreed with the hand-written ones on 50,000 random
   inputs in each of ten checks. The inputs were:
   - texts built from technology words in every case, the long s, the Kelvin sign, white space of
     every kind and word characters around them;
   - lists of words with malformed ones among them;
   - feature files with tags of every kind, repeated paths, empty names and Assumes: lines;
   - wordings from a Leadline-like port, partial ones, and random ones.

   The model wrote its own matcher for technology words, not a regular expression. It agreed on
   every input, and every line of the nine functions ran.
6. **The types module outgrew the file-length limit.** With the new types it reached 430 lines, and
   unslop's limit is 400. The template now gives each declared type a file of its own, under
   `src/types/declared`, which `src/types/index.ts` exports. The prompts still show the module as
   one text, byte for byte as before. pickle's index is now 98 lines, beside 69 files of one type
   each.
7. **Stage 1.** The e2e test `rung 3d` checks the release build, and the fixed point holds for all
   140 files in `src/self`.
8. **Stage 2.** The pickle on the generated reader builds the pilot byte for byte as the pickle
   before it did.

### 3d, part 4: cache keys

`cache-keys.feature` specifies what each cache key is a hash of, with 6 rules and 26 scenario runs:
- a rule's fingerprint: what a change to the rule should rebuild, and not where the rule is;
- the reads of an operation or a function: the entries of the shape its signature depends on;
- the read hashes of those entries, with missing for an entry that has none;
- the inputs of the logic key, the steps key and the rule tree key.

Pickle builds `ruleFingerprint`, `operationReads`, `readHashes`, `logicKeyInput`, `stepsKeyInput`
and `ruleTreeKeyInput` from it, and `plan.ts` is deleted.

**The hash port as data.** Core no longer applies the hasher. Each key function returns the JSON
value its key is a hash of, and the compiler hashes the value's canonical text through its port.
Shape hashes are a list of `UnitHash` records in place of a map, and the logic key takes each rule
as its id, its hash and its tree. The `Hasher` type moved to `ports`.

Before the spec was written, `plan.ts` was changed in one commit, checked on its own:
- the hasher became data, as above;
- the exports nothing used went: `readsUnchanged`, `hashRecord`, `templateShare`, `BuildStats`,
  `UnitStatus` and `TEMPLATE_VERSION`;
- every key stayed byte for byte the same. The release self-host check and the stage 2 pilot build
  both reuse the committed cache, so a changed key would have made them ask a model and fail.

How it was verified:
1. Every one of the 26 scenario runs was checked against the hand-written functions before any
   model ran. All matched the first time. The examples pin the order of UTF-16 code units (`Zeta`
   before `alpha`, `a-10` before `a-9`), rules with the same id keeping their order, doc strings
   with quotes, control characters and emoji, and entries named `constructor` and `toString`, which
   a lookup through a plain object would get wrong.
2. **A mistake in the examples.** The first dev build passed, but its step definitions rewrote the
   background shape before using it. Some example entities and operations had list and result
   fields, and a field may only have a scalar or a machine type. The runtime refused the shape at
   the call, and the model rewrote it rather than fail. The examples now use only field types the
   shape language allows, and the step definitions pass the shape through unchanged. The scratch
   check of examples against the hand-written code did not catch this, because it does not check
   inputs against the declared types.
3. Each dev build took 3 or 4 rounds for the step definitions; the two cost $0.92 in all. Every rule
   went to the function it was written for.
4. **Differential.** The generated functions agreed with the hand-written ones on 50,000 random
   inputs in each of six checks. The inputs were rules with every character canonical JSON escapes,
   lone surrogates and emoji; shapes with machines, entities, operations, functions and declared
   types that refer to each other and to names that do not exist; entries such as `constructor` and
   `toString`; and rule trees with every pattern. Every line of the six functions ran.
5. **Stage 1.** The e2e test `rung 3d` checks the release build, and the fixed point holds for all
   148 files in `src/self`.
6. **Stage 2.** The pickle on the generated keys builds the pilot byte for byte as the pickle before
   it did.

### 3e, part 1: types in TypeScript

The templates and the prompts write the shape language's types as TypeScript through eleven
helpers. `typescript-types.feature` specifies them, with 11 rules and 52 scenario runs: a machine's
type name, a type written with or without the `T.` prefix, the names some types need from the types
module, a function's own signature types, signature, arguments type, spread call and call arrow,
and the types of a library and whether it needs a types module. Pickle builds all eleven, and they
leave `templates/common.ts`.

Before the spec was written, two small changes made the helpers fit the shape language: `tsType`
takes its prefix as a parameter, as there are no default values, and `signatureOf` became
`ownSignatureTypes`, so its rule cannot be read as the rule of `signatureTypes`, which also counts
the functions a function uses.

How it was verified:
1. Every one of the 52 scenario runs was checked against the hand-written helpers before any model
   ran, and **every example's inputs were checked against pickle's declared types**, with the
   testkit's `nonconformance` and the built library's value types. Part 4 of step 3d showed why:
   an input the declared types refuse makes the model bend the step definitions instead. The check
   found one such input before the build: a union variant that names a record must carry that
   record's fields. One example was wrong in that way, and was fixed.
2. The dev build passed in 3 rounds, with 28 model calls, for $0.64. Every rule went to the
   function it was written for, and the step definitions pass every input through as parsed.
3. **Differential.** The generated helpers agreed with the hand-written ones on 50,000 random
   inputs in each of eleven checks: types nested to any depth, names in every case and none,
   prefixes such as `readonly `, functions with up to four parameters, and libraries with declared
   records, enums and unions. Every line ran except two fallbacks after switches that already
   cover every case, and a `catch` around calls that never throw.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   159 files in `src/self`.
5. **Stage 2.** The pickle on the generated helpers builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 2: names and fields in generated code

The templates name what they generate, and write the code that reads, stores and starts each field,
through nineteen helpers. Two features specify them:
- `code-names.feature`, 12 rules: the callables of a shape and those with a given name, a feature's
  file slug, the header of a generated file, the names of a machine's values and transitions, an
  entity's fields type, parameter and table, and an operation's input, output and request types;
- `field-code.feature`, 7 rules: the expression that reads a field, the expression that stores one,
  a field's column kind and initial value, the machine of a field, and indenting and quoting text.

Together they have 19 rules and 90 scenario runs. Pickle builds all nineteen. `shape.ts` is deleted,
`templates/common.ts` keeps only the table of generated paths, and nothing hand-written finds a
callable any more.

Before the spec was written, three changes made the code fit the shape language:
- **The finders return lists.** The shape language has no optional outputs, so `callablesNamed`
  and `fieldMachine` return every match, and callers take the first. `findEntity`, `findMachine`,
  `findOperation`, `findFunction` and `findCallable` are gone; the tests that still need them have
  their own copies in `test/fixtures.ts`.
- **The type-name helpers take names.** `inputType`, `outputType` and `requestType` take an
  operation's name, not the operation.
- **The routes template uses the path table.** Moving the helpers left the table's paths for
  entity and operation routes unused, and core's function coverage gate failed. `routes.ts` now
  takes those paths from the table instead of writing them again.

How it was verified:
1. Every one of the 90 scenario runs was checked against the hand-written helpers, and every
   example's inputs against pickle's declared types, before any model ran.
2. The dev build passed in 2 rounds, with 42 model calls, for $0.83. Every rule went to the
   function it was written for.
3. **Differential.** One check failed: indenting text that holds a lone carriage return. The
   hand-written `indent` splits lines on line feeds alone, and the generated one also split on a
   carriage return. Nothing in the spec said which one ends a line. The feature now says that a line
   feed alone ends a line, with an example written as JSON so that every carriage return in it is
   visible. The rebuild took 1 round, 3 model calls and $0.10. Then the generated helpers agreed
   with the hand-written ones on 50,000 random inputs in each of nineteen checks: names in every
   case and none, texts with every kind of line ending and quote, every field type, and machines
   that share a name. Every line ran except fallbacks after switches that already cover every case.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   179 files in `src/self`.
5. **Stage 2.** The pickle on the generated helpers builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 3: the public surface

The test generator never reads the code it tests. It reads the public surface instead: a service's
routes, or a library's functions and declared types, each written once as data and once in words.
Two features specify the twelve functions that write them:
- `contract.feature`, 7 rules: a type in words, an entity's routes, its transition routes, an
  operation's route, all the routes of a shape, and a service's contract as data and in words;
- `library-contract.feature`, 5 rules: a declared type's entry and line, a library's type lines,
  and its contract as data and in words.

Together they have 12 rules and 53 scenario runs. Pickle builds all twelve, and
`templates/contract.ts` is deleted.

**A bug, found while reading the module.** An operation on an entity replies with the updated
record under the entity's name in camel case, as the routes template writes it. The contract
lowered only the first letter, so for an entity called `HTTPServer` it promised `hTTPServer` while
the service replied with `httpServer`. The contract now uses the same name, and a regression test
in core checks that the two agree.

Before the spec was written, the module was changed to fit the shape language:
- every route has a body, and a GET route's is empty and written as null in the data;
- the routes come from one function for an entity, one for its machine fields and one for an
  operation;
- a record's optional tag reaches the words for an object as a list of at most one kind;
- the JSON results are `json`;
- a record with no fields is written `{"id": int}` rather than `{"id": int, }`; no shape the reader
  accepts has such an entity.

How it was verified:
1. Every scenario run was checked against the hand-written module, with its inputs checked against
   pickle's declared types, before any model ran. The JSON results are compared as text too,
   because the order of their keys is the order of `contract.json`; the scenarios say so.
2. The first dev build passed in 3 rounds, with 31 model calls, for $1.06. Every rule went to the
   function it was written for.
3. **A bent step.** To pass a scenario that failed in round 1, the steps for
   `library-contract.feature` accepted a second reading of one expected value, with its
   backslashes halved. The scenarios passed on the first reading, so nothing wrong got through,
   but the check had become weaker. The likely cause was an outline table whose cells held
   escaped backslashes. Those examples became plain scenarios with doc strings, and the steps
   were written again without the second reading. This was the second time the model bent a step
   definition to get a scenario to pass, so the steps prompt now says to use a scenario's values
   as written and to accept one reading of each expected value, and a core test pins that.
4. **Differential.** One rule was unclear. For a union variant that names a record, the generated
   `typeLine` looked the record up by name, but the hand-written one writes the fields the variant
   lists. A read shape gives the same answer either way, but random input does not. The rule now
   says to use the variant's own fields, with a scenario where the two differ. After the rebuild,
   which cost $0.46 in all, the generated functions agreed with the hand-written ones on 50,000
   random inputs in each of twelve checks, the JSON compared as text. The inputs were shapes with
   machines that share a name or are missing, entities with no fields, operations on entities
   the shape does not have, and texts with quotes, backslashes, pipes, line breaks and lone
   surrogates. Every line of the twelve functions ran.
5. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   194 files in `src/self`.
6. **Stage 2.** The pickle on the generated contract builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 4: the app's own files

Some files of a generated app come from templates alone: a service's schema and main files, the
compiler settings and module boundaries every app is checked with, and the copy of each feature
file that Leadline reads. `app-files.feature` specifies the six functions that write them, with 6
rules and 14 scenario runs. Pickle builds all six, and `templates/app.ts` is deleted.

Before the spec was written, two changes made the code fit the shape language:
- **The Leadline copy reads only what it uses:** the feature's source and the proved rules, each
  the line of its Rule: keyword and the operation its evidence is about. `generateApp` works the
  list out from the rule trees. Before, it took a whole feature, whose value is large to write in
  an example, and a map.
- **The compiler settings fold into `tsconfigFile`,** their only user, as the shape language has
  no constants.

How it was verified:
1. Every scenario run was checked against the hand-written templates, with its inputs checked
   against pickle's declared types, before any model ran. Two early examples were changed before
   the build: one put a backslash in a table cell, which had confused the model in part 3, and one
   gave a machine a starting state with a quote in it, which no shape the reader accepts has.
2. The dev build passed in 2 rounds, with 15 model calls, for $0.46. Every rule went to the
   function it was written for, and the step definitions were written once, with no repair, and
   pass every value through as given.
3. **Differential.** The generated functions agreed with the hand-written ones on 50,000 random
   inputs in each of six checks: shapes with missing and repeated machines, entities with no
   fields, and sources with every kind of white space, tag lines, carriage returns and lone
   surrogates, with proved rules on any line, before the first and far past the last. Every line
   ran except a guard against a line number that is not whole, which an int never is.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   201 files in `src/self`.
5. **Stage 2.** The pickle on the generated files builds the pilot byte for byte as the pickle
   before it did, its proved rule's Leadline copy included.

### 3e, part 5: the types module

Every generated app has a types module: the types of its machines, entities, operations and
declared types, and the JSON and result types when its signatures use them. A library's module
exports each declared type from a file of its own, and a prompt shows the model the whole module
with the declared types written in place. `types-module.feature` specifies the twelve functions
that write it, with 12 rules and 34 scenario runs. Pickle builds all twelve, and
`templates/types.ts` is deleted.

Before the spec was written, the module was split out of `templates/code.ts`, with a function for
each part: the two preludes, a declared field, a declared type's lines, the names it imports and
its file, a machine, an entity, an operation, and the module, written either way.

How it was verified:
1. Every scenario run was checked against the hand-written module, with its inputs checked against
   pickle's declared types, before any model ran, and mutated copies of the examples were caught.
2. The first dev build passed in 2 rounds, with 32 model calls, for $0.92. Every rule went to the
   function it was written for. In round 1 the property checks caught three functions failing on
   empty input, an enum with no values, a union with no variants and an empty shape, and those
   inputs are now stored examples.
3. **Differential.** One rule was unclear. It said to add an empty line when the declarations do
   not end with one, which is true of no declarations at all; the hand-written module adds it only
   when there are some. The rule now says so, with a scenario for a service with no machines and
   no declared types. After the rebuild, which cost $0.29, the generated functions agreed with the
   hand-written ones on 50,000 random inputs in each of twelve checks: services and libraries,
   declared types with and without tags, unions whose variants name records, and machines with no
   transitions. Every line of the twelve functions ran.
4. **A failure seen twice.** The build log did not say why a unit went back to the model, so the
   compiler now writes one line for each repair, with the first line of its first failure. Written
   again from nothing, the steps for this feature read `item.name` from a JSON object, which the
   type checker rejects on an index signature; the steps had needed a repair round in each build
   before that, too. The steps prompt now says to read a JSON object's keys with brackets, as the
   logic prompt already did, and a core test pins it. Written again, the steps passed in one round, at $0.11, and pass every
   value through as written.
5. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   213 files in `src/self`.
6. **Stage 2.** The pickle on the generated module builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 6: logic files and the codec

A logic file puts the model's body inside a signature from the shape file, under a header naming
the rules it must satisfy and between fixed markers. A library's public module exports its
functions. A service's codec reads requests and stored rows and checks every call, from the shape
file and the rule trees. Two features specify the twelve functions that write them:
- `code-files.feature`, 5 rules: a logic file's header, the body's lines, an operation's and a
  function's logic file, and a library's public module;
- `codec.feature`, 7 rules: an entity's codec lines, a bound's text, an operation's output checks
  and assumption checks, its codec lines, the names found in a text as whole words, and the codec
  file.

Together they have 12 rules and 38 scenario runs. Pickle builds all twelve, and
`templates/code.ts` is deleted.

**A bug, found while reading the module.** The codec chose which machine values constants to import
by whether their names were in its body as text, not as whole words, as it did for everything
else. With the machines `CartStatus` and `Status`, it imported `STATUS_VALUES` because it is part
of `CART_STATUS_VALUES`, and the unused import failed the app's type check as a compiler fault. All
three imports now go by whole words, and a regression test in core covers it.

Before the spec was written, the module was changed to fit the shape language, without changing
what it writes for any shape the reader accepts: a differential of the old module against the new
agreed on 20,000 inputs for each file.
- The body markers are written by `bodyLines`, and the header of a logic file by `logicHeader`.
  Nothing read a body back, so `bodyOf` and the two marker constants are gone.
- The codec takes the rule trees as a list and keeps each operation's, instead of a map.
- The codec's parts are named functions.

How it was verified:
1. Every scenario run was checked against the hand-written module, with its inputs checked against
   pickle's declared types, before any model ran, and mutated copies of the examples were caught.
2. The dev build passed in 2 rounds, with 28 model calls, for $1.02. Every rule went to the
   function it was written for, and the steps were written once and pass every value through as
   written. The log's new repair line showed why round 1 failed: `operationCodec` failed the
   scenario in which only the invariants read the input, so that the two functions it writes name
   their input parameter differently.
3. **Differential.** The generated functions agreed with the hand-written ones on 50,000 random
   inputs in each of twelve checks: shapes with machines that share a name or are missing,
   operations on entities the shape does not have, rule trees with every kind of pattern and with
   assumptions that repeat, bodies with every kind of white space at their ends, and names next to
   underscores, digits, letters outside A to Z and lone surrogates. Every line of the twelve
   functions ran.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   225 files in `src/self`.
5. **Stage 2.** The pickle on the generated module builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 7: value specs and check files

A built app checks every rule with a property check, which needs a spec of each value the rule's
code reads and returns: an entity's fields, an operation's input and output, a function's
parameters, every declared type. Two features specify the sixteen functions that write the specs
and the check files:
- `value-specs.feature`, 9 rules: the spec of a named type, a record, a declared type and a value,
  the value types file, the range the assumptions give a path, and the specs of an entity's
  fields, an operation's input and a function's parameters;
- `check-files.feature`, 7 rules: a path's reference, the property a rule tree asks for, a check
  file's header and examples, an operation's and a function's check file, and a library's calls
  file.

Together they have 16 rules and 68 scenario runs. Pickle builds all sixteen, and
`templates/checks.ts` is deleted.

Before the spec was written, the module was changed to fit the shape language, without changing
what it writes for any shape the reader accepts: a differential of the old module against the new
agreed on 20,000 inputs for each file.
- A value's spec always takes a range, empty when nothing is assumed, and the range assumed on a
  path is a `Range` of its own.
- A record's spec takes its tag as a list of at most one, as there are no optional inputs.
- A check's seed and runs are a `CheckSettings` record.
- The default limits of money and ints are written where they are used, as the shape language has
  no constants.
- The parts are named functions, and the header and examples of a check file are written once for
  both kinds of check.

**A failure that repeated, and the prompt.** In this build three bodies were sent back because an
import was never used: `assumedRange` in `paramsSpec`, and `paramsSpec` in `functionCheckFile` and
`callsFile`. The prompt said the functions a body uses "may" be called, so it now says the body
must call each, and a test in core holds that sentence. With the new prompt, the three bodies,
taken out of a copy of the cache, passed in the first round.

That diagnosis went only as far as the log's first failure line, and part 8 showed it can be a
symptom: there the same line came from bodies that called every function, but as `T.name`, and the
prompt's own wording had led them to (see part 8). The rejected bodies of this part were not kept,
so which cause it was here is not known.

How it was verified:
1. Every scenario run was checked against the hand-written module, with its inputs checked against
   pickle's declared types, before any model ran, and mutated copies of the examples were caught,
   among them the money row of the value spec rule, found by its line.
2. The dev build passed in 3 rounds, with 40 model calls, for $1.42. Every rule went to the
   function it was written for, and the steps were written once and pass every value through as
   written.
3. **Differential.** The generated functions agreed with the hand-written ones on 50,000 random
   inputs in each of sixteen checks. Every line of the sixteen functions ran but one: the line
   after the switch on what kind of callable an idempotent rule is on. Both kinds return before
   it, so no input reaches it.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   243 files in `src/self`.
5. **Stage 2.** The pickle on the generated module builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 8: routes

A service's routes decode a request, load the record it is about, call an operation's logic
between the checks of its assumptions and invariants, and reply. Three features specify the twelve
functions that write them:
- `route-parts.feature`, 3 rules: a route's policy, an operation's checked call, and the lines
  that load an entity's row;
- `entity-route-files.feature`, 6 rules: an entity's create, list and read routes, the route that
  moves a machine field, the route of an operation on an entity, and an entity's routes file;
- `operation-route-files.feature`, 3 rules: an operation's handler, the operations file, and the
  routes module.

Together they have 12 rules and 27 scenario runs. Pickle builds all twelve, and
`templates/routes.ts` is deleted. `routeFiles`, which puts each file at its path, stays
hand-written next to `PATHS`, which is still hand-written.

**A bug, found while reshaping the module.** An operation on an entity that changed no machine
field left the slot for its transition checks empty, so its route had a line of four spaces. The
pilot's cart routes had one. A core regression test covers the route, and the pilot's e2e test now
fails on any line of the built app that ends in white space.

Before the spec was written, the module was changed to fit the shape language. A differential of
the old module against the new agreed on 20,000 shapes, once the old one's whitespace-only lines
were dropped.
- Each route, and each part of a route, is a named function that writes its lines.
- An operation's checked call takes whether its early replies are promises. A regular expression
  used to rewrite them.
- The call names the entity's fields function by the entity's parameter name, as the codec does.
  That is the camel-case name for every name the reader accepts (checked on 200,000 names).
- An entity's routes import codec, type and machine names by whole words, and the runtime names
  in a fixed order.

**Reading what was rejected.** The dev build now keeps every file it sends back to the model under
`.pickle/build/rejected/round-<n>/`, with all of its failures beside it. The log shows only the
first failure, and that can mislead. It is the first by line number, and an import is on a line
above the body.

**The cause, found by reading.** In the build, `createRouteCode` and `transitionRouteCode` were sent
back with "'collectionPath' is declared but its value is never read" and 10 and 19 more failures.
The bodies were rebuilt from a copy of the cache, failed the same way, and were kept. Both called
every helper, but as `T.collectionPath(...)`, and `T` holds only the types. The prompt had said to
"write T.<name> for each of its types and helpers", meaning the types module's own helpers such as
`T.isObject`, and a few lines on it called the imported functions helpers too. Now the types module
is for "the names declared in it below", and the imported functions are called "by their bare name,
as words(...), never as T.words(...)". Tests in core hold both sentences. Before the change the two
bodies failed this way in both of two builds. After it, they passed in the first round in both of
two builds.

**Hedges, and a lint against them.** `entityRoutesFile` was blamed in that round too, because the
helpers it calls threw. Its repair wrapped every helper call in a `try` and fell back to a copy of
its own. That was about 150 lines that never ran (coverage 42%), with a pluralizer of its own in place
of `collectionPath`. An older body, `needsTypes`, did the same on a smaller scale: it returned
false whenever a function it calls threw. The gates now:
- **Reject `try` in a logic body.** A pure function has nothing to recover from, and a catch hides
  the failure the checks must see. A test in adapters covers the lint.
- **Hold back a caller.** A function that fails in a round in which a function it uses also failed
  is not sent back that round. The log says `wait: logic for <name> until <names> pass`, and a
  compiler test covers it. Functions may use each other, so a used function that reaches the
  caller back through failing functions is not waited for: the functions of such a cycle go back
  together. Before that, two functions that used each other and both failed each waited for the
  other until the repair budget ran out. Reasoning about the build loop as a state machine found
  this before any build did. A regression test covers it, and the rule agreed with a transitive
  closure over 200,000 random graphs, in each of which some failing function went back.

Both bodies were generated afresh, in one round with 2 model calls. The new `needsTypes` agrees with
the old on 50,000 shapes.

**A known limit.** A rule's text is Leadline's normalized wording of its name, which folds runs of
white space into one space. So a rule that quotes `"  method: 'POST',"` reaches the model, the
logic file's header and the contract as `" method: 'POST',"`. Only the scenarios show the two
spaces. The models got them right from the examples, and the gates check the examples, but a rule
should describe indentation in words where it matters.

How it was verified:
1. Every scenario run was checked against the hand-written module, with its inputs checked against
   pickle's declared types, before any model ran, and a changed line in each scenario's expected
   output was caught.
2. The dev build passed in 2 rounds, with 31 model calls, for $1.34. Every rule went to the
   function it was written for, and the steps were written once and pass every value through as
   written.
3. **Differential.** The generated functions agreed with the hand-written ones on 50,000 random
   inputs in each of twelve checks. Names had quotes, line breaks, surrogates and `${x}`, fields
   named machines the shape lacks, and operations were on entities it lacks. Operation names were
   kept unique in Pascal case, as the codec's names are made from them. With two that agree, the
   hand-written module imported each codec name twice, which the type checker rejects. Every line
   of the twelve functions ran but one: a branch for fields that are not machine fields, after a
   filter that keeps only machine fields.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   255 files in `src/self`.
5. **Stage 2.** The pickle on the generated module builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 9: the whole app

The template that puts an app together from its parts was the last hand-written template. Four
features specify its fifteen functions:
- `file-paths.feature`, 3 rules: where each file of an app goes, a property check's seed, and the
  body an operation or a function has until the model writes one;
- `app-contracts.feature`, 3 rules: which rules are about a callable, an app's contract in words,
  and the contract each feature's steps see;
- `app-parts.feature`, 5 rules: an app's route, type, logic, surface and test data files;
- `app-assembly.feature`, 4 rules: its check, feature and project files, and the whole app.

Together they have 15 rules and 73 scenario runs. Pickle builds all fifteen, and
`templates/index.ts` is deleted. Of `core`, only `prompts.ts` is still written by hand.

Before the spec was written, the module was changed to fit the shape language. A differential of
the old module against the new agreed on 20,000 apps, made from the pilot and from `spec/pickle`
with random subsets of their features, rule trees, bodies, steps and stored examples.
- `PATHS`, a table of strings and functions, became `filePath` over a union of the app's files.
- An app's inputs are lists, not maps, as the shape language has no maps. Where a map kept the last
  of two entries with one key, a list's reader takes the first. The compiler never gives two.
- `generateApp` pushed files one by one. It is now seven parts, joined and sorted by path.
- `appHashInput` had one caller left, a test, and is gone.

**Rules about what other functions write.** These rules say that a file "is the types module" or
"is the function file of a callable, with its rules and its body". Their steps check that by
calling the function that writes it, which the rule's tree does not name. A library feature's steps
see only the functions its rules are about. So `app-parts.feature` and `app-assembly.feature` each
begin with one scenario before their rules, which checks the parts together: no two files share a
path. A feature with a scenario outside its rules sees every function. The build warns, twice,
that those scenarios test no rule, and that is expected. The other way, showing every feature's
steps the functions their functions use, would have changed the contract the steps see in 26 of the
34 other features, and every one of those steps would have been written again.

**A rule that misread the module.** The first steps-contract rule said that a feature that sees
every function sees the app's whole contract. The module has always left out the declared types no
function reaches, as part 3b decided, and the scenarios' shape had no such type. So the model wrote
the rule as worded, and every scenario passed. Three checks caught it once the module was swapped:
a core test that declares an unused type, `self-host.ts --check`, whose release build missed the
cache for the two features with a scenario outside their rules, and the differential. The rule
now says which functions a feature sees and that only the types they reach come with them, and a
scenario declares a type no function reaches. Before writing a part's spec, carry the hand-written
module's own test cases into its scenarios: they hold the cases its author thought worth a test.

**HTTP is a subject word.** A service's routes live under `src/http/`, and pickle's features name
those paths, so pickle's `subjectWords` gained http.

How it was verified:
1. Every scenario run was checked against the hand-written module before any model ran, with its
   inputs checked against pickle's declared types. Each of 28 one-line changes to the module was
   caught: a path, the seed's multiplier, the last tree, body, steps or stored examples taken in
   place of the first, the order of the route files, a codec without the rule trees, the order of
   two files with one path, a steps contract that keeps every declared type, and others.
2. The dev build passed in 1 round, with 34 model calls, for $1.49. Every rule went to the function
   it was written for. No body hedges, and the steps pass every value through as written. The
   corrected steps-contract rule took one more build: 3 model calls, for $0.17.
3. **Differential.** The built functions and the hand-written module agreed on 50,000 generated
   apps for `generateApp` and each of its seven parts, 250,000 for `rulesOf`, 500,000 for `seedOf`
   and `filePath`, and 100,000 for the corrected `stepsContract`. A coverage probe reached every
   line of the 15 built functions but the tie-break between two files with one path, and a further
   3,000 apps with repeated feature files covered that too.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   277 files in `src/self`.
5. **Stage 2.** The pickle on the generated module builds the pilot byte for byte as the pickle
   before it did.

### 3e, part 10: the prompts

The prompts were the last hand-written module of `core`. Four features specify their fifteen
functions:
- `prompt-parts.feature`, 7 rules: a type and a callable in a prompt's words, a row of a table, a
  step's doc string, a rule's scenarios as a feature file writes them, what went wrong with a
  previous answer, and the form of each pattern;
- `rule-tree-prompt.feature`, 2 rules: the instructions and the task that ask for a rule's tree;
- `logic-prompt.feature`, 6 rules: the lines about the functions a body may call, its rules, its
  types and its result, and the instructions and task that ask for a body;
- `steps-prompt.feature`, 3 rules: how the tests reach a library or a service, and the instructions
  and task that ask for a feature's step definitions.

Together they have 18 rules and 78 scenario runs. Pickle builds all fifteen, and `prompts.ts` is
deleted. All of `core` but its index is now built by pickle, which finishes rung 3. An e2e test
checks that `packages/core/src` holds only `index.ts` and `self/`.

Prompts are not part of any cache key, so a change to one never invalidates the cache. A release
build never asks a model, so the prompts it builds are only used by the next dev build.

Before the spec was written, the module was changed to fit the shape language. A differential of
the old module against the new agreed on 20,000 tasks for each prompt, made from the pilot and from
`spec/pickle` with random rules, scenarios, shapes and repairs.
- Each prompt takes one task, a record, with an optional repair. A library function's parameters
  are positional and none is optional, so `repair?` became a field of the task.
- The logic task's helpers and the steps task's kind are required. The compiler always gave both.
- `PATTERN_FORMS`, a table, became `patternForm`. The two steps surfaces became `stepsSurface`.
- The logic prompt's types, rules and result lines became functions of their own, so that no body
  holds more than one decision.

**A name that reads like another function's subject.** The function that writes a type in a
prompt's words was first called `typePhrase`, beside `typeWords`, which writes a type in the
contract's words, and `typeText`, which reads one from the shape file. Its rule began "A type in a
prompt's words is", and the model gave it to `typeText`. The build refused, because `typePhrase`
then had no rule. It is now `promptTypeWords`, and its rule begins "A type's words in a prompt are".

**Words the model read another way.** Two rules said "each of its assumptions", meaning a line for
each. One body joined them into one line with ", and ", and no scenario had two assumptions. Two
rules said "line break", meaning a line feed. Two bodies also split at a carriage return. A third
body put each of the steps surface's requirements through a function that added "- " when it was
missing, which it never is. Every scenario passed, and reading the bodies found all three. The rules
now say "a line for each of its assumptions", "line feed, with any carriage return kept", and "the
surface's requirement lines, as they are", with a scenario for each, and each reading is now one of
the one-line changes below that the scenarios catch.

**Steps the model saw with their white space folded.** The first body of `tableRow` failed its
"no cells" scenario in two builds in a row: it wrote `"| |"` where the scenario wants `"|  |"`. The
scenario and the rule were right. A rule's steps reach the logic prompt in Leadline's normalized
wording, which folds each run of white space into one space, so the model read
`Then the row is "| |"`. Fifteen steps of `spec/pickle` had a value whose white space mattered: the
rows in `prompt-parts.feature`, and pads there and in `field-code.feature` and `value-specs.feature`.
The rows are now JSON doc strings, which are not folded, and the pads are words, such as "padded by
four spaces". The build now warns, as `folded-step`, about any step of a rule that the model would
see with its white space folded, and the e2e tests check that neither `spec/pickle`'s release build
nor the pilot's prints that warning.

How it was verified:
1. Every scenario run was checked against the hand-written module before any model ran, with its
   inputs checked against pickle's declared types. Each of 53 one-line changes to the module was
   caught: the last machine of a name in place of the first, the order of a table cell's escapes,
   a pad, a trimmed text left untrimmed, a function's wording given to an operation, assumptions
   joined into one line, a carriage return taken for a line break, and others.
2. **Dev builds.** Four, for $4.76 in all.
   - The first failed for $1.00, as above, before any body was written. A failed build keeps none
     of its rule trees.
   - The second passed in 2 rounds, with 40 model calls, for $2.24. Every rule went to the function
     it was written for. Its bodies showed the three readings above. It also wrote the steps of
     `app-parts.feature` and `app-assembly.feature` again: each has a scenario outside its rules, so
     its steps see every function, and fifteen more changed what they see.
   - The third, with those rules reworded, passed in 2 rounds, with 15 calls, for $0.90. It repaired
     `tableRow` again.
   - The fourth, with the steps rewritten, passed in 1 round, with 15 calls, for $0.62, and repaired
     nothing. Its new steps gave three rules of `field-code.feature` and `value-specs.feature` new
     trees and bodies. The bodies of `indent` and `paramsSpec` came back as they were, and
     `objectSpec` inlined one helper. Each agreed with the committed body on 20,000 random inputs.
3. **Differential.** The built functions and the hand-written module agreed on 50,000 tasks for
   the three prompts and seven of their parts, on 200,000 for `tableRow`, `docStringLines` and
   `repairLines`, and on every pattern and both kinds of app for `patternForm` and `stepsSurface`.
   Their text held carriage returns, quotes, backslashes, triple quotes and lone surrogates. A
   coverage probe of 3,000 tasks reached every line of the 15 built functions except three:
   - two guards that no input reaches: `helperLines` checking for a first helper after checking
     the list's length, and the `default` of `patternForm` after every pattern;
   - an operation that acts on no entity, which neither the pilot nor `spec/pickle` has.
   A further 20,000 operations, with and without an entity, covered that line.
4. **Stage 1.** The e2e test `rung 3e` checks the release build, and the fixed point holds for all
   300 files in `src/self`.
5. **Stage 2.** The pickle on the generated module builds the pilot byte for byte as the pickle
   before it did.

### After rung 3: a service with no entities

`examples/hello`, a service with one operation and no entity, failed its first build: its codec
imported `Row`, which only entities use, and the type check refused the unused import. The
hand-written module had always written that import, and a scenario carried over from it, of a service
with one operation and no entity, expected it, so the scenario pinned the bug. The `codec-file` rule
now imports the runtime types its body uses, as it already did for every other import, and that
scenario expects `JsonValue` alone. The dev build took 3 model calls, for $0.22. The rebuilt
`codecFile` agreed with the old one on 20,000 random shapes, once the old one's import line was
corrected.

Two checks keep this class of bug out:
- A core test builds an app for each of eleven kinds of shape, from a lone operation to a library with
  a union, and fails if a generated file imports a name it never uses. It found only this one.
- An e2e test builds `examples/hello` from its cache with no model, and calls the service.

### After rung 3: the inputs a rule is checked on

An agent writing a tip-splitting service put its refusals in a feature of their own: "A split
among fewer than 1 person is refused", with no `Assumes:` line, since another rule already assumed
at least one person. The service refused such a request before the logic ran, as it should. But
that rule's property drew its random inputs from its own assumptions, which were none, so it called
the logic with no people at all. The logic gave back no share, the gate failed, and a repair made
the model invent one for a request the service never lets through.

A service's guard is the assumptions of every rule about the operation, so now so is each of those
rules' property. `features/checked-ranges.feature` specifies a rule tree as checked: for an
operation, the assumptions of every tree about it, then the tree's own, each kept once; for a
function, the tree as it is, since a library checks no assumptions when it is called. The check
files, the logic prompt's "Checked as:" line, a repair's "The rule, as checked:" and the build's
`read as:` line all use it. The cached trees are unchanged, and since the inputs only narrow, every
body that passed before still passes.

1. **Dev build.** 12 model calls, for $0.99, in one gate round: three rule trees, five bodies and
   the step definitions of four features.
2. **Differential.** On 4,500 random lists of rule trees over the pilot, hello and pickle's own
   shapes, the new `checkFiles` and `logicRuleLines` agreed with the old ones given the trees as
   checked, and `treeAsChecked` agreed with a separate implementation. The check files changed in
   1,176 of them.
3. **Stage 2.** The pilot's release build differs only in two check files and their `read as:`
   lines: two rules about `applyCoupon`, with no assumptions of their own, are now checked on its
   cart total and percent ranges.
4. **The project that found it** builds in one gate round with no repair.

A compiler regression test checks the report, the check file and the logic prompt for a rule with no
assumptions beside one with them.

## Rung 4: the plan

Rung 4 is `compiler` and `cli`. Read closely, most of their code is decisions: where a project's
files go, what a cache entry holds, which party a failure goes back to, which function waits for
which, and the report in words. Only a thin layer calls ports and keeps count. So the rung is
three steps, and only the last two need pickle to learn something new:

- **4a: the decisions.** Every pure function of `compiler` and `cli` moves into `spec/pickle` as
  a library function, with the types it needs: the build report, the layout, cache entries,
  attribution and the waits. This uses only what pickle can already do, and it leaves the
  hand-written code as orchestration alone.
- **4b: workflows over ports.** The shape language gains `ports`, interfaces whose methods are
  asynchronous, and `workflows`, asynchronous functions that may call declared ports and functions
  and nothing else. The model writes a workflow's body, as it writes any logic. Templates write the
  interfaces. A lint keeps each body to the ports it declares, and scenarios run it against
  recording fakes that step definitions set up. Then the project loader, the units and the gate
  loop move over.
- **4c: command-line apps and profiles.** `"kind": "cli"` declares commands, with their arguments,
  options, output and exit codes. Templates write the argument parsing, the help text and the
  dispatch; scenarios run the command as a process. A project's profile binds its ports to adapter
  modules. Then `runCli` and the wiring move over, and the build gives both a module, whose
  workflows other code can import, and a command over it.

The model's outputs stay the three it has: a workflow body is logic.

### 4a, part 1: the report in words

`features/build-summary.feature` specifies what `pickle build` and `pickle check` print: a line
for each problem and question, a line or two for each rule, the units by kind, and what the build
cost. Seven functions, from `problemLine` to `buildSummary`, replace the CLI's `summary` and
`checkSummary`, and the build report is a declared type, `BuildReport`, that the compiler fills.

The report had two fractions: the cost in dollars and the template share. The shape language has
no fractions, and pickle keeps money in whole cents for the same reason, so the report now holds
`costMicroUsd`, whole millionths of a dollar, and `templateLines` and `modelLines`. The model port
reports millionths too. The text rounds a half up; the old text rounded the float, so a cost of
150 millionths printed as `$0.0001` and now prints as `$0.0002`.

1. **Before any model ran**, 29 of the feature's 30 examples matched the hand-written CLI; the
   30th is the half above.
2. **Dev build.** 21 model calls, for $1.17, in two gate rounds. Both summaries left off the last
   line feed the first time: the feature's description said every line ends in one, and the rules
   did not. With the rules saying so, the two bodies were written again and passed in one round,
   for 5 calls and $0.21.
3. **Differential.** On 80,000 random reports, check outcomes, costs and line counts, the new
   functions agreed with the hand-written ones, given the exact cost and share.
4. **Stage 2.** The hello and pilot release builds, apps and logs, are identical to HEAD's.

### 4a, part 2: where files go, and what the cache gives back

Three features take over the compiler's file decisions: `project-layout.feature` (`joinPath`,
`layoutOf` and `cacheFile`, which replaces `CACHE_FILES`), `cache-entries.feature` (`cachedText`,
`cachedExamples` and `withExample`) and `folded-steps.feature` (the `folded-step` warning).
`cachedText` gives back a result, with the reason an entry cannot be used, where the hand-written
one gave back nothing.

1. **Before any model ran**, the 23 table examples and three layouts matched the hand-written code.
2. **Dev build.** 22 model calls, for $1.30, in two gate rounds. Every body passed the first time;
   three step files went back for lint findings.
3. **Differential.** On 130,000 random inputs the seven functions agreed with the hand-written ones.
4. **Stage 2.** The hello and pilot release builds are identical to HEAD's.

Both parts so far also wrote the step definitions of `app-assembly.feature` and `app-parts.feature`
again, though neither feature changed. Each had a scenario outside any rule, and a feature with
one sees every function, so any new function changes what its steps see. `pickle check` had
warned about both for a long time. Each scenario now sits under the rule it tests, which wrote the
two rules' bodies again, byte for byte as before, for 7 calls and $0.57. `tools/self-host.ts` now
fails when `pickle check` finds any warning in `spec/pickle`.

### 4a, part 3: the loop's decisions

Four features take over what the gate loop decides, and what the build reports about it:
- `gate-attribution.feature`: `attribute`, which sends each failure to the unit that must change;
  `withMissing`, which fails a unit the model wrote nothing for; and `failureLines`.
- `repair-rounds.feature`: `roundEnds`, `waitsFor`, `blameAfter`, `repairLine` and `waitLine`.
- `rule-reports.feature`: `ruleReports`, `treeProblems` (a rule with no tree, a callable with no
  rule), `emptyRanges` and `lineShare`.
- `unit-inputs.feature`: `helpersOf`, `testedFeatures` and `testingApi`.

The shape language has lists but no maps, so the attribution keeps each unit's failures in a list,
in the order of their first failure, and the blame is a list of entries. `ranges.ts` is gone, and
so are the attribution in `gates.ts` and eight functions of `build.ts` and `units.ts`. The gate
loop now calls ports, keeps count, and asks a generated function for each decision.
`spec/tla/BuildLoop.tla` names the features its actions model.

1. **Before any model ran**, the scenarios' expectations matched the hand-written `attribute` and
   `emptyRanges`.
2. **Dev build.** 40 model calls, for $1.77, and every unit passed its gates. Reading the bodies
   found six liberties, each now closed by a rule or a scenario, for 21 more calls and about $1.47:
   - `emptyRanges` put "the " before the description of a field;
   - `repairLine` and `lineShare` also split lines on carriage returns;
   - `attribute` matched a scenario's feature with the `features/` folder taken off, named a steps
     unit by its app file, and gave a finding in the steps file of a feature with no unit to that
     feature;
   - `attribute` blamed only the shape's operations, as the rule's wording said, and blamed each
     scenario once. The rule now says the logic of whatever the tree names, and every failing run.
   `pickle check` also refused the word "API" in a rule, as a technology word; the rules say
   "testing surface".
3. **Differential.** On 20,000 random inputs each (80,000 for `helpersOf`), fourteen of the fifteen
   functions agreed with the hand-written code. `testingApi` differed on 2,196 inputs, all
   with a last line that starts with `import` and has no line feed after it: the old pattern needed
   the line feed, and the rule drops every import line. On every input that ends in a line feed,
   as the runtime's files do, the two agreed.
4. **Stage 2.** The hello, pilot and todo release builds, apps and logs, are identical to HEAD's.

### 4b, part 1a: ports and workflows in the shape file

[ADR 0009](adr/0009-workflows-over-ports.md) is the design. This part teaches pickle to read it:
- `ports.feature`: `readPorts`, `readMethod` and `checkPorts`. A port's methods take an input as a
  function does. `output` always answers, `output?` may answer nothing, and a method with neither
  answers nothing.
- `functions.feature`: a function that lists `ports` is a workflow. Its signature's types include
  its ports' methods, its view of the shape has the ports it lists, and a service may not declare
  ports.
- `shape.feature`: the shape reads `ports` before `functions`, and checks how workflows use ports
  after `uses`. Each port is a unit of its own, so a workflow's cache key reads the ports it lists
  (`cache-keys.feature`).

The types `Port`, `PortMethod`, `PortsRead` and `MethodRead` are new, and `Fn` and `Shape` gained
optional `ports`. Every function whose signature reaches `Fn` or `Shape` was written again: 99
bodies, plus the three new ones.

1. **Dev build.** Three builds: 190 model calls, for $10.61. Reading the bodies found four
   liberties and one ambiguity, each now closed in the spec:
   - `readPorts` left out a reserved-name problem whenever a port's name also clashed. The scenario
     was wrong: "ports" is a reserved word, so that port has both problems.
   - `functionView` gave every function's view an empty list of ports. A function without ports
     now has no ports in its view at all, as a shape that declares none.
   - `codecFile` imported a name twice when two entities had the same name. The names are now each
     once, where each first comes.
   - `emptyRanges` listed the rules in the order of their trees. They are now in the order the
     rules are given.
   - A command's summary said "no input" when its input's names joined to nothing. It now says so
     when the operation has no input fields.
2. **Differential.** On 5,000 random inputs without ports for each of the 241 functions, only
   `kindProblems` differed in what the shape and rule-tree readers can produce: its message now
   names ports. Seven functions also differed on inputs those readers refuse: an assumption with
   no bound, or a field named "".
3. **Stage 2.** The hello, pilot and todo release builds, apps and logs, are identical to HEAD's.

### 4b, parts 1b and 1c: writing and checking workflows

Part 1a read workflows. These parts write them, and check them on fake ports.

The hand-written half came first, since the code pickle writes depends on it:
- The runtime's testing contract gained `PortSpec`, `PortMethodSpec` and `WorkflowCall`. The World
  gained `run`, `answer` and `calls`.
- `packages/testkit/src/ports.ts` fakes each declared port:
  - Answers come in the order they were set, and the last one repeats. An answer set for exact
    arguments comes first.
  - A method that may answer nothing answers nothing until told.
  - A mistake in the steps is a `BrokenFake`, never a failure of the code under test. That covers
    an unknown port or method, an answer of the wrong type, an answer to a method that answers
    nothing, and a call to a method that must answer when no answer was set.
- `CodeChecker.lintWorkflow` applies the rules of `lintLogic`, but allows `async` and `await`. The
  gates lint a workflow's file with it.

The spec half:
- `typescript-types.feature` and `types-module.feature`: each port becomes an interface, and
  `Ports` gathers them. A workflow's signature takes `ports: Pick<T.Ports, ...>` first and returns
  a `Promise`. Its file declares an `async function`, and a call to it passes `ports` on.
- `check-files.feature`: a workflow gets no check file, and goes into the calls file's `workflows`.
  The calls file also lists `ports`, so the harness can fake them.
- `library-contract.feature` and `app-contracts.feature`: the contract in words tells the steps
  how to run a workflow and set its ports' answers, and it lists each port method's line. A
  feature's steps see only the ports of the functions they see.
- `rule-trees.feature`: a `@pattern` rule cannot be about a workflow. A workflow's rules are
  checked by their scenarios alone.
- `logic-prompt.feature`: a workflow's prompt says what the function is, how to reach its ports and
  how to call another workflow.
- `steps-prompt.feature`: the dev build of part 1a needed seven step repairs. Each one came from
  steps that imported a value from `@pickle/runtime`, or indexed a `JsonValue` before narrowing it.
  The prompt now says that the runtime gives types only, and how to read a field of a JSON value.

1. **Dev build.** Two builds: 73 model calls, for $4.69. One logic repair, for `checkFiles`.
   Five step repairs, four of them the kinds the new prompt lines address. That build still ran
   the old prompts: a prompt written by `src/self` takes effect only after the swap. Reading the
   bodies found one gap in the spec. `methodLine` describes types in words, and needs the shape to
   name a machine's states. It was given no shape, so its body made up an empty one. It now takes
   the library's shape, and a scenario with a machine-typed answer covers it.
2. **Differential.** Each of the 244 functions ran on 5,000 random inputs, in two modes:
   - With every `ports` key taken out, only `stepsSurface` and `stepsPrompt` differ: they have the
     new prompt lines.
   - With ports kept, 29 functions differ. Each counterexample holds ports, apart from those two:
     they are the functions that write workflows, contracts and prompts.
3. **Stage 2.** The hello, pilot and todo release builds, apps and logs, are identical to HEAD's.

### 4b, part 1d: a library with workflows, proven

`examples/notes` is the first library with ports. A `files` port lists a folder and reads and writes
text. The pure functions `noteTitle` and `noteTags` read a note, and the workflows `indexNotes` and
`writeIndex` use them through the port.

- Its dev build passed in one gate round: 13 model calls, $0.24, no repairs. The steps set the fake
  port's answers with `world.answer`, ran the workflows with `world.run` and checked their calls
  with `world.calls`.
- `packages/e2e/test/notes-acceptance.test.ts` imports the release build as an app would, with a
  `files` port over real folders, and checks what the features mean (26 tests). See
  [acceptance.md](acceptance.md).
- Stage 2 builds it too, and its release build is identical to HEAD's.

The vinegar check now also fails when pickle reports a problem code that no vinegar reference
explains. The codes for jobs and ports had been added without one, twice.

### 4b, part 2a: the project loader

`loadProject` is the first part of the compiler that pickle builds as a workflow. `spec/pickle/shape.yaml`
now has a `ports:` section with the four ports the loader reaches: `fs`, `data`, `gherkin` and
`identity`. Two workflows use them:
- `projectAdapters` lists and reads the project's own adapters folder;
- `loadProject` reads pickle.json, the shape file and every feature file.

Their rules are in `features/load-project.feature`. Every problem a scenario expects was first taken
from the hand-written loader, run on fake ports.

`packages/compiler/src/project.ts` is now a thin wrapper. `loaderPorts` adapts the compiler's ports
to the workflow's: the compiler's parsers answer at once, and a workflow's ports answer with a
promise. A project's adapters are now a list of `{ path, content }` files, not a map.

- **Differential.** The old and new loaders gave the same problems and the same project on 18
  projects: the four examples, spec/pickle, and 13 broken copies. The copies cover no pickle.json,
  text that is not JSON, bad settings, missing adapter modules, a missing or unreadable shape, a
  shape for the wrong kind, no matching features, overlapping patterns and a feature file Gherkin
  rejects.
- **Template bug.** The types module named declared types in the port interfaces without importing
  them, whenever declared types are written in their own files. A part 1b scenario had pinned the
  missing import. The types module now imports each declared type its ports need.
- **Bootstrap.** spec/pickle could not build itself with that bug, because a dev build writes the
  spec's own types module with the template in `src/self`. So the change went in two commits:
  1. the template fix, built and swapped without the ports and the loader;
  2. the ports and the loader.

### 4b, part 2b: the units

The compiler gets three kinds of unit: a rule's tree, a callable's body, and a feature's step
definitions. Getting and saving them is now built from `features/build-units.feature`.
`spec/pickle/shape.yaml` has three more ports:
- `cache`: the committed cache's entries, by file;
- `model`: a request answered with text or a reason;
- `hash`: content hashes.

Nine workflows use them:
- `ruleTreeKey`, `logicUnit` and `stepsUnit` make each unit's key;
- `ruleTreeUnit`, `writeLogic` and `writeSteps` get a unit from the cache or the model, with one
  format repair;
- `saveRuleTree`, `saveLogic` and `saveSteps` write what passed.

`packages/compiler/src/units.ts` is gone. `unitPorts` in `session.ts` adapts the session to the
workflows' ports. The model port counts each call and its cost, and reports it, as before.
`build.ts` now holds units as values: each round replaces the ones it repairs, where it used to
change them in place.

- **Differential.** The old and new units ran on 3,000 random sequences of model answers and cache
  entries for each kind of unit. They agree on all 45,000 comparisons: each unit, its key, every
  request sent to the model, and every cache entry written. The script printed the outcomes it
  reached, and they covered reuse, generation, repair, answers in no format, questions and an
  unreachable model.
- **One intended change.** A tree the model gets right on its second answer no longer carries the
  first answer's failures as problems. Nothing reads them, because a unit with a tree reports no
  problem.
- **Two lessons.** The first differential reached almost nothing: its random generator lost
  precision and picked the first choice 99% of the time. A steps scenario expected a module block
  without its final line break, and the model trimmed the block to fit. The skill now says to print
  the outcomes a differential reached, and to take every expected value from the hand-written code.

### 4b, part 2c: the gates

Four more workflows come from `features/running-gates.feature`:
- `libraryFiles` gets the runtime library and the profile;
- `writeApp` writes the app into its folder;
- `runGates` runs the type check, the lints, the property checks and the scenarios;
- `keepRejected` keeps a file the gates send back, with its failures.

They reach the build through new ports: the fs port's `writeText` and `removeOwned`, plus `code`,
`tests` and `library`. `sessionPorts` in `session.ts` gives every workflow port over the session's.
`packages/compiler/src/gates.ts` is gone. The hand-written compiler is now 415 lines: the gate loop
and `build`, the session and the cache store.

- **Two bodies the scenarios first let through.** runGates named the steps file after the feature's
  name instead of its file, because the scenario's feature had the same name as its file. It also
  linted a function with an empty ports list as plain logic. The scenarios now pin both, and the
  rule says so.
- **Differential.** The old and new runGates agree on 4,000 random runs, which reached 146 different
  outcomes: diagnostics, results and harness failures, and the calls to the code and tests ports.
  The compiler's own tests cover the profile, rejected-file and harness paths through `build`.

### 4b, part 2d: the gate loop

The loop that runs the gates and asks for repairs comes from `features/gate-loop.feature`:
- `testingSurface` gives the testing API the runtime library offers;
- `appInput` puts together what one round writes;
- `withCounterexamples` adds the inputs a property check found to a rule's examples;
- `repairRound` asks for the repairs one round's failures call for;
- `gateLoop` runs rounds until the gates pass, the budget runs out or nothing can be repaired.

They reach the build through one new port, `reporter`, whose `progress` writes a line to the build
log. `build.ts` now hands `gateLoop` a `LoopTask` and reads back a `Loop`. The hand-written compiler
is 305 lines: `build`, the session and the cache store.

- **Its differential is the compiler's tests.** The build tests already run the loop through every
  path it has: a counterexample sent back and stored, a failing scenario blamed on the logic and then
  the steps, a reply in no format asked again, a function held back until the ones it uses pass, a
  budget that runs out, and a release with a cache miss. They pass unchanged. The
  scenarios' expected lines were taken from the hand-written loop before it was removed.
- **Where the model lives.** `spec/tla/BuildLoop.tla` now names `gateLoop` and `repairRound` in the
  feature, not in `build.ts`.

### 4b, part 2e: the build itself

The build comes from `features/building.feature`. `runBuild` loads a project and either stops with
`stoppedReport` or hands it to `buildProject`. That workflow gets the library files, takes the
version and the shape's hashes (`buildVersion`, `shapeHashes`), gets the units (`prepareUnits`),
runs the gate loop, saves what passed (`saveUnits`) and reports (`buildReport`). The examples
cache's signature, which used to be written out twice, is now one function, `examplesSignature`.

Two port methods were added: the model port's `spent` gives the calls and their cost, which the
session still counts, and the reporter port's `report` writes `report.json`. Turning the report into
JSON is the adapter's job, not a body the model writes.

What stays hand-written in `packages/compiler` is 144 lines of wiring: `build` is
`runBuild(sessionPorts(openSession(ports, root)), root, mode)`, the session counts model calls, and
the cache store reads and writes JSON files.

- **A port method changes every workflow that reaches the port.** Adding `spent` and `report`
  changed the hashes of five workflows that use the model or reporter port, so the dev build asked
  for their bodies again. They came back byte for byte as before, but read the diff every time: a
  body asked again can change.
- **The type gate caught what the scenarios could not.** `buildReport` and `buildProject` first set
  optional fields to `undefined`, which `exactOptionalPropertyTypes` refuses. The loop held
  `buildProject` back until `buildReport` passed, then repaired it the same way.
- **Stage 2 now compares reports.** `report.json` is now written by a port, so `tools/stage2.ts`
  compares it as well as the apps and the logs. All four examples are identical in all three.
- **A made-up problem code is caught.** One scenario used a warning code pickle never reports, and
  the vinegar check failed because no reference explains it. The scenario now uses `no-scenario`.

### 4c, part 1: reading a command line

Rung 4c turns pickle's own `check` and `build` into commands that pickle writes.
[ADR 0010](adr/0010-command-lines.md) has the design: a library's shape file may declare a
`command` line, and each of its commands runs a workflow whose parameters are the options in order.
A flag is a bool. An option with a `<placeholder>` is text. The workflow gives the exit code.

This part only reads the command line. `features/command-lines.feature` has three rules:
`command-line` for the mapping, `command-entry` for each command and its options, and `command-runs`
for the workflow a command runs. They report five problem codes: `command-in-service`,
`bad-command-line`, `bad-command`, `bad-option` and `command-mismatch`. `loadProject` reads the
command line after the shape and keeps it on the `Project`.

The command line is not part of the `Shape` on purpose. About a hundred bodies read the shape, and a
new field there would have changed all their cache keys.

- **A rule that names a new key regenerates its reader.** `shape-keys` now allows `command`, so
  `readShape` was asked again. The new body was a full rewrite, and it failed a scenario once before
  it passed. Before the swap, a throwaway differential test ran the old and new `readShape` on 20,000
  shape files: the five real ones, mutated by dropping keys, renaming keys and replacing values.
  Over 12,000 of them had problems. The outputs were identical. The one intended difference is a
  `command` key, which is no longer an unknown key.
- **A type change regenerates whatever reads the type.** `Project` gained `commandLine`, so every
  workflow that reads a project was asked again: `buildVersion`, `prepareUnits`, `saveUnits`,
  `buildReport`, `buildProject` and `runBuild`. Stage 2 shows the same apps, reports and logs for
  all four examples.

### 4c, part 2: writing a command line

A library with a command line now gets `src/command.ts`, written by two templates in
`features/command-files.feature`. `commandHelp` lays out the help. `commandFile` writes the rest:
- a typed `CommandCall` per command;
- the ports the commands' workflows take;
- a table of the commands and their options;
- `parseCommandLine` and `runCommandLine`;
- a `switch` that runs each command's workflow with its options in order.

The public module exports it. `AppInput` and `LoopTask` carry the command line from the project to
`surfaceFiles`.

The file imports nothing but the library's own types and workflows. A library may have no
dependencies: `packages/core` depends on nothing, and pickle's own command line will be built into
it. So the reading of arguments is written out in full, the same in every app.

`World.command(args)` runs the command line in a scenario on the fake ports and gives
`{ exit, out, err }`. The testkit binds every call to the scenario's fakes. The harness passes a
library's `runCommandLine` to the testkit when the app has `src/command.ts`. `examples/notes` now
has a command line with `index` and `list`. Its scenarios run them through `world.command`, and
its acceptance test runs the built command line as a process, as a shell would.

- **Prove the expected file before writing it into a scenario.** The command file's scenarios show
  the whole generated file. Before they went into the feature, the expected text for both
  scenarios was written into a scratch library, type-checked under the app's `tsconfig`, and run
  on a dozen command lines. Once the model's template reproduced that text, the result was code
  already known to work.
- **A type that many bodies read costs a rebuild of each.** Adding `commandLine` to `AppInput`,
  `LoopTask` and the `AppFile` union regenerated 18 bodies, among them the gate loop's. Release
  builds never repair, so stage 2 does not exercise the repair path. `gateLoop`, `repairRound` and
  `attribute` were read line by line instead: they came back with new names and the same steps.
- **Stage 2 differs where it should.** Every example copies the runtime's `testing.ts`, which has
  `World.command` now. Notes also gains `src/command.ts` and its export. HEAD's pickle cannot build
  notes, because its `World` has no `command`. The logs of hello, pilot and todo are identical.

### 4c, part 3: pickle's own command line

`pickle check` and `pickle build` are now commands that pickle writes. `spec/pickle/shape.yaml` has
a `command` section and two workflows:
- `checkCommand`, in `features/load-project.feature` (rule `check-command`);
- `buildCommand`, in `features/building.feature` (rule `build-command`).

Both reach the process through a new port, `shell`. It writes text to standard output and makes a
path absolute against the folder the command runs in. pickle builds `src/command.ts` for itself, and
`@pickle/core` exports it. `runCli` is now a binding of 49 lines: it chooses a model only for a
build without `--release`, opens the compiler's session for the folder, and binds the shell to the
process. The help, the reading of arguments, the mistakes and what each command does are generated.
A misconfigured model provider is a binding refusal, so it still exits with 2 before any work.

Three things changed for anyone who runs `pickle`:
- With no command, it writes the help to standard error, not standard output, as every generated
  command line does.
- An option the command does not take is refused. `pickle check --release` used to be ignored.
- The first line of the help says "a verified app out", since pickle builds libraries too.

- **A new port costs no rebuild of the old bodies.** Writing through `fs` or `reporter` would have
  added a method to a port that dozens of workflows take, and changed every one of their cache keys.
  The shell is a port of its own, so the dev build generated only the two workflows, their rule
  trees and two step files: 7 model calls. The shell is not one of the compiler's ports
  (`CompilerPorts`, `PORT_NAMES`): only the commands take it, and the CLI binds it. `sessionPorts`
  gives every port but the shell.
- **What a scenario cannot show, a test of the binding does.** A scenario runs a command on fake
  ports, so its builds stop at loading, and there a release build looks like a dev build. A CLI test
  copies `examples/hello` with its cache, builds it with `--release` and then without, and reads the
  mode from each report. Neither build gets a model, although the environment names the Claude CLI:
  a release build never asks for one, and the dev build finds every unit in the cache.
- **One step text should have one meaning.** Both features check the output with "the shell was
  given these lines to write, each followed by a line feed". The step definitions for
  `load-project.feature` joined the writes. The ones for `building.feature` compared them one by one,
  so the first `buildCommand`, which wrote the summary in one piece, was repaired to write a line at
  a time. Standard output is the same either way. Step definitions are written per feature, so a
  step text shared across features can mean two things. Word a step by what it checks: "the shell
  wrote this text" would have had one reading.

The rung 4 test in `packages/e2e/test/self-host.test.ts` checks two things:
- The release build of a fresh checkout has `src/command.ts` and every workflow the commands run.
- The pickle that ran that build prints exactly the help in the `command.ts` it just built.

That closes rung 4. Rung 5 still needs a single binary.

### After rung 4: carrying a body forward

A dev build now tries what the cache holds before it asks the model, when only what a unit reads
changed ([ADR 0011](adr/0011-carrying-bodies-forward.md)). Each logic and steps unit has a basis:
its key without the hashes of what it reads. When the cache's entry has the unit's basis but
another key, the entry is the unit's first draft. The gates check it like any draft, and a passing
draft is saved under its new key. A release build never carries.

Measured on pickle's own spec before the change: 127 of its 282 bodies reach `FieldType`. A new
kind of field would have asked the model to rewrite all 127, although none of their rules changed.

The change itself regenerated 21 bodies, those that reach `UnitStatus`, `LogicUnit` or
`StepsUnit`. All passed in one gate round. `packages/cli/test/carry.test.ts` proves the whole path
with a scripted model, so it needs none:
1. A dev build writes everything once.
2. The shape changes what the logic reads.
3. A release build then fails, since the cache holds nothing under the new keys.
4. A dev build carries the body and the step definitions forward, asking the model nothing.
5. A release build passes again.

A one-time migration gave every cache entry in `spec/pickle` and the examples its basis.

- **Read a regenerated body against its rule, not only against the old body.** Two of the 21 had
  drifted where no scenario looked. `runGates` worked out a feature's slug itself and passed it
  where the rule says the feature's file; the two differ only for a feature under
  `features/features/`. `saveSteps` saved step definitions under the feature file's base name,
  which is what `writeSteps` had always read. So a feature in a folder never got its steps back
  from the cache, and two features with one name in different folders would have shared an
  entry. Scenarios now pin the whole-path name in all three, and the rebuilt bodies follow it.
  Carrying forward also means fewer bodies are rewritten, so there is less of this to read.

## Changing a self-hosted module

1. Edit `spec/pickle`.
2. Run a dev build there: `bun run pickle build --dir spec/pickle`.
3. Commit its `.pickle/cache`.
4. Run `bun tools/self-host.ts`.

Both builds run the pickle in the working tree, and that pickle cannot start while hand-written code
imports something `src/self` does not define yet. So generate first, and import after:
- **A new type or enum.** Declare it in `shape.yaml` and run `bun tools/self-host.ts`. A release
  build needs no model for types. Hold back functions that are not in the cache yet. Only then
  change the hand-written code to use the type.
- **A new function.** Write its feature, run the dev build, and copy the build's `src` to
  `packages/core/src/self`. Then point the hand-written code at it, and run
  `bun tools/self-host.ts --check`: it proves that a release build reproduces the copy byte for
  byte.
- **A template fix the spec itself needs.** A dev build writes spec/pickle's own app with the
  templates in `src/self`, not with the ones it is building. When the spec's new shape needs a
  template fix, as the loader's ports did (4b, part 2a), first build and swap the fix with that part
  of the shape held back, then add the part back.

`self-host.ts` says so when its build fails this way.

When a dev build sends the same kind of body back more than once, read the rejected files under
`.pickle/build/rejected/` before changing a prompt or a template: the log's line is only the first
failure, by line number.

`bun tools/self-host.ts --check` reports any difference without writing. Neither the repository's
style lint nor core's line coverage applies to `src/self`: pickle's own gates check that code on
every build, and the e2e test checks that the committed files are what the build produces.
unslop's limit on file length does apply, which is why each declared type has a file of its own.
