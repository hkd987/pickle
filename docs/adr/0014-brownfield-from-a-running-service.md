# 14. Brownfield: from a running service to a pickle project

Status: proposed. To be built in four steps: the schema snapshot, the draft shape, routes and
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

The rules are what a handler decides: which requests it refuses, and what it writes. Here the model
helps, as a person's assistant and not as part of a build. It reads one handler and proposes a
feature file: rules in plain words, with scenarios. Each proposed scenario is then run against the
old service itself, on a database of its own, through the step definitions pickle writes for the
project. A scenario the old service passes is kept; one it fails is set aside and shown to the
person, because it describes a service that does not exist. So a proposed rule is never taken on
the model's word: the running service is the oracle.

These proposals are a fourth thing the model writes, so they are kept apart from builds. They are
drafts in the project's `.pickle/proposals` folder, a person commits the ones they accept as
feature files, and builds read only committed feature files. A release build still asks no model.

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

- A team can start from what they have. The draft gives them the shape for free, and the proposed
  rules are checked against their service before they read them.
- The snapshot and the draft are deterministic and reviewed once, like every other template.
- The model's proposals can be wrong, but a wrong one fails against the running service and is set
  aside. One that passes can still be loose: it may check less than the handler does. The
  differential test of step 4 is what catches that.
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
