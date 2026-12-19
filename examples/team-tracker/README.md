# examples/team-tracker

A team's work kept in Postgres: projects, members, the tasks of each project and the comments on
each task. Records link to each other: a task names its project and the member it is assigned to.
Read it to see links between records, operations that read a linked record and can refuse, roles,
and a limit across records. It also adopts a `staff` table: it uses one that already exists instead
of making its own.

## Build and run it

Set up the repository first, as the [root README](../../README.md)'s quick start says. Then, from
the repository's root:

```sh
bun run pickle check --dir examples/team-tracker            # find problems; builds nothing
bun run pickle build --release --dir examples/team-tracker  # rebuild from the committed cache
```

A release build rebuilds the service from the cache, `.pickle/cache`: the rule trees, logic and
step definitions a model wrote earlier, committed with the project. It asks no model, and writes
the service to `examples/team-tracker/.pickle/build/app`. A dev build (`pickle build` without
`--release`) asks a model for anything the cache lacks.

Members are the rows of a `staff` table, and the service never creates that table. Make it before
the service first starts:

```sh
export PICKLE_DATABASE_URL=postgres://localhost/team
psql "$PICKLE_DATABASE_URL" -c 'CREATE TABLE staff (id serial PRIMARY KEY, full_name text NOT NULL)'
export PICKLE_API_TOKENS='ada:lead+member=secret-a,bo:member=secret-b'
bun examples/team-tracker/.pickle/build/app/src/main.ts serve --port 8080
```

`ada` holds the roles lead and member, and `bo` holds member only. Then, as Ada:

```sh
A='authorization: Bearer secret-a'; J='content-type: application/json'
curl -X POST localhost:8080/members -H "$A" -H "$J" -d '{"name":"Ada"}'
curl -X POST localhost:8080/projects -H "$A" -H "$J" -d '{"name":"Launch"}'
curl -X POST localhost:8080/tasks -H "$A" -H "$J" -d '{"project":1,"title":"Plan","assignee":1}'
curl 'localhost:8080/tasks?project=1&assignee=1' -H "$A"
```

- **Without `PICKLE_DATABASE_URL`**, the service uses SQLite, in `data.sqlite`. That file needs a
  `staff` table too, with an `INTEGER PRIMARY KEY` id and a `full_name` that is never null.
- **With an identity provider**, set `PICKLE_AUTH_ISSUER` and `PICKLE_AUTH_AUDIENCE` instead of
  `PICKLE_API_TOKENS`. The roles come from the token's claim that `PICKLE_AUTH_ROLES_CLAIM` names:
  `roles` when it is not set.
- **Screens.** Open http://localhost:8080/ui/ and sign in with the token `secret-a`.

## How its files connect

```
pickle.json          names the feature files and the shape file
shape.yaml           the records and their links, two state machines, the operations, roles,
                     the adopted staff table, and the limit
features/*.feature   four files, one for each part of the work
.pickle/cache/       rule trees, logic bodies and step definitions (committed)
```

The shape file, `shape.yaml`, declares every name. Its entities are the kinds of record. A field
whose type is an entity's name is a link: it holds the id of one of that entity's records.

```
Project ◄── Task.project       Member ◄── Task.assignee
Task    ◄── Comment.task       Member ◄── Comment.author
```

Its operations each change one record. A feature file declares nothing. It holds rules, each a
sentence that must hold, and each rule's scenarios: examples that must pass.

| Feature file | Rules | Operation | Shape names its rules rely on |
| --- | --- | --- | --- |
| `features/assigning.feature` | `assign-unfinished-task`, `done-task-refused`, `archived-project-assign-refused` | `assign`, on a `Task` | input `member: Member`, `reads: [project]`, `refuses: [taskDone, projectArchived]` |
| `features/moving.feature` | `move-task-to-do`, `started-task-refused`, `archived-project-move-refused`, `only-a-lead-moves` | `move`, on a `Task` | input `to: Project`, `reads: [to]`, `refuses: [taskStarted, projectArchived]`, `allow: move: [lead]` |
| `features/comments.feature` | `edit-trims-message`, `edit-needs-words` | `edit`, on a `Comment` | input `message: text` |
| `features/archiving.feature` | `archive-active-project`, `archived-project-refused`, `reopen-archived-project`, `active-project-refused` | `archive` and `reopen`, on a `Project` | `refuses: [alreadyArchived]` and `[notArchived]`, `allow: Project.status: []` |

That is 13 rules and 20 scenarios.

- **Each rule goes to one operation.** In a dev build, the model writes a rule tree for each rule:
  the rule restated as a claim that can be checked. The tree names the operation. The file a rule
  is in plays no part. The build prints a `read as:` line for each rule.
- **A rule never checks a link.** The service checks each link in the write's transaction, and
  refuses one that names no record before any rule runs. So the rules in `assigning.feature` say
  only whether a task changes hands.
- **A rule can say no.** The shape lists each reason under the operation's `refuses`. The service
  then answers 422 `{"error": "refused", "reason": "taskDone"}` and changes nothing.
- **Roles and the limit live in the shape file.** `only-a-lead-moves` is the one rule about a role,
  and it checks the 403 that `allow` gives. No rule mentions the limit.
- **Each feature file has its own steps.** Its scenarios make the records they need through the
  service. Both `assigning.feature` and `moving.feature` make tasks, and each has its own step
  definitions to do it.
- **A step makes the records a task links to.** `Given a task to do, assigned to "Ada"` makes a
  project, a member named Ada and the task. `Then its assignee is "Ada"` finds Ada by name and
  compares her id with the task's assignee.
- **A step can sign in with fewer roles.** `When a member who is not a lead moves it to the
  project "Website"` sends the move with the role member only, and checks the 403.

## What an operation sees of a link

`reads` names the links whose records an operation's rules look at. Without it, the logic sees a
link as a number. This is the whole body the model wrote for `assign`, from
`.pickle/cache/logic/assign.json`:

```ts
if (input.task.status === 'done') {
  return { refused: 'taskDone' };
}
if (input.project.status === 'archived') {
  return { refused: 'projectArchived' };
}
return { assignee: input.member };
```

- **`input.member` is an id.** `assign` never reads the member, so it gives back the id it was
  given.
- **`input.project` is a record.** `reads: [project]` loads the task's project, so a rule can say
  "the project is archived".
- **`move` reads the project it is given.** With `reads: [to]`, `input.to` is that project's id and
  fields, and the logic gives back `input.to.id` as the task's project.
- **A record that is read is read in the write's transaction.** The service checks the links in
  the request, loads each record the operation reads, then runs the rules.
- **A read link that names nothing is a missing link.** A task whose project row is gone answers
  422 `link-not-found`, as a missing link in the request does.
- **Each list filters by its links.** `GET /tasks?project=3&assignee=5` gives that project's tasks
  assigned to that member, a page at a time.

## Roles

```yaml
roles: [lead, member]
allow:
  Project: [lead]             # starting a project
  Project.status: []          # no route moves it: only archive and reopen do, so their rules hold
  archive: [lead]
  reopen: [lead]
  move: [lead]                # moving a task to another project
  Task.status: [lead, member] # moving a task along
```

- **`allow` says who may do what.** It names an entity (to create one), an operation (to call it)
  or a machine field (to move it), and the roles that may.
- **Whatever it leaves out is open to anyone signed in.** Reading and listing always are.
- **A caller with none of the roles gets 403 before the request is read.** The reply is
  `{"error": "forbidden", "message": "This needs the role lead."}`, and nothing is stored.
- **A machine field with no roles is closed.** No route moves `Project.status`, so the service has
  no `POST /projects/:id/status`. Only `archive` and `reopen` change it, and each refuses a project
  already in the state it would move to.
- **A closed field needs an operation that changes it.** Otherwise pickle reports the error
  `never-moves`.
- **With `PICKLE_API_TOKENS`, a token carries its roles:** `ada:lead+member=<token>`.

## Members kept in the staff table

Members are the company's staff, whom the people team already keeps in a `staff` table. `tables`
tells the service to use that table, and which column holds each field:

```yaml
tables:
  Member:
    table: staff
    columns:
      name: full_name
```

- **The staff already there are members.** `GET /members` lists the `staff` rows, each with its
  id and its `full_name` as `name`, and nothing else the table holds.
- **A member made through the service is a staff row.** `POST /members` writes `full_name`, and
  the table's own defaults fill in its other columns.
- **The service never changes the table.** It makes no `member` table and adds no column to
  `staff`.
- **It checks the table when it starts.** `staff` needs a whole-number `id` that fills itself in,
  and a `full_name` that holds text and is never null. Every other column needs a default or must
  allow null.
- **If the table cannot hold members, the service does not start.** It logs `migrate-failed`,
  naming everything in the way, and exits with 1.
- **Scenarios do not need the table.** The scenario runner makes a stand-in `staff` table with
  only `id` and `full_name`.

## Three open tasks for each member

```yaml
limits:
  Task.assignee:
    atMost: 3
    while:
      status: [todo, doing]
```

- **A limit counts other records, so it lives in the shape file.** No operation sees a member's
  other tasks, and creating a task runs no logic.
- **The service checks it in each write that could break it.** It checks in the write's
  transaction, before it writes.
- **Three writes can add an open task.** `POST /tasks` makes one. `POST /tasks/:id/assign` gives
  one to another member. `POST /tasks/:id/status` with `doing` brings back a done task.
- **Each is refused with 422 when the member already has three.** Nothing is written.
- **Two writes are not checked.** Moving a task from to do to in progress keeps the count, and
  `move` changes no assignee.
- **The rules and the links come first.** A missing link answers `link-not-found`, a move the
  machine does not allow answers 409, and a done task answers `taskDone`, before the limit counts.
- **Requests cannot race past it.** The service runs one write transaction at a time, even across
  several processes on one database.

## What the service answers about links and limits

| Request | Reply |
| --- | --- |
| `POST /tasks` with `{"project": 7, "title": "Plan", "assignee": 2}` and no project 7 | 422 `{"error": "link-not-found", "field": "project", "entity": "Project", "id": 7, "message": "No Project has id 7."}` |
| the same, and no member 2 either | the same: the first link that names nothing, in the shape file's order |
| `POST /tasks/4/assign` with `{"member": 9}` and no member 9 | 422 for the field `member`, before the rules run, even for a done task |
| `POST /tasks/4/assign` with `{"member": 2}`, task 4 done | 422 `{"error": "refused", "reason": "taskDone"}`: the rule said no, and nothing changed |
| `POST /tasks` with `{"project": "7", ...}` | 400: a link is a whole number |
| `POST /tasks` with `{"project": 7, "title": "Plan", "assignee": 2}`, member 2 with three open tasks | 422 `{"error": "limit-reached", "limit": "Task.assignee", "id": 2, "atMost": 3, "message": "At most 3 of the Task records may name Member 2 as their assignee while their status is todo or doing."}` |
| `GET /tasks?project=7` and no project 7 | 200 with no items |
| `GET /tasks?project=abc`, `?project=0`, `?title=Plan` | 400: only the links filter, by ids from 1 |

The database stores each link as a `bigint` column, with no foreign key. No route deletes a record,
so a record a link names does not go away through the service.

## How it is tested

pickle's own checks prove that the build matches its rules. A hand-written acceptance test,
`packages/e2e/test/team-tracker-acceptance.test.ts`, checks that the service does what was meant.
It never uses the model-written steps.

- **Its setup.** It makes a `staff` table with two people and extra columns in it, then rebuilds
  the release and runs it on a Postgres database of its own.
- **Its callers.** They sign in through an identity provider the test runs, with roles in a
  `groups` claim.
- **What it checks.** Links, refusals, reads, filtered lists, roles, the `staff` table and the
  limit, over HTTP. It reads the rows back from Postgres.
- **Races.** Twenty creates at once store exactly three open tasks for one member, sent to one
  service, then spread over two.

`ui-acceptance.test.ts` also drives this service's screens in a real browser. This command runs
the acceptance test with a throwaway Postgres cluster. The screens' test also needs Playwright's
Chromium, as the root README says.

```sh
bun tools/with-postgres.ts bun test packages/e2e/test/team-tracker-acceptance.test.ts
```

[docs/acceptance.md](../../docs/acceptance.md) says what the tests found.
[ADR 0012](../../docs/adr/0012-links-paging-roles-adopted-tables.md) and
[ADR 0013](../../docs/adr/0013-refusals-reads-guarded-machines-limits.md) explain why it works
this way.
