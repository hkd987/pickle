# Records: who owns them, how they link, who may change them, where they are kept, how many may link to one, what a new one may be given, and which fields may hold null

These go in a service's shape file, beside its entities. They are read after the entities,
machines and operations, and pickle check reports what cannot work together. Every problem code
is in [reference.md](reference.md).

## Records that belong to one person

`owned` lists the entities whose records each belong to the person who created them. Here each
person sees only their own todos and digests:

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
- An operation's rules may look at a linked record. `reads` lists the links whose records its
  logic gets, with their ids and fields. Use it when the answer depends on the other record: a
  task in an archived project, a tool whose deposit is more than the member's balance.
- The database does not enforce links yet. No route deletes a record, so a linked record does not
  go away through the service.

```yaml shape
entities:
  Project:
    name: text
    status: ProjectStatus
  Task:
    project: Project
    title: text

machines:
  ProjectStatus:
    states: [active, archived]
    transitions:
      - active -> archived

operations:
  rename:
    on: Task
    input:
      title: text
    reads: [project]
    changes: [title]
    refuses: [projectArchived]
  move:
    on: Task
    input:
      to: Project
    reads: [to]
    changes: [project]
    refuses: [projectArchived]
```

- A link of the record, such as `project`, arrives beside it: the logic gets `input.task` and
  `input.project`, the project's id and fields, so a rule can say "the task's project is
  archived". The name must not be the record's own name in camelCase (`task` here).
- A link in the input, such as `to`, arrives as the record in place of its id: `input.to.id` and
  `input.to.status`. The caller still sends the id, and `move` gives back `project` as
  `input.to.id`.
- The service reads each record in the same transaction as the write, after it checks the links.
  A link of the record that names no record answers 422 `link-not-found`, as a missing link in the
  input does.

pickle refuses reads it could not give:

```yaml shape wrong unknown-read duplicate-read link-in-job
entities:
  Tool:
    deposit: money
  Loan:
    tool: Tool
    days: int

operations:
  handOver:
    on: Loan
    reads: [tool, days, tool]
    changes: [days]

jobs:
  handOverAll:
    each: Loan
    schedule: "0 * * * *"
    run: handOver
```

- `days` is not a link (`unknown-read`). A name in `reads` is a link of the operation's entity, or
  of its input; the input's comes first when both have one.
- `tool` is listed twice (`duplicate-read`).
- A job runs `handOver`, which reads a linked record; a job cannot do that yet (`link-in-job`).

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

## Limits across records

A rule such as "a member has at most 3 open loans" counts other records, and no operation sees
them. Say it in the shape file instead, under `limits`:

```yaml shape
entities:
  Member:
    name: text
  Tool:
    name: text
  Loan:
    member: Member
    tool: Tool
    status: LoanStatus

machines:
  LoanStatus:
    states: [requested, out, returned]
    transitions:
      - requested -> out
      - out -> returned

limits:
  Loan.member:
    atMost: 3
    while:
      status: [requested, out]
  Loan.tool:
    atMost: 1
    while:
      status: [out]
```

- `Loan.member` names a link: an entity, a dot, and one of its fields that names another entity.
  At most 3 loans may name one member while their status is requested or out. Returned loans do
  not count.
- `while` may be left out, and then every record counts. It names one machine field of the
  entity and the states in which a record counts.
- The service checks a limit in every write that could break it, in the write's transaction and
  before it writes: creating a loan, moving its status into a counted state, and any operation
  that changes the link or that field. A write that would break one answers 422 with
  `{"error": "limit-reached", "limit": "Loan.member", "id": 7, "atMost": 3, "message": ...}` and
  writes nothing. The service runs one write at a time, so two requests cannot both take the
  last place.
- Moving a record between two counted states, such as from requested to out, keeps the count as
  it was.
- A limit needs no logic and no rule in a feature file. Do not add a counter field that an
  operation keeps up to date instead: nothing would tie it to the records it counts.

pickle refuses limits it could not keep:

```yaml shape wrong unknown-limit bad-limit unknown-while owned-limit limit-in-job
entities:
  Member:
    name: text
  Tool:
    name: text
  Loan:
    member: Member
    tool: Tool
    days: int
    status: LoanStatus
  Fine:
    loan: Loan
    amount: money
  Note:
    author: Member
    text: text

machines:
  LoanStatus:
    states: [requested, out, returned]
    transitions:
      - requested -> out
      - out -> returned

operations:
  handOver:
    on: Loan
    changes: [status]

jobs:
  handOverAll:
    each: Loan
    schedule: "0 * * * *"
    run: handOver

owned: [Note]

limits:
  Loan.days:
    atMost: 3
  Loan.tool:
    atMost: 0
  Fine.loan:
    atMost: 1
    while:
      amount: [unpaid]
  Note.author:
    atMost: 5
  Loan.member:
    atMost: 3
    while:
      status: [requested, out]
```

- `days` is not a link (`unknown-limit`). A limit counts the records that name one record.
- `Loan.tool` allows no loans at all (`bad-limit`). `atMost` is a whole number from 1 to 10000,
  and `while` maps one machine field to a list of its states.
- `Fine.loan` counts fines by their `amount`, which is not a machine field (`unknown-while`). A
  state that is not one of the machine's is refused the same way.
- `Note` is owned (`owned-limit`). Each caller sees only their own notes, so the service could not
  count anyone else's.
- The job `handOverAll` runs `handOver`, which moves `status`, and `Loan.member` counts loans by
  their status (`limit-in-job`). A job cannot check a limit yet.

## What a new record may be given

The body that creates a record gives every field that is not a machine field, and the service
takes any value of the field's type. Say what else a new record may be given under `fields`:

```yaml shape
entities:
  Member:
    name: text
  Tool:
    name: text
    deposit: money
    spare: bool
  Loan:
    member: Member
    tool: Tool
    days: int

fields:
  Member.name: {blank: false}
  Tool.name: {blank: false, default: unnamed}
  Tool.deposit: {default: 0, atLeast: 0}
  Tool.spare: {default: false}
  Loan.days: {atLeast: 1, atMost: 28}
```

- Each name is an entity, a dot, and one of its fields.
- `default` is what the field holds when the body leaves it out. A body that gives the field
  still has its value checked.
- `atLeast` and `atMost` bound an `int` or `money` field, in whole cents for money. Either may be
  left out.
- `blank: false` refuses a text that is empty once spaces are trimmed.
- A body that breaks one is answered 400, with a message for each problem, such as
  `"days" must be from 1 to 28.`. Nothing is written.
- The contract says each one in the body's types: `money, 0 or more, 0 when left out`.
- These are checks on what a request gives. Do not write them as rules in a feature file: no
  operation runs when a record is created.

The service checks only the body that creates a record. It does not check what an operation
writes yet, so a field that `fields` checks cannot be one an operation changes. Give such a
field only a `default`, and put the check in the operation's rules.

pickle refuses settings it could not keep:

```yaml shape wrong unknown-setting unsettable-field bad-setting setting-clash check-on-changed
entities:
  Member:
    name: text
  Tool:
    name: text
    deposit: money
    spare: bool
  Loan:
    member: Member
    days: int
    status: LoanStatus

machines:
  LoanStatus:
    states: [out, returned]
    transitions:
      - out -> returned

operations:
  extend:
    on: Loan
    changes: [days]

fields:
  Member.email: {blank: false}
  Loan.member: {default: 1}
  Loan.status: {default: out}
  Tool.spare: {blank: false}
  Tool.deposit: {default: -100, atLeast: 0}
  Loan.days: {atLeast: 1, atMost: 28}
```

- `Member` has no field `email` (`unknown-setting`).
- `Loan.member` is a link, and `Loan.status` a machine field (`unsettable-field`). A new loan is
  given its member in the body and starts in the machine's initial state. A field `allow` closes
  is refused the same way: only operations change it.
- `blank` is only for text, so `Tool.spare` cannot take it (`bad-setting`). A bool takes only
  `default`, and a value of the wrong type, `null` included, is refused the same way.
- `Tool.deposit`'s default is below its own `atLeast` (`setting-clash`), as is an `atLeast` above
  `atMost`.
- `extend` changes `days`, and `Loan.days` checks it (`check-on-changed`).

## A field's own limit

Each type holds values up to a limit: an `int` up to 999,999,999,999,999 either way from zero,
`money` up to 9,999,999,999,999 cents, and `text` up to 10,000 characters. A field may give a
`limit` of its own under `fields`, wider for a column that already holds more or a time counted
in microseconds, and narrower for a column that holds less, such as a `VARCHAR(80)` name:

```yaml shape
entities:
  Member:
    name: text
  Tool:
    name: text
    deposit: money
  Loan:
    tool: Tool
    startedAt: int
    lateFee: money

operations:
  giveBack:
    on: Loan
    input:
      daysKept: int
    changes: [lateFee]

allow:
  Loan.lateFee: []

fields:
  Member.name: {blank: false, limit: 80}
  Tool.deposit: {default: 0, atLeast: 0, limit: 9007199254740991}
  Loan.startedAt: {limit: 9007199254740991}
  Loan.lateFee: {limit: 9007199254740991}
```

- A limit is a whole number: for an `int` or `money`, from 1 to 9,007,199,254,740,991 (2^53 - 1,
  the largest whole number a JavaScript number holds exactly); for `text`, from 1 to 1,000,000,000
  characters. A `bool` has no limit.
- A limit holds a number as far below zero as above it. A `SMALLINT` column holds -32,768 to
  32,767, so a limit of 32,767 refuses the one value -32,768 that the column holds.
- The field then holds any value of its type up to its limit, either way from zero: in a request,
  in what an operation writes, and in a row read back, also a row another service wrote.
- `default`, `atLeast` and `atMost` must be no further from zero than the field's limit, or its
  type's when it gives none.
- A limit is not a check: a field an operation changes may give one, and a field `allow` closes
  may give a limit and nothing else.
- A request is at most 1 MB, so a text much past a million characters cannot be sent.
- A library's declared record may give a limit to an `int` or `money` field, and nothing else, as
  `Reading.at: {limit: 9007199254740991}`. Property checks then hold the field to that limit.

A limit must be a whole number in that range, for a type that has one:

```yaml shape wrong bad-setting unsettable-field
entities:
  Tool:
    name: text
    deposit: money
    spare: bool
    copies: int
  Loan:
    tool: Tool
    status: LoanStatus
    lateFee: money

machines:
  LoanStatus:
    states: [out, returned]
    transitions:
      - out -> returned

operations:
  giveBack:
    on: Loan
    input:
      daysKept: int
    changes: [status, lateFee]

allow:
  Loan.lateFee: []

fields:
  Tool.deposit: {limit: 0}
  Tool.spare: {limit: 1000000}
  Tool.copies: {limit: 9007199254740992}
  Loan.status: {limit: 9007199254740991}
  Loan.lateFee: {default: 0, limit: 9007199254740991}
```

- `Tool.deposit`'s limit is 0, and `Tool.copies`'s is past 2^53 - 1 (`bad-setting`). A `bool` takes only `default`, so `Tool.spare` cannot give a limit.
- `Loan.status` is a machine field (`unsettable-field`), whose values are its states.
- `allow` closes `Loan.lateFee`, so it may give a limit and nothing else (`unsettable-field`).

## A field that may hold null

A field holds a value in every record, unless a `?` after its name says it may hold null:

```yaml shape
entities:
  Member:
    name: text
    email?: text
    age?: int

fields:
  Member.email: {blank: false}
  Member.age: {default: 18, atLeast: 0}
```

- The body that creates a record may leave `email` out or send `null`, and the record holds
  `null`. Any other value must be text, and `fields` checks it as it checks any field.
- A `default` is what the field holds when the body leaves it out; a body that sends `null` still
  gets `null`.
- Records show the field as `null`, and the contract says `text or null, not blank, null when
  left out`.
- Its column may hold null. pickle makes it so in a table it keeps, and an adopted table's column
  must allow null too. pickle never changes a column it made, so a field that gains or loses its
  `?` stops the service at start, until a person changes the column. So does a field that is renamed
  or removed: its values are still in the old column.
- In a logic body the field's type is `string | null`, so the code must say what null means.

Only a field that holds a value of its own may be left empty:

```yaml shape wrong never-null optional-in-operation changes-optional
entities:
  Member:
    name: text
    email?: text
  Loan:
    member?: Member
    status?: LoanStatus

machines:
  LoanStatus:
    states: [out, returned]
    transitions:
      - out -> returned

operations:
  rename:
    on: Member
    input:
      nickname?: text
    changes: [name, email]
```

- `Loan.member` is a link and `Loan.status` a machine field: each always holds a value
  (`never-null`).
- `rename`'s input cannot hold null: only an entity's fields may (`optional-in-operation`).
- No operation may change a field that may hold null yet (`changes-optional`): give the record
  the field when it is made.

## Roles

`roles` lists the roles a signed-in caller may hold, and `allow` names what needs one of them:

```yaml shape
entities:
  Project:
    name: text
    status: ProjectStatus
  Task:
    project: Project
    title: text
    status: TaskStatus

machines:
  ProjectStatus:
    states: [active, archived]
    transitions: [active -> archived, archived -> active]
  TaskStatus:
    states: [todo, done]
    transitions: [todo -> done, done -> todo]

operations:
  move:
    on: Task
    input:
      to: Project
    changes: [project]

roles: [lead, member]

allow:
  Project: [lead]             # creating a project
  Project.status: [lead]      # moving a project's status
  move: [lead]                # calling move
  Task.status: [lead, member] # moving a task's status
```

- `allow` names an entity (creating one of its records), an operation (calling it), or an entity, a
  dot and one of its fields (moving a machine field, or closing a field). A caller who holds none of the roles gets
  403: `{"error": "forbidden", "message": "This needs the role lead."}`. The service refuses before
  it reads the request.
- What `allow` does not name is open to anyone signed in. Reading and listing records never need a
  role; use `owned` to keep records to the person who made them.
- A machine field with no roles, such as `Loan.status: []`, is closed: the service has no route
  that moves it, so only the operations that change it do, and their rules and refusals hold for
  every move. Close a field when a move must check something, such as a loan that is returned only
  through `markReturned`, which works out the late fee. An operation on the entity must change the
  field, or it would never move (`never-moves`).
- A field that is not a machine field closes the same way, such as `Loan.lateFee: []`. The body that
  creates a record leaves it out, a new record starts with it at zero (`0`, `""` or `false`), and
  only the operations that change it do. Close a field a rule works out, so that no caller can set
  it by hand. Only machine fields take roles, and a link cannot be closed: a record is given its
  links when it is made.
- A role is lowercase letters, digits and underscores. The sign-in gives the caller's roles: the
  identity provider's token lists them in the claim `PICKLE_AUTH_ROLES_CLAIM` names (`roles` when it
  is not set), and `PICKLE_API_TOKENS` writes them as `ada:lead+member=<token>`. A role the shape
  does not list is ignored.
- A feature can check a role: a scenario whose caller holds fewer roles expects the 403, and that
  nothing changed. Put it in the feature of the operation or field the role guards.

pickle refuses roles it could not check:

```yaml shape wrong bad-role duplicate-role unknown-allow unknown-role bad-allow never-moves allow-public
entities:
  Task:
    title: text
    status: TaskStatus
  Page:
    title: text

machines:
  TaskStatus:
    states: [todo, done]
    transitions: [todo -> done]

operations:
  rename:
    on: Task
    input:
      title: text
    changes: [title]

public: [Page]

roles: [lead, Admin, lead]

allow:
  Ghost: [lead]
  Task.title: [lead]
  rename: [owner]
  Task: []
  Task.status: []
  Page: [lead]
```

- `Admin` is not a role name (`bad-role`), and `lead` is listed twice (`duplicate-role`).
- The shape has no `Ghost` (`unknown-allow`).
- `Task.title` is not a machine field, so it takes no roles (`bad-allow`). Changing a field is an
  operation's work: name the operation instead, or close the field with `Task.title: []`.
- `rename` needs `owner`, which `roles` does not list (`unknown-role`).
- `Task` lists no role (`bad-allow`). Leave it out to let anyone signed in create a task.
- `Task.status` lists no role, so it is closed, but no operation changes it, so it would never
  move (`never-moves`). Give `rename`, or another operation on `Task`, the change, or leave the
  field out of `allow`.
- `Page` needs no sign-in, and a caller who has not signed in holds no roles (`allow-public`).

## Tables another system keeps

`tables` names an entity whose records are already in a table another system keeps, and the
columns of that table that hold its fields:

```yaml shape
entities:
  Member:
    name: text
    email: text
  Shift:
    day: text
    member: Member

tables:
  Member:
    table: staff
    columns:
      name: full_name
      email: email_address
```

- A field `columns` leaves out is kept in the column of its own name. Here the service reads and
  writes `staff`'s `full_name` and `email_address`, and nothing else: other columns keep their own
  defaults, and its rows are never shown with them.
- The service never makes, changes or secures an adopted table. When it starts, it checks that
  the table exists and can hold the records, and refuses to start with a message naming what is
  in the way:
  - an `id` column of whole numbers that fills itself in (an identity, a serial or a default);
  - for each field, a column that holds its kind (text for text and machine fields, whole numbers
    for the rest) and never holds null;
  - every other column has a default, or may hold null, since the service never fills it in.
- Other entities may link to an adopted one, as `Shift` links to `Member`: a link holds the
  `staff` row's id.
- Scenarios run against a stand-in for the table with only the columns the service uses. The
  service's own acceptance test should run against the real table, with rows already in it.

pickle refuses tables it could not keep:

```yaml shape wrong owned-adopted unknown-tables unknown-column column-clash table-clash bad-table
entities:
  Note:
    text: text
  Member:
    name: text
    email: text
  Badge:
    code: text
  Team:
    name: text

owned: [Note]

tables:
  Note:
    table: notes
  Staff:
    table: staff
  Member:
    table: staff
    columns:
      name: email
      phone: phone_number
  Badge:
    table: team
  Team: staff
```

- `Note`'s records are owned, and the service cannot add an owner column to a table it does not
  keep (`owned-adopted`).
- `Staff` is not an entity (`unknown-tables`).
- `Member` has no field `phone` (`unknown-column`), and `name` is put in `email`, where `email`
  is already kept (`column-clash`).
- `Badge` is put in `team`, the table the service makes for `Team` (`table-clash`).
- `Team` names a table without `table:` (`bad-table`). Write `Team: {table: staff}`.
