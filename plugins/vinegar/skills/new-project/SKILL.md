---
name: new-project
description: Start a new pickle project from a description of what a service or library should do, writing its pickle.json, shape file and first feature file. Use when someone wants to build something new with pickle, or to turn a product idea or a list of requirements into a pickle project.
---

# Starting a pickle project

A pickle project is a folder with three things:

```text
pickle.json         the project's name, its kind and its build settings
shape.yaml          what exists: a service's entities, machines and operations, or a library's functions and types
features/*.feature  what must be true: rules, each with scenarios
```

Start small, build, then grow. A first project the size of `examples/hello` in the pickle
repository, one operation and one rule, costs a few cents of model calls to build and proves the
setup works.

## 1. Find the behaviours

Before writing a file, list what the project must do, in the business's words:
- the things it keeps, and the states they move through;
- the actions people take, and what each needs and gives back;
- for each action, the rules that always hold, with a worked example of each.

Ask about every number and edge you would otherwise guess: how to round, the limits, what happens
at zero, who may do what without signing in. A guess written into a rule becomes the product.

## 2. pickle.json

A service:

```json pickle
{
  "schemaVersion": 1,
  "name": "hello",
  "features": ["features/**/*.feature"],
  "shape": "shape.yaml",
  "profile": { "source": "builtin:bun-service" },
  "build": { "propertyRuns": 200 }
}
```

A library, which has no profile because it does no input or output of its own:

```json pickle
{ "schemaVersion": 1, "name": "figures", "kind": "library" }
```

| key            | value                                                                               |
| -------------- | ----------------------------------------------------------------------------------- |
| `schemaVersion` | always `1`                                                                        |
| `name`         | lowercase letters, digits and hyphens, starting with a letter                       |
| `kind`         | `service`, the default, or `library`                                                |
| `features`     | globs of feature files; by default `["features/**/*.feature"]`                      |
| `shape`        | the shape file; by default `shape.yaml`                                             |
| `profile`      | a service's adapters: `{ "source": "builtin:bun-service" }`, the default, or `"path:<folder>"` |
| `adapters`     | the ports a service binds with its own modules: any of `"auth"`, `"logger"` and `"secrets"`, each once |
| `subjectWords` | technology words the project's subject needs, such as `["json"]` for a library that reads JSON |
| `settings`     | names mapped to text, for the profile                                               |
| `build`        | `repairRetries` (0 to 10, default 3), `propertyRuns` (10 to 100000, default 200), `model` and `testModel` (default `sonnet`), `targets` |

A service that plugs in its own logger, as an enterprise does to ship its logs its own way,
names it in `adapters` and writes `adapters/logger.ts`, which exports a function named after the
port. It is given the settings and the adapters bound before it, and returns its own:

```ts adapter logger
import type { Adapters, Logger, Settings } from '@pickle/runtime';

export function logger(settings: Settings, bound: Adapters): Logger {
  const service = settings['SERVICE_NAME'] ?? 'unnamed';
  const write = (level: string) => (event: string, fields = {}) => {
    const time = new Date(bound.clock.now()).toISOString();
    process.stderr.write(`${JSON.stringify({ time, level, service, message: event, ...fields })}\n`);
  };
  return { info: write('info'), warn: write('warn'), error: write('error') };
}
```

`auth` and `secrets` work the same way. The build copies the `adapters` folder into the app as it
is, and the model never sees it. pickle refuses a port named that has no module (`no-adapter`). The project's
own tests prove its modules: the scenarios a build runs use the profile's.

## 3. The shape file

Declare what exists, and nothing more; see the `shape` skill. For the first build:

```yaml shape
operations:
  greet:
    input:
      name: text
    output:
      message: text

public: [greet]
```

## 4. The first feature file

Write one rule with two scenarios; see the `features` skill:

```gherkin
Feature: Greetings
  A visitor asks the service to greet them by name.

  @id:greeting-names-the-visitor
  Rule: A greeting is "Hello, ", the visitor's name and "!"

    Scenario: greeting a visitor
      When a visitor named "Ada" asks for a greeting
      Then the message is "Hello, Ada!"

    Scenario: a name of two words
      When a visitor named "Grace Hopper" asks for a greeting
      Then the message is "Hello, Grace Hopper!"
```

## 5. Check, build, commit

1. `bun run pickle check --dir <project>` until it says `check passed`. A problem with pickle.json
   or a missing file is in [reference.md](reference.md).
2. `bun run pickle build --dir <project>` until it says `build verified`. Read each rule's
   `read as:` line. See the `build` skill.
3. Commit the project with its `.pickle/cache`, but not `.pickle/build`.

Then add the next behaviour: its data to the shape file, its rules and scenarios to a feature file,
and check and build again.

## Starting from a service you already run

When the service exists and keeps its data in Postgres, let pickle read the tables before you
write a shape file:

```sh
PICKLE_DATABASE_URL=<postgres url> bun run pickle schema --dir <project>
bun run pickle reverse --dir <project>
```

`pickle schema` writes `schema.lock.json`: commit it. `pickle reverse` writes a draft
`shape.yaml` from it, with no database and no model. Each table becomes an entity that adopts it,
with its links, money (`*_cents` columns) and listed values as states. It prints a warning or an
error for each table or column it left out. An error means the new service could not add a row,
so `pickle reverse` exits with 1: give that column a default in the database, or keep that table
out of the project. The draft never replaces a shape file that is already there; it is printed
instead.

Then read the draft as you would your own. Its machines have no transitions, every route needs a
signed-in caller, and it has no operations: those are behaviour, and they go in feature files, as
for any project. Put the URL in the environment, never in a file you commit.
