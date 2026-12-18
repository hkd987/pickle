# 10. Command lines: a library run as a command

Status: accepted

## Context

Rung 4 ends when pickle builds its own command line. After rung 4b, `packages/cli` is the last
hand-written code with decisions in it: which command was asked for, which options it was given,
what the help says, what a mistake on the command line prints, and which workflow runs. Users
need the same thing. A library of workflows, such as one that indexes a folder of notes, is
useful as a module, and more useful when it can also be run from a shell.

ADR 9 gave libraries workflows over ports. A command is a thin layer over a workflow: it reads
the command line into the workflow's arguments, binds the ports, runs the workflow, and exits
with its result. None of that needs the model.

Services already have a command line of their own (`serve`, `run`, `version`), written by the
runtime. This ADR is about libraries.

## Decision

**A library's shape file may declare a `command`.** It names the command line, says in a line
what it does, may add notes shown after the usage, and lists its commands:

```yaml
command:
  name: notes
  summary: indexes a folder of notes.
  notes:
    - The index is written to index.json in the folder.
  commands:
    index:
      help: Index the notes in a folder
      runs: indexCommand
      options:
        dir: <folder>
        dryRun: flag
```

- A command's name is in kebab case. `help` is taken: every command line has it.
- `runs` names a workflow of the shape. Its parameters are the command's options, in order and
  with the same names. A `flag` is a `bool`; an option with a placeholder such as `<folder>`
  takes a value and is `text`. The workflow gives an `int`, the exit code.
- On the command line, an option is `--` and its name in kebab case: `--dry-run`, `--dir notes`.
  A flag left out is false, and an option with a value left out is empty text.
- A command writes what it shows through the ports of its workflow, like any other output.

A service may not declare a command, and the shape file's other problems are unchanged. The
command line is read into the project, next to the shape, not into the shape. That keeps every
function that reads a shape as it is.

**The generated code.** A library with a command line gets `src/command.ts`, written by a
template (`features/command-files.feature` in `spec/pickle`), and its public module exports it:
- `CommandCall`, a union with one member per command: its name and its options, typed.
- `CommandPorts`, the ports the commands' workflows list, and `CommandBinding`, those ports or a
  reason there are none.
- `commandUsage`, the help text: the name and summary, a usage line for each command and for
  `help`, with the help lines in a column, then the notes.
- `parseCommandLine(argv)`, which gives the call, or the text to show and the exit code: the
  usage and 0 for `help` or `--help`, the usage and 2 for nothing at all, the message and usage
  and 2 for an unknown command, and a message and 2 for an unknown option, an option without its
  value, or any other argument. It is not called `readCommandLine` because pickle's own spec
  already has a function by that name: the one that reads a shape file's `command`.
- `runCommandLine(argv, bind, io)`, which reads the command line, asks `bind` for the ports for
  that call, and runs the command's workflow with them. `bind` may refuse with a message, and the
  command line then exits with 2.

The file imports nothing but the library's own types and workflows. Reading arguments is plain
enough to write out in full, and a library may have no dependencies: `packages/core`, which
pickle's own command line comes from, depends on nothing.

Binding the ports is the project's own code, because it chooses adapters: pickle binds a model
only for a dev build. It gets the whole call, so it can bind differently for each command and
option.

**Scenarios.** `World.command(args)` runs the command line on the scenario's fake ports and gives
its exit code and what the command line itself wrote (`CommandRun`: `exit`, `out` and `err`). What the command writes through its ports
is in `World.calls`, as for any workflow.

## Consequences

- pickle's own `check` and `build` are commands of `spec/pickle`, run by the workflows
  `checkCommand` and `buildCommand` through a `shell` port. What is left in `packages/cli` is the
  binary and the binding: which adapter serves each port, and the model provider for a dev build.
  With no command, `pickle` now writes its help to standard error, and it refuses an option a
  command does not take.
- The help text is written by a template, so its layout is the same for every library.
- The command line is not part of the shape's units, so changing its help or notes asks the
  model for nothing. Changing a command's workflow does, as before.
- Not decided here: positional arguments, short options, and options with defaults. A workflow
  that needs a default treats empty text as the default. An option given twice keeps its last
  value.
- The generated names (`CommandCall`, `parseCommandLine` and the rest) are exported with the
  library's own. A library that declares a function or type of the same name fails the type gate.
