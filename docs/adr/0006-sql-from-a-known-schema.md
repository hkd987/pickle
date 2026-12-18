# 6. SQL from a known schema: imported, declared, compiled by templates

Status: proposed, and partly built. Pulling the schema (`pickle schema`, ADR 14), mapping
entities onto tables (`tables:` in the shape, ADR 12), checking the mapping when a service starts,
and never changing an adopted table are built. The query language and the queries behind a port
are not.

## Context

When this was written, pickle owned its storage. The shape's entities became tables, templates
wrote every statement, and `packages/profile-bun-service` ran them on SQLite, adding a column when
an entity gained a field. No model writes SQL, and that has not changed.

Many users already have a database. They want a service over its tables, and they want queries
beyond "get one by id" and "list". If pickle knows the database and can read its schema, can it
write the SQL?

It can, as long as two things hold. A build must not depend on a live database: a release build
reads only committed files. And the model keeps to its three outputs, so SQL comes from templates,
not from a model.

## Decision

**Import the schema once, and commit it.** `pickle schema pull --dir <project>` reads the live
schema through a database adapter (SQLite's `PRAGMA table_info`, Postgres' `information_schema`)
and writes `schema.lock.json`: tables, columns, types, nullability, keys and indexes. Builds read
only that file. Pulling again is a reviewed change, like a cache update. (Built for Postgres as
`pickle schema`, without indexes: see [ADR 0014](0014-brownfield-from-a-running-service.md).)

**Map entities onto tables in the shape.** `table: orders` on an entity, and `column: total_cents`
on a field whose column has another name. `pickle check` compares each mapping with the snapshot:
the column exists, its type can hold the field (money needs an integer or an exact decimal), and a
column that is NOT NULL with no default is a field. Each problem is a code, like any other.

**Declare queries in a small closed language.** A query names an entity, filters on fields by
equality and ranges, joins only along declared foreign keys, and has an order and a limit:

```text
queries:
  openCartsOf:
    from: Cart
    where: { status: open, owner: caller }
    order: [id desc]
    limit: 50
```

Templates compile each query to parameterized SQL for the project's dialect, so values never
become SQL text. `pickle check` proves each query against the snapshot, and rules can name a
query's results like any other input.

**Check for drift at start.** A service compares the live schema with its snapshot when it starts
and refuses to serve on a difference that matters: a missing table or column, or a type that can
no longer hold a field.

**Never migrate a database pickle does not own.** When pickle created the tables, it keeps
migrating them, additively as today; a destructive change needs a declaration in the shape. When
the schema was pulled, pickle reads and writes rows but never changes tables.

**Anything the closed language cannot say goes behind a port.** A report with window functions is
a hand-written module that implements a declared query's signature, with scenarios that run it
against a test database. This is the same route as `externals` in version 2.

## Consequences

- Release builds stay offline and reproducible: the snapshot is an input like the shape.
- SQL injection is ruled out by construction, since only templates write SQL and every value is a
  parameter.
- The closed language covers lists, filters and lookups. Aggregates beyond count and sum, and
  arbitrary joins, need a hand-written module. That is deliberate: the model writing SQL would be a
  fourth output, with no deterministic gate that could prove it safe.
- Each new dialect is a database adapter and a set of templates, tested once.
