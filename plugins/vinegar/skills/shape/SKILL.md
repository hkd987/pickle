---
name: shape
description: Write or fix the shape file (shape.yaml) of a pickle project, which declares a service's entities, state machines and operations, or a library's functions and types. Use when a pickle project needs new data, a new operation or function, a state machine, or declared types, or when pickle check reports a problem in the shape file.
---

# Writing a pickle shape file

The shape file says what exists: the data a service keeps and the operations it offers, or the
functions a library exports and the types they use. Pickle writes everything that follows from it
with templates, never with a model: the types, the storage, the routes, the input checks. The
feature files then say how the operations and functions behave (see the `features` skill).

After each change, run `pickle check --dir <project>`, or from a pickle checkout
`bun run pickle check --dir <project>`, and fix every error it lists.

`pickle.json` says which kind of project it is: `"kind": "service"`, the default, or
`"kind": "library"`.

## A service

```yaml shape
entities:
  Cart:
    total: money
    status: CartStatus

machines:
  CartStatus:
    states: [open, paid, cancelled]
    transitions:
      - open -> paid
      - open -> cancelled

operations:
  applyCoupon:
    on: Cart
    input:
      percent: int
    changes: [total]
  splitBill:
    input:
      total: money
      people: int
    output:
      share: money

public: [splitBill]
```

- **Entities** are records the service stores. Name them in PascalCase. Each field is `money`, `int`,
  `text`, `bool` or the name of a machine. Money is a whole number of cents wherever it is sent or
  stored, and features write it as `50.00`. An entity needs at least one field.
- **Ranges.** A service refuses money beyond 9,999,999,999,999 cents ($99,999,999,999.99) either
  way from zero, an `int` beyond 999,999,999,999,999, and text in a request longer than 10,000
  characters. pickle's checks try values across the whole range, ends included, so a rule whose
  result could leave the range fails its check until an `Assumes:` line bounds its inputs.
- **Machines** are the states a field moves through. States are lowercase words joined by
  underscores, and the first state is where every new record starts. Each transition reads
  `from -> to`. `requires` maps a state to the states that must come before it.
- **Operations** are named in camelCase.
  - `on` names the entity it acts on: it reads one record, and may change it.
  - `input` lists the fields a caller sends.
  - `changes` lists the fields of its entity that it may change.
  - `output` lists what it gives back besides the record.
  - An operation must change a field or give an output. One with no `on` acts on no stored record,
    so it may not list `changes`.
- **public** lists the entities and operations that need no sign-in. Everything else needs a signed-in
  caller.

From this shape, pickle writes these routes: `POST /carts`, `GET /carts`, `GET /carts/:id`,
`POST /carts/:id/status` to move a machine field, `POST /carts/:id/apply-coupon`, and
`POST /operations/split-bill`. After a build, `.pickle/build/app/contract.md` describes every route,
body and reply.

## A library

```yaml shape library
functions:
  area:
    input:
      figure: Figure
    output: int
  describe:
    input:
      figure: Figure
      unit: Unit
    output: text
    uses: [area]
  parseFigures:
    input:
      source: text
    output: result<Figure[], text>

types:
  Unit: [metres, feet]
  Square:
    side: int
  Figure:
    union:
      square: Square
      rect: { width: int, height: int }
      dot: {}
  Drawing:
    title: text
    figures: Figure[]
    note?: text
```

- **Functions** are named in camelCase. `input` maps parameter names to types, in order, and
  `output` is the result's type. `uses` lists the other functions it may call. `internal: true`
  keeps a function out of the library's exports.
- **Types** are:
  - a scalar: `text`, `int`, `money` or `bool`;
  - `json`, any JSON value;
  - a machine, or a type declared under `types:`;
  - `result<value, error>`, a value or the reason there is none;
  - a list of any of these, such as `Figure[]`.
- **Declared types** are named in PascalCase:
  - an **enum** is a list of values;
  - a **record** maps field names to types, and a field written `name?` may be left out;
  - a **union** is `{ union: ... }`, whose variants each list their own fields (`{}` for none), or
    name a declared record. A value of a union carries its variant's name in its `kind` field.
- A type may contain itself, as long as it has a finite value: every cycle must pass through an
  optional field, a list, or a union with a variant that leaves it.

## Limits today

- A service has no functions or declared types, and a library has no entities or operations.
- Lists, records and unions appear only in a library's function signatures and declared types. An
  entity's or operation's fields are scalars and machines.
- `externals`, declaring another system by contract, arrives in version 2.
- Some names are taken: JavaScript keywords; words the generated code uses itself, such as `id`,
  `type`, `input`, `output`, `body` and `row`; the function names `check`, `calls`, `ok`,
  `err`, `isObject` and `isJsonArray`; and the type names `Json`, `JsonObject`, `Money` and `Result`.
  The full list is in [reference.md](reference.md).

Every problem code is in [reference.md](reference.md).
