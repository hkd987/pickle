# Acceptance tests: do the apps do what was meant?

pickle's gates prove that a build matches its rules: the property checks, the scenarios and the
type checks. They don't prove that the app does what its author meant. The examples are a corpus
for that question. Each one has an acceptance test in `packages/e2e/test` that was written by hand
from what its feature and shape files mean. It doesn't use the model-written steps, and it
doesn't use the generated code. It starts the release build, as a fresh checkout would have it,
and uses the app the way a client would: over HTTP, from its command line, and across a restart.
It checks what comes back and what the database keeps. A library is imported instead, as an app
that depends on it would import it, and given real ports.

| Example | Test | What it checks |
| --- | --- | --- |
| `examples/hello` | `hello-acceptance.test.ts` | The exact greeting for names in any script, with spaces, markup and line breaks, and for the longest name a request may carry; no sign-in; bad requests refused; the command line. |
| `examples/pilot` | `pilot-acceptance.test.ts` | The coupon maths against exact integer arithmetic across the whole money range; rounding when coupons are applied one after another or at the same time; percents out of range refused with nothing changed; a paid cart keeps its total; every state transition; sign-in on every route; bad requests; carts that outlive a restart. |
| `examples/todo` | `todo-acceptance.test.ts` | On a Postgres database of its own, signed in through a test identity provider: the table the service makes, with each todo's owner; titles stored exactly as given, read back from Postgres without the service; renaming trims the title, an empty title changes nothing, and a done or archived todo keeps its title, with every state transition; bad requests and missing todos, with nothing stored by a refused call; tokens that are missing, malformed, forged, for another audience or issuer, expired or with no subject, all refused. Two people, Ada and Bo: each lists, reads and changes only their own todos, the other's are "not found", and no reply carries an owner or lets a request set one. A connection acting for Bo in the database itself, sending its own SQL, reads, changes and deletes none of Ada's todos and cannot store one for her. Every log line is in the project's own logger's format, a refused sign-in says why, and no token is ever written. Todos outlive a restart; two copies of the service on one database hand out distinct ids and let only one of ten simultaneous moves to done succeed. |
| `examples/todo` | `todo-jobs-acceptance.test.ts` | Its three jobs, on Postgres, for each person on their own. The digest job makes one digest for each person who has todos, counting their todos past the first hundred, and a run with no todos makes no digest; a todo that belongs to no one is not counted. With two copies of the service running, the schedule itself makes exactly one digest for each person in the next minute, and claims that minute once. Each person reads only their own digests. The archive job archives exactly each person's done todos, past their first hundred records, keeps the titles, and finds nothing on a second run. One person's stored todo it can't read fails the whole run, and no one's changes are kept. The notice job makes a notice for each move into done, owned by the todo's owner, and for no create, rename, other move or refused move. A message sent on behalf of someone who doesn't own the todo is dropped. It cuts titles at 100 characters without splitting an emoji, and stores the longest title and quoted text exactly. With two copies working one queue, each move gets one notice. A message whose todo can't be read is tried five times, then kept as failed and never tried again. A message whose todo is gone is dropped. A message left waiting across a restart is worked when the service starts again. |
| `examples/team-tracker` | `team-tracker-acceptance.test.ts` | On a Postgres database of its own, signed in: each link is a `bigint` column holding the id it names, and a task and a comment are stored and read back with both their links. A task, a comment or an operation whose link names no record is refused with 422, naming the field, the entity and the id, and nothing is stored or changed. The first missing link in the shape's order is the one named. A link must name a record of its own entity, not any record with that id. A link that is not a whole number is a 400, and a caller who is not signed in gets 401 whether the record exists or not. Assigning gives a task that is not done to the member named, and assigning a done task is refused as `taskDone` until it is reopened; moving puts a task still to do in the project named, and moving one in progress or done is refused as `taskStarted`; a refused request leaves the row in Postgres as it was; a missing member or project is refused before either rule, even for a done task. Both operations read the project: assigning a task that is not done, in an archived project, is refused as `projectArchived`, a done one still as `taskDone`, and once the project is reopened the same request goes through; moving a task still to do into an archived project is refused as `projectArchived`, a started one still as `taskStarted`, a task moves out of an archived project, and once the project is reopened the task moves into it with that project's id; a task whose project row is gone is answered as a missing link, one whose project row cannot be read is a 500, and neither changes the task. A list leaves out a task whose row it cannot read and logs it with its id, and still gives the other tasks and, a page at a time, the page after; read on its own, that task is a 500. Editing a comment trims its message, and a blank one changes nothing. Lists filter by their links: one project's tasks only, oldest first, paged with every task once; filters combine in any order; a filter naming no record gives an empty list; any other name, a repeated filter or a filter that is not an id from 1 is a 400. The contract names each link, its filter and the 422, and says which records assign and move read. Signed in through an identity provider whose `groups` claim lists roles: only a lead starts a project, archives or reopens one, or moves a task to another project; a lead or a member moves a task along; anyone else gets 403 `forbidden` before the request is read, and Postgres keeps the row as it was. A project's status has no route of its own: `POST /projects/:id/status` is a 404 and changes nothing, archiving moves an active project to archived and reopening moves it back, and archiving an archived project or reopening an active one is refused as `alreadyArchived` or `notArchived` with the row kept. Anyone signed in, with no role, reads, lists and makes members, tasks and comments. Roles come only from the claim the service is told to read, by their exact names, as a list or as names separated by spaces. The contract names the roles of the five routes that need one, and no others, and lists no route that sets a project's status. Members are the rows of a `staff` table made before the service first starts, with a serial id, rows already in it and columns the service never names: the staff already there are members, shown with their id and name only; a member made through the service is a `staff` row whose other columns keep the table's defaults; a task links to a staff row whichever side made it, and a row the people team adds or renames shows at once. The service makes no `member` table and gives `staff` no new column, owner or policy. A service whose `staff` table cannot hold members refuses to start, logs one line naming every column in the way, and changes nothing. A member has at most three open tasks: a fourth from a new task, an assignment or a done task moved back to in progress is refused with 422 `limit-reached`, naming the limit, the member and the most, and nothing is stored or changed; a task already theirs may be assigned to them again, and starting a task to do keeps the count; a done task does not count, so finishing one makes room for one more; another member is not affected; a missing link, a move the machine does not allow and a done task's `taskDone` are answered first; moving a task to another project is not counted. Twenty creates at once store exactly three tasks, and twelve assignments at once give exactly three, sent to one service and then, eight rounds over, spread over two on the same database; with one such round, a store whose transactions from two processes interleave was not caught. The contract names the limit on the three routes that could break it, and no others. |
| `examples/notes` | `notes-acceptance.test.ts` | The built library, imported with a `files` port over real folders. Titles from the first heading, or the file name, in any script, with white space trimmed but kept inside; tags in order, lower case, each once, and what is not one. Indexing lists only Markdown notes other than the index, ordered by UTF-16 code units, reads each once through the port, writes nothing, and leaves out a note deleted between listing and reading; 150 notes. Writing the index gives the exact file and the number of notes, replaces an old index, gives the same file when run again, and writes one file after reading the notes. |
| `examples/legacy-lending` | `legacy-lending-acceptance.test.ts` | Not built by pickle: the hand-written service the reverse path starts from (ADR 0014), so it is checked like the others before anything is compared with it. On a Postgres database of its own: members with an email that may be null and a join time the database fills in; tools with a deposit in cents; a loan starts out with no late fee, after the member, the tool and its days (1 to 28) are checked, with nothing stored when one fails; a tool that is out cannot be lent again until it is returned; a member has at most three tools out, and returning one makes room; a returned loan is charged 50 cents for each day kept past its days and cannot be returned twice; a member's loans are listed oldest first. Ten lends of one tool at once lend it once, and ten lends to one member at once leave three out. Four mutants each fail it. |
| `examples/legacy-lending`, reversed | `brownfield.test.ts` | The reverse path run as a person would, on a database made from the lending service's `schema.sql`. `pickle schema` writes the three tables to `schema.lock.json`, with their keys, foreign keys, listed values and the constants their defaults fill in, and the same bytes on a second run; a database it cannot reach writes nothing. `pickle reverse` drafts the exact shape file, with the email as a field that may hold null, the deposit and late fee starting at 0 as the database's defaults do, and each field held to its column's limit, says which column it left out and why, and shows the draft rather than replacing a shape file already there. `pickle routes` reads the old service's eight routes from its syntax tree, with the body and query fields each handler reads and the functions it calls, and lists them beside the draft's: seven match, and the return of a loan is the one the draft has no route for. With a feature file that has no rules, the draft passes `pickle check` and builds as a release with no model. Run beside the old service on the same database, signed in: a member the new service adds is read by the old one, each reads the email the other wrote, a tool the new one adds with no deposit holds 0 in the old one's rows, and a tool and a loan the old one adds are read by the new one, with money in cents and a loan's state; a 20,000-character name either one writes is read by the other, and the new one refuses days past what an `INTEGER` holds with 400; the old service lists loans both made; the new one refuses a loan to a member who does not exist, and refuses every move of a loan's state, since a draft has no transitions. A fresh snapshot afterwards is byte for byte the first: neither service changed a table. |
| `examples/lending` | `lending-differential.test.ts` | The proof by difference (ADR 0014, step 4): the service pickle builds from the old one's tables and the rules read from its code, against `examples/legacy-lending` itself as the oracle, each on a Postgres database of its own made from the same `schema.sql`. Each request is said once and sent to each service in its own words: its paths, field names and reply shapes. A scripted day asks every route and rule of the old service (a tool out cannot be lent again, three tools out at most, missing members, tools and loans, back on time, late and twice, days kept below zero, lists of each member's loans), and 400 asks drawn at random follow; both services take the same asks, reply with the same records, and leave the same rows in every column the new one knows. Six lends of one tool at once lend it once on each, and four lends to one member at once leave three out on each. A lend that names a late fee stores none on either side: the old service ignores the field, and the new one, which closes the field, refuses it. What a record is made with is checked alike on both sides, from the new shape's `fields`: a blank name, a deposit below zero, a tool with no deposit, which starts at 0, and a loan for 0, 29 or 28 days, in the scripted day and now and then among the random asks. A member's email may hold null on both sides: left out, null, empty, blank, a number and an address with spaces around it are sent to both, which take and refuse the same ones and keep the same emails. Values past the types' limits agree too, as the shape's `fields` gives each field the old column's limit: a name of 10,001 and of 900,000 characters, an email of 10,013, deposits of 10^13 and 2^53 - 1 cents and a late fee of 9,007,199,254,740,600 cents are taken by both, and a deposit of 2^53 is refused by both; the random asks send such values now and then. The new service run on the old one's database, and the old on the new one's, answer every read, one record and every member's list, as each does on its own. The days kept are bounded by the loan's days plus the most days whose late fee fits: a loan of 7 days kept right up to that bound is charged the same fee by both, and one day more, or far past, is refused by the new service (422), where the old one charges a fee past 2^53 - 1 cents. What the old service does that pickle cannot say yet is listed by name, as both services do it today: a request over 1 MB. Twenty-one mutants of the old service each fail it: a 40-cent fee, four tools out, a tool lent twice, a loan returned twice, a blank name taken, a deposit that defaults to 1.00, deposits down to -0.05, a loan for 0 days, a blank email taken, every email stored as null, an email trimmed, a left-out email stored empty, a null email refused, the email left out of what is read back, a text capped at 10,000 characters, an email cut short, a deposit capped at 9,999,999,999,999 or taken up to 2^53, a fee capped, the days kept capped, and a large number read back one less; so do three mutants of the new shape that take a limit away or narrow one. |
| `examples/hello`, `examples/lending`, `examples/team-tracker`, through their typed clients | `client-acceptance.test.ts` | The typed client each service build writes ([ADR 15](adr/0015-a-typed-client-from-the-contract.md)), with no hand-written request in the test. The client the release build of each writes is the one committed in `test/clients`, byte for byte, and `pickle client` writes the same bytes again from the build's `contract.json` alone; it refuses a contract from before calls were written, and a library's: the release build of `examples/notes` writes no client, and its contract is refused as a library's. Neither refusal writes a file. The test file is type-checked against the committed clients, and each misuse they must refuse is marked as an expected type error, so the check fails if one gets through: a number for a name, text for an id, a state a machine does not have, a move no route makes, another operation's reason, a value read from a refused reply, and a create without a field it needs. Against each running service, on Postgres for lending and team-tracker and signed in through a test identity provider: a project is made, read back and listed, typed as the shape says; a list comes in pages of two, each `next` reading the one after, until three new projects have each come once, in order; a task links a project and a member, a list filtered by a link keeps only its tasks, and a link to nothing is a 422 `link-not-found`; a status moves only as its machine allows (409 otherwise); an operation answers with its record, or refuses with a reason typed as one of its own; the token sent is the caller's, a member who is not a lead and a caller with no role get 403, and no token gets 401; a lending member left without an email holds null, a tool left without a deposit holds 0, and a loan is given back once, with its status `returned`, and refused as `alreadyReturned` the second time. A public call sends no token and does not ask for one. A call never throws: a service that cannot be reached, and a token that cannot be had, answer status 0 `unreachable`, the second before anything is sent, and a reply with no error code, such as a gateway's page, answers `unexpected-reply` with its text. A reply is checked against what its call gives back before the client gives it back, from a fake `fetch`: a field of another type, a state its machine does not have, a missing field, a fraction for a whole number or money, null where a field may not hold it, a page item that does not fit or a `next` that is not a whole number, and an operation's record that does not fit each answer `unexpected-reply` with the body; fields the client does not know are let through, and a reply with another status keeps the error the service named. |
| `examples/team-tracker`, `examples/todo` and `examples/lending`, on their screens | `ui-acceptance.test.ts` | The screens each service serves at `/ui/` ([ADR 16](adr/0016-a-design-library-for-a-service-s-screens.md)), driven in a real browser (Chromium, through Playwright) against release builds on Postgres, signed in through a test identity provider; each test checks the rows the screens leave in the database, and fails on any error the page throws or logs. team-tracker, on the default design: `/ui/` is a page with its bundled script and `/ui` is sent there, while its API still asks for sign-in; a token is pasted to sign in, the screens say who is signed in and sign out again, and a token the provider did not sign is refused; a task with no project chosen is not sent, and the field says why; a project is made, with a name as long as the service takes; a task is made by choosing its project and member from lists and moved along its machine; an archived project's task cannot be assigned, and the refusal is shown in the service's words with nothing changed; a member who is not a lead is told who may make a project, and is refused if they try; and a service that cannot be reached is said to be. todo, drawn by its own design (`examples/todo/adapters/design.ts`): its frame and colours, not the default's; a todo made, renamed from the title it has, marked done and archived, each stored as the signed-in person's; and another person sees none of them, and cannot open one by its address. lending, whose fields carry settings: a blank name, a deposit below zero and a loan of 30 days are each caught on the form before anything is sent, and the values that pass are stored, a deposit left empty as 0. |

Integer amounts are computed with `BigInt` in the tests, so an oracle never shares the app's
floating-point mistakes. The tests that need Postgres read `PICKLE_TEST_POSTGRES_URL`, which
`bun tools/with-postgres.ts` sets for `bun run check`. Each test makes its own database there.

## What the first two found

Both examples passed every gate, and the acceptance tests still found two bugs. Both were in
pickle, not in the examples.

- **Coupons rounded up on large totals.** The service accepted any safe integer as money, but the
  property checks drew whole numbers only from ±1,000,000. Above about $1 trillion, a coupon
  computed in floating point rounded some totals up by a cent. Now `int` and `money` have stated
  ranges that the codec enforces: an `int` is at most 999,999,999,999,999 either way from zero,
  and money at most 9,999,999,999,999 cents ($99,999,999,999.99). The property checks draw from
  the whole range, ends included, so a rule whose result could leave it fails its check. A percent
  of any amount in that range is exact in floating point. The generated output checks use
  `isInt` and `isMoney`, so an operation can never store a value it couldn't read back.
- **A long name got a 500.** A request may carry 10,000 characters of text, but every text output
  was checked against the same limit. So `Hello, ` plus a 10,000-character name broke an output
  check. Now only text the operation stores is length-checked; text that's only returned isn't.

Writing these fixes into pickle's own spec turned up a third bug before it shipped. An operation
with no output checks got an output parameter it never read. Stage 2 caught it as a type error in
hello's build, and the template now names that parameter `_output`.

## What the jobs example found

Building the todo example's jobs found two bugs in pickle before any test ran.

- **An unused import broke the build.** The codec and the jobs file import the names their code
  uses, found as whole words. Names inside messages and summaries counted too. So once an
  operation changed a machine field, as `archive` does, the message `'status is not a TodoStatus
  state'` made the codec import `TodoStatus`, which nothing used, and the app failed to compile.
  Now names in comments and quoted text don't count.
- **A stale scenario made the model hide the new file.** One of pickle's own scenarios still listed
  a service's files without `src/http/jobs.ts`. The model wrote the code to drop that file, so
  `routes.ts` imported a file the app didn't have. The differential test of the self-hosted swap
  caught it. A second stale scenario did the same to the quote fix, and was caught the same way.

The acceptance test itself passed on its first run against the built app, apart from one
mistake of its own: it read the failure's reason from the wrong field.

## What ownership and sign-in found

The todo example now declares `owned: [Todo, Digest, Notice]`, signs people in through an
identity provider, and logs through its own logger. The acceptance tests found no bug in the built
service. They found three mistakes in the tests themselves:

- **The database probe aborted its own transaction.** Postgres refused the planted insert, as it
  should, but a refused statement aborts the whole transaction, so the probe's own commit failed.
  The insert now runs in a savepoint.
- **A precondition asked for the wrong thing.** "Past the first hundred" means the archive job
  reads every page of a person's todos. The test asked for more than a hundred done todos instead,
  which the seed data never had.
- **The owner column comes last.** pickle adds `owner` after an owned entity's own fields; the
  test expected it first.

## What paging found

Every list route now gives a page at a time ([ADR 12](adr/0012-links-paging-roles-adopted-tables.md)).
The todo tests sign in a third person, make 150 todos as them, and check these things over HTTP:
- Pages of 40 hold every todo exactly once, in the order they were made.
- Each page's `next` is the id of its last todo, and the last page's `next` is null.
- A page asked for without a limit holds 100.
- A todo made while someone pages through is seen once, at the end.
- Paging never reaches another person's todos, wherever it starts.
- A bad `limit` or `after`, a name the route does not know, or a name given twice answers 400,
  naming the problem.

They found no bug in the built service. The gates found one in pickle before the tests ran: the
operations file runs each operation as a command by building a request by hand, and it had no
query parameters. hello's typecheck refused it, and the template now passes an empty query.

## What links found

Records can now link to each other ([ADR 12](adr/0012-links-paging-roles-adopted-tables.md)),
and `examples/team-tracker` is a service built around them. Its tests passed against the first
release build, and failed as they should when the runtime's link check was broken for a run: the
five that refuse a missing link, and the one whose empty list the refused tasks then filled.

The build itself found two things, neither in the service:
- **A step that is both an action and a check.** The first features said
  `When it is assigned to "Bo"` and `Then it is assigned to "Bo"`. A step definition is found by
  its words, not its keyword, so the build found two definitions for one step, and the model then
  wrote one that acted the first time a scenario used it and checked the second. The feature was
  at fault, and now says `Then its assignee is "Bo"`. The vinegar features skill says to word a
  check differently from its action.
- **A step's mistake charged to the logic first.** A step read a remembered id as if it were a
  reply's field named `""`, and the scenario failed with `The reply has no ""`. The build asked
  for the logic of `edit` again before it asked for the steps. The logic it got back did the same
  thing, so the only cost was a model call.

## What roles found

`examples/team-tracker` now gives some work to leads alone ([ADR 12](adr/0012-links-paging-roles-adopted-tables.md)).
Its tests passed against the first release build that had roles. Two runs with the runtime's role
check broken showed what guards it:
- **The release build refused it first.** `features/moving.feature` has a member who is not a lead
  try to move a task. With the check broken the move succeeded, the scenario failed, and the
  release build stopped. A rule about who may do something is checked like any other rule.
- **The acceptance tests refused it too.** With the check broken in the built app instead, the
  five tests that expect a 403 failed, and the two that expect no role to be needed still passed.

Building pickle itself found one thing, in a scenario rather than in code: a scenario in pickle's
own spec named a field `body`, which pickle reserves. `readShape` rightly reported it, and the
build, having asked for the logic again, asked for the steps next. It was stopped before a step
could be bent to match a wrong expectation. When a repair names a scenario you wrote, check the
expected value before the code.

## What adopting a table found

`examples/team-tracker` now keeps its members in a `staff` table that exists before the service
does ([ADR 12](adr/0012-links-paging-roles-adopted-tables.md)). The store maps the member's `name`
to `staff.full_name`, so no template changed and every cached step and body was reused: the
example rebuilt with no model call. Its tests passed against the first release build. What they
and the store tests found:
- **A serial id needs one more grant.** When a service has owned records and connects as a user
  that skips row-level security, each transaction drops to a role of its own. A `staff` table with
  a `serial` id draws on a sequence that role could not use, so the insert failed. The store now
  grants it, and a store test fails without the grant.
- **A service that could not start printed a stack trace.** The refusal was right, but it came as
  an uncaught error with pickle's own source lines. `serve` now logs `migrate-failed` with the
  message and exits 1.
- **The refusal named more than the test expected.** The hand-made table's `name` column needed a
  value no field gives. The check named it beside the missing `full_name`; the test was wrong.
- **What guards it.** Four faults put into the built app, one at a time, were each caught: showing
  every column of an adopted table, creating a table pickle should adopt, skipping the check at
  start, and ignoring the column a field is mapped to.

## What the typed client found

Every service build now writes a typed client, and `pickle client` writes the same one from a
contract alone ([ADR 15](adr/0015-a-typed-client-from-the-contract.md)). The client tests passed
against the first release builds that had clients. What building it, and running it, found:
- **The reader refused more than its rule.** A call's summary goes into a comment, so the rule
  bars only a line break and `*/`. The first body pickle built also refused tabs, backslashes and
  other control characters, and no scenario showed one being taken. A differential test of 40,000
  contracts, each changed at random, against a hand-written reader found 13 that differed. A
  scenario now takes such a summary, and the rebuilt body differs on none.
- **Rules were read as functions that already existed.** "A type at a path is read" was read as
  the shape reader's `readType`, and the build asked for that function's logic again. Each part
  of the contract reader now has a function named for it (`readContractType`,
  `readContractField`), and the `change-self-hosted` skill says what to do when a build asks for
  logic you did not touch.
- **`pickle client` crashed before it ran.** The hand-written wiring opened the project's cache
  in the folder `--dir` names, for every command, and `client` has no `--dir`. The wiring now
  gives a command with no project the cache of the folder it runs in, which it never reads. A CLI
  test runs `pickle client` in a folder with no project and checks that nothing is made there.
- **A library's contract was refused, but with a confusing reason.** "service must be text with
  no line break and no */" was true but no help. It now says that a library is imported, not
  called, so it has no client.
- **An id in a path is text when it is sent.** `get('1')` would reach the project with id 1, so
  only the client's types refuse it. The test sends `get('one')`, which the service refuses too.
- **What guards it.** Eight faults were put into the committed clients, one at a time: the token
  never sent, a refusal's reason dropped, a page's `after` not sent, a token that cannot be had
  thrown, any JSON reply taken whatever its status, a slash at the end of the url kept, a reply
  with no error code called refused, and a public call sent with a token. Seven failed a test of
  what the client does, not only the comparison with the build. The slash got through: hello's
  server also takes `//operations/greet`. The hello test now checks the exact url the client
  sends, and that fault fails it too.

## What the screens found

The screens are pickle's UI library, written by hand and copied into every service build
([ADR 16](adr/0016-a-design-library-for-a-service-s-screens.md)). Building them, and their browser
tests, found:
- **A release build verified without its screens.** The app's file list left out the screens'
  three files, because the scenario that lists a service's files had not been given them, and the
  body pickle built filtered them out to match it. The main file imports the page, but the type
  checker reads an HTML import as a declared module and never sees that the file is missing. The
  scenario now lists the files, and a core regression test builds a service and checks that every
  relative import in it names a file the build writes.
- **A rule read as another function.** Moving the refusal of a library's adapters into the rule
  about adapters bound that rule to the function that reads a project's adapter files, and the
  build repaired the wrong function round after round. The refusal now sits in the rule about a
  project's kind, which the config reader answers. No gate catches this yet: one would refuse a
  rule whose scenarios never call the function its tree names.
- **A name was drawn as a box of several lines.** The screens took any text field allowed more
  than 10,000 characters for prose, and lending's names are allowed a billion. Whether a field is
  prose now comes from its name alone.
- **A form on a record started empty.** Renaming a todo began from a blank title. An operation's
  input named and typed as one of the record's fields now starts with what the record holds.
- **What a form can check is what the shape says.** team-tracker takes an empty project name,
  since its shape does not say a name must not be blank, so the screens send one. lending's shape
  does say so, and its form refuses a blank name before sending it.

## Known gaps

- **Tries of a failing message follow one another at once.** Five tries take well under a second,
  so a fault that lasts longer than that still ends in a dead letter.
- **A notice doesn't say which todo it is about.** A record a job makes has no link back to the
  record it was made from yet.
