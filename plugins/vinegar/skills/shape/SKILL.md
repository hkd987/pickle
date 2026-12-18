---
name: shape
description: Write or fix the shape file (shape.yaml) of a pickle project, which declares a service's entities, state machines, operations and jobs, or a library's functions, types, ports and command line. Use when a pickle project needs new data, a new operation or function, a state machine, a scheduled or triggered job, declared types, a port, or a command to run from a shell, or when pickle check reports a problem in the shape file.
---

# Writing a pickle shape file

The shape file says what exists: the data a service keeps and the operations it offers, or the
functions a library exports and the types they use. Pickle writes everything that follows from it
with templates, never with a model: the types, the storage, the routes, the input checks. The
feature files then say how the operations and functions behave (see the `features` skill).

After each change, run `pickle check --dir <project>`, or from a pickle checkout
`bun run pickle check --dir <project>`, and fix every error it lists.

`pickle.json` says which kind of project it is: `"kind": "service"`, the default, or
`"kind": "library"`.

## A service

```yaml shape
entities:
  Cart:
    total: money
    status: CartStatus

machines:
  CartStatus:
    states: [open, paid, cancelled]
    transitions:
      - open -> paid
      - open -> cancelled

operations:
  applyCoupon:
    on: Cart
    input:
      percent: int
    changes: [total]
    refuses: [cartNotOpen]
  splitBill:
    input:
      total: money
      people: int
    output:
      share: money

public: [splitBill]
```

- **Entities** are records the service stores. Name them in PascalCase. Each field is `money`, `int`,
  `text`, `bool`, the name of a machine, or the name of an entity, which links to one of its
  records ([records.md](records.md#links-between-records)). Money is a whole number of cents wherever it is sent or
  stored, and features write it as `50.00`. An entity needs at least one field. A `?` after a
  field's name, as in `email?: text`, says it may hold null
  ([records.md](records.md#a-field-that-may-hold-null)).
- **Ranges.** A service refuses money beyond 9,999,999,999,999 cents ($99,999,999,999.99) either
  way from zero, an `int` beyond 999,999,999,999,999, and text in a request longer than 10,000
  characters, unless the field gives a `limit` of its own
  ([records.md](records.md#a-field-that-holds-more-than-its-type)). pickle's checks try values
  across the whole range, ends included, so a rule whose result could leave the range fails its
  check until an `Assumes:` line bounds its inputs.
- **Machines** are the states a field moves through. States are lowercase words joined by
  underscores, and the first state is where every new record starts. Each transition reads
  `from -> to`. `requires` maps a state to the states that must come before it.
- **Operations** are named in camelCase.
  - `on` names the entity it acts on: it reads one record, and may change it.
  - `input` lists the fields a caller sends.
  - `changes` lists the fields of its entity that it may change.
  - `output` lists what it gives back besides the record.
  - `reads` lists links whose records its logic gets, such as a task's project, so a rule can look
    at the other record ([records.md](records.md#links-between-records)).
  - `refuses` lists the reasons its logic may say no, in camelCase. Use it when the answer depends
    on the record or on two values together: not enough points, a loan that is not out, a cart that
    is not open. Write a rule for each reason that says when the request is refused, with scenarios
    that show it. A refused request changes nothing, and its reply is 422 with
    `{"error": "refused", "reason": "cartNotOpen"}`. A bound on one input number, such as a percent
    from 0 to 100, is an `Assumes:` line instead (see the `features` skill).
  - An operation must change a field or give an output. One with no `on` acts on no stored record,
    so it may not list `changes`.
- **public** lists the entities and operations that need no sign-in. Everything else needs a signed-in
  caller.

A reason is a name in camelCase, listed once, and an operation that may refuse cannot give back a
field named `refused`. pickle refuses this one three times:

```yaml shape wrong bad-name duplicate-reason refused-field
entities:
  Account:
    balance: int

operations:
  redeem:
    on: Account
    input:
      cost: int
    changes: [balance]
    output:
      refused: bool
    refuses: [notEnoughPoints, NotOpen, notEnoughPoints]
```

From this shape, pickle writes these routes: `POST /carts`, `GET /carts`, `GET /carts/:id`,
`POST /carts/:id/status` to move a machine field, `POST /carts/:id/apply-coupon`, and
`POST /operations/split-bill`. After a build, `.pickle/build/app/contract.md` describes every route,
body and reply.

A build also writes a typed client for these routes, `.pickle/build/app/src/client/index.ts`. It
imports nothing, so another project can copy it. `createClient({ url, token })` gives a group of
calls for each entity, `carts.create(input)`, `carts.list(query)`, `carts.get(id)`,
`carts.moveStatus(id, input)` and `carts.applyCoupon(id, input)`, and `operations.splitBill(input)`
for an operation of its own. A call never throws: it gives `{ok: true, status, value}` or
`{ok: false, status, error, reason, body}`, and a reply whose value does not fit the call's types
gives the error `unexpected-reply`. `pickle client --from contract.json --to <file>` writes
the same client from a service's contract alone. Each call needs its own name in its group, so an
operation on an entity may not be named like one of the entity's own calls:

```yaml shape wrong call-clash
machines:
  CartStatus:
    states: [open, paid]
    transitions: [open -> paid]

entities:
  Cart:
    total: money
    status: CartStatus

operations:
  get:
    on: Cart
    changes: [total]
```

A list route gives a page at a time, oldest first: `{"items": [...], "next": 42}`. `?limit=` takes 1
to 100 (100 when absent). Pass a page's `next` as `?after=` to get the page after it; `next` is
`null` on the last page. A scenario about many records pages the same way.

## Jobs

A job runs an operation without a caller: on a schedule, or each time a record enters a state.

```yaml shape
entities:
  Todo:
    title: text
    status: TodoStatus
  Digest:
    open: int
    done: int
  Notice:
    message: text

machines:
  TodoStatus:
    states: [open, done, archived]
    transitions:
      - open -> done
      - done -> archived

operations:
  archive:
    on: Todo
    changes: [status]
  tally:
    on: Digest
    input:
      status: TodoStatus
    changes: [open, done]
  announce:
    on: Notice
    input:
      title: text
    changes: [message]

jobs:
  archiveFinished:
    each: Todo
    schedule: "0 3 * * *"
    run: archive
  countTodos:
    each: Todo
    schedule: "*/5 * * * *"
    into: Digest
    run: tally
  announceDone:
    each: Todo
    enters:
      status: done
    into: Notice
    run: announce
```

- **Jobs** are named in camelCase, and a job may not share a name with an operation.
- `each` names the entity whose records the job reads.
- **When it runs** is either `schedule` or `enters`:
  - `schedule` is a cron line in UTC. It has five fields (minute, hour, day, month, weekday) or
    six, with seconds first. A field is `*`, numbers, ranges `a-b` and steps `*/n` or `a-b/n`,
    separated by commas, with no names. When both day and weekday are restricted, a date that
    matches either one runs.
  - `enters` maps a machine field to a state. The job runs once for each record whose field moves
    into that state, wherever the move is made. A record made in that state does not count.
- `run` names the operation the job runs.
  - **Without `into`**, the operation acts on the `each` entity and takes no input. The job runs it
    on every record it reads, and saves each record it changes. Each change of a machine field must
    be a transition the machine allows.
  - **With `into`**, the operation acts on the `into` entity. Each of its input fields must have
    the name and type of a field of the `each` entity, and is read from the record. A new record
    of the `into` entity starts with its first values, and the operation runs on it once for each
    record read. That record is stored if the operation ran at least once.
- A record outside an operation's `Assumes:` lines is skipped. A run that breaks a check, makes a
  move the machine refuses, or reads a stored record it can't decode fails whole, and none of its
  changes are kept.
- `serve` runs the jobs, and `run <job>` runs a scheduled job once, now. Two copies of a service on
  one database run each scheduled time once between them. A job on `enters` retries a record that
  fails up to five times, then keeps it as failed.

## Owned records, links, roles, adopted tables, limits and fields

A service's shape file can also say:
- `owned`: the entities whose records each belong to the person who created them. Nobody else
  reads or changes them, and on Postgres the database itself enforces it.
- links: a field whose type is an entity's name holds the id of one of its records. The service
  checks the link before it stores it, and each list filters by its links.
- `roles` and `allow`: which signed-in callers may create an entity's records, call an
  operation or move a machine field, and which machine fields only operations move.
- `tables`: an entity whose records another system already keeps in a table of its own. The
  service reads and writes that table and never changes how it is built.
- `limits`: how many records may name one record in a link, such as at most 3 open loans for
  each member. The service refuses a write that would break one.
- `fields`: what a new record may be given: a default for a field the body leaves out, bounds on
  a number, and a text that must not be blank. The service refuses a body that breaks one. A
  field may also give a `limit` of its own, past its type's, for a column that holds more.
- `?` after a field's name: the field may hold null, and its column may too.

Each, with what pickle refuses, is in [records.md](records.md).

## A library

```yaml shape library
functions:
  area:
    input:
      figure: Figure
    output: int
  describe:
    input:
      figure: Figure
      unit: Unit
    output: text
    uses: [area]
  parseFigures:
    input:
      source: text
    output: result<Figure[], text>

types:
  Unit: [metres, feet]
  Square:
    side: int
  Figure:
    union:
      square: Square
      rect: { width: int, height: int }
      dot: {}
  Drawing:
    title: text
    figures: Figure[]
    note?: text
```

- **Functions** are named in camelCase. `input` maps parameter names to types, in order, and
  `output` is the result's type. `uses` lists the other functions it may call. `internal: true`
  keeps a function out of the library's exports.
- **Types** are:
  - a scalar: `text`, `int`, `money` or `bool`;
  - `json`, any JSON value;
  - a machine, or a type declared under `types:`;
  - `result<value, error>`, a value or the reason there is none;
  - a list of any of these, such as `Figure[]`.
- **Declared types** are named in PascalCase:
  - an **enum** is a list of values;
  - a **record** maps field names to types, and a field written `name?` may be left out;
  - a **union** is `{ union: ... }`, whose variants each list their own fields (`{}` for none), or
    name a declared record. A value of a union carries its variant's name in its `kind` field.
- A type may contain itself, as long as it has a finite value: every cycle must pass through an
  optional field, a list, or a union with a variant that leaves it.

## A library that reaches the outside world

A library's functions are pure. To read or write anything outside it, a library declares **ports**,
and a function that lists ports is a **workflow**. The code that imports the library provides each
port: real files or a real service in an app, and fakes in the scenarios.

```yaml shape library
ports:
  files:
    list:
      input: { dir: text }
      output: text[]
    readText:
      input: { path: text }
      output?: text
    writeText:
      input: { path: text, content: text }

functions:
  noteTitle:
    input: { path: text, text: text }
    output: text
  indexNotes:
    input: { dir: text }
    output: Note[]
    uses: [noteTitle]
    ports: [files]

types:
  Note:
    path: text
    title: text
```

- **A port** maps method names to methods. A method has an `input` like a function's. It answers
  with `output`, may answer nothing with `output?`, and answers nothing when it has neither.
- **A workflow** is asynchronous and takes its ports first: `indexNotes(ports, dir)`. It may use
  pure functions, and workflows whose ports it lists too. A pure function may not use a workflow.
- **Rules about a workflow** are checked by their scenarios only, so they take no `@pattern:`.
  Keep the logic in pure functions, which get property checks, and let workflows move data.
- `examples/notes` in the pickle repository is this library, with its features and an app's use of it.

## A library run as a command

A library with workflows can also be run from a shell. Its shape file's `command` names the command
line, and each of its commands runs one workflow:

```yaml shape library
ports:
  files:
    list:
      input: { dir: text }
      output: text[]
  terminal:
    show:
      input: { text: text }

functions:
  countCommand:
    input: { dir: text, hidden: bool }
    output: int
    ports: [files, terminal]

command:
  name: count
  summary: counts the files in a folder.
  notes:
    - A folder left out is the current folder.
  commands:
    files:
      help: Show how many files the folder has
      runs: countCommand
      options:
        dir: <folder>
        hidden: flag
```

- **`command`** has a `name` in kebab case, a one-line `summary`, `notes` for the end of the help
  if it has any, and at least one command. A command's name is in kebab case, and `help` is taken:
  every command line has it.
- **A command runs a workflow** (`runs`) whose parameters are its options, in order and with the
  same names. A `flag` is a `bool`; an option with a placeholder such as `<folder>` is `text`. The
  workflow gives an `int`, the exit code. A command that does not fit its workflow is
  `command-mismatch`.
- **On the command line** an option is `--` and its name in kebab case: `count files --dir docs
  --hidden`. A flag left out is false and an option left out is empty text, so a workflow's rules
  say what empty text means, such as "the current folder when the folder is empty text".
- **What a command shows** goes through a port, like any other output: here `terminal.show`, which
  the code running the command line prints. pickle writes the help and the mistakes itself.
- **pickle writes `src/command.ts`** with a template: `runCommandLine(argv, bind, io)` reads the
  arguments, exits with 2 on an unknown command or option, and runs the command's workflow with the
  ports `bind` gives for the call. The project's bin file chooses those ports.
- **Scenarios run the command line** on fake ports, as a shell would: write steps such as
  `When the command line is run with "files --dir docs"` and `Then it exits with 0`, and check what
  it showed through the port's calls. Keep each scenario inside the rule of the workflow it runs.
- A service may not declare a command: it has `serve` and `run` already.
- `examples/notes` in the pickle repository has a command line, and its acceptance test runs it as
  a process.

## Limits today

- A service has no functions, declared types or ports, and a library has no entities or operations.
- Lists, records and unions appear only in a library's function signatures and declared types. An
  entity's or operation's fields are scalars, machines and links.
- Only an entity's fields may hold null, and no operation changes one that may yet.
- `externals`, declaring another system by contract, arrives in version 2.
- Some names are taken: JavaScript keywords; words the generated code uses itself, such as `id`,
  `type`, `input`, `output`, `body` and `row`; the function names `check`, `calls`, `ok`,
  `err`, `isObject` and `isJsonArray`; the type names `Json`, `JsonObject`, `Money` and `Result`;
  and the entity names the typed client uses, such as `ClientPage` and `Promise`. An operation on an
  entity may not take the name of one of the entity's own calls: `create`, `list`, `get`, or `move`
  and a machine field that callers may move. The full list is in [reference.md](reference.md).

Every problem code is in [reference.md](reference.md).
