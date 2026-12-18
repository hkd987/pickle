# 12. Links between entities, paged lists, roles, and tables a service adopts

Status: accepted. Built in four steps: paging (built), links (built), roles (built), adopted tables (built). Each
step lists what it changed when it lands, under "Built". `examples/team-tracker` uses all four,
and its acceptance test proves them on Postgres.

## Context

The examples so far have entities that stand alone. Real services need four more things:
- One record often points at another: a task belongs to a project, a comment to a task.
- A list must be read a page at a time. The list routes stop at 100 records, and nothing reaches
  the rest.
- Who may do what depends on more than being signed in: a team lead opens projects, a member does
  not. ADR 5 planned roles and left them unbuilt.
- A service often starts next to data that already exists, such as a staff directory kept by
  another system. Today pickle creates every table it uses.

Each needs the shape language, the templates, the runtime and the stores. None of it is code the
model writes.

## Decision

### Paged lists

Every list route takes two query parameters:
- `limit`: how many records, from 1 to 100. It defaults to 100.
- `after`: an id. The page holds only records with greater ids.

The reply is `{ "items": [...], "next": id }`. Pass `next` as `after` to get the next page. It is
`null` when the page is the last one. Records come in id order, the order they were created, so a
record created while a client pages through is seen once, at the end. A `limit` or `after` that is
not a whole number in range answers 400, with a problem naming it. So does any other name the
route does not take, so a misspelt filter never lists every record, and a name given twice.

The store already lists by id with a limit and an `after` id. The runtime gains the query
parameters, `RouteRequest.query`, and the list route template reads them.

### Links

A field whose type is an entity's name links to a record of that entity:

```yaml
entities:
  Task:
    project: Project
    title: text
```

- A link holds the linked record's id, a whole number, in the request, in the reply and in the
  logic. It is stored as an integer column.
- Before a record is created or changed, every link it holds must name a record the caller can
  see, checked in the same transaction as the write. When one does not, the reply is 422,
  `{ "error": "link-not-found", "field": "project", "entity": "Project", "id": 7 }`. The same
  check runs on an operation's input links, before the logic.
- A link may be an operation's input and may be in its `changes`, so assigning a task to someone is
  an ordinary operation.
- The list route of an entity with links takes the link's name as a filter: `GET /tasks?project=3`
  lists that project's tasks, paged like any list.
- An entity that is not owned may not link to one that is (`link-to-owned`). Everyone could
  otherwise see which private record it points at.
- A link may not be named `limit` or `after` (`filter-clash`), the names paging takes.
- An operation on no entity may not take a link (`link-off-record`). Its route has no transaction
  to check the link in, and a link it only passed to its logic would be a number nobody checked.
- A job's `into` entity may not have links, and the operation a job runs may not change one
  (`link-in-job`). A job makes those records from initial values, and a link has none; a job has
  no caller to answer 422 to when a link names nothing.

The database does not enforce links yet. No route deletes a record, so a linked record does not
go away through the service. A foreign key would also have to cope with a link column added to a
table that already has rows, which have nothing to link to.

### Roles

```yaml
roles: [lead, member]
allow:
  Project: [lead]
  closeProject: [lead]
  Task.status: [lead, member]
```

- `roles` lists the roles the service knows.
- `allow` names what needs a role, and which roles may do it:
  - an entity's name means creating one;
  - an operation's name means calling it;
  - an entity's name, a dot and a machine field's name means moving that field.
- What `allow` does not name stays open to every signed-in caller. Reading and listing are never
  limited by role. Ownership already decides whose records a caller sees.
- A caller without one of the roles gets 403,
  `{ "error": "forbidden", "message": "This needs the role lead." }`.
- `allow` may not name a public operation, an entity that is not declared, or a role `roles` does
  not list.
- `Principal` gains `roles`. The token adapter reads them from `PICKLE_API_TOKENS`, as
  `name:lead+member=token`. The identity-provider adapter reads the `roles` claim, or the claim
  `PICKLE_AUTH_ROLES_CLAIM` names. That claim is a list of names or one text of names separated by
  spaces. A role the shape does not list is ignored.
- Scenarios sign in with roles through the testing world, so a rule such as "only a lead may close
  a project" is checked like any other.

### Adopted tables

```yaml
tables:
  Member:
    table: staff
    columns: { name: full_name, email: email_address }
```

- `tables` maps an entity to a table that already exists, and its fields to that table's columns. A
  field it does not map keeps its own name as its column. Two fields in one column, a field in the
  `id` column, and two entities in one table are refused (`column-clash`, `table-clash`).
- `migrate` never creates, alters or secures an adopted table. It checks that the table exists, that
  its `id` column holds whole numbers and fills itself in, that each field has a column of its kind
  that never holds null, and that every other column fills itself in or may hold null. It refuses
  to start with a message that names everything in the way.
- An owned entity cannot be adopted (`owned-adopted`): pickle would have to add an owner column to
  a table it does not own.
- The store maps fields to columns. It selects only the columns the entity uses, named as its
  fields, and writes through them, so generated code and the codec see field names only and the
  templates did not change for it.

## Built

### Step 1: paged lists

- **Runtime.** `RouteRequest.query` holds the URL's query parameters; the pipeline answers 400
  when a name comes twice. `readList(query, filters, problems)` reads `limit`, `after` and each
  link filter, and refuses any other name. `nextAfter(rows, limit)` gives the reply's `next`.
- **Stores.** `find` takes `after`, like `list`, so a filtered list pages too. The conformance
  suite checks it on SQLite and on Postgres, under owner scope.
- **Template.** The list route reads one row more than the limit. When that row exists, the page
  is not the last, with no count of the table. It calls `find` with an empty filter until links
  add one, so the template changes once.
- **Contract.** A list route's summary names `limit` and `after`, and its reply names `next`.
- **Acceptance.** The todo example's tests page through 150 todos on Postgres
  ([acceptance](../acceptance.md#what-paging-found)).

### Step 2: links

- **Shape.** A field type that names an entity reads as an `int` scalar with `link` set to that
  entity, so a link is a number everywhere the model sees one, and no switch over field types
  changed. `linkProblems` refuses `link-to-owned`, `filter-clash`, `link-off-record` and
  `link-in-job`, in that order, after the shape's other problems.
- **Runtime.** `missingLink(tx, links)` reads each linked record in the writing transaction and
  answers with the first that is missing, as 422 `link-not-found`. A store scoped to an owner
  finds only that owner's records, so an owned task cannot link to another person's project.
- **Templates.** A create route with links runs in a transaction: it checks its links, then
  inserts. An operation route checks the links in its input after it loads the record and before
  the logic runs, and the links it changed after the transition checks and before it saves. The
  list route passes the entity's links to `readList` as its filters. Each routes file imports
  `missingLink` only when it uses it.
- **Contract.** A link's type reads "id of a Project". Each route that can refuse a link says so,
  and a list's summary names each filter.
- **Acceptance.** `examples/team-tracker` (projects, members, tasks and comments) proves the
  links on Postgres ([acceptance](../acceptance.md#what-links-found)).

### Step 3: roles

- **Shape.** `readRoles` reads `roles` and `allow` after the links are checked, and gives each
  entity `createRoles` and `moveRoles` and each operation `roles`, left out where no role is
  needed. It refuses `bad-roles`, `bad-role`, `duplicate-role`, `bad-allow`, `unknown-allow`,
  `unknown-role` and `allow-public`. A role is a state name: lowercase letters, digits and
  underscores. Reading and listing never need a role, so `allow` has no way to name them.
- **Runtime.** A route's policy may list roles. The pipeline refuses a caller who holds none of
  them with 403 `forbidden` before it reads the body, after the 401 for a caller who has not
  signed in. The token adapter reads `name:lead+member=token`, and the identity-provider adapter
  reads the claim `PICKLE_AUTH_ROLES_CLAIM` names, as a list or as names separated by white space.
- **Templates.** `routePolicy` takes the roles a route needs. The create route uses the entity's
  `createRoles`, a transition route the roles for its field, and an operation's route its `roles`.
- **Contract.** A route that needs roles carries `roles` in `contract.json`, and its line in
  `contract.md` says `Roles: lead, member; 403 {"error": "forbidden"} for a caller who holds none of
  them.` The preamble did not change, so a service with no roles keeps the contract text its cached
  steps were written against.
- **Scenarios.** The testing world's `requestWithRoles` calls the service holding only some roles.
  The harness reads the roles from `contract.json` and issues a token for every set of them.
- **Acceptance.** `examples/team-tracker` gives leads alone the right to start or archive a project
  and to move a task to another project, and lets leads and members move a task along. Its
  acceptance test signs callers in through an identity provider with a `groups` claim and proves
  each refusal on Postgres ([acceptance](../acceptance.md#what-roles-found)).

### Step 4: adopted tables

- **Shape.** `readTables` reads `tables` after the roles, against the entities, and gives each it
  maps `adopts`: the table and the columns of the fields named otherwise. It refuses `bad-tables`,
  `unknown-tables`, `bad-table`, `unknown-column`, `bad-column`, `column-clash`, `table-clash` and
  `owned-adopted`. Two names are the same when they differ only in the case of ASCII letters, since
  SQLite ignores it.
- **Template.** The schema file writes `adopts` on the table and `column` on each field mapped to a
  column of another name. No other template changed.
- **Stores.** `TableSpec.adopts` and `ColumnSpec.column` tell both stores where the records are.
  They select the id and the mapped columns, named as fields, and write through them; a column the
  spec does not name can be neither matched nor written. `migrate` checks the table and refuses
  with every problem in one message; on Postgres the reduced role is granted the id's sequence.
- **Runtime.** `serve` logs `migrate-failed` and exits 1 when the store cannot hold the records.
- **Scenarios.** The harness migrates a stand-in for each adopted table, with the columns the
  service uses, before the service's own tables.
- **Acceptance.** `examples/team-tracker` keeps members in a `staff` table made by hand, with rows
  already in it, and proves reads, writes, links and the refusal on Postgres
  ([acceptance](../acceptance.md#what-adopting-a-table-found)).

## Consequences

- Each list reply gains `next`. A client that reads only `items` keeps working, as the examples'
  acceptance tests did, but it sees only the first page.
- Templates do all of it. The model still writes logic, rule trees and step definitions only, and
  a link is a number to it.
- An adopted table's columns must hold their field's kind, and its id must be a whole number. A
  table keyed by a UUID cannot be adopted yet. (A nullable column was refused too, until optional
  fields, `email?: text`, let one hold null.)
- Records shared by a group, and roles that depend on the record (a lead of this project only), are
  not part of this decision. Group ownership is the next step for both.
