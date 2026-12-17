# 9. Workflows: library functions that call ports

Status: accepted

## Context

Rung 4 moves pickle's compiler into its own spec. Rung 4a moved every decision the compiler makes
into library functions. What is left is the code that reads files, asks a model, runs the gates
and writes the build: a loop of calls to ports with decisions between them. A library cannot say
that yet. Its functions are pure and synchronous, and a lint keeps them that way.

Users need the same thing. A library that reads a folder of notes and writes an index, or a
client that calls an API and retries, is a few decisions joined by calls to the outside world.
Without workflows, users write that part by hand and only the decisions get rules and checks.

Three rules constrain the design. The model keeps to its three outputs (ADR 2), so a workflow's
body must be logic the model writes like any other. A release build calls no model (ADR 3), so
everything else a workflow needs comes from templates. And generated code reaches the outside
world only through ports (ADR 1), so a workflow may call only the ports it declares.

## Decision

**A workflow is a function with ports.** A library's shape file may declare `ports`, each a set of
methods. A function that lists `ports` is a workflow. It is asynchronous, it receives those ports
as its first argument, and it may call their methods and the functions it uses.

```yaml
ports:
  files:
    readText:
      input: { path: text }
      output?: text          # output? : the method may answer nothing
    writeText:
      input: { path: text, content: text }
                             # no output: the method answers nothing
    list:
      input: { dir: text }
      output: text[]
functions:
  noteTitle:
    input: { source: text }
    output: text
  indexNotes:
    input: { dir: text }
    output: IndexReport
    ports: [files]
    uses: [noteTitle]
```

**Port methods.** A port's name is in camelCase, and so are its methods' names. A method's input
maps parameter names to types, in order, as a function's does. Its `output` is a type. Written
`output?`, the method may answer nothing. With no output, the method answers nothing. Every
method is asynchronous: a workflow awaits each call. Ports are a library's only.

**What a workflow may use.** A function without ports may use only functions without ports, so
pure functions stay pure and keep their property checks. A workflow may use any function without
ports, and a workflow whose ports it has too.

**The generated code.**
- The types module declares an interface for each port, named after the port in PascalCase, whose
  methods return promises, and an interface `Ports` with every port as a field.
- A workflow's logic file is `export async function name(ports: Pick<T.Ports, 'files'>, ...)`
  returning a promise of its output. Its body is written by the model and checked by the gates.
- The library exports workflows as it exports functions, and the types of their ports.
- The logic lint holds a workflow to the same rules as a function, but lets it await: no imports
  but the types module and its siblings, no globals that reach the outside world, no `try`, no
  `throw`. A port that can fail says so in its output, with a `result`.

**Checks.** A workflow's output depends on what its ports answer, so no property check can draw
its inputs. Its rules are checked by scenarios alone. A rule tree about a workflow has no pattern,
and the build writes no check file for it.

**Scenarios.** Step definitions drive a workflow through the World, with fake ports that the
testkit builds from the port declarations:
- `world.answer(port, method, output, args?)` gives what a method answers: for exactly these
  arguments, or for any call when there are none. An answer for exactly the arguments comes before
  an answer for any call. Answers for the same call are given in order, and the last one again
  for every later call. An answer that does not fit the method's output is a broken test.
- `world.run(workflow, args)` runs a workflow with the scenario's fakes and returns its result.
- `world.calls(port, method)` gives the arguments of each call so far, in order.

A method with no output answers nothing; one whose output may be left out answers nothing unless
given an answer. A call to any other method with no answer is a broken test, and the scenario
says which call it was.

**Cache keys.** A workflow's reads include each port it declares, so changing a port writes its
workflows again.

## Consequences

- The compiler's own ports (`packages/ports`) become declarations in `spec/pickle/shape.yaml`,
  and its loop becomes workflows. The hand-written adapters implement the generated interfaces.
  Ports whose methods are synchronous today (the Gherkin parser, the data parser, the hash, the
  lints) become asynchronous. The cost is an `await` per call.
- A port is declared once and can be faked in any scenario, so a workflow's rules can say what it
  writes, what it asks and in what order, and the scenarios can check each.
- Services keep the adapters of ADR 8. A service operation does not call ports.
- Not decided here: synchronous methods, methods that stream, and a timeout or retry policy. A
  workflow that needs time takes a clock port.
