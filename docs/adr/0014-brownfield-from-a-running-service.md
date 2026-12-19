# 14. Brownfield: from a running service to a pickle project

Status: accepted. Built in four steps: the schema snapshot, the draft shape, routes and
rules, and the proof by difference. Each step is recorded below as it is built.

## Context

pickle so far starts from feature files: a team writes what a service must do, and pickle builds
it. Most teams already have a service. Its code and its database say what it does, but nothing
checks that they still do it, and nobody can change the service by changing a sentence. To work on
such a service with pickle, the path has to run the other way too: from the service's database and
code to a shape and feature files, and then to a pickle-built service that is proven to answer as
the old one did.

Three constraints from earlier decisions hold here:

- The model writes logic bodies, rule trees and step definitions, and nothing else that a build
  uses (ADR 0002). A release build never asks a model (ADR 0003).
- A build reads only committed files. It never reads a live database (ADR 0006).
- A service never changes a table it adopted (ADR 0012). The old service and the new one can share
  a database only because of this.

## Decision

### Step 1: the schema snapshot

`pickle schema --dir <project>` reads the live schema of the database `PICKLE_DATABASE_URL` names
through a new `database` port, and writes `schema.lock.json` in the project, as ADR 0006 proposed.
The url comes from the environment so that its password stays off the command line and out of
shell history. For each table, the snapshot holds its columns (name, type as the database names it,
whether it may hold null, and whether it has a default), its primary key, its foreign keys, and the
values a column may hold when the database lists them: an enum type's labels, or a CHECK constraint
that the column is one of a list (`status IN ('out', 'returned')`). The snapshot is committed, and
reading it again is a change a person reviews.

### Step 2: the draft shape

`pickle reverse --dir <project>` turns the snapshot into a draft shape file, with no database and
no model. Each table whose key is the one column `id`, holding whole numbers that the database fills
in, becomes an entity that adopts it, under `tables`: that is the id pickle's store reads and
writes. Each other column becomes a field. A foreign key from one column to the `id` of a table the
draft keeps becomes a link. Whole numbers become `int`, or `money` when the column's name ends in
`_cents`, since pickle's money is whole cents. Text becomes `text`. A text column whose values the
database lists (`status IN ('out', 'returned')`) becomes a machine field, with those values as its
states and no transitions: transitions are behaviour, and they come in step 3. Names follow
pickle's style: `loans` becomes `Loan`, `member_id` becomes the link `member`, `late_fee_cents`
becomes `lateFee`, and `columns` maps each field back to its column.

What the draft cannot keep is reported, each with a code, as the rest of pickle reports problems: a
table without such an id, a column that may hold null (a pickle field never holds null), a type
pickle has no field for, a name the shape file cannot hold, and a foreign key that is not a link.
Booleans and enum types are among the types left out for now, because pickle's store keeps a bool
in a whole-number column and a machine's state as text. A column the draft leaves out is a warning
when the database fills it in for new rows, because it has a default or may hold null: the old rows
keep it, and new ones get the default. Otherwise it is an error, because the new service could not
add a row, and `pickle reverse` exits with 1. A table left out is a warning: the old service keeps
serving it.

The draft is written to `shape.yaml` only when the project has no shape file, and printed
otherwise. It is a draft: the person reads it, adds what only they know (who may call what, which
records are owned), and commits it. It keeps pickle's defaults: every route needs a signed-in
caller, and every field is given when a record is made. Turning a snapshot into a draft is pure, so
it is built by pickle from `spec/pickle`, like the rest of the compiler.

### Step 3: routes and rules

The old service's routes come from its source. For the frameworks pickle knows, the TypeScript
syntax tree gives each route's method, path, the parameters of its path and the fields its handler
reads from the body, with no model. Each route becomes an operation or one of the routes pickle
writes for an entity (create, read, list, a move of a machine field).

The rules are what a handler decides: which requests it refuses, and what it writes. They are
written as feature files, by a person or by the person's agent, from the code each route runs. The
model is not asked for them inside pickle: pickle's model writes logic bodies, rule trees and step
definitions and nothing else (ADR 0002), and a rule proposed from a handler is a fourth kind of
output that every build would then depend on. The vinegar skill for new projects tells an agent how
to write them: read `routes.lock.json`, read the lines of each function a route reaches, and write
one rule per decision, in words, with scenarios. Whoever writes them, a proposed rule is never taken
on its writer's word. The new service is built from it and run beside the old one (step 4), so a
rule that describes a service that does not exist, or that checks less than the handler does,
shows up as a difference against the running service.

*Revised while it was built.* This step first proposed that pickle itself ask the model for rules,
kept as drafts in `.pickle/proposals` and run against the old service through the project's step
definitions. That would have added a fourth kind of model output to pickle, and a second oracle
next to the differential test of step 4, which already runs the old service. It was dropped.

### Step 4: the proof by difference

pickle builds the project into a service whose entities adopt the old tables. The new service
speaks pickle's contract, not the old one's wire format: its routes, its field names and its
replies are pickle's. So the differential test pairs each request to the old service with the
request that means the same to the new one, runs each pair on two copies of one database, and
compares what matters to the people who use them: whether the request was taken or refused, and the
rows it left. A difference is either a rule the feature files missed, which goes back to step 3, a
bug in the old service, which a person decides about, or something pickle cannot say yet, which is
reported. Once there are none, clients can move to the new contract while the old service keeps
running on the same tables, because neither changes them.

### The example

`examples/legacy-lending` is a small lending service written by hand, without pickle: members,
tools and loans on Postgres, with its own SQL to make the tables, and rules such as "a tool that is
out cannot be lent again" and "a returned loan cannot be returned twice". Its own acceptance test
proves it works. `examples/lending` is the project the reverse path makes from it, and its
differential test is the proof that the path works.

## Consequences

- A team can start from what they have. The draft gives them the shape for free, the route list
  shows which operations are left to write, and every rule they write is checked against their
  service.
- The snapshot, the draft and the route list are deterministic and reviewed once, like every other
  template. pickle's model still writes only bodies, trees and steps.
- Rules written from a handler, by a person or an agent, can be wrong or loose: they may check less
  than the handler does. The differential test of step 4 is what catches both.
- Nullable columns, composite keys and types pickle has no field for are not handled. They are
  reported, so a team knows exactly what stands between their schema and pickle.

## Built

### The example

- `examples/legacy-lending` is written by hand: Bun, Postgres through `Bun.SQL`, its own
  `schema.sql`, its routes in the `routes` object `Bun.serve` takes, and its rules in its handlers. Its schema has what a
  real one has and pickle has no field for: an email that may hold null, and a join time the
  database fills in.
- `legacy-lending-acceptance.test.ts` checks every route and rule on a Postgres database of its
  own, and that lends sent at once never lend a tool twice or leave a member four tools out. Four
  mutants each fail it: a wrong fee, no check that a tool is out, refusing only past three tools,
  and no row locks.

### Step 1: `pickle schema`

- The `database` port, the `Snapshot` types, `readSnapshot` and the `schema` command are in
  `spec/pickle` (`features/schema-snapshot.feature`), built by pickle like the rest of its command
  line. The command checks the database's answer against the snapshot's types before it writes, so
  a reader that answers something else is refused, not written.
- The Postgres reader is an adapter (`packages/adapters/src/database.ts`). It reads `pg_catalog`
  for the tables of the connection's current schema (`public` unless the url sets another), leaves
  views out, and keeps a CHECK constraint's values only
  when the whole check says one column is one of a list; any other check is the service's own rule
  and is left to step 3. Its test runs against a real Postgres with the lending schema, an enum, a
  varchar check, an identity column, and a key and a foreign key of two columns.
- `brownfield.test.ts` runs `pickle schema` as a person would, against a database made from
  `examples/legacy-lending/schema.sql`, and checks the file it writes, that a second run writes the
  same bytes, and that a database it cannot reach writes nothing.

### Step 2: `pickle reverse`

- `singular`, `draftTable`, `draftShape`, `draftText` and the `reverse` command are in
  `spec/pickle` (`features/reverse.feature`), built by pickle. Each rule states its own terms (a
  whole-number type, a text type, a plain name, a foreign key that links), because a body's model
  sees the rule and its scenarios and not the feature's description: the first build left the plain
  name's `true`, `false` and `null` out of `draftShape` for exactly that reason, and was stopped.
- The scenarios' expected values were checked against a reference written apart from the spec
  before the build, and the built functions against the same reference on 20,000 random snapshots.
- `brownfield.test.ts` drafts the lending service's tables, builds the draft as a release with no
  model, and runs it beside the old service on one database: each reads the rows the other writes,
  and neither changes a table. The new service keeps pickle's defaults, so callers sign in.

### Step 3: `pickle routes`

- `examples/legacy-lending` hands `Bun.serve` a routes object, as many Bun services do, in place
  of the chain of `if` statements it had: a syntax tree cannot take such a chain apart.
- The reader is an adapter (`packages/adapters/src/routes.ts`) over the `typescript` package's
  parser, behind a new `codebase` port. It finds calls such as `app.post('/path', handler)`, as
  Express, Hono and Fastify write them (`all` gives the method `ANY`), and the routes object of
  `Bun.serve`, where a path given one function takes every method. It follows a handler through
  wrappers such as `handle(work)` and into the functions of the same file it calls with the
  request, and lists the fields read from the body (`await request.json()`, `req.body`, a helper
  that returns the JSON, destructuring, `pick(body, 'name')`) and from the query
  (`searchParams.get`, `req.query`, `c.req.query`). It runs nothing it reads. It does not follow
  imports or routers mounted under a prefix, so a service whose routes span files is read a file
  at a time.
- `readRoutes`, `routeLine`, `samePath`, `compareRoutes` and the `routes` command are in
  `spec/pickle` (`features/routes.feature`), built by pickle. The command writes the port's answer
  to `routes.lock.json` and lists each route beside the first route of the shape with the same
  method and path, where any two parameters match, then the shape's routes that no old route
  matches. It compares only when the shape file reads with no errors, and says so otherwise.
- The scenarios' expected values were checked against a reference written apart from the spec
  before the build, and the built functions against it on 20,000 random inputs.
- `brownfield.test.ts` runs `pickle routes` on the old service and its draft shape: seven of its
  eight routes are the draft's, and the return of a loan is the one route the shape has no route
  for. That is the operation step 4 adds.

### Step 4: `examples/lending` and the differential test

- `examples/lending` was made with the three commands, then a person added what only the code
  knows: the loan's one move, the return as `giveBack` with its rules in
  `features/returning.feature`, and the lend's two checks as limits. Its build took one round and
  five model calls.
- `lending-differential.test.ts` runs the old service and the new one, each on a database of its
  own made from the same `schema.sql`. Each request is said once and sent to each in its own words;
  the test compares whether each took it, the records each replied with, and at the end the rows of
  every column the new service knows. A scripted day covers every route and rule of the old
  service, 400 asks drawn at random follow, and lends sent at once are counted on each. They
  agree. Four mutants of the old service each fail it.
- What the old service does that pickle cannot say yet is listed by name in the test and in the
  example's README, each as both services do it today: checks on a record before it is made,
  a field the create may leave out with a starting value, a field only operations set, and a field
  that may hold nothing. These are the next changes to the shape language; each one that lands
  turns its entry into an agreement.

### Closing a gap: fields only operations set

- `allow` closes any field that is not a link, not only a machine field: `Loan.lateFee: []`. The
  body that creates a record leaves a closed field out, a new record starts with it at its type's
  zero (`0`, `""` or `false`), and only the operations that change it do. The contract's create
  summary says so ("lateFee starts as 0, and only operations change it."), and that is what the
  model writing step definitions reads. A closed field no operation changes is `never-moves`, as
  for a machine field. Roles on a field that is not a machine field, and any list for a link, are
  `bad-allow`: a record is given its links when it is made.
- The change rewrote three of pickle's own bodies (`readRoles`, `entityCodec`, `entityRoutes`) and
  carried 124 others forward, since only the `Entity` type they read had changed. Before the
  build, a reference written apart from the spec agreed with every expected value in the changed
  scenarios. After it, the new modules agreed with the references on 20,000 random shapes, and
  the old ones differed only where the change meant them to. The one drift found was in an entity
  with no fields, whose row decoder the new body wrote as `{ id }` where the rule said `{ id,  }`.
  The rule and a scenario now pin `{ id }`.
- `examples/lending` closes `Loan.lateFee`, so the differential test lends with the same fields on
  both sides, and the operation-only-fields entry is now a check that agrees: a lend that names a
  late fee stores none in either service. They still answer it differently, by design: the old
  service ignores a field it does not read, and pickle's create refuses any field it does not
  take. A mutant of the old service that stores the fee fails the check.

### Closing two gaps: what a new record may be given

- A shape file's `fields` section says what a new record may be given:
  `Tool.deposit: {default: 0, atLeast: 0}`, `Loan.days: {atLeast: 1, atMost: 28}`,
  `Member.name: {blank: false}`. A default fills a field the body leaves out. `atLeast` and
  `atMost` bound an int or money field. `blank: false` refuses a text that is empty once trimmed.
  The codec checks them before anything is written, and answers 400 with a message for each
  problem. The contract says them in the body's types (`money, 0 or more, 0 when left out`).
- Only the body that creates a record is checked. An operation's result is not, so pickle refuses
  a check on a field an operation changes (`check-on-changed`), rather than let the check read as
  a rule the service keeps. A default needs no such care. Machine fields, links and closed fields
  take no settings (`unsettable-field`), and each setting must suit its field's type.
- The change is a new feature, `features/fields.feature`, with four functions: reading the
  section, and the read, the checks and the words for one field. It also changed the codec,
  contract and shape rules that use them. The dev build took two gate rounds and 31 model calls.
  It wrote the four new bodies and `readShape`, `entityCodec` and `entityRoutes` again, and
  carried 122 others forward. A rule-tree change also made it write `readLimits` again.
  Before the build, a reference written apart from the spec agreed with all 148 expected values
  in the new feature, and mutants of the reference were caught. After it, the new modules agreed
  with the reference on 20,000 random shape files (7,787 entities with settings). On 40,000
  shape files and 10,852 limit reads without `fields`, the rewritten `readShape` and
  `readLimits` agreed with the old ones.
- `examples/lending` gives the old service's checks and its one default in `fields`. The
  differential test's create-checks and create-defaults entries are now agreements, in the
  scripted day and the random asks. Four new mutants of the old service each fail it. Writing
  the old service's checks down showed one more difference, now listed as value-bounds: the old
  service takes a text of any length and a deposit up to 2^53 cents, past pickle's bounds for
  text and money.

### Closing a gap: a field that may hold null

- A `?` after a field's name says it may hold null: `email?: text`. The body that creates a
  record may leave it out or send `null`, and the record holds `null`; any other value must be of
  the field's type, and `fields` checks it as it checks any field. A `default` fills the field
  only when the body leaves it out. The field's type in a logic body is `string | null`, and the
  contract says `text or null` in the body and the record.
- The field's column may hold null. A store adds it to a table it keeps with no default, so the
  records already there hold null. An adopted table's column must match the field both ways. A
  table pickle keeps is never altered: when a field gains or loses its `?`, migrate stops the
  service and says what a person must do to the column (drop its `NOT NULL`, or fill in its nulls
  and add one).
- Only a field that holds a value of its own may hold null. A link or a machine field with `?` is
  `never-null`. An operation's input and output cannot hold null (`optional-in-operation`), and an
  operation cannot change a field that may (`changes-optional`): the codec checks a result's
  fields as never null, and saying otherwise needs its own change.
- The dev build took one gate round and 34 model calls ($2.47). It wrote 12 bodies again
  (`readFields`, `readOperation`, the field read and stored value, the create read, checks and
  words, the routes, schema file, type lines, codec and value spec) and carried 129 forward.
  Before the build, a reference written apart from the spec agreed with all 79 expected values in
  the changed scenarios, and seven mutants of it were each caught. After it, the new modules agreed
  with the reference on 20,000 random shape files (3,580 entities with a field that may hold
  null). On 40,000 shape files and 10,852 limit reads without `?`, they agreed with the old ones.
  The store contract adds nullable columns, adopted nullable columns, and the refusal of a kept
  column that no longer matches, on SQLite and Postgres.
- `examples/lending` gives `Member.email?: text`, not blank, which is what the old service takes.
  The differential test sends the same email to both sides: left out, null, empty, blank, a
  number, and an address with spaces around it, in the scripted day and the random asks, and
  compares the email in every record and row. The nullable-columns entry is now an agreement. Six
  mutants of the old service each fail it: a blank email taken, every email stored as null, an
  email trimmed, a left-out email stored empty, a null email refused, and the email left out of
  what is read back. value-bounds is the one difference left.

### Closing a gap in the draft: what the database fills in

- `pickle schema` keeps the constant a column's default fills in, as `initial`: a number, a text,
  true or false, read from how Postgres writes it (`0`, `'-5'::integer`, `'out'::text`). A
  function, a sequence, an expression or a generated column is not a constant, and a number
  JavaScript cannot hold exactly is left out. The Postgres adapter reads it; the snapshot reader,
  built by pickle, checks it.
- `pickle reverse` drafts a column that may hold null as a field that may (`email?: text`). A
  link or a machine field never holds null, so such a column is still left out as
  `reverse-null`, now with that reason. A constant the database fills in becomes the field's
  default under `fields` when pickle could give it as one (`Tool.deposit: {default: 0}`), and a
  machine's first state when it is one of its states. Booleans are still left out: pickle's store
  keeps a bool in a whole-number column, so a bool field could not adopt a boolean column. A first
  draft of this change drafted them anyway; reading the store's adoption check caught it before
  the change landed.
- The dev builds took 18 model calls ($1.35) and one gate round each. They wrote `readSnapshot`,
  `draftTable`, `draftShape`, `draftText` and the `reverse` command again. Before the build, a
  reference written apart from the spec agreed with all 70 expected values in the changed
  scenarios, and nine of eleven mutants of it were caught; the other two behave as the reference
  does on every input. After it, the new modules agreed with the reference on 20,000 random
  snapshots (5,091 drafts with a default, 6,657 with a field that may hold null), agreed with the
  old ones on every snapshot with no such column, and every draft was a shape file pickle reads
  with no problem from this change.
- The lending draft now has `email?: text` and the two defaults, so the person added less by
  hand. `brownfield.test.ts` checks the snapshot's constants, the exact draft, and, beside the old
  service, that each reads the email the other wrote and a tool made with no deposit holds 0.

### Closing a gap: a field that holds more than its type

- Each type holds values up to a limit: an `int` 999,999,999,999,999 either way from zero, money
  9,999,999,999,999 cents, text 10,000 characters. The old service's columns hold more: text of
  any length, and a BIGINT the service reads as a JavaScript number, so up to 2^53 - 1. A record
  the old service stored past pickle's limits, read by the new one from the same tables, was
  answered 500, alone and in every list that held it. A list now leaves out a row it cannot read
  and logs it with its id, so one such row no longer hides the rest.
- A field may now give its own `limit` under `fields`, past its type's: for an `int` from
  1,000,000,000,000,000 to 2^53 - 1, for money from 10,000,000,000,000 to 2^53 - 1 cents, and for
  text from 10,001 to 1,000,000,000 characters. A bool has none. The codec reads a request, a row
  and an operation's result to that limit, and `default`, `atLeast` and `atMost` must be within
  it.
- Why a limit and not `atMost` past the type's limit: `atMost` is a check on what a new record is
  given, and `fields` refuses a check on a field an operation changes (`check-on-changed`), while
  a closed field like the late fee may give nothing at all. A limit widens the type instead: it
  holds everywhere the field is read or written, so an operation's field and a closed field may
  give one.
- The limit had to reach pickle's own types first. pickle checks every value its own functions
  take and give against pickle's own types, and `Field.limit` is an `int`, so a limit of 2^53 - 1
  would break that check. So a library's declared record may give a limit to an `int` or `money`
  field, and nothing else, as `Reading.at: {limit: 9007199254740991}`, a time in microseconds.
  pickle's own shape then widens `Field.limit`, `RecordField.limit`, `FieldSetting.atLeast` and
  `FieldSetting.atMost`. It took two builds. The first taught limits with scenarios whose values
  fit in pickle's own `int`: 32 model calls ($2.84), three gate rounds. The second added the
  widened fields and the full-size scenarios: 27 model calls ($2.32), three gate rounds. Before
  the builds, a reference written apart from the spec agreed with all 356 expected values, and 24
  mutants of it were each caught. After the first, the new modules agreed with the reference on
  30,000 random shape files and 12,050 fields written, and with the old ones on every shape file
  without a limit; after the second, with the first on about 40,000 more. A release build of `spec/pickle` writes the same files, and each example builds the
  same app with HEAD's pickle and the new one, apart from the runtime's copied read and testing
  files.
- `examples/lending` gives a name and an email 1,000,000,000 characters, and a deposit and the
  late fee 2^53 - 1 cents. A late fee must then fit in its own limit, so `returning.feature`
  assumes the days kept is at most 180,143,985,094,819, the most whose fee fits for any loan; past
  it the new service answers 422, not the 500 of a failed output check. The value-bounds entry
  is now an agreement: long names and emails, deposits of 10^13 and 2^53 - 1 cents and a fee of
  9,007,199,254,740,600 cents are taken by both services, and a deposit of 2^53 is refused by
  both. The new service run on the old one's database, and the old on the new one's, answer every
  read as each does on its own. Seven mutants of the old service and three of the new shape each
  fail the test. The store contract checks that 2^53 - 1 and a million characters round-trip on
  SQLite and Postgres.
- Two differences were left, each a gap in pickle: the bound on the days kept held for every
  loan, as an `Assumes:` line could not bound one input by another (the build asked rather than
  guess when one did); and the new service refuses a request over 1 MB, where the old one takes
  up to Bun's 128 MB. The first is closed below.

### Closing a gap in the rules: one input bounded by another

- A late fee is 50 cents for each day kept past the loan's days, so the most days kept whose fee
  fits in 2^53 - 1 cents depends on the loan. An assumption could only bound one input by fixed
  numbers, so `returning.feature` bounded the days kept by the most that fits for every loan, and
  the new service refused a loan of 7 days kept 180,143,985,094,820 days, whose fee fits.
- An assumption in a rule tree may now name a `ref`: another numeric input that bounds it, with
  its min and max counted from that input's value. "The days kept is at most the loan's days plus
  180,143,985,094,819" is `{"on": "input.daysKept", "ref": "input.loan.days", "max":
  180143985094819}`. One function, `assumedCondition`, writes the condition for both the
  service's precondition check and the rule's property check, so the two cannot drift apart.
- The service checks it like any other assumption, after it loads the record, and refuses with 422
  a request outside it. A property check draws inputs from fixed ranges, so it takes the bounded
  assumptions as one more test, `assumes`, and leaves out a drawn input or a stored example that
  does not meet them; a monotonic check tests the raised input too. Only assumptions with no `ref`
  give a field its range. Assumptions are the same, for being kept once, when their field, ref,
  min and max are, and a range left empty is reported per field and ref.
- The rule-tree prompt shows `ref` in its format, and says when to use it. pickle's spec gained
  one rule, `assumed-condition`, and changed eight; its dev build took 31 model calls ($2.44) and
  two gate rounds, and four more ($0.42) to take out a padding guess the model added to
  `checkFile`, by saying the input spec is used just as written. On 20,000 random rule trees, the
  new modules agreed with the old ones wherever no assumption has a ref, and with references
  written apart from the spec wherever one does; two mutants of the harness were each caught.
- `examples/lending` now says the bound that way. Its rebuild took four model calls. Both services
  charge a loan of 7 days kept 180,143,985,094,826 days 9,007,199,254,740,950 cents, and one day
  more the new one refuses. Two mutants of pickle's `assumedCondition`, one that counts the bound a
  day short and one that drops the ref, each fail the differential test.

### Closing a gap in the draft: what each column holds

- A drafted field took its type's limit, whatever its column held. A `VARCHAR(40)` name took
  10,000 characters, so the new service passed a 41-character name to the database, which refused
  it: a 500 where a 400 was due. A `TEXT` name or a `BIGINT` deposit holds more than its type, so
  a row the old service wrote could not be read; lending's limits were added by hand for that.
- A field may now give a `limit` below its type's, from 1. `pickle reverse` drafts each field's
  limit from its column's type: 32,767 for `SMALLINT`, 2,147,483,647 for `INTEGER`, 2^53 - 1 for
  `BIGINT`, N for `VARCHAR(N)` and `CHAR(N)`, and 1,000,000,000 for `TEXT` or a `VARCHAR` with no
  length. A start the database fills in is drafted only when it is within that limit. A limit
  holds a number as far below zero as above it, so a `SMALLINT` field refuses -32,768, which the
  column holds; the rule says so.
- A text type is now exactly `text`, `character` or `character varying`, alone or with a length
  in brackets. Before, any type that started with `character` was text, so an array of
  `character varying(40)` became a text field.
- A table with no column but its id that makes a field was an entity with no fields, `Name: {}`,
  which `pickle check` refuses. It is now left out with `reverse-empty`, once its columns are
  drafted, so the check also covers a table whose other columns are booleans, a reserved name
  such as `type`, or a link that may hold null. The other tables are then drafted again, so a
  link to it becomes a plain column. Of 30,000 random snapshots, 1,891 drafts had such an entity
  before; none has now, and every draft with an entity is a shape `readShape` takes with no
  problem.
- Four dev builds took 31 model calls ($3.11). Two of my scenarios were wrong, and the loop showed
  both. One row still refused a closed field's limit below money's own; the model kept a special
  case to pass it, which reading the body caught. Another used `body`, a name pickle keeps, as a
  column that should make a field; the build failed rather than pass it.
- A reference built from the old modules and the new rules agreed with the new `draftShape` and
  `draftText` on 50,000 random snapshots. The old and new readers of `fields` agreed on 8,101
  random sections with no lowered limit, and an oracle for the new limits agreed on 15,181 single
  settings with one. A release build of `spec/pickle` writes the same files, and each example
  builds the same app apart from two comments in copied runtime files.
- The lending draft now gives each field its column's limit, and `brownfield.test.ts` expects them.
  Beside the old service, a 20,000-character name written by either service is read by the other,
  and days past what `INTEGER` holds are refused with 400 before they reach the database.

### Running it on large open-source services

`pickle schema`, `pickle reverse` and `pickle routes` were run on eight open-source TypeScript
services that keep their data in Postgres, from 23 to 163 tables each, and `pickle routes` on five
more. Their migrations were loaded into a local Postgres as a role with no superuser rights. Each
command took under a second on each service.

- **What reverse keeps.** It kept 57 of 622 tables. Most of these services give a table a text id
  that the app makes, such as Prisma's cuid (427 tables), where pickle's ids are whole numbers the
  database fills in. Others have a key of two columns, or a key not named `id`. Of 7,088 columns,
  about 57% have a type pickle has a field for. Most of the rest are timestamps (1,418), JSON
  (549), enums (422), booleans (410) and uuids (114).
- **A draft that built but could not start.** cal.com's draft kept 45 tables. In 25 of them a
  column the new service could not fill, such as a `timestamp` with no default, was left out. A
  service checks the tables it adopts when it starts, so it refused to start. `pickle reverse`
  now leaves such a table out, with the warning `reverse-cannot-add` after the warnings for its
  columns. A link to it becomes a plain column. Its problems are all warnings, so it no longer
  exits with 1. cal.com's draft now keeps 20 tables and starts on cal.com's own schema. Each of
  its 20 entities lists, 9 add and read back a record, and 6 refuse a link to a missing record
  with 409.
- **Link names.** A link column named in camel case, as Prisma names them, gave a link named
  `userId: User`. `userId` now gives `user`, as `user_id` does.
- **A write the database refuses.** Documenso's draft answered 500 when a recipient named an
  envelope that did not exist: the foreign key refused it, and the store threw. A store now turns
  an error from one of the table's own rules into `DatabaseRefused`. The service answers it with
  409 and `{"error": "database-refused", "reason": ...}`. The reason is `duplicate`,
  `missing-link`, `still-linked` or `invalid`, and its log names the rule. The Postgres store's
  test refuses each one on a table made by hand.
- **Routes.** The reader found no routes in services written with Fastify route objects, NestJS
  controllers or Next.js route files. It now reads a folder as well as a file, and follows a
  router mounted under a prefix into the file it comes from, through an import or a `require`, a
  Fastify `register` with a prefix, or an Express `use`. A route read from a folder names its
  file, and its line is shown as `POST /items (src/items.ts:4)`. Body and query fields now also
  come from a zod, TypeBox, Joi or yup schema, a Fastify `schema`, Hono's `zValidator` and a
  NestJS DTO class, followed across the files of the folder.

| Service    | Written with | Routes read before | Routes read now        | Writes with body fields |
| ---------- | ------------ | ------------------ | ---------------------- | ----------------------- |
| Infisical  | Fastify      | 0                  | 749 of 749             | 278 of 312              |
| Immich     | NestJS       | 0                  | 319 of 319             | 118 of 139              |
| cal.com    | NestJS       | 0                  | 175 of 175             | 36 of 70                |
| Hoppscotch | NestJS       | 0                  | 39 of 39               | 7 of 8                  |
| Umami      | Next.js      | 0                  | 192 of 192             | 26 of 52                |
| Formbricks | Next.js      | 0                  | 505                    | 0 of 268                |
| Ghost      | Express      | a file at a time   | 329 of 338             | 0 of 137                |
| Directus   | Express      | a file at a time   | 263 of about 274       | 76 of 124               |

The counts after "of" come from a text search of each service's source. What is still missed:
- A schema imported through a path alias such as `@/types`, or from another package of the
  repository, gives no fields. That is all of Formbricks's.
- A handler that hands the request to a function of another module, as Ghost's `http(api.x)`
  does, gives no fields.
- A route made by a loop or a factory, such as Directus's few, is not read.

What these services need next from the shape language, in order of the tables it would keep:
ids that are text or uuids, a time type, booleans and enums on an adopted table, JSON, and tables
keyed by two links.
