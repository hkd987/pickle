# Shape files: reference

## Taken names

A name that generated code uses as a variable, column or function may not be a JavaScript keyword,
nor one of these words, in any letter case:

<!-- reserved words -->
id, input, output, result, error, type, class, function, return, default, new, delete, import,
export, const, let, var, this, null, undefined, true, false, void, typeof, problems, source, row,
rows, body, fields, record, request, raw, ports, tx, unmet, broken, updated, items
<!-- end -->

A function may not be named `check`, `calls`, `ok`, `err`, `isObject` or `isJsonArray`, which the
generated library uses itself. A parameter may not share a name with its function or with a
function it uses. A declared type may not be named `Json`, `JsonObject`, `Money` or `Result`. A
declared type's fields may be keywords, since they are only read as properties.

An entity may not be named `CheckField`, `CheckReply`, `CheckType`, `ClientFetch`, `ClientOptions`,
`ClientPage`, `ClientReply`, `Promise`, `ReturnType` or `ServiceClient`, which a service's typed
client uses itself. The client gives each call a name in a group, and no two calls may share one: an entity's calls are `create`, `list`,
`get`, and `move` with each machine field that callers may move (`moveStatus`), grouped by the
entity (`tasks`), and an operation on an entity joins that group under its own name. An operation
with no `on` is in the group `operations`.

## Problems

`pickle check` prints each problem with the shape file's name. Any error in the shape file stops the
build.

| code                     | what it means, and what to do                                                   |
| ------------------------ | ------------------------------------------------------------------------------- |
| `bad-shape`              | the file is not a mapping; it must map entities, machines, operations and so on |
| `unknown-key`            | a key pickle does not know, at the top level or in a section; check its spelling |
| `externals-unsupported`  | `externals` arrives in version 2; remove it                                      |
| `bad-name`               | a name not in its form: PascalCase for entities, machines and types, camelCase for fields, operations, functions and parameters |
| `reserved-name`          | a taken name; choose another                                                    |
| `name-clash`             | two things with one name, such as an entity and a machine, or an entity with a name the typed client uses |
| `empty-entity`           | an entity with no fields                                                        |
| `bad-fields`             | fields that are not a mapping of names to types                                 |
| `duplicate-field`        | one name used twice                                                             |
| `bad-type`               | a type that is not text                                                         |
| `unknown-type`           | a type that is not a scalar, json, a machine, an entity or a declared type      |
| `list-in-record`         | a list in an entity's or operation's fields; lists are for function signatures  |
| `never-null`             | a `?` on a machine field or a link, which always holds a value                  |
| `optional-in-operation`  | a `?` on a field of an operation's input or output; only an entity's fields may hold null |
| `changes-optional`       | an operation that changes a field that may hold null, which no operation may do yet |
| `bad-result`             | a `result<...>` without exactly two types                                       |
| `bad-machine`            | a machine that is not a mapping of states and transitions                       |
| `bad-states`             | a machine with no states                                                        |
| `bad-state`              | a state that is not lowercase words joined by underscores                       |
| `duplicate-state`        | a state listed twice                                                            |
| `bad-transitions`        | transitions that are not a list                                                 |
| `bad-transition`         | a transition that does not read `from -> to`                                    |
| `unknown-state`          | a transition or requirement naming a state the machine does not list           |
| `self-transition`        | a transition from a state to itself                                             |
| `duplicate-transition`   | a transition listed twice                                                       |
| `bad-requires`           | `requires` that does not map a state to the states that must come before it     |
| `bad-operation`          | an operation that is not a mapping                                              |
| `unknown-entity`         | an operation's `on` that names no entity                                        |
| `bad-changes`            | `changes` that is not a list of field names                                     |
| `changes-without-entity` | `changes` on an operation with no `on`                                          |
| `bad-refuses`            | `refuses` that is not a list of reasons                                         |
| `duplicate-reason`       | one reason listed twice under `refuses`                                         |
| `refused-field`          | an operation that may refuse, and changes or gives back a field named `refused` |
| `bad-reads`              | `reads` that is not a list of link names                                        |
| `unknown-read`           | a name in `reads` that is not a link of the operation's entity or of its input   |
| `duplicate-read`         | one link listed twice under `reads`                                             |
| `unknown-field`          | a change that names a field the entity does not have                            |
| `no-output`              | an operation that changes nothing and gives nothing, or a function with no output |
| `bad-function`           | a function that is not a mapping                                                |
| `bad-uses`               | `uses` that is not a list of function names                                     |
| `bad-internal`           | `internal` that is not true or false                                            |
| `uses-itself`            | a function listing itself in `uses`; it may call itself without that            |
| `unknown-function`       | `uses` naming no declared function                                              |
| `duplicate-use`          | a function listed twice in `uses`                                               |
| `bad-types`              | a `types` section that is not a mapping                                         |
| `bad-type-decl`          | a declared type that is not a list (an enum), a mapping (a record) or `{ union: ... }` |
| `bad-enum`               | an enum with no values, or an empty value                                       |
| `duplicate-value`        | an enum value listed twice                                                      |
| `empty-type`             | a record with no fields                                                         |
| `bad-union`              | a union with no variants, or a variant that is neither fields nor a declared record |
| `kind-field`             | a field called `kind` in a union's variant, where `kind` names the variant      |
| `kind-clash`             | one record named by variants of different names                                 |
| `no-finite-value`        | a type that always contains itself; make a field optional or a list, or give the union a variant without it |
| `bad-public`             | `public` that is not a list of names                                            |
| `unknown-public`         | `public` naming no entity or operation                                          |
| `bad-owned`              | `owned` that is not a list of names                                             |
| `unknown-owned`          | `owned` naming no entity                                                        |
| `owned-public`           | an owned entity that needs no sign-in, or a public operation on one             |
| `owner-field`            | a field named `owner` on an owned entity                                        |
| `job-ownership`          | a job that reads owned records and stores records that are not, or the reverse  |
| `link-to-owned`          | an entity that is not owned linking to one that is; own both, or link the other way |
| `filter-clash`           | a link named `limit` or `after`, which would filter its list by a name paging takes |
| `link-off-record`        | a link in the input of an operation with no `on`; nothing would check it        |
| `link-in-job`            | a job that makes records with links, or runs an operation that changes a link   |
| `bad-roles`              | `roles` that is not a list of names                                             |
| `bad-role`               | a role that is not lowercase letters, digits and underscores                    |
| `duplicate-role`         | a role listed twice under `roles`                                               |
| `bad-allow`              | `allow` that is not a mapping; an entity or operation with no role; roles for a field that is not a machine field; a link |
| `never-moves`            | `allow` closing a field (`Task.status: []`) no operation changes                |
| `unknown-allow`          | `allow` naming no entity, operation or entity's field (`Task.status`)           |
| `unknown-role`           | `allow` giving a role that `roles` does not list                                |
| `allow-public`           | `allow` naming something that needs no sign-in                                  |
| `bad-tables`             | `tables` that is not a mapping                                                  |
| `unknown-tables`         | `tables` naming something that is not an entity                                 |
| `bad-table`              | an entry in `tables` without a valid `table`, or with keys other than `columns` |
| `unknown-column`         | `columns` naming something that is not a field of the entity                    |
| `bad-column`             | a column that is not letters, digits and underscores, starting with no digit    |
| `column-clash`           | two fields in one column, or a field in the `id` column                         |
| `table-clash`            | two entities in one table, adopted or made by the service                       |
| `owned-adopted`          | an owned entity in `tables`; the service cannot add an owner column             |
| `bad-limits`             | `limits` that is not a mapping                                                  |
| `unknown-limit`          | a name in `limits` that is not an entity, a dot and one of its links            |
| `bad-limit`              | a limit without a whole `atMost` from 1 to 10000, or whose `while` is not one field and a list of states |
| `unknown-while`          | a `while` field that is not a machine field of the entity, or a state its machine does not have |
| `owned-limit`            | a limit on an owned entity; each caller sees only their own records             |
| `limit-in-job`           | a job whose operation moves a machine field a limit counts by                   |
| `bad-field-map`          | `fields` that is not a mapping                                                  |
| `unknown-setting`        | a name in `fields` that is not an entity or a declared record, a dot and one of its fields |
| `unsettable-field`       | a machine field or a link in `fields`; a field `allow` closes, or a declared record's, that gives more than `limit` |
| `bad-setting`            | a setting with a key its field's type does not take, a value of the wrong type, or a `limit` outside its type's range |
| `setting-clash`          | `atLeast` above `atMost`, or a `default` the setting's own checks refuse        |
| `check-on-changed`       | a setting that checks a field an operation changes; an operation's result is not checked yet |
| `not-a-library`          | a library with entities or operations                                          |
| `empty-library`          | a library with no functions                                                     |
| `functions-in-service`   | a service with functions; set `"kind": "library"` in pickle.json                |
| `types-in-service`       | a service with declared types; set `"kind": "library"` in pickle.json           |
| `ports-in-service`       | a service with ports; set `"kind": "library"` in pickle.json                    |
| `bad-ports`              | a `ports` section that does not map port names to methods, or a function's `ports` that is not a list of port names |
| `bad-port`               | a port that does not map method names to methods                                |
| `empty-port`             | a port with no methods                                                          |
| `bad-method`             | a method that is not a mapping of its `input` and its `output`                  |
| `two-outputs`            | a method with both `output` and `output?`; keep one                             |
| `unknown-port`           | a function's `ports` naming no declared port                                    |
| `duplicate-port`         | a port listed twice in a function's `ports`                                     |
| `uses-workflow`          | a function with no ports that uses a workflow; give it the ports the workflow needs |
| `missing-port`           | a workflow that uses another workflow without listing every port that one lists |
| `bad-jobs`               | a `jobs` section that does not map job names to jobs                            |
| `bad-job`                | a job that is not a mapping of `each`, `schedule` or `enters`, and `run`        |
| `missing-each`           | a job with no `each`, the entity whose records it reads                         |
| `bad-trigger`            | a job with both `schedule` and `enters`, or neither                             |
| `bad-schedule`           | a `schedule` that is not a cron expression, such as `"0 * * * *"`               |
| `bad-enters`             | `enters` that does not map one machine field to one of its states, such as `{status: done}` |
| `not-a-machine-field`    | `enters` naming a field that is not a machine field of the entity               |
| `unknown-operation`      | a job's `run` naming no declared operation                                      |
| `same-entity`            | a job whose `into` names the entity it reads; it makes a record of another      |
| `job-mismatch`           | a job whose operation does not fit it; the message says how                     |
| `command-in-service`     | a service with a `command`; a service runs with `serve` and `run`, so take it out |
| `bad-command-line`       | a `command` without a name in kebab case, a summary and at least one command     |
| `bad-command`            | a command not named in kebab case, named `help`, or without `help` and `runs`    |
| `bad-option`             | an option that is neither `flag` nor a placeholder such as `<folder>`            |
| `command-mismatch`       | a command whose workflow does not take its options in order, a flag as `bool` and any other as `text`, or does not give an `int` |
| `file-clash`             | an entity named codec, jobs, operations or routes, whose files would clash with the service's own |
| `call-clash`             | two calls the typed client would name alike, such as an operation `create` on an entity, which has its own `create`; rename the operation |
