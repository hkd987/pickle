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
| `adapters`     | the ports a service binds with its own modules: any of `"auth"`, `"design"`, `"events"`, `"logger"`, `"requests"` and `"secrets"`, each once |
| `subjectWords` | technology words the project's subject needs, such as `["json"]` for a library that reads JSON |
| `settings`     | names mapped to text; checked, but no build uses them yet: a service reads its settings from the environment |
| `build`        | `repairRetries` (0 to 10, default 3), `propertyRuns` (10 to 100000, default 200), `model` and `testModel` (default `sonnet`), `targets` |

A service that plugs in its own logger, as an enterprise does to ship its logs its own way,
names it in `adapters` and writes `adapters/logger.ts`, which exports a function named after the
port. It is given the settings and the adapters bound before it, and returns its own. A logger or
secrets module is given only the `Basics`: the clock, the random ids, the logger and the secrets.

```ts adapter logger
import type { Basics, Logger, Settings } from '@pickle/runtime';

export function logger(settings: Settings, bound: Basics): Logger {
  const service = settings['SERVICE_NAME'] ?? 'unnamed';
  const write = (level: string) => (event: string, fields = {}) => {
    const time = new Date(bound.clock.now()).toISOString();
    process.stderr.write(`${JSON.stringify({ time, level, service, message: event, ...fields })}\n`);
  };
  return { info: write('info'), warn: write('warn'), error: write('error') };
}
```

The other ports work the same way, and each module may return a promise, to fetch secrets from a
vault before the service starts. The profile opens the database and its own sign-in with the
secrets `PICKLE_DATABASE_URL` and `PICKLE_API_TOKENS`, read through the secrets port.
- `secrets` returns `{ get(name) }`. A name it does not hold comes from the environment.
- `auth` is given the whole request, headers too, so it can read an API key or a cookie. It can
  hand a request it does not handle to `bound.auth`, the sign-in bound before it.
- `requests` has `admit`, which may answer a request before the service does, such as 429 when a
  caller sends too many, and `done`, which hears how each request ended: for metrics and traces.
- `events` has `committed`, which hears the records each transaction changed once they are kept:
  for an audit log, or to tell other services. A change that must never be lost belongs in a queue
  job instead.

A module may import an npm package that the project's own `package.json` lists, once `bun install`
has run in the project's folder. pickle's `examples/modules` holds sixteen modules, each run
against the real server it talks to.

`design` changes how the service's screens at `/ui/` look:
`adapters/design.ts` exports `design`, a `Design` from `@pickle/ui`, with one function for each
part a screen shows (a frame, a table, a form, a button and so on), each giving back a DOM element.
The screens still decide what is shown and what each control does. pickle's own
`examples/todo/adapters/design.ts` is a whole one. The build copies the `adapters` folder into the
app as it is, and the model never sees it. pickle refuses a port named that has no module (`no-adapter`). The project's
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
bun run pickle routes --dir <project> --from <the service's source folder, or one file>
```

`pickle schema` writes `schema.lock.json`: commit it. `pickle reverse` writes a draft
`shape.yaml` from it, with no database and no model. Each table becomes an entity that adopts it,
with its links, money (`*_cents` columns) and listed values as states. A column that may hold null
becomes a field that may (`email?: text`), and a constant the database fills in becomes the
field's default under `fields` (`Tool.deposit: {default: 0}`), or a machine's first state. Each
field gets its column's limit under `fields`: `{limit: 40}` for a `VARCHAR(40)`, 2,147,483,647 for
an `INTEGER`, so the new service refuses what the database would. It prints a warning for each
table or column it left out. A table is left out whole when the new service could not add a row
to it, such as one with a `uuid` or `timestamp` column that has no default. Then the draft builds
and the service starts. The draft never replaces a shape file that is already there; it is printed
instead.

A write that one of the table's own rules refuses, such as a unique key, a foreign key or a check,
gets the answer 409 with `{"error": "database-refused", "reason": ...}`. The reason is
`duplicate`, `missing-link`, `still-linked` or `invalid`, and the service's log names the rule.

Then read the draft as you would your own. Its machines have no transitions, every route needs a
signed-in caller, and it has no operations: those are behaviour, and they go in feature files, as
for any project. Put the URL in the environment, never in a file you commit.

`pickle routes` reads the routes a service declares, from the syntax tree, without running it.
Give it the service's source folder: it reads every TypeScript and JavaScript file there but tests,
and follows a router mounted under a prefix into the file it comes from. It reads Express, Hono and
Fastify calls such as `app.post('/path', handler)`, Fastify route objects, NestJS controllers,
Next.js route files and the routes object of `Bun.serve`.

It writes them to `routes.lock.json`. Each route has its file, the body and query fields its
handler reads, and the functions of the file it calls, with the line each starts on. Fields come
from the code and from a zod, TypeBox, Joi or yup schema, or a NestJS DTO class. It prints each
route beside the route the shape gives it, or `the shape has no route for it`. A schema imported
through a path alias such as `@/types` gives no fields. A route the shape has no route for is an
operation to write,
or a route whose path pickle names differently: pickle names an operation's route after the
operation, so an operation `giveBack` on a loan ends in `give-back`, not in the old path's last
word.

Write the old service's rules from the code each route runs, not from its name:
1. For each route, read the lines of its handler and of each function in its `reaches`.
2. Write one rule for each decision the code makes: each request it refuses and why, each value it
   works out, each limit it checks. Say it in words a reader with no code can apply, with the
   numbers the code uses, and define every term inside the rule that uses it.
3. Give each rule the scenarios that show it, with the old service's own values.
4. A rule you cannot write in the shape's terms, such as a field only an operation sets, or a check
   on create, is a gap: say so to the person rather than writing a rule that checks less.

The old service is the oracle. Once the new one builds, run both on copies of one database with
the same requests: a rule you got wrong, or missed, is a difference between them.
