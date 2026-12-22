# Acceptance tests: do the apps do what was meant?

Each example in `examples/` has at least one acceptance test: a test written by hand that drives
the app as a client would, and checks that it does what its author meant. The tests are in
`packages/e2e/test`. This page says how to run them, what each one checks, and what they found.

pickle's gates check a build against its rules: the type check, lint, a property check of each
rule, and every scenario. Passing them does not prove that the app does what was meant. So an
acceptance test is written from what the example's feature files (its rules and scenarios) and
shape file (its entities, operations and jobs) mean. It uses none of the code pickle generated,
and none of the step definitions the language model (the model) wrote to run the scenarios.

Each test copies its example as a fresh checkout would have it. It makes a release build, which
takes the model's earlier work from the committed cache and asks no model.
(`examples/legacy-lending`, written without pickle, runs from its source instead.) Then it uses
the app as a client would: over HTTP, from its command line, and across a restart. It checks each
reply and, on Postgres, reads the rows the app keeps. A library is imported instead, as an app
would import it, and given real ports: the outside services it calls through.

## Run the tests

`bun run check` runs every acceptance test, with the rest of pickle's checks. It runs them through
`tools/with-postgres.ts`, which starts a throwaway Postgres cluster and sets
`PICKLE_TEST_POSTGRES_URL` to it. Each test makes a database of its own there, and drops it at the
end. To run one test, from the repository root:

```sh
bun tools/with-postgres.ts bun test ./packages/e2e/test/todo-acceptance.test.ts
```

The tests need:
- Postgres's server programs, `initdb` and `pg_ctl`. `tools/with-postgres.ts` looks under
  `/usr/lib/postgresql`, or in the folder `PICKLE_PG_BIN` names. When `PICKLE_TEST_POSTGRES_URL`
  is already set, it uses that server instead.
- Chromium for Playwright, for the screens' test: run `bunx playwright install chromium` in
  `packages/e2e`. Set `PICKLE_UI_SHOTS` to a folder to keep a screenshot of each screen it reaches.

The hello, pilot and notes tests need no Postgres. hello and pilot keep a SQLite file, and notes
is a library. Every other test stops with an error when `PICKLE_TEST_POSTGRES_URL` is not set.

## The tests

| Test file | Example | What it checks |
| --- | --- | --- |
| `hello-acceptance.test.ts` | `hello` | The exact greeting for any name a request may carry; no sign-in; bad requests; the command line. |
| `pilot-acceptance.test.ts` | `pilot` | Coupon maths against exact arithmetic across the whole money range; a cart's states; sign-in on every route; carts that outlive a restart. |
| `todo-acceptance.test.ts` | `todo` | On Postgres: titles kept exactly; renaming; states; each person sees only their own todos, with Postgres enforcing it too; paging; logging; restarts, two copies of the service, and a renamed field. |
| `todo-jobs-acceptance.test.ts` | `todo` | The three jobs, for each person on their own: a digest every minute, a nightly archive, and a notice when a todo is done. |
| `team-tracker-acceptance.test.ts` | `team-tracker` | On Postgres: links between records, refusals, roles, members kept in an existing `staff` table, and at most three open tasks for each member. |
| `notes-acceptance.test.ts` | `notes` | The built library, with a `files` port over real folders: titles, tags, the index it writes, and its command line. |
| `legacy-lending-acceptance.test.ts` | `legacy-lending` | The hand-written service that pickle's reverse path starts from: every route and rule, on Postgres. |
| `brownfield.test.ts` | `legacy-lending` | The reverse path run as a person would: `pickle schema`, `pickle reverse` and `pickle routes`, then the drafted service beside the old one on one database. |
| `lending-differential.test.ts` | `lending`, against `legacy-lending` | The service pickle builds from the old one's tables and rules gets the same requests as the old one, and must reply and store alike. |
| `client-acceptance.test.ts` | `hello`, `lending`, `team-tracker` | The typed client each service build writes: it matches the committed one, its types refuse misuse, and it drives each running service. |
| `ui-acceptance.test.ts` | `hello`, `team-tracker`, `todo`, `lending` | The screens each service serves at `/ui/`, driven in Chromium: sign-in, forms, refusals, and what is stored. |

[Each test in detail](#each-test-in-detail), at the end of this page, lists every check.

## Known gaps

These are still open. [ADR 0007](adr/0007-jobs-and-queues.md) lists both as not built yet.
- **Tries of a failing message follow one another at once.** When a queue job fails, the worker
  tries its message again with no wait. Five tries take well under a second. So a fault that
  lasts longer than that still ends with the message kept as failed, as a dead letter.
- **A notice does not say which todo it is about.** A record a job makes (its `into` in the
  shape file) has no link back to the record it was made from yet.

## What the hello and pilot tests found

Both examples passed every gate. Their acceptance tests still found two bugs, both in pickle, not
in the examples.

**Coupons rounded up on large totals.** The service took any safe integer as money, but the
property checks drew whole numbers only from ±1,000,000. Above about $1 trillion, a coupon worked
out in floating point rounded some totals up by a cent.

Now `int` and `money` have ranges that every request and stored row is checked against. An `int`
is at most 999,999,999,999,999 either way from zero. Money is at most 9,999,999,999,999 cents
($99,999,999,999.99) either way. The property checks draw from the whole range, ends included, so
a rule whose result could leave it fails its check.

A percent of any amount in that range is exact in floating point. The generated output checks
use `isInt` and `isMoney`, so an operation never stores a value it could not read back.

**A long name got a 500.** A request may carry 10,000 characters of text, but every text output
was checked against the same limit. So `Hello, ` plus a 10,000-character name broke an output
check. Now only text the operation stores is length-checked.

Writing these fixes into pickle's own spec found a third bug before it shipped. An operation with
no output checks got an output parameter it never read. The type check of hello's build caught
it, and the template now names that parameter `_output`.

## What the todo jobs found

Building the todo example's jobs found two bugs in pickle before any test ran.

**An unused import broke the build.** The generated codec (the code that reads and checks
requests and stored rows) and the jobs file import the names their code uses, found as whole
words. Names inside messages counted too. Once an operation changed a field with states, as
`archive` does, the message `'status is not a TodoStatus state'` made the codec import
`TodoStatus`. Nothing used it, and the app failed to compile. Now names in comments and quoted
text do not count.

**A stale scenario made the model hide the new file.** One of pickle's own scenarios still listed
a service's files without `src/http/jobs.ts`. The model wrote the code to drop that file, so
`routes.ts` imported a file the app did not have. The differential test of the self-hosted swap,
which runs each new module against the one it replaces, caught it. A second stale scenario did
the same to the quote fix, and was caught the same way.

The acceptance test passed on its first run against the built app, apart from one mistake of its
own: it read the failure's reason from the wrong field.

## What ownership and sign-in found

The todo example declares `owned: [Todo, Digest, Notice]`, so each record belongs to one person.
It signs people in through an identity provider, and logs through its own logger. The acceptance
tests found no bug in the built service. They found three mistakes in the tests themselves:
- **The database probe aborted its own transaction.** Postgres refused the planted insert, as it
  should. A refused statement aborts the whole transaction, so the probe's own commit failed. The
  insert now runs in a savepoint.
- **A precondition asked for the wrong thing.** "Past the first hundred" means the archive job
  reads every page of a person's todos. The test asked for more than a hundred done todos
  instead, which the seed data never had.
- **The owner column comes last.** pickle adds `owner` after an owned entity's own fields. The
  test expected it first.

## What paging found

Every list route gives a page at a time ([ADR 0012](adr/0012-links-paging-roles-adopted-tables.md)).
The todo tests sign in a third person, make 150 todos as them, and check these things over HTTP:
- Pages of 40 hold every todo exactly once, in the order they were made.
- Each page's `next` is the id of its last todo, and the last page's `next` is null.
- A page asked for without a limit holds 100.
- A todo made while someone pages through is seen once, at the end.
- Paging never reaches another person's todos, wherever it starts.
- A bad `limit` or `after`, a name the route does not know, or a name given twice answers 400,
  naming the problem.

The tests found no bug in the built service. The gates found one in pickle before the tests ran.
The generated operations file runs each operation as a command by building a request by hand,
and that request had no query parameters. hello's type check refused it, and the template now
passes an empty query.

## What links found

Records can link to each other ([ADR 0012](adr/0012-links-paging-roles-adopted-tables.md)), and
`examples/team-tracker` is a service built around links. Its tests passed against the first
release build. With the runtime's link check broken for one run, they failed as they should: the
five that refuse a missing link, and the one whose empty list the refused tasks then filled.

The build itself found two things, neither in the service:
- **A step that is both an action and a check.** The first features said
  `When it is assigned to "Bo"` and `Then it is assigned to "Bo"`. A step definition is found by
  its words, not its keyword, so the build found two definitions for one step. The model then
  wrote one that acted the first time a scenario used it, and checked the second time. The
  feature was at fault, and now says `Then its assignee is "Bo"`.
- **A step's mistake charged to the logic first.** A step read a remembered id as if it were a
  reply's field named `""`, and the scenario failed with `The reply has no ""`. The build asked
  for the logic of `edit` again before it asked for the steps. The logic it got back did the same
  thing, so the only cost was a model call.

The features skill of vinegar, pickle's Claude Code plugin, now says to word a check differently
from its action.

## What roles found

`examples/team-tracker` gives some work to leads alone
([ADR 0012](adr/0012-links-paging-roles-adopted-tables.md)). Its tests passed against the first
release build that had roles. Two runs with the runtime's role check broken showed what guards it:
- **The release build refused it first.** In `features/moving.feature`, a member who is not a
  lead tries to move a task. With the check broken, the move succeeded, the scenario failed, and
  the release build stopped. A rule about who may do something is checked like any other rule.
- **The acceptance tests refused it too.** With the check broken in the built app instead, the
  five tests that expect a 403 failed. The two that expect no role to be needed still passed.

Building pickle itself found one thing, in a scenario rather than in code. A scenario in pickle's
own spec named a field `body`, which pickle reserves, and `readShape` rightly reported it. The
build asked for the logic again, then asked for the steps. It was stopped before a step could be
bent to match a wrong expectation. When a repair names a scenario you wrote, check the expected
value before the code.

## What adopting a table found

`examples/team-tracker` keeps its members in a `staff` table that exists before the service does
([ADR 0012](adr/0012-links-paging-roles-adopted-tables.md)). Its shape file maps the member's
`name` to `staff.full_name`. So no template changed, and every cached step and body was reused:
the example rebuilt with no model call. Its tests passed against the first release build. What
they and the store tests found:
- **A serial id needs one more grant.** A service with owned records may connect as a user that
  skips row-level security. Then each transaction drops to a role of its own. A `staff` table
  with a `serial` id draws on a sequence that role could not use, so the insert failed. The store
  now grants it, and a store test fails without the grant.
- **A service that could not start printed a stack trace.** The refusal was right, but it came as
  an uncaught error with pickle's own source lines. `serve` now logs `migrate-failed` with the
  message and exits 1.
- **The refusal named more than the test expected.** The hand-made table's `name` column needed a
  value no field gives. The check named it beside the missing `full_name`. The test was wrong.
- **What guards it.** Four faults were put into the built app, one at a time, and each was
  caught. They showed every column of an adopted table, created a table pickle should adopt,
  skipped the check at start, and ignored the column a field is mapped to.

## What the typed client found

Every service build writes a typed client, and `pickle client` writes the same one from a
contract alone ([ADR 0015](adr/0015-a-typed-client-from-the-contract.md)). The client tests passed
against the first release builds that had clients. Building the client, and running it, found:
- **The reader refused more than its rule.** A call's summary goes into a comment, so the rule
  bars only a line break and `*/`. The first body pickle built also refused tabs, backslashes and
  other control characters, and no scenario showed one being taken. A differential test of 40,000
  contracts, each changed at random, against a hand-written reader found 13 that differed. A
  scenario now takes such a summary, and the rebuilt body differs on none.
- **Rules were read as functions that already existed.** "A type at a path is read" was read as
  the shape reader's `readType`, and the build asked for that function's logic again. Each part
  of the contract reader now has a function named for it (`readContractType`,
  `readContractField`). The `change-self-hosted` skill says what to do when a build asks for logic
  you did not touch.
- **`pickle client` crashed before it ran.** The hand-written wiring opened the project's cache in
  the folder `--dir` names, for every command, and `client` has no `--dir`. Now a command with no
  project gets the cache of the folder it runs in, which it never reads. A CLI test runs
  `pickle client` in a folder with no project and checks that nothing is made there.
- **A library's contract was refused with a confusing reason.** "service must be text with no line
  break and no */" was true but no help. It now says that a library is imported, not called, so
  it has no client.
- **An id in a path is text when it is sent.** `get('1')` would reach the project with id 1, so
  only the client's types refuse it. The test sends `get('one')`, which the service refuses too.

To see what guards the client, eight faults were put into the committed clients, one at a time:
- the token never sent;
- a refusal's reason dropped;
- a page's `after` not sent;
- a token that cannot be had, thrown;
- any JSON reply taken, whatever its status;
- a slash at the end of the url kept;
- a reply with no error code called refused;
- a public call sent with a token.

Seven failed a test of what the client does, not only the comparison with the build. The slash got
through, because hello's server also takes `//operations/greet`. The hello test now checks the
exact url the client sends, and that fault fails it too.

## What the screens found

The screens are pickle's UI library, written by hand and copied into every service build
([ADR 0016](adr/0016-a-design-library-for-a-service-s-screens.md)). Building them, and their
browser tests, found:
- **A release build passed without its screens.** The app's file list left out the screens' three
  files. The scenario that lists a service's files had not been given them, and the body pickle
  built filtered them out to match it. The main file imports the page, but the type checker reads
  an HTML import as a declared module, so it never saw that the file was missing. The scenario now
  lists the files. A core regression test checks that every relative import names a written file.
- **A rule read as another function.** Moving the refusal of a library's adapters into the rule
  about adapters bound that rule to the function that reads a project's adapter files. The build
  then repaired the wrong function round after round. The refusal now sits in the rule about a
  project's kind, which the config reader answers. A check added later catches this case.
- **A name was drawn as a box of several lines.** The screens took any text field allowed more
  than 10,000 characters for prose, and lending's names are allowed a billion. Whether a field is
  prose now comes from its name alone.
- **A form on a record started empty.** Renaming a todo began from a blank title. An operation's
  input named and typed as one of the record's fields now starts with what the record holds.
- **What a form can check is what the shape says.** team-tracker takes an empty project name,
  since its shape does not say a name must not be blank, so the screens send one. lending's shape
  does say so, and its form refuses a blank name before sending it.

The check added later is the misbound check. A rule tree is the rule restated as a claim a
program can check, and it names the operation or function the rule is about. The misbound check
fails a rule whose scenarios all pass without calling that function, or a function that uses it.
The next dev build, which may ask the model, asks for that rule's tree again.
[trust.md](trust.md#known-holes) lists what the check cannot see.

When the check came in, it found the rule about adapters still bound to the function that reads
adapter files. The next dev build bound it to the config reader.

## Each test in detail

### `hello-acceptance.test.ts`

It drives `examples/hello` over HTTP and from its command line, on a SQLite file.
- The greeting is exactly `Hello, `, the name and `!`. The names include spaces, accents, other
  scripts, emoji, markup and line breaks, and the longest a request may carry (10,000 characters).
- No sign-in is needed, and a token does not change the greeting.
- `run greet` on the command line gives the same greeting.
- A missing, mistyped, extra or too-long field is refused with 400 `invalid-request`. So is a body
  that is not a JSON object.
- Only `POST` greets, and other paths are not found.

### `pilot-acceptance.test.ts`

It drives `examples/pilot` over HTTP, on a SQLite file. It works out each expected total with
`BigInt`, so it never shares the app's floating-point mistakes.
- A coupon takes its percent off the total, rounded down to the cent. The test checks fixed cases,
  60 totals across the whole money range, and coupons applied one after another or 12 at once.
- A percent outside 0 to 100 is refused with 422, and the total is kept. A cart below zero gets no
  coupon. A paid cart keeps its total.
- A cart moves only from open to paid or to cancelled, and 409 answers any other move. A state the
  machine does not have is a 400.
- Bad bodies are refused, a missing cart is not found, and an id that is not a whole number from
  1 is a 400.
- Every route needs the token, and a refused call changes nothing.
- Carts, their totals and their states outlive a restart.

### `todo-acceptance.test.ts`

It drives `examples/todo` on a Postgres database of its own. People sign in through a test
identity provider.
- The service makes its `todo` table, with each todo's `owner` column last.
- Titles are stored exactly as given, up to 10,000 characters, and read back from Postgres
  without the service. A longer title is refused and nothing is stored.
- Renaming trims the title. An empty title changes nothing, and a done or archived todo keeps its
  title.
- A todo moves from open to done, from done to open, and from done to archived, and nowhere else.
- Bad requests and missing todos are refused, and a refused call stores nothing.
- A token that is missing, malformed, forged, for another audience or issuer, expired, or with no
  subject gets 401 on every route.
- Two people, Ada and Bo, each list, read and change only their own todos. The other's are "not
  found". No reply shows an owner, and no request can set one.
- A connection acting for Bo inside Postgres, sending its own SQL, cannot read, change or delete
  Ada's todos, or store one as hers. Postgres's row-level security refuses it.
- Lists come a page at a time ([What paging found](#what-paging-found)).
- Every log line is in the project's own logger's format. A refused sign-in says why, and no token
  is ever written to the log.
- Todos outlive a restart. Two copies of the service on one database hand out distinct ids, and
  only one of ten moves to done sent at once succeeds.
- When the `title` column has a field's older name, the service refuses to start and names it.
  Renaming the column brings every title back. A column listed in `PICKLE_LEAVE_COLUMNS` stays in
  the database with its values, and the service starts.

### `todo-jobs-acceptance.test.ts`

It drives the three jobs of `examples/todo` on Postgres, for each person on their own.
- The command line lists the jobs with when each runs, and refuses to run the queue job by hand.
- The digest job, `count-todos`, runs every minute. It makes one digest for each person who has
  todos, counting every one of their todos, past the first hundred. A run with no todos makes no
  digest, and a todo that belongs to no one is not counted.
- With two copies of the service running, the schedule makes exactly one digest for each person
  in the next minute, and claims that minute once. Each person reads only their own digests.
- The archive job, `archive-finished`, runs nightly. It archives each person's done todos, past
  their first hundred, and keeps their titles. A second run finds nothing to archive.
- One stored todo the archive job cannot read fails the whole run, and no one's changes are kept.
- The notice job, `announce-done`, runs from a queue. It makes a notice for each move into done,
  owned by the todo's owner. A create, a rename, any other move or a refused move makes none.
- A notice cuts a title at 100 characters without splitting an emoji. Titles in other scripts,
  quoted text and the longest title a todo may have each give the exact notice.
- With two copies of the service working one queue, each move gets one notice.
- A message sent on behalf of someone who does not own the todo is dropped, and so is a message
  whose todo is gone.
- A message whose todo cannot be read is tried five times, then kept as failed and not tried again.
- A message left waiting across a restart is worked when the service starts again.

### `team-tracker-acceptance.test.ts`

It drives `examples/team-tracker` on a Postgres database of its own. Callers sign in through a
test identity provider whose `groups` claim lists their roles. Before the service first starts,
the test makes a `staff` table with two people in it.

Links ([What links found](#what-links-found)):
- Each link is a `bigint` column holding the id it names. A task and a comment are stored and
  read back with their links.
- A link that names no record is refused with 422 `link-not-found`, naming the field, the entity
  and the id. Nothing is stored or changed.
- The first missing link in the shape's order is the one named. A link must name a record of its
  own entity, not any record with that id.
- A link that is not a whole number is a 400. A caller who is not signed in gets 401, whether the
  record exists or not.
- Lists filter by their links: oldest first, a page at a time, with filters combined in any order.
  A filter naming no record gives an empty list.
- Any other filter name, a repeated filter, or a value that is not an id from 1 is a 400.
- A list leaves out a row it cannot read, logs it with its id, and still gives the other rows and
  the next page. Read on its own, that row is a 500.

Operations and refusals:
- Assigning gives a task that is not done to the member named. A done task is refused as
  `taskDone` until it is reopened.
- Moving puts a task still to do in the project named. A task in progress or done is refused as
  `taskStarted`.
- Both read the project. No task is assigned in, or moved into, an archived project: the refusal
  is `projectArchived`. A done task is still refused as `taskDone`, and a started one as
  `taskStarted`.
- A task may move out of an archived project. Once the project is reopened, the same request goes
  through.
- A missing member or project is refused before any rule, even for a done task. A refused request
  leaves the row in Postgres as it was.
- A task whose project row is gone is answered as a missing link. One whose project row cannot be
  read is a 500. Neither changes the task.
- Editing a comment trims its message, and a blank one changes nothing.

Roles ([What roles found](#what-roles-found)):
- Only a lead starts, archives or reopens a project, or moves a task to another project. A lead or
  a member moves a task along its states.
- Anyone else gets 403 `forbidden` before the request is read, and the row stays as it was.
- Anyone signed in, with no role, reads and lists records, and makes members, tasks and comments.
- A project's status has no route of its own: `POST /projects/:id/status` is a 404. Archiving an
  archived project is refused as `alreadyArchived`, and reopening an active one as `notArchived`.
- Roles come only from the claim the service is told to read, by their exact names. The claim may
  be a list or names separated by spaces.

The `staff` table ([What adopting a table found](#what-adopting-a-table-found)):
- The staff already there are members, shown with their id and name only.
- A member made through the service is a `staff` row whose other columns keep the table's
  defaults.
- A task links to a staff row whichever side made it. A row the people team adds or renames shows
  at once.
- The service makes no `member` table, and gives `staff` no new column, owner or row-level policy.
- A service whose `staff` table cannot hold members refuses to start. It logs `migrate-failed`,
  naming every column in the way, and changes nothing.

At most three open tasks for each member:
- A fourth open task is refused with 422 `limit-reached`, naming the limit, the member and the
  most. It may come from a new task, an assignment, or a done task moved back to in progress.
  Nothing is stored or changed.
- A task already theirs may be assigned to them again, and starting a task to do keeps the count.
- A done task does not count, so finishing one makes room. Another member is not affected, and
  moving a task to another project is not counted.
- A missing link, a move the state machine does not allow, and a done task's `taskDone` are
  answered before the limit is counted.
- Twenty creates sent at once store exactly three tasks, and twelve assignments at once give
  exactly three. This runs once on one service, then eight times spread over two copies on one
  database. With only one such round, a store whose transactions from two processes interleave was
  not caught.

The contract the build writes (`contract.md` and `contract.json`, which describe every route):
- It names each link, its filter and the 422, and says which records `assign` and `move` read.
- It names the roles of the five routes that need one, and no others. It lists no route that sets
  a project's status.
- It names the limit on the three routes that could break it, and no others.

### `notes-acceptance.test.ts`

It imports the release build of `examples/notes`, a library, as an app would. It gives the library
a `files` port over real folders.
- A note's title is its first heading, or else its file name, in any script. White space is
  trimmed at the ends and kept inside.
- Tags are the words that start with `#`, in lower case, each once, in order. The test also checks
  what is not a tag.
- Indexing lists only Markdown notes other than the index, ordered by UTF-16 code units. It reads
  each note once through the port, and writes nothing.
- Indexing leaves out a note deleted between listing and reading, and lists all of a folder of 150
  notes.
- Writing the index gives the exact `index.md` and the number of notes. It replaces an old index,
  and gives the same file when run again. It writes one file, after reading the notes.
- The library's command line, run as a process: `help`, `index` with `--dir` and `--dry-run`, and
  `list` with `--tag`. A mistake on the command line exits with code 2 and runs nothing.

### `legacy-lending-acceptance.test.ts`

`examples/legacy-lending` is not built by pickle. It is the hand-written service that pickle's
reverse path starts from: the path that drafts a pickle project from a running service
([ADR 0014](adr/0014-brownfield-from-a-running-service.md)). This test checks it like the others,
on Postgres, before anything is compared with it.
- A member has an email that may be null, and a join time the database fills in. A blank name is
  refused.
- A tool has a deposit in cents, 0 unless given. A deposit below zero is refused.
- A loan starts out with no late fee. The member, the tool and the days (1 to 28) are checked
  first, and nothing is stored when one fails.
- A tool that is out cannot be lent again until it is returned. A member has at most three tools
  out, and returning one makes room.
- A returned loan is charged 50 cents for each day kept past its days, and cannot be returned
  twice. A member's loans are listed oldest first.
- Ten lends of one tool sent at once lend it once. Ten lends to one member at once leave three out.

A mutant is a copy of the service with one bug put in on purpose. Four mutants each fail this
test: a wrong fee, no check that a tool is out, refusing only past three tools, and no row locks.

### `brownfield.test.ts`

It runs pickle's reverse path as a person would, on a database made from
`examples/legacy-lending/schema.sql`. Each step works on what the step before it wrote.
- `pickle schema` writes the three tables to `schema.lock.json`: their keys, foreign keys, listed
  values, and the constants their defaults fill in. A second run writes the same bytes. A database
  it cannot reach writes nothing.
- `pickle reverse` drafts the exact shape file. The email is a field that may hold null. The
  deposit and late fee start at 0, as the database's defaults do. Each field is held to its
  column's limit.
- `pickle reverse` also says which column it left out and why. When a shape file is already there,
  it shows the draft instead of replacing the file.
- `pickle routes` reads the old service's eight routes from its syntax tree, with the body and
  query fields each handler reads. It lists them beside the draft's routes: seven match, and
  returning a loan has no route in the draft. `routes.lock.json` also lists the functions each
  handler calls.
- With a feature file that has no rules, the draft passes `pickle check` and builds as a release
  with no model.
- The built draft runs beside the old service on the same database. Each reads the members,
  emails, tools and loans the other wrote, with money in cents.
- A tool the new service adds with no deposit holds 0. Names of 20,000 and 30,000 characters go
  both ways. The old service lists loans that both made.
- The new service refuses days past what an `INTEGER` column holds (400), and a loan to a member
  who does not exist (422). It refuses every move of a loan's state (409), since a draft has no
  transitions.
- A fresh snapshot afterwards is byte for byte the first: neither service changed a table.

### `lending-differential.test.ts`

This is the proof by difference ([ADR 0014](adr/0014-brownfield-from-a-running-service.md), step
4). `examples/lending` is the service pickle builds from the old service's tables and the rules
read from its code. The test runs it beside `examples/legacy-lending`, which is the oracle: the
service whose answers count as right.

Each service has a Postgres database of its own, made from the same `schema.sql`. Each request is
written once, and sent to each service in that service's own words: its paths, field names and
reply shapes.
- A scripted day asks every route and rule of the old service. Then 400 requests drawn at random
  follow.
- Both services take the same requests, reply with the same records, and leave the same rows in
  every column the new one knows.
- What a record is made with is checked alike on both sides. The test sends a blank name, a
  deposit below zero, a tool with no deposit (it starts at 0), and loans for 0, 29 and 28 days.
- A member's email may hold null on both sides. Left out, null, empty, blank, a number, and an
  address with spaces around it: both take and refuse the same ones, and keep the same emails.
- Values past the types' limits agree, since the shape's `fields` gives each field its old
  column's limit. Both take a name of 10,001 and of 900,000 characters, and an email of 10,013.
- Both take deposits of 10^13 and 2^53 - 1 cents, and a late fee of 9,007,199,254,740,950 cents.
  Both refuse a deposit of 2^53.
- Each service, run on the other's database, answers every read and every member's list as it does
  on its own.
- Six lends of one tool sent at once lend it once on each side. Four lends to one member at once
  leave three out on each.
- Lends sent at once to both services, on one database, lend each tool once and leave no member
  four tools out. Both lock the member's and the tool's rows before they count loans.
- A lend that names a late fee stores none on either side. The old service ignores the field. The
  new one refuses any field its create does not take.
- The days kept may be at most the loan's days plus the most days whose late fee fits in
  2^53 - 1 cents. Up to that bound, both charge the same fee.
- One day more, or far past, the new service refuses (422). The old one charges a fee past
  2^53 - 1 cents.
- The late-fee rule `back-late` is proved on Leadline's model of `giveBack`. Leadline is the
  prover pickle calls ([ADR 0018](adr/0018-proofs-on-the-model.md)). The release build has it
  re-check the committed proof.
- What the old service does that pickle cannot say yet is listed by name, as both services do it
  today. The list holds one: a request over 1 MB, which the old service takes and the new one
  refuses (413).

Twenty-two mutants of the old service each fail this test:
- rules: a 40-cent fee, four tools out, a tool lent twice, a loan returned twice;
- what a record is made with: a blank name taken, a deposit that defaults to 1.00, deposits down
  to -0.05, a loan for 0 days, a late fee stored from the lend;
- emails: a blank email taken, every email stored as null, an email trimmed, a left-out email
  stored empty, a null email refused, the email left out of what is read back;
- limits on text: a text capped at 10,000 characters, an email cut short;
- limits on numbers: a deposit capped at 9,999,999,999,999, a deposit taken up to 2^53, a fee
  capped, the days kept capped, and a large number read back one less.

So do three mutants of the new shape that take a limit away or narrow one.
[examples/lending/README.md](../examples/lending/README.md) says what the test found, and what has
been closed.

### `client-acceptance.test.ts`

It checks the typed client each service build writes
([ADR 0015](adr/0015-a-typed-client-from-the-contract.md)), with no hand-written request.
- The client the release build of hello, lending and team-tracker writes is the one committed in
  `packages/e2e/test/clients`, byte for byte.
- `pickle client` writes the same bytes again from the build's `contract.json` alone.
- `pickle client` refuses a contract from before calls were written, and a library's. The release
  build of `examples/notes` writes no client. Neither refusal writes a file.
- The test file is type-checked against the committed clients. Each misuse the client's types must
  refuse is marked as an expected type error, so the type check fails if one gets through.
- The misuses are a number for a name, text for an id, a state a machine does not have, and a move
  no route makes. So are another operation's reason, a value read from a refused reply, and a
  create without a field it needs.

Against each running service (on Postgres for lending and team-tracker, signed in through a test
identity provider):
- A project is made, read back and listed, typed as the shape says. A list comes in pages of two,
  each `next` reading the page after.
- A task links a project and a member. A list filtered by a link keeps only its tasks. A link to
  nothing is a 422 `link-not-found`.
- A status moves only as its machine allows, with 409 otherwise. An operation answers with its
  record, or refuses with a reason typed as one of its own.
- The token sent is the caller's. A member who is not a lead and a caller with no role get 403,
  and no token gets 401.
- In lending, a member left without an email holds null, and a tool left without a deposit holds
  0. A loan is given back once, with its status `returned`, and refused as `alreadyReturned` the
  second time.
- hello's public call sends no token, does not ask for one, and goes to the exact url the contract
  names.

A call never throws:
- A service that cannot be reached answers status 0 `unreachable`.
- A token that cannot be had answers `unreachable` too, before anything is sent.
- A reply with no error code, such as a gateway's page, answers `unexpected-reply` with its text.

A reply is checked against what its call gives back. The test feeds the client replies through a
fake `fetch`:
- A reply that does not fit answers `unexpected-reply`, with the body. The test sends a field of
  another type, a state its machine does not have, and a missing field.
- It also sends a fraction for a whole number or money, and null where a field may not hold it.
- A page is checked item by item, and its `next` must be a whole number or null. An operation's
  record is checked too.
- Fields the client does not know are let through. A reply with another status keeps the error
  the service named.

### `ui-acceptance.test.ts`

It drives the screens each service serves at `/ui/`
([ADR 0016](adr/0016-a-design-library-for-a-service-s-screens.md)) in a real browser: Chromium,
through Playwright. Each part runs a release build, on Postgres except hello. It signs in by
pasting a token from a test identity provider, where the service needs one. It checks the rows the
screens leave in the database, and fails on any error the page throws or logs.

hello:
- The form asks for no sign-in, shows the greeting, and can be sent again.

team-tracker, on the design every service gets:
- `/ui/` serves a page and its bundled script, and `/ui` is sent there. The API still asks for
  sign-in.
- A person pastes a token to sign in, sees who is signed in, and signs out again. A token the
  identity provider did not sign is refused.
- A task with no project chosen is not sent, and the field says why. A project's name field takes
  as many characters as the service does.
- A task is made by choosing its project and member from lists, then moved along its states.
- Assigning a task in an archived project shows the service's refusal in plain words, and nothing
  changes.
- A member who is not a lead is told who may make a project, and is refused if they try.
- When the service cannot be reached, the screens say so.

todo, drawn by its own design (`examples/todo/adapters/design.ts`):
- The screens use its frame and colours, not the default design's.
- A person makes a todo, renames it starting from the title it has, marks it done and archives it.
  Each step is stored as theirs.
- Another person sees none of those todos, and cannot open one by its address.

lending, whose fields carry settings in its shape file:
- A blank name, a deposit below zero and a loan of 30 days are each caught on the form before
  anything is sent.
- The values that pass are stored, and a deposit left empty is stored as 0.
