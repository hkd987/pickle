# notes: a library with workflows

A small library that keeps an index of a folder of Markdown notes. It shows how a library reaches
the outside world: through a **port** that the code importing the library provides, and
**workflows** that call it. Everything else stays pure.

## The shape

`shape.yaml` declares:

- the port `files`, with three methods: `list` (the names in a folder), `readText` (a file's text,
  or nothing when there is no such file: `output?`) and `writeText` (no output);
- two pure functions, `noteTitle` and `noteTags`, which read a note's title and tags from its text;
- two workflows, `indexNotes` and `writeIndex`, which list `ports: [files]`;
- the record `Note`.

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

`packages/e2e/test/notes-acceptance.test.ts` does this against real folders, by hand and without
the model-written steps, to prove the library does what its features say.
