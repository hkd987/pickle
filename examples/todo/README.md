# examples/todo

A todo list kept in Postgres, for people who sign in through an identity provider. Each person's
todos, digests and notices are their own: the service shows them to no one else, and Postgres
itself refuses anyone else's rows. Three jobs run without anyone asking:

- **archiveFinished**, a cron job: every night at 03:00 UTC it archives the todos that are done.
- **countTodos**, a cron job: every minute it reads each person's todos and stores a digest for
  them of how many are open, done and archived.
- **announceDone**, a queue job: each time a todo becomes done, it stores a notice that says so,
  for the owner of the todo.

It logs through a logger module of its own, as an enterprise would plug in the logger it already
runs, and draws its screens with a design of its own, as it would with its design library.

It is also the example to read for a project with more than one feature file. Four features
describe four operations, and one shape file ties them together.

## How the files connect

```
pickle.json         features: features/**/*.feature     shape: shape.yaml     adapters: [logger, design]
                                     │                            │                     │
shape.yaml  ─────────────────────────┼────────────────────────────┘                     │
  entities    Todo, Digest, Notice   │  the records, their tables and their routes      │
  owned       Todo, Digest, Notice   │  each record belongs to the person who made it   │
                                     │                                                  │
adapters/logger.ts ◄─────────────────┼──────────────────────────────────────────────────┤
adapters/design.ts ◄─────────────────┼──────────────────────────────────────────────────┘
  machines    TodoStatus             │  open → done → archived, and done → open
  operations  rename ◄───────────────┼── features/renaming.feature    (a person calls it)
              archive ◄──────────────┼── features/archiving.feature   (run by archiveFinished)
              tally ◄────────────────┼── features/digests.feature     (run by countTodos)
              announce ◄─────────────┴── features/notices.feature     (run by announceDone)
  jobs        archiveFinished: each Todo, at "0 3 * * *", run archive
              countTodos:      each Todo, at "* * * * *", into Digest, run tally
              announceDone:    each Todo, when status enters done, into Notice, run announce
```

- **The shape file declares every name.** A feature never declares anything. It describes how an
  operation the shape declares behaves.
- **A rule goes to the operation its words name.** The file a rule is in plays no part: in a dev
  build the model reads each rule and gives it to one operation. "Archiving a done todo makes it
  archived" goes to `archive`; "A digest tallies a todo…" goes to `tally`, the one operation on a
  digest. The build prints a `read as:` line for every rule, which shows where it went. One file
  per operation is a convention that keeps related rules together. pickle does not need it.
- **A job has no rules of its own.** The shape says when it runs, which records it reads and which
  operation it runs. The operation's rules say what happens to one record. So `digests.feature`
  tests tallying one todo into a digest, and the job folds that over every todo. Each feature's
  description names the job that runs its operation, so a reader can follow the link back.
- **Each feature's steps are its own.** `renaming.feature` and `archiving.feature` both say
  `Given a done todo titled "..."`. Each gets its own step definitions, cached in
  `.pickle/cache/steps/<feature>.json`.
- **Rule ids are one list for the whole project.** `@id:archive-done-todo` may be used once,
  whatever the file.

## Who sees what

`owned: [Todo, Digest, Notice]` in the shape file makes each of those records belong to the person
who created it. Nothing else in the project mentions owners: no feature, no operation and no
field.

- **The service keeps the owner beside each record and never shows it.** A request can't set it,
  and no reply includes it. A person's list holds only their records. Another person's record is
  not found, whatever they try to do to it.
- **Postgres enforces it too.** Each owned table has a row-level security policy, forced even on
  the table's owner. Every transaction says whose rows it may touch, and the database refuses the
  rest, so a bug in generated code, or a query written by hand, still can't reach another
  person's rows. When the service connects as a superuser, it acts as the role `pickle_rls`, which
  the policies hold to.
- **Jobs work for each person on their own.** A scheduled job runs once for each person who owns
  a todo, inside one transaction, and makes that person's digest from their todos alone. A notice
  belongs to the owner of the todo that became done.
- **pickle checks that ownership can work.** It refuses an owned entity that needs no sign-in, a
  public operation on an owned entity, a field named `owner`, and a job that reads owned records
  and stores records that are not owned, or the other way round.

[docs/adr/0005-authorization.md](../../docs/adr/0005-authorization.md) explains the design.

## Signing in, and logging

The service checks the tokens an identity provider signs (OpenID Connect): their issuer, their
audience, their times and their signature, against the keys the provider publishes. It stores no
passwords. The token's subject is the person. The logger in `adapters/logger.ts` replaces the
profile's: every line the service writes, a refused sign-in included, goes through it, and no
token is ever written. [docs/adr/0008-adapters-a-project-plugs-in.md](../../docs/adr/0008-adapters-a-project-plugs-in.md)
explains how a project plugs in its own logger, sign-in or secrets.

## Its screens

The service serves its screens at `/ui/`, drawn from its contract by pickle's UI library
([ADR 0016](../../docs/adr/0016-a-design-library-for-a-service-s-screens.md)). `adapters/design.ts`
draws them its own way: a green bar across the top in place of a side panel, todos as cards in
place of table rows, and its own type. It decides only how they look; what each screen shows, and
what each button does, stays pickle's. `packages/e2e/test/ui-acceptance.test.ts` drives them in a
browser: a todo made, renamed, marked done and archived, each stored as its owner's, and nothing of
it seen by anyone else.

## How the jobs behave

- **A run is one transaction, for everyone.** A digest counts the todos as they stood at one
  moment. A run that fails, for instance on one person's stored todo it can't read, keeps none of
  its changes, anyone's.
- **Two copies of the service share the work.** On one database, each minute's digest is made once
  between them, and each notice once.
- **A notice is sent in the same transaction as the move.** A move to done that is refused sends
  nothing. Creating a todo, or renaming one, sends nothing.
- **A notice that fails is tried five times.** After that, it is kept in `pickle_message` as
  failed.
- **A todo the operation's assumptions leave out is passed over.** A digest whose count has
  reached the largest `int` counts no more todos for it.

## Running it

```sh
bun run pickle build --release --dir examples/todo
export PICKLE_DATABASE_URL=postgres://localhost/todos
export PICKLE_AUTH_ISSUER=https://your-identity-provider.example PICKLE_AUTH_AUDIENCE=todos-api
bun examples/todo/.pickle/build/app/src/main.ts serve --port 8080   # routes, schedule and queue
bun examples/todo/.pickle/build/app/src/main.ts run count-todos     # one digest, now
bun examples/todo/.pickle/build/app/src/main.ts run archive-finished
```

On the command line, in the logs and in `pickle_job`, a job's name is in kebab case, as a
command's is.

## What proves it works

Two hand-written acceptance tests run the release build against a Postgres database of their own,
and read what it keeps straight from Postgres:

Both sign in two people, Ada and Bo, through an identity provider the tests run on the same
machine.

- `packages/e2e/test/todo-acceptance.test.ts` covers todos, renaming, sign-in and ownership:
  - tokens that are forged, expired, or for another issuer or audience, refused on every route;
  - Bo can neither see nor change Ada's todos, and each list holds its owner's todos alone;
  - the owner kept beside each row in Postgres, and in no reply;
  - a connection acting for Bo, sending its own SQL, held to Bo's rows by Postgres itself;
  - every log line in the project logger's format, and no token in the log.
- `packages/e2e/test/todo-jobs-acceptance.test.ts` covers the jobs:
  - every count in each person's digest, over more than one page of todos;
  - a digest for each person made by the schedule itself, once per minute with two copies running;
  - archiving exactly the done todos, and a failed run that keeps nothing;
  - a notice for each move into done, owned by the todo's owner, and for nothing else;
  - a queued message sent on behalf of someone who does not own the todo, dropped;
  - titles cut at 100 characters without splitting an emoji;
  - two copies working one queue;
  - five tries, then a dead letter;
  - a message for a todo that is gone;
  - a message that waited out a restart.

[docs/acceptance.md](../../docs/acceptance.md) says what each test found.
