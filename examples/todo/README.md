# examples/todo

A todo list kept in Postgres, with three jobs that run without anyone asking:

- **archiveFinished**, a cron job: every night at 03:00 UTC it archives the todos that are done.
- **countTodos**, a cron job: every minute it reads every todo and stores a digest of how many
  are open, done and archived.
- **announceDone**, a queue job: each time a todo becomes done, it stores a notice that says so.

It is also the example to read for a project with more than one feature file. Four features
describe four operations, and one shape file ties them together.

## How the files connect

```
pickle.json         features: features/**/*.feature     shape: shape.yaml
                                     │                            │
shape.yaml  ─────────────────────────┼────────────────────────────┘
  entities    Todo, Digest, Notice   │  the records, their tables and their routes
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

## How the jobs behave

- **A run is one transaction.** A digest counts the todos as they stood at one moment. A run that
  fails, for instance on a stored todo it can't read, keeps none of its changes.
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
export PICKLE_DATABASE_URL=postgres://localhost/todos PICKLE_API_TOKENS=me=secret
bun examples/todo/.pickle/build/app/src/main.ts serve --port 8080   # routes, schedule and queue
bun examples/todo/.pickle/build/app/src/main.ts run count-todos     # one digest, now
bun examples/todo/.pickle/build/app/src/main.ts run archive-finished
```

On the command line, in the logs and in `pickle_job`, a job's name is in kebab case, as a
command's is.

## What proves it works

Two hand-written acceptance tests run the release build against a Postgres database of their own,
and read what it keeps straight from Postgres:

- `packages/e2e/test/todo-acceptance.test.ts` covers todos and renaming.
- `packages/e2e/test/todo-jobs-acceptance.test.ts` covers the jobs:
  - every count in a digest, over more than one page of todos;
  - a digest made by the schedule itself, once per minute with two copies running;
  - archiving exactly the done todos, and a failed run that keeps nothing;
  - a notice for each move into done, and for nothing else;
  - titles cut at 100 characters without splitting an emoji;
  - two copies working one queue;
  - five tries, then a dead letter;
  - a message for a todo that is gone;
  - a message that waited out a restart.

[docs/acceptance.md](../../docs/acceptance.md) says what each test found.
