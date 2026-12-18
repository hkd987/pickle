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
  records ([below](#links-between-records)). Money is a whole number of cents wherever it is sent or
  stored, and features write it as `50.00`. An entity needs at least one field.
- **Ranges.** A service refuses money beyond 9,999,999,999,999 cents ($99,999,999,999.99) either
  way from zero, an `int` beyond 999,999,999,999,999, and text in a request longer than 10,000
  characters. pickle's checks try values across the whole range, ends included, so a rule whose
  result could leave the range fails its check until an `Assumes:` line bounds its inputs.
- **Machines** are the states a field moves through. States are lowercase words joined by
  underscores, and the first state is where every new record starts. Each transition reads
  `from -> to`. `requires` maps a state to the states that must come before it.
- **Operations** are named in camelCase.
  - `on` names the entity it acts on: it reads one record, and may change it.
  - `input` lists the fields a caller sends.
  - `changes` lists the fields of its entity that it may change.
  - `output` lists what it gives back besides the record.
  - An operation must change a field or give an output. One with no `on` acts on no stored record,
    so it may not list `changes`.
- **public** lists the entities and operations that need no sign-in. Everything else needs a signed-in
  caller.

From this shape, pickle writes these routes: `POST /carts`, `GET /carts`, `GET /carts/:id`,
`POST /carts/:id/status` to move a machine field, `POST /carts/:id/apply-coupon`, and
`POST /operations/split-bill`. After a build, `.pickle/build/app/contract.md` describes every route,
body and reply.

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

## Records that belong to one person

`owned` lists the entities whose records each belong to the person who created them. Add it to
the shape above, and each person sees only their own todos, digests and notices:

```yaml shape
entities:
  Todo:
    title: text
  Digest:
    open: int

operations:
  rename:
    on: Todo
    input:
      title: text
    changes: [title]
  tally:
    on: Digest
    changes: [open]

jobs:
  countTodos:
    each: Todo
    schedule: "* * * * *"
    into: Digest
    run: tally

owned: [Todo, Digest]
```

- The service keeps each record's owner, the signed-in caller's subject, beside it, and never
  shows it. A request can't set it. Another person's record is not found.
- On Postgres, a row-level security policy on each owned table holds every query to the caller's
  rows, so the database refuses the rest even if a query is wrong.
- A scheduled job over an owned entity runs once for each owner, on that owner's records alone.
  A job on `enters` runs as the owner of the record that moved. What a job stores with `into`
  belongs to that owner.
- No field, feature or operation mentions the owner. A rule about one record holds for every
  owner's records.

pickle refuses ownership that can't work:

```yaml shape wrong owned-public owner-field job-ownership
entities:
  Todo:
    title: text
  Page:
    content: text
  Account:
    owner: text
  Digest:
    open: int

operations:
  peek:
    on: Todo
    output:
      title: text
  tally:
    on: Digest
    changes: [open]

jobs:
  countTodos:
    each: Todo
    schedule: "* * * * *"
    into: Digest
    run: tally

public: [Page, peek]
owned: [Todo, Page, Account]
```

- `Page` needs no sign-in, and a caller who has not signed in owns nothing (`owned-public`). So
  does `peek`, a public operation on an owned entity.
- `Account` has a field named `owner`, which pickle keeps itself (`owner-field`).
- `countTodos` reads owned todos and stores digests that are not owned (`job-ownership`). A job
  must store owned records when it reads owned ones, and records that are not owned when it reads
  ones that are not.

## Links between records

A field whose type is an entity's name links to a record of that entity:

```yaml shape
entities:
  Project:
    name: text
  Member:
    name: text
  Task:
    project: Project
    title: text
    assignee: Member

operations:
  assign:
    on: Task
    input:
      member: Member
    changes: [assignee]
```

- A link holds the linked record's id, a whole number, in a request, in a reply and in the logic.
  In a feature, a link is the id of a record the scenario made.
- Before the service creates a record, it checks that each of its links names a record the caller
  can see, in the same transaction as the write. An operation on a record checks the links in its
  input before its logic runs, and the links it changed before it saves. When a link names no
  record, the reply is 422: `{"error": "link-not-found", "field": "project", "entity": "Project",
  "id": 7}`.
- An entity's list route filters by its links: `GET /tasks?project=3&limit=20` gives that
  project's tasks, a page at a time. Filters combine: `?project=3&assignee=5`.
- Assigning, moving or re-parenting a record is an ordinary operation that takes a link as input
  and lists the link in `changes`.
- The database does not enforce links yet. No route deletes a record, so a linked record does not
  go away through the service.

pickle refuses links it could not check:

```yaml shape wrong link-to-owned filter-clash link-off-record link-in-job
entities:
  Note:
    text: text
  Pin:
    note: Note
  Box:
    label: text
  Shelf:
    after: Box
  Notice:
    box: Box
    text: text

operations:
  weigh:
    input:
      box: Box
    output:
      grams: int
  post:
    on: Notice
    input:
      label: text
    changes: [text]

jobs:
  announce:
    each: Box
    schedule: "0 * * * *"
    into: Notice
    run: post

owned: [Note]
```

- `Pin` is not owned but links to `Note`, which is (`link-to-owned`). Anyone could see which
  private record it names. An owned entity may link to owned and shared entities alike, and only
  its owner's records count as found.
- `Shelf.after` would filter the list of shelves by `?after=`, which paging takes (`filter-clash`).
  So would a link named `limit`.
- `weigh` takes a link but acts on no record, so nothing would check it (`link-off-record`). Add
  `on`. A link in an operation's output is fine.
- `announce` makes `Notice` records, which have a link a job cannot fill in (`link-in-job`). A job
  may read records with links, but its operation may not change one either.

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
- `externals`, declaring another system by contract, arrives in version 2.
- Some names are taken: JavaScript keywords; words the generated code uses itself, such as `id`,
  `type`, `input`, `output`, `body` and `row`; the function names `check`, `calls`, `ok`,
  `err`, `isObject` and `isJsonArray`; and the type names `Json`, `JsonObject`, `Money` and `Result`.
  The full list is in [reference.md](reference.md).

Every problem code is in [reference.md](reference.md).
