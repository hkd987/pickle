# examples/notes

A small library that keeps an index of a folder of Markdown notes. Pure functions read a note's
title and tags. Workflows reach the folder only through a `files` port, which the code that
imports the library provides. A command line, `notes`, runs two more workflows. Read it to see how
a library reaches the outside world, and how five feature files build on each other.

## Build and run it

Set up the repository first, as the [root README](../../README.md)'s quick start says. Then, from
the repository's root:

```sh
bun run pickle check --dir examples/notes            # find problems; builds nothing, asks no model
bun run pickle build --release --dir examples/notes  # rebuild from the committed cache
```

A release build rebuilds the library from the cache, `.pickle/cache`: the rule trees, logic and
step definitions a model wrote earlier, committed with the project. It asks no model, and writes
the library to `examples/notes/.pickle/build/app`, where `src/index.ts` exports it. The library
imports nothing outside itself. A dev build (`pickle build` without `--release`) asks a model for
anything the cache lacks.

The library exports:
- the functions `noteTitle` and `noteTags`;
- the workflows `indexNotes`, `writeIndex`, `indexCommand` and `listCommand`;
- `runCommandLine` and `parseCommandLine`, which run and read a command line, with their types
  and the help text `commandUsage`;
- the types `Note`, `Files`, `Terminal` and `Ports`.

### Run its command line

The library has no binary of its own. Save these lines as `notes.ts` in the repository's root.
They give the library real files and a terminal, and run its command line. The acceptance test runs
the same code.

```ts
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { runCommandLine } from './examples/notes/.pickle/build/app/src/index.ts';

const files = {
  list: async (dir: string) => (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name),
  readText: (path: string) => readFile(path, 'utf8').catch(() => undefined),
  writeText: (path: string, content: string) => writeFile(path, content),
};
const terminal = {
  show: async (text: string) => {
    process.stdout.write(`${text}\n`);
  },
};
process.exitCode = await runCommandLine(
  process.argv.slice(2),
  async () => ({ ok: true, value: { files, terminal } }),
  { out: (text: string) => process.stdout.write(text), err: (text: string) => process.stderr.write(text) },
);
```

```sh
mkdir my-notes
printf '# Apples\nCrisp. #fruit\n' > my-notes/a.md
printf 'bananas #fruit #yellow\n' > my-notes/b.md
bun notes.ts index --dir my-notes               # Indexed 2 notes in my-notes/index.md.
bun notes.ts list --dir my-notes --tag yellow   # my-notes/b.md: b #fruit #yellow
bun notes.ts help
```

### Call it from your own code

The same `files` object serves the workflows directly. A workflow takes its ports first:

```ts
import { indexNotes, writeIndex } from './examples/notes/.pickle/build/app/src/index.ts';

const index = await indexNotes({ files }, 'my-notes');   // each note's path, title and tags
const written = await writeIndex({ files }, 'my-notes'); // writes my-notes/index.md; the number of notes
```

## How its files connect

```
pickle.json          names the feature files and the shape file, and says it is a library
shape.yaml           the ports, the functions and workflows, the type Note, and the command line
features/*.feature   five files, one for each part of the library
.pickle/cache/       rule trees, logic bodies and step definitions (committed)
```

The shape file, `shape.yaml`, declares every name. A port is an interface the library declares
and the importing code provides. A function that lists ports is a workflow. One that lists none is
pure: it reaches nothing outside the library. A feature file declares nothing. It holds rules, each
a sentence that must hold, and each rule's scenarios: examples that must pass.

| Feature file | Rules | Function | Ports | Uses |
| --- | --- | --- | --- | --- |
| `features/titles.feature` | `title-from-heading` | `noteTitle` | none | none |
| `features/tags.feature` | `tags-in-order` | `noteTags` | none | none |
| `features/index.feature` | `index-lists-notes`, `index-writes-nothing` | `indexNotes` | `files` | `noteTitle`, `noteTags` |
| `features/index-file.feature` | `index-file` | `writeIndex` | `files` | `indexNotes` |
| `features/commands.feature` | `index-command`, `list-command` | `indexCommand`, `listCommand` | `files`, `terminal` | `indexNotes`, `writeIndex` |

That is 7 rules and 21 scenarios. One of them is a Scenario Outline with 5 rows, so 25 run. The
shape file says which function uses which, and which ports each needs:

```yaml
functions:
  indexNotes:
    input: { dir: text }
    output: Note[]
    uses: [noteTitle, noteTags]
    ports: [files]
```

- **Each rule goes to one function.** In a dev build, the model writes a rule tree for each rule:
  the rule restated as a claim that can be checked. The tree names the function. The file a rule is
  in plays no part. The build prints a `read as:` line for each rule.
- **A pure function may use only pure functions.** So it stays pure and keeps its property
  checks: each of its rules is tried on 200 inputs drawn at random, as `pickle.json` sets.
- **A workflow may use pure functions, and workflows whose ports it lists too.** `indexNotes` uses
  `noteTitle` and `noteTags`. `writeIndex` uses `indexNotes`. A workflow's rules are checked by its
  scenarios alone.
- **The rules build on each other as the functions do.** `index-lists-notes` says a note's title
  and tags "are those of the text that reading its path answers". It leans on the title and tag
  rules instead of repeating them, and the generated `indexNotes` calls `noteTitle` and `noteTags`.
- **The same holds one level up.** `index-file` writes "the folder's index": the result of
  `indexNotes`.
- **Each feature file has its own steps.** `index.feature`, `index-file.feature` and
  `commands.feature` all say `Given the folder "notes" lists "a.md"`. Each gets its own step
  definition, cached in `.pickle/cache/steps/<feature>.json`.
- **Each feature's steps see only what its rules need.** They see the functions its rules' trees
  name, and the ports those functions list.

## How the scenarios reach the functions

- **A pure function's scenarios call it directly**, through `world.call`.
- **A workflow's scenarios run it on fake ports.** A step says what the fake `files` port answers:
  `Given the folder "notes" lists "a.md"`, `And reading "notes/a.md" answers: ...`.
- **Then they check the result and the calls.** `Then the files read are ...` and
  `Then no file is written` read the calls the workflow made.
- **The command scenarios run the command line.** A step such as
  `When the command line is run with "index --dir notes"` runs it through `world.command`, on the
  same fake ports.

## The command line

The shape file's `command` turns the library into a command line too:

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

- **Each command runs one workflow.** Its options are the workflow's parameters, in order and with
  the same names.
- **An option's type comes from the shape.** A `flag` is a `bool`. An option with a placeholder,
  such as `<folder>`, is `text`. On the command line they are `--dry-run` and `--dir notes`.
- **An option left out is empty.** A flag left out is false, and an option left out is empty text.
  So `indexCommand` treats an empty folder as the current one, `.`.
- **The workflow's result is the exit code.** It shows what it did through the `terminal` port.
- **A template writes the command line, not the model.** pickle writes `src/command.ts` from
  `command`. It reads the arguments, writes the help for `notes help`, and runs the workflow.
- **A mistake exits with 2 and runs nothing.** That covers an unknown command or option, an option
  without its value, and any other argument. With no arguments, it writes the help and exits 2.
- **The code that runs it chooses the adapters.** `runCommandLine(argv, bind, io)` asks `bind` for
  the ports of each call. `bind` may refuse with a message, and the command line then exits 2.

## How it is tested

pickle's own checks prove that the build matches its rules. A hand-written acceptance test,
`packages/e2e/test/notes-acceptance.test.ts`, checks that the library does what was meant. It never
uses the model-written steps. It rebuilds the release, imports the library as an app would, and
gives its workflows real folders.

- **Titles and tags.** Titles from the first heading or the file name, in any script. Tags in
  order, in lower case, each once.
- **Indexing.** Only Markdown notes other than the index, ordered by the UTF-16 code units of their
  names. Each note is read once, through the port. Nothing is written. A note deleted between
  listing and reading is left out. A folder of 150 notes.
- **The index file.** The exact file and the number of notes. It replaces an old index, gives the
  same file when run again, and writes one file after reading the notes.
- **The command line.** It runs `notes.ts` above as a process, as a shell would: the help, `index`,
  `index --dry-run`, `list` with and without a tag, and each mistake's exit code 2.

```sh
bun test packages/e2e/test/notes-acceptance.test.ts
```

[docs/acceptance.md](../../docs/acceptance.md) says what it found.
[ADR 0009](../../docs/adr/0009-workflows-over-ports.md) explains workflows over ports, and
[ADR 0010](../../docs/adr/0010-command-lines.md) explains command lines.
