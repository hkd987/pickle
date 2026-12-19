# examples/todo

A todo list kept in Postgres. Each person signs in through an identity provider and sees only their
own todos. Three jobs run on their own: a nightly archive, a count every minute, and a notice when
a todo is done. Read it to see how four feature files share one shape file, how records belong to
one person, and how a project plugs in its own logger and screen design.

## Build and run it

Set up the repository first, as the [root README](../../README.md)'s quick start says. Then, from
the repository's root:

```sh
bun run pickle check --dir examples/todo            # find problems; builds nothing, asks no model
bun run pickle build --release --dir examples/todo  # rebuild from the committed cache
```

A release build rebuilds the service from the cache, `.pickle/cache`: the rule trees, logic and
step definitions a model wrote earlier, committed with the project. It asks no model, and writes
the service to `examples/todo/.pickle/build/app`. A dev build (`pickle build` without `--release`)
asks a model for anything the cache lacks.

### Try it on one machine

Without `PICKLE_DATABASE_URL`, the service keeps its records in SQLite, in a `data.sqlite` file in
the folder it runs from. `PICKLE_API_TOKENS` signs people in with fixed tokens instead of an
identity provider.

```sh
PICKLE_API_TOKENS=ada=secret-a,bo=secret-b bun examples/todo/.pickle/build/app/src/main.ts serve --port 8080
curl -X POST localhost:8080/todos -H 'authorization: Bearer secret-a' \
  -H 'content-type: application/json' -d '{"title":"Buy milk"}'
curl localhost:8080/todos -H 'authorization: Bearer secret-b'   # Bo sees none of Ada's todos
```

Then open http://localhost:8080/ui/ and sign in with the token `secret-a`.

### Run it on Postgres, with an identity provider

```sh
export PICKLE_DATABASE_URL=postgres://localhost/todos
export PICKLE_AUTH_ISSUER=https://your-identity-provider.example
export PICKLE_AUTH_AUDIENCE=todos-api
bun examples/todo/.pickle/build/app/src/main.ts serve --port 8080   # keeps running: routes, screens, jobs
bun examples/todo/.pickle/build/app/src/main.ts help                # lists the three jobs
bun examples/todo/.pickle/build/app/src/main.ts run count-todos     # make the digests now
bun examples/todo/.pickle/build/app/src/main.ts run archive-finished
```

- `serve` runs the two cron jobs, `archive-finished` and `count-todos`, on their schedules in UTC.
  It runs `announce-done` from its queue.
- `run` runs a cron job once, now. `announce-done` runs only from its queue, so `run` refuses it.
- A job's name is in kebab case (`count-todos`) on the command line, in the logs and in the
  `pickle_job` table.
- `TODOS_ENVIRONMENT` names the environment on every log line. It is `development` when not set.

## How its files connect

```
pickle.json          names the feature files, the shape file and the two adapters
shape.yaml           the records, their state machine, the operations, the jobs, and owned
features/*.feature   four files, one for each operation
adapters/logger.ts   the service's own logger
adapters/design.ts   how its screens look
.pickle/cache/       rule trees, logic bodies and step definitions (committed)
```

The shape file, `shape.yaml`, declares every name. Its entities are the kinds of record: `Todo`,
`Digest` and `Notice`. Its operations each change one record, and its jobs run operations without
a caller. A feature file declares nothing. It holds rules, each a sentence that must hold, and
each rule's scenarios: examples that must pass.

| Feature file | Rules | Operation | Run by |
| --- | --- | --- | --- |
| `features/renaming.feature` | `rename-trims-title`, `rename-needs-words`, `finished-todo-keeps-title` | `rename`, on a `Todo` | a person, `POST /todos/:id/rename` |
| `features/archiving.feature` | `archive-done-todo`, `archive-leaves-unfinished` | `archive`, on a `Todo` | the job `archiveFinished`, each night at 03:00 UTC |
| `features/digests.feature` | `tally-by-status` | `tally`, on a `Digest` | the job `countTodos`, every minute |
| `features/notices.feature` | `notice-says-done`, `notice-shortens-titles` | `announce`, on a `Notice` | the job `announceDone`, each time a todo becomes done |

That is 8 rules and 17 scenarios. Every operation also has a route, such as
`POST /todos/:id/archive`. A job names its operation in the shape file:

```yaml
jobs:
  countTodos:
    each: Todo            # the records it reads
    schedule: "* * * * *" # every minute, in UTC
    into: Digest          # the record it makes, starting with every count at 0
    run: tally            # the operation it runs, once for each todo
```

- **Each rule goes to one operation.** In a dev build, the model writes a rule tree for each rule:
  the rule restated as a claim that can be checked. The tree names the operation. The build prints
  a `read as:` line for each rule, so you can see where it went.
- **The file a rule is in plays no part.** One file for each operation is a convention that keeps
  related rules together. pickle does not need it.
- **A job has no rules of its own.** The shape says when it runs, what it reads and which operation
  it runs. The operation's rules say what happens to one record. So `digests.feature` tests
  tallying one todo, and the job folds that over every todo.
- **Each feature names its job.** The descriptions of `archiving.feature`, `digests.feature` and
  `notices.feature` name the job that runs their operation, so a reader can follow the link.
- **Each feature file has its own steps.** `renaming.feature` and `archiving.feature` both say
  `Given a done todo titled "..."`, and each gets its own step definition. The cache keeps them in
  `.pickle/cache/steps/renaming.json` and `.pickle/cache/steps/archiving.json`.
- **Rule ids are one list for the whole project.** A second `@id:archive-done-todo`, in any file,
  is the error `duplicate-rule`.

## Who sees what

`owned: [Todo, Digest, Notice]` in the shape file makes each of those records belong to the person
who created it. Nothing else in the project mentions owners: no feature, operation or field does.

- **The service keeps the owner beside each record and never shows it.** A request cannot set it,
  and no reply includes it.
- **A person's list holds only their own records.** Another person's record is "not found",
  whatever they try to do to it.
- **Postgres refuses other people's rows too.** Each owned table has a row-level security policy,
  forced even on the table's owner. Every transaction says whose rows it may touch.
- **So a bug cannot reach another person's rows.** Nor can SQL sent by hand on a connection that
  acts for one person.
- **The service never skips the policies.** When it connects as a user that would, such as a
  superuser, it acts as the role `pickle_rls`, which the policies hold.
- **Jobs work for each person on their own.** A cron job runs once for each person who owns a
  todo. Each person's digest counts only their todos. A notice belongs to the owner of its todo.
- **pickle checks that ownership can work.** It refuses an owned entity that needs no sign-in, and
  a public operation on an owned entity. It refuses an owned entity with a field named `owner`.
- **A job's records are owned alike.** pickle refuses a job that reads owned records and stores
  records that are not owned, or the other way round.

[ADR 0005](../../docs/adr/0005-authorization.md) explains the design.

## Sign-in and logging

- **Sign-in.** The service checks the tokens an identity provider signs (OpenID Connect). It checks
  their issuer, audience, times and signature, against the keys the provider publishes.
- **No passwords.** The service stores none. The token's subject is the person.
- **Its own logger.** `adapters/logger.ts` replaces the profile's logger. It writes one JSON object
  per line to standard error, with the service's name and environment on each line.
- **Every line goes through it.** That includes a refused sign-in. No token is ever written.
- **`PICKLE_LOG=silent` turns it off.** The operator's word holds over the project's own logger:
  with it set, the logger is not started at all.

[ADR 0008](../../docs/adr/0008-adapters-a-project-plugs-in.md) explains how a project plugs in its
own logger, sign-in or secrets. [Sixteen more modules](../modules/README.md), each run against its
real server, plug into this service the same way.

## Its screens

The service serves its screens at `/ui/`. pickle's UI library draws them from the service's
contract ([ADR 0016](../../docs/adr/0016-a-design-library-for-a-service-s-screens.md)).
`adapters/design.ts` changes only how they look: a green bar across the top instead of a side
panel, todos as cards instead of table rows, and its own type. What each screen shows, and what
each button does, stays pickle's.

## How the jobs behave

- **A run is one transaction, for everyone.** A digest counts the todos as they stood at one
  moment.
- **A failed run keeps nothing.** If a run fails, for example on one person's stored todo it cannot
  read, it keeps none of anyone's changes.
- **Two copies of the service share the work.** On one database, each minute's digests are made
  once between them, and each notice once.
- **A notice is queued in the same transaction as the move to done.** A refused move queues
  nothing. Creating or renaming a todo queues nothing.
- **A notice that fails is tried five times.** After that, it is kept in `pickle_message` as
  failed, and never tried again.
- **A todo outside an operation's assumptions is passed over.** `tally-by-status` assumes each
  count is at most 999,999,999,999,998. A digest whose count has reached the largest `int` counts
  no more todos.

[ADR 0007](../../docs/adr/0007-jobs-and-queues.md) explains jobs and queues.

## How it is tested

pickle's own checks prove that the build matches its rules. Hand-written acceptance tests in
`packages/e2e/test` check that the service does what was meant. They never use the model-written
steps. Each one rebuilds the release, runs it on a Postgres database of its own, and signs in two
people, Ada and Bo, through an identity provider the test runs. Each reads what the service keeps
straight from Postgres.

| Test | What it checks |
| --- | --- |
| `todo-acceptance.test.ts` | Todos, renaming, paging, sign-in and ownership. Forged, expired, and wrong-issuer or wrong-audience tokens are refused on every route. Bo can neither see nor change Ada's todos. The owner is kept beside each row and shown in no reply. A connection acting for Bo, sending its own SQL, is held to Bo's rows by Postgres. Every log line is in the project logger's format, with no token in it. Todos outlive a restart. |
| `todo-jobs-acceptance.test.ts` | The three jobs. Each count in each person's digest, past the first hundred todos. One digest for each person each minute, with two copies running. Archiving exactly the done todos, and a failed run that keeps nothing. A notice for each move into done, owned by the todo's owner, and for nothing else. A message sent on behalf of someone who does not own the todo is dropped. Titles cut at 100 characters without splitting an emoji. Two copies working one queue. Five tries, then a failed message. A message for a todo that is gone, and one that waited out a restart. |
| `ui-acceptance.test.ts` | The screens, in a real browser, drawn by this project's design. A todo is made, renamed, marked done and archived, each stored as its owner's. Another person sees none of it, and cannot open it by its address. |

This command runs the first two with a throwaway Postgres cluster. The screens' test also needs
Playwright's Chromium, as the root README says.

```sh
bun tools/with-postgres.ts bun test packages/e2e/test/todo-acceptance.test.ts packages/e2e/test/todo-jobs-acceptance.test.ts
```

[docs/acceptance.md](../../docs/acceptance.md) says what each test checks and what it found.
