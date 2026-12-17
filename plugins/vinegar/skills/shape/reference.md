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
| `name-clash`             | two things with one name, such as an entity and a machine                       |
| `empty-entity`           | an entity with no fields                                                        |
| `bad-fields`             | fields that are not a mapping of names to types                                 |
| `duplicate-field`        | one name used twice                                                             |
| `bad-type`               | a type that is not text                                                         |
| `unknown-type`           | a type that is not a scalar, json, a machine or a declared type                 |
| `list-in-record`         | a list in an entity's or operation's fields; lists are for function signatures  |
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
| `not-a-library`          | a library with entities or operations                                          |
| `empty-library`          | a library with no functions                                                     |
| `functions-in-service`   | a service with functions; set `"kind": "library"` in pickle.json                |
| `types-in-service`       | a service with declared types; set `"kind": "library"` in pickle.json           |
