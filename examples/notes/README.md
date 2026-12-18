# notes: a library with workflows and a command line

A small library that keeps an index of a folder of Markdown notes. It shows how a library reaches
the outside world: through a **port** that the code importing the library provides, and
**workflows** that call it. Everything else stays pure.

## The shape

`shape.yaml` declares:

- the port `files`, with three methods: `list` (the names in a folder), `readText` (a file's text,
  or nothing when there is no such file: `output?`) and `writeText` (no output);
- the port `terminal`, with one method, `show`, for what a command shows;
- two pure functions, `noteTitle` and `noteTags`, which read a note's title and tags from its text;
- two workflows, `indexNotes` and `writeIndex`, which list `ports: [files]`;
- two more workflows, `indexCommand` and `listCommand`, which the command line runs;
- the record `Note`;
- the command line `notes`, with the commands `index` and `list`.

A function becomes a workflow by listing ports. A workflow may use pure functions, and workflows
whose ports it has too: `indexNotes` uses `noteTitle` and `noteTags`, and `writeIndex` uses
`indexNotes`. A pure function may not use a workflow, so it stays pure and keeps its property checks.

## How the feature files connect

Each feature file is about one part of the shape, and its rules name what they are about:

| Feature file                 | Rules                                         | About        |
| ---------------------------- | --------------------------------------------- | ------------ |
| `features/titles.feature`    | `title-from-heading`                          | `noteTitle`  |
| `features/tags.feature`      | `tags-in-order`                               | `noteTags`   |
| `features/index.feature`     | `index-lists-notes`, `index-writes-nothing`   | `indexNotes` |
| `features/index-file.feature`| `index-file`                                  | `writeIndex` |
| `features/commands.feature`  | `index-command`, `list-command`               | `indexCommand`, `listCommand` |

The rules build on each other the way the functions do. `index-lists-notes` says a note's title
and tags "are those of the text that reading its path answers": it leans on the title and tag rules
instead of repeating them, and the generated `indexNotes` calls `noteTitle` and `noteTags`. In the
same way `index-file` writes "the folder's index", the result of `indexNotes`.

The pure functions' scenarios call them directly. The workflows' scenarios run them on **fake
ports**: a step says what the fake `files` port answers (`Given the folder "notes" lists "a.md"`,
`And reading "notes/a.md" answers: ...`), runs the workflow, and checks its result and the calls it
made (`Then the files read are ...`, `Then no file is written`). Each feature's step definitions see
only the functions its rules name, and only the ports those list.

## Using the library

The built library exports `indexNotes(ports, dir)` and `writeIndex(ports, dir)`, and the types
`Files` and `Ports`. An app gives it real files:

```ts
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { writeIndex } from './notes/src/index.ts';

const files = {
  list: async (dir: string) => (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name),
  readText: (path: string) => readFile(path, 'utf8').catch(() => undefined),
  writeText: (path: string, content: string) => writeFile(path, content),
};
await writeIndex({ files }, 'notes');
```

## Running it as a command

The shape file's `command` turns the library into a command line as well:

```yaml
command:
  name: notes
  summary: keeps an index of a folder of Markdown notes.
  commands:
    index:
      help: Write the folder's index.md
      runs: indexCommand
      options:
        dir: <folder>
        dryRun: flag
```

Each command runs one workflow. The workflow's parameters are the command's options, in order and
with the same names: a `flag` is a `bool`, and an option with a placeholder such as `<folder>` is
`text`. On the command line they are `--dry-run` and `--dir notes`. A flag left out is false, and an
option left out is empty text, so `indexCommand` treats an empty folder as the current one. The
workflow's result is the exit code, and it shows what it did through the `terminal` port.

pickle writes `src/command.ts` from this with a template, not the model. It reads the arguments,
writes the help for `notes help`, refuses an unknown command or option with exit code 2, and runs
the command's workflow. Its `runCommandLine(argv, bind, io)` asks `bind` for the ports of each
call, so the code that runs the command line chooses the adapters. A bin file of a few lines does
it:

```ts
import { runCommandLine } from './notes/src/index.ts';

const terminal = { show: async (text: string) => { process.stdout.write(`${text}\n`); } };
process.exitCode = await runCommandLine(
  process.argv.slice(2),
  async () => ({ ok: true, value: { files, terminal } }),
  { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) },
);
```

The scenarios in `features/commands.feature` run the command line the same way, with
`world.command(['index', '--dir', 'notes'])`, on fake ports.

`packages/e2e/test/notes-acceptance.test.ts` does all of this against real folders, by hand and
without the model-written steps, to prove the library does what its features say. It runs the
command line as a process, as a shell would.
