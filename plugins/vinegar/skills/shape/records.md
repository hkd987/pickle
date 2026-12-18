# Records: who owns them, how they link, and who may change them

These go in a service's shape file, beside its entities. They are read after the entities,
machines and operations, and pickle check reports what cannot work together. Every problem code
is in [reference.md](reference.md).

## Records that belong to one person

`owned` lists the entities whose records each belong to the person who created them. Here each
person sees only their own todos and digests:

```yaml shape
entities:
  Todo:
    title: text
  Digest:
    open: int

operations:
  rename:
    on: Todo
    input:
      title: text
    changes: [title]
  tally:
    on: Digest
    changes: [open]

jobs:
  countTodos:
    each: Todo
    schedule: "* * * * *"
    into: Digest
    run: tally

owned: [Todo, Digest]
```

- The service keeps each record's owner, the signed-in caller's subject, beside it, and never
  shows it. A request can't set it. Another person's record is not found.
- On Postgres, a row-level security policy on each owned table holds every query to the caller's
  rows, so the database refuses the rest even if a query is wrong.
- A scheduled job over an owned entity runs once for each owner, on that owner's records alone.
  A job on `enters` runs as the owner of the record that moved. What a job stores with `into`
  belongs to that owner.
- No field, feature or operation mentions the owner. A rule about one record holds for every
  owner's records.

pickle refuses ownership that can't work:

```yaml shape wrong owned-public owner-field job-ownership
entities:
  Todo:
    title: text
  Page:
    content: text
  Account:
    owner: text
  Digest:
    open: int

operations:
  peek:
    on: Todo
    output:
      title: text
  tally:
    on: Digest
    changes: [open]

jobs:
  countTodos:
    each: Todo
    schedule: "* * * * *"
    into: Digest
    run: tally

public: [Page, peek]
owned: [Todo, Page, Account]
```

- `Page` needs no sign-in, and a caller who has not signed in owns nothing (`owned-public`). So
  does `peek`, a public operation on an owned entity.
- `Account` has a field named `owner`, which pickle keeps itself (`owner-field`).
- `countTodos` reads owned todos and stores digests that are not owned (`job-ownership`). A job
  must store owned records when it reads owned ones, and records that are not owned when it reads
  ones that are not.

## Links between records

A field whose type is an entity's name links to a record of that entity:

```yaml shape
entities:
  Project:
    name: text
  Member:
    name: text
  Task:
    project: Project
    title: text
    assignee: Member

operations:
  assign:
    on: Task
    input:
      member: Member
    changes: [assignee]
```

- A link holds the linked record's id, a whole number, in a request, in a reply and in the logic.
  In a feature, a link is the id of a record the scenario made.
- Before the service creates a record, it checks that each of its links names a record the caller
  can see, in the same transaction as the write. An operation on a record checks the links in its
  input before its logic runs, and the links it changed before it saves. When a link names no
  record, the reply is 422: `{"error": "link-not-found", "field": "project", "entity": "Project",
  "id": 7}`.
- An entity's list route filters by its links: `GET /tasks?project=3&limit=20` gives that
  project's tasks, a page at a time. Filters combine: `?project=3&assignee=5`.
- Assigning, moving or re-parenting a record is an ordinary operation that takes a link as input
  and lists the link in `changes`.
- The database does not enforce links yet. No route deletes a record, so a linked record does not
  go away through the service.

pickle refuses links it could not check:

```yaml shape wrong link-to-owned filter-clash link-off-record link-in-job
entities:
  Note:
    text: text
  Pin:
    note: Note
  Box:
    label: text
  Shelf:
    after: Box
  Notice:
    box: Box
    text: text

operations:
  weigh:
    input:
      box: Box
    output:
      grams: int
  post:
    on: Notice
    input:
      label: text
    changes: [text]

jobs:
  announce:
    each: Box
    schedule: "0 * * * *"
    into: Notice
    run: post

owned: [Note]
```

- `Pin` is not owned but links to `Note`, which is (`link-to-owned`). Anyone could see which
  private record it names. An owned entity may link to owned and shared entities alike, and only
  its owner's records count as found.
- `Shelf.after` would filter the list of shelves by `?after=`, which paging takes (`filter-clash`).
  So would a link named `limit`.
- `weigh` takes a link but acts on no record, so nothing would check it (`link-off-record`). Add
  `on`. A link in an operation's output is fine.
- `announce` makes `Notice` records, which have a link a job cannot fill in (`link-in-job`). A job
  may read records with links, but its operation may not change one either.

## Roles

`roles` lists the roles a signed-in caller may hold, and `allow` names what needs one of them:

```yaml shape
entities:
  Project:
    name: text
    status: ProjectStatus
  Task:
    project: Project
    title: text
    status: TaskStatus

machines:
  ProjectStatus:
    states: [active, archived]
    transitions: [active -> archived, archived -> active]
  TaskStatus:
    states: [todo, done]
    transitions: [todo -> done, done -> todo]

operations:
  move:
    on: Task
    input:
      to: Project
    changes: [project]

roles: [lead, member]

allow:
  Project: [lead]             # creating a project
  Project.status: [lead]      # moving a project's status
  move: [lead]                # calling move
  Task.status: [lead, member] # moving a task's status
```

- `allow` names an entity (creating one of its records), an operation (calling it), or an entity, a
  dot and one of its machine fields (moving that field). A caller who holds none of the roles gets
  403: `{"error": "forbidden", "message": "This needs the role lead."}`. The service refuses before
  it reads the request.
- What `allow` does not name is open to anyone signed in. Reading and listing records never need a
  role; use `owned` to keep records to the person who made them.
- A role is lowercase letters, digits and underscores. The sign-in gives the caller's roles: the
  identity provider's token lists them in the claim `PICKLE_AUTH_ROLES_CLAIM` names (`roles` when it
  is not set), and `PICKLE_API_TOKENS` writes them as `ada:lead+member=<token>`. A role the shape
  does not list is ignored.
- A feature can check a role: a scenario whose caller holds fewer roles expects the 403, and that
  nothing changed. Put it in the feature of the operation or field the role guards.

pickle refuses roles it could not check:

```yaml shape wrong bad-role duplicate-role unknown-allow unknown-role bad-allow allow-public
entities:
  Task:
    title: text
    status: TaskStatus
  Page:
    title: text

machines:
  TaskStatus:
    states: [todo, done]
    transitions: [todo -> done]

operations:
  rename:
    on: Task
    input:
      title: text
    changes: [title]

public: [Page]

roles: [lead, Admin, lead]

allow:
  Task.title: [lead]
  rename: [owner]
  Task.status: []
  Page: [lead]
```

- `Admin` is not a role name (`bad-role`), and `lead` is listed twice (`duplicate-role`).
- `Task.title` is not a machine field (`unknown-allow`). Changing a field is an operation's work:
  name the operation instead.
- `rename` needs `owner`, which `roles` does not list (`unknown-role`).
- `Task.status` lists no role (`bad-allow`). Leave it out to let anyone signed in move it.
- `Page` needs no sign-in, and a caller who has not signed in holds no roles (`allow-public`).
