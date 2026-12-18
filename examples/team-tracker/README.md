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
  operations  assign ◄───────────────┼── features/assigning.feature   (input member: Member, changes assignee)
              move ◄─────────────────┼── features/moving.feature      (input to: Project, changes project)
              edit ◄─────────────────┴── features/comments.feature    (a comment's message)
```

- **The shape file declares every link.** A field whose type is an entity's name holds the id of
  one of that entity's records. Nothing in a feature declares one.
- **A rule never checks a link.** The service refuses a link that names no record before any rule
  runs, so the rules in `assigning.feature` say only whether a task changes hands, and to whom. A
  done task stays with the member who did it.
- **The logic sees a link as a number.** `assign` gets the task and the id of the member named, and
  gives back the assignee's id. It never reads the member itself.
- **A scenario makes the records it links to.** `Given a task to do, assigned to "Ada"` makes a
  project, a member named Ada and the task, and remembers their ids. `Then it is assigned to "Ada"`
  compares the task's assignee with the id it remembered for Ada.

## What the service does with a link

| Request | Reply |
| --- | --- |
| `POST /tasks` with `{"project": 7, "title": "Plan", "assignee": 2}` and no project 7 | 422 `{"error": "link-not-found", "field": "project", "entity": "Project", "id": 7, "message": "No Project has id 7."}` |
| the same, and no member 2 either | the same: the first link that names nothing, in the shape file's order |
| `POST /tasks/4/assign` with `{"member": 9}` and no member 9 | 422 for the field `member`, before the rules run, even for a done task |
| `POST /tasks` with `{"project": "7", ...}` | 400: a link is a whole number |
| `GET /tasks?project=7` and no project 7 | 200 with no items |
| `GET /tasks?project=abc`, `?project=0`, `?title=Plan` | 400: only the links filter, by ids from 1 |

The database stores each link as a `bigint` column and does not enforce it with a foreign key. No
route deletes a record, so a record a link names does not go away through the service.

## Proof

`packages/e2e/test/team-tracker-acceptance.test.ts` builds the release, runs it on a Postgres
database of its own, and checks all of the above over HTTP, reading the rows back from Postgres.
[docs/acceptance.md](../../docs/acceptance.md) says what it found.

Roles (a lead who may do what a member may not) and adopting a `staff` table that already exists
come next; [docs/adr/0012-links-paging-roles-adopted-tables.md](../../docs/adr/0012-links-paging-roles-adopted-tables.md)
describes them.
