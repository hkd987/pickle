# examples/team-tracker

A team's work kept in Postgres: projects, the members of the team, the tasks of each project and
the comments on each task. It is the example to read for records that link to each other.

- A task links to the project it is in and to the member it is assigned to. A comment links to the
  task it is on and to the member who wrote it.
- Before the service stores a link, it checks that the record exists, in the same transaction as
  the write. A task in a project that doesn't exist is refused with 422 and is never stored.
- Each list filters by its links: `GET /tasks?project=3&assignee=5` gives that project's tasks
  assigned to that member, a page at a time.
- Handing a task to someone else and moving it to another project are ordinary operations. Each
  takes a link as its input and changes a link.
- Their rules look at a project, not only its id: no task changes hands in an archived project,
  and none moves into one. Each operation names the link whose record it reads, and the service
  loads that record in the same transaction as the write.
- Some callers are leads and some are members. Only a lead starts a project, archives or reopens
  one, or moves a task to another project; a lead or a member moves a task along. Anyone signed in
  does the rest.
- A project's status changes only through archiving and reopening. The shape file closes the field,
  so the service has no route that sets it, and the rules of those two operations hold every time.
- Members are the company's staff, whom the people team already keeps in a `staff` table. The
  service uses that table rather than making one of its own.
- A member has at most three open tasks: tasks to do or in progress. The service refuses a
  fourth, whether it comes from a new task, an assignment or a done task moved back to in
  progress.

## How the files connect

```
pickle.json         features: features/**/*.feature     shape: shape.yaml
                                     │                            │
shape.yaml  ─────────────────────────┼────────────────────────────┘
  entities    Project, Member        │  records with no links
              Task                   │  project: Project, assignee: Member
              Comment                │  task: Task, author: Member
  machines    ProjectStatus          │  active ⇄ archived
              TaskStatus             │  todo ⇄ doing ⇄ done
  operations  assign ◄───────────────┼── features/assigning.feature   (input member: Member, reads project, changes assignee)
              move ◄─────────────────┼── features/moving.feature      (input to: Project, reads to, changes project; leads only)
              edit ◄─────────────────┼── features/comments.feature    (a comment's message)
              archive, reopen ◄──────┴── features/archiving.feature   (change status, which no route moves)
  roles       lead, member              allow: who may start a project, archive one, move a task
  limits      Task.assignee             at most 3 tasks to do or in progress for each member
```

- **The shape file declares every link.** A field whose type is an entity's name holds the id of
  one of that entity's records. Nothing in a feature declares one.
- **A rule never checks a link.** The service refuses a link that names no record before any rule
  runs, so the rules in `assigning.feature` say only whether a task changes hands, and to whom.
- **A rule can say no.** Assigning a done task, or moving a task that has started, is refused. The
  shape lists each reason under the operation's `refuses`, the logic gives it, and the service
  answers 422 `{"error": "refused", "reason": "taskDone"}` and changes nothing.
- **Only operations move a closed field.** `allow` gives `Project.status` no roles, so the service
  has no `POST /projects/:id/status`; `archive` and `reopen` change the status, and each refuses a
  project already in the state it would move to. A field nothing changes cannot be closed: pickle
  reports `never-moves`.
- **The logic sees a link as a number, unless it reads the record.** `assign` gets the task and the
  id of the member named, and gives back the assignee's id; it never reads the member itself. It
  does read the task's project (`reads: [project]`), so `input.project.status` is there for the
  rule about archived projects. `move` reads the project it is given (`reads: [to]`): `input.to` is
  that project's id and fields, and the logic gives back `input.to.id` as the task's project.
- **A record that is read is read in the write's transaction.** The service checks the links in
  the request, then loads each record the operation reads, then runs the rules. A task whose
  project row is gone answers 422 `link-not-found`, as a missing link in the request does.
- **A scenario makes the records it links to.** `Given a task to do, assigned to "Ada"` makes a
  project, a member named Ada and the task, and remembers their ids. `Then it is assigned to "Ada"`
  compares the task's assignee with the id it remembered for Ada.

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

- **The shape file says who may do what.** `allow` names an entity (creating one), an operation
  (calling it) or an entity's machine field (moving it), and the roles that may. A machine field
  with no roles is closed: no route moves it, and only the operations that change it do. Whatever it leaves
  out is open to anyone signed in, and reading and listing always are.
- **The service refuses before it reads the request.** A caller who holds none of the roles gets
  403 `{"error": "forbidden", "message": "This needs the role lead."}`, and nothing is stored.
- **The sign-in says which roles a caller holds.** The identity provider's token lists them in the
  claim `PICKLE_AUTH_ROLES_CLAIM` names (`roles` when it is not set), as a list or as names
  separated by spaces. With `PICKLE_API_TOKENS`, a token is `ada:lead+member=<token>`.
- **A scenario can sign in with fewer roles.** `features/moving.feature` has a member who is not a
  lead try to move a task, and checks the 403 and that the task stays in its project.

## Members kept in the staff table

```yaml
tables:
  Member:
    table: staff
    columns:
      name: full_name
```

- **The staff already there are members.** `GET /members` lists the `staff` rows, each with its id
  and its `full_name` as `name`, and nothing else the table holds.
- **A member made through the service is a staff row.** `POST /members` writes `full_name`, and the
  table's own defaults fill in its other columns.
- **The service never changes the table.** It makes no `member` table and adds no column to
  `staff`. When it starts, it checks that `staff` has a whole-number `id` that fills itself in and a
  `full_name` that holds text and never null, and that every other column has a default or may be
  null. If not, it logs `migrate-failed` with everything in the way and exits 1.
- **Scenarios don't need the table.** The scenario runner makes a stand-in `staff` table with only
  `id` and `full_name`. The acceptance test uses one with rows and other columns already in it.

## Three open tasks for each member

```yaml
limits:
  Task.assignee:
    atMost: 3
    while:
      status: [todo, doing]
```

- **A limit counts other records, so it lives in the shape file.** No operation sees a member's
  other tasks, and creating a task runs no logic. The service checks the limit itself, in the
  transaction of each write that could break it and before it writes. No feature has a rule about
  it.
- **Three writes can add an open task.** `POST /tasks` makes one. `POST /tasks/:id/assign` gives
  one to another member. `POST /tasks/:id/status` with `doing` brings back a done task. Each is
  refused with 422 when the member already has three open tasks, and nothing is written. Moving a
  task from to do to in progress keeps the count as it was, and `move` changes no assignee, so
  neither is checked.
- **The rules and the links come first.** A missing link answers `link-not-found`, a move the
  machine does not allow answers 409, and a done task answers `taskDone`, before the limit is
  counted.
- **Requests cannot race past it.** The service runs one write transaction at a time, even across
  several processes on one database. Twenty requests at once for a member with no tasks store
  exactly three, whether they go to one service or to two.

## What the service does with a link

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

The database stores each link as a `bigint` column and does not enforce it with a foreign key. No
route deletes a record, so a record a link names does not go away through the service.

## Proof

`packages/e2e/test/team-tracker-acceptance.test.ts` builds the release, runs it on a Postgres
database of its own, signs callers in with roles through an identity provider on the same machine,
and checks all of the above over HTTP, reading the rows back from Postgres. It makes the `staff`
table, with two people in it, before the service first starts.
[docs/acceptance.md](../../docs/acceptance.md) says what it found, and
[docs/adr/0012-links-paging-roles-adopted-tables.md](../../docs/adr/0012-links-paging-roles-adopted-tables.md)
and [docs/adr/0013-refusals-reads-guarded-machines-limits.md](../../docs/adr/0013-refusals-reads-guarded-machines-limits.md)
why it works this way.
