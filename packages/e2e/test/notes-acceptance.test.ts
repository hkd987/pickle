// Acceptance tests for examples/notes. They are written by hand from what its feature files and
// shape file mean, not from the code pickle generated, and they never use the model-written steps:
// they import the release build as a library and give its workflows real files, as an app would.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { REPO, releaseBuild, scratch } from '../src/index.ts';

/** The files port as the shape declares it. */
interface Files {
  list(dir: string): Promise<readonly string[]>;
  readText(path: string): Promise<string | undefined>;
  writeText(path: string, content: string): Promise<void>;
}

interface Note {
  readonly path: string;
  readonly title: string;
  readonly tags: readonly string[];
}

/** What the library exports, as its contract describes it. */
interface NotesLibrary {
  noteTitle(path: string, text: string): string;
  noteTags(text: string): readonly string[];
  indexNotes(ports: { readonly files: Files }, dir: string): Promise<readonly Note[]>;
  writeIndex(ports: { readonly files: Files }, dir: string): Promise<number>;
}

const EXPORTS = ['noteTitle', 'noteTags', 'indexNotes', 'writeIndex'];

function isNotesLibrary(value: unknown): value is NotesLibrary {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const exported = new Map<string, unknown>(Object.entries(value));
  return EXPORTS.every((name) => typeof exported.get(name) === 'function');
}

/** Imports the built library, as an app that depends on it would, and checks what it exports. */
async function load(app: string): Promise<NotesLibrary> {
  const module: unknown = await import(join(app, 'src', 'index.ts'));
  if (!isNotesLibrary(module)) {
    throw new Error(`The notes library does not export ${EXPORTS.join(', ')}.`);
  }
  return module;
}

const missing = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'ENOENT';

/** The files port over the real file system: the adapter an app that imports the library writes. */
const realFiles: Files = {
  list: async (dir) => (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name),
  readText: async (path) => {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if (missing(error)) {
        return undefined;
      }
      throw error;
    }
  },
  writeText: (path, content) => writeFile(path, content),
};

/** The real files port, recording each call. */
function recorded(files: Files): { readonly files: Files; readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    files: {
      list: (dir) => {
        calls.push(`list ${dir}`);
        return files.list(dir);
      },
      readText: (path) => {
        calls.push(`read ${path}`);
        return files.readText(path);
      },
      writeText: (path, content) => {
        calls.push(`write ${path}`);
        return files.writeText(path, content);
      },
    },
  };
}

let root: Awaited<ReturnType<typeof scratch>>;
let notes: NotesLibrary;
let folders = 0;

/** A fresh folder holding these files. */
async function folder(files: Readonly<Record<string, string>>): Promise<string> {
  folders += 1;
  const dir = join(root.dir, 'folders', `f${folders}`);
  await mkdir(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    await writeFile(join(dir, name), text);
  }
  return dir;
}

beforeAll(async () => {
  root = await scratch();
  const app = await releaseBuild(join(REPO, 'examples', 'notes'), join(root.dir, 'notes'));
  notes = await load(app);
}, 180_000);

afterAll(async () => {
  await root.cleanup();
});

describe('a note title is its first heading, or its file name', () => {
  test.each([
    ['notes/shop.md', 'Some words before the heading.\n# Groceries\n# A later heading\n', 'Groceries'],
    ['notes/shop.md', '#    Spaced   out   \n', 'Spaced   out'],
    ['notes/2024/plans.md', '## A smaller heading\n#\n#nospace\n#   \n', 'plans'],
    ['plans.md', 'no heading', 'plans'],
    ["a/b/Zoë's list.md", '', "Zoë's list"],
    ['notes/readme.txt', 'text', 'readme.txt'],
    ['notes/x.md', '# 李小龍 👋🏽\n', '李小龍 👋🏽'],
    ['notes/x.md', '  # indented is not a heading\n', 'x'],
  ])('%s with %j is titled %j', (path, text, title) => {
    expect(notes.noteTitle(path, text)).toBe(title);
  });
});

describe('tags are words that start with #, lower case, each once, in order', () => {
  test.each([
    ['Buy milk #shopping and bread #Home, then #shopping again.', ['shopping', 'home']],
    ['# A heading, an email a#b, a lone # and ##two, but #ok-2 counts', ['ok-2']],
    ['nothing to see', []],
    ['#A #a #B-1 #b-1', ['a', 'b-1']],
    ['#tag.end #tag', ['tag']],
    ['line one #first\nline two\t#second', ['first', 'second']],
    ['#über', []],
  ])('%j has the tags %j', (text, tags) => {
    expect(notes.noteTags(text)).toEqual(tags);
  });
});

describe('indexing a real folder', () => {
  test('lists its notes in order, with their titles and tags, and leaves the rest out', async () => {
    const dir = await folder({
      'b.md': 'bananas #fruit #Yellow\n',
      'a.md': '# Apples\nCrisp. #fruit\n',
      'index.md': '# Index\n\n- [stale](stale.md)\n',
      'photo.png': 'not a note',
      'notes.md.bak': '# backup',
    });
    await mkdir(join(dir, 'c.md'));
    expect(await notes.indexNotes({ files: realFiles }, dir)).toEqual([
      { path: `${dir}/a.md`, title: 'Apples', tags: ['fruit'] },
      { path: `${dir}/b.md`, title: 'b', tags: ['fruit', 'yellow'] },
    ]);
  });

  test('orders notes by the UTF-16 code units of their names', async () => {
    const dir = await folder({ 'école.md': '', 'Zed.md': '', 'apple.md': '', 'Äpfel.md': '', '10.md': '', '9.md': '' });
    const index = await notes.indexNotes({ files: realFiles }, dir);
    expect(index.map((note) => note.title)).toEqual(['10', '9', 'Zed', 'apple', 'Äpfel', 'école']);
  });

  test('reads each note once, through the files port only, and writes nothing', async () => {
    const dir = await folder({ 'a.md': '# A', 'b.md': '# B', 'index.md': '# Index\n', 'c.txt': 'c' });
    const port = recorded(realFiles);
    await notes.indexNotes({ files: port.files }, dir);
    expect(port.calls).toEqual([`list ${dir}`, `read ${dir}/a.md`, `read ${dir}/b.md`]);
  });

  test('leaves out a note removed between listing and reading', async () => {
    const dir = await folder({ 'gone.md': '# Gone', 'kept.md': 'kept #here' });
    const removing: Files = {
      ...realFiles,
      readText: async (path) => {
        if (path.endsWith('/gone.md')) {
          await rm(path);
        }
        return realFiles.readText(path);
      },
    };
    expect(await notes.indexNotes({ files: removing }, dir)).toEqual([{ path: `${dir}/kept.md`, title: 'kept', tags: ['here'] }]);
  });

  test('an empty folder has an empty index', async () => {
    expect(await notes.indexNotes({ files: realFiles }, await folder({}))).toEqual([]);
  });

  test('a folder of many notes', async () => {
    const names = Array.from({ length: 150 }, (_, i) => `note-${String(i).padStart(3, '0')}`);
    const dir = await folder(Object.fromEntries(names.map((name, i) => [`${name}.md`, `# Note ${i}\n#n${i % 3}\n`])));
    const index = await notes.indexNotes({ files: realFiles }, dir);
    expect(index.map((note) => note.title)).toEqual(names.map((_, i) => `Note ${i}`));
    expect(index.map((note) => note.tags)).toEqual(names.map((_, i) => [`n${i % 3}`]));
  });
});

describe('writing the index file', () => {
  test('writes index.md with a line per note, and gives the number of notes', async () => {
    const dir = await folder({ 'b.md': 'bananas #fruit #yellow\n', 'a.md': '# Apples\n#fruit\n', 'photo.png': 'x' });
    expect(await notes.writeIndex({ files: realFiles }, dir)).toBe(2);
    expect(await readFile(join(dir, 'index.md'), 'utf8')).toBe('# Index\n\n- [Apples](a.md) #fruit\n- [b](b.md) #fruit #yellow\n');
  });

  test('writing it again gives the same file, since the index leaves itself out', async () => {
    const dir = await folder({ 'a.md': '# Apples\n#fruit\n', 'b.md': 'bananas\n' });
    expect(await notes.writeIndex({ files: realFiles }, dir)).toBe(2);
    const first = await readFile(join(dir, 'index.md'), 'utf8');
    expect(await notes.writeIndex({ files: realFiles }, dir)).toBe(2);
    expect(await readFile(join(dir, 'index.md'), 'utf8')).toBe(first);
  });

  test('replaces an index that was there', async () => {
    const dir = await folder({ 'a.md': '# A\n', 'index.md': 'stale' });
    await notes.writeIndex({ files: realFiles }, dir);
    expect(await readFile(join(dir, 'index.md'), 'utf8')).toBe('# Index\n\n- [A](a.md)\n');
  });

  test('an empty folder still gets an index', async () => {
    const dir = await folder({});
    expect(await notes.writeIndex({ files: realFiles }, dir)).toBe(0);
    expect(await readFile(join(dir, 'index.md'), 'utf8')).toBe('# Index\n\n');
  });

  test('writes one file, after reading the notes', async () => {
    const dir = await folder({ 'a.md': '# A' });
    const port = recorded(realFiles);
    await notes.writeIndex({ files: port.files }, dir);
    expect(port.calls).toEqual([`list ${dir}`, `read ${dir}/a.md`, `write ${dir}/index.md`]);
  });
});
