// Acceptance tests for examples/notes. They are written by hand from what its feature files and
// shape file mean, not from the code pickle generated, and they never use the model-written steps:
// they import the release build as a library and give its workflows real files, as an app would,
// and they run its command line as a process, as a shell would.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Run } from '../src/index.ts';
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

const EXPORTS = ['noteTitle', 'noteTags', 'indexNotes', 'writeIndex', 'indexCommand', 'listCommand', 'parseCommandLine', 'runCommandLine'];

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
let bin: string;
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
  bin = join(root.dir, 'notes-bin.ts');
  await writeFile(bin, binFile(app));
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

/**
 * The bin file a user of the library writes, as the README shows it: real files, a terminal that
 * prints each text on a line, and the library's command line.
 */
function binFile(app: string): string {
  return [
    "import { readFile, readdir, writeFile } from 'node:fs/promises';",
    `import { runCommandLine } from ${JSON.stringify(join(app, 'src', 'index.ts'))};`,
    'const files = {',
    '  list: async (dir: string) => (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name),',
    "  readText: (path: string) => readFile(path, 'utf8').catch(() => undefined),",
    '  writeText: (path: string, content: string) => writeFile(path, content),',
    '};',
    'const terminal = {',
    '  show: async (text: string) => {',
    '    process.stdout.write(`${text}\\n`);',
    '  },',
    '};',
    'process.exitCode = await runCommandLine(',
    '  process.argv.slice(2),',
    '  async () => ({ ok: true, value: { files, terminal } }),',
    '  { out: (text: string) => process.stdout.write(text), err: (text: string) => process.stderr.write(text) },',
    ');',
    '',
  ].join('\n');
}

/** Runs `notes <args>` in a folder, with only the environment given, as a shell would. */
async function notesCommand(cwd: string, args: readonly string[]): Promise<Run> {
  const child = Bun.spawn([process.execPath, bin, ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' },
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, out, err };
}

/** The help, as the shape file's command says it should read. */
const USAGE = [
  'notes: keeps an index of a folder of Markdown notes.',
  '',
  'Usage:',
  '  notes index [--dir <folder>] [--dry-run]    Write the folder\'s index.md',
  '  notes list [--dir <folder>] [--tag <tag>]   Show each note\'s title and tags',
  '  notes help                                  Show this help',
  '',
  'A folder left out is the current folder.',
  '',
].join('\n');

describe('the notes command line, run as a process', () => {
  test('help shows the usage, and nothing at all shows it as a mistake', async () => {
    const dir = await folder({});
    expect(await notesCommand(dir, ['help'])).toEqual({ code: 0, out: USAGE, err: '' });
    expect(await notesCommand(dir, ['--help'])).toEqual({ code: 0, out: USAGE, err: '' });
    expect(await notesCommand(dir, [])).toEqual({ code: 2, out: '', err: USAGE });
  });

  test('index writes the folder index and says how many notes it lists', async () => {
    const dir = await folder({ 'b.md': 'bananas #fruit #Yellow\n', 'a.md': '# Apples\nCrisp. #fruit\n', 'photo.png': 'x' });
    expect(await notesCommand(root.dir, ['index', '--dir', dir])).toEqual({ code: 0, out: `Indexed 2 notes in ${dir}/index.md.\n`, err: '' });
    expect(await readFile(join(dir, 'index.md'), 'utf8')).toBe('# Index\n\n- [Apples](a.md) #fruit\n- [b](b.md) #fruit #yellow\n');
  });

  test('index --dry-run writes nothing, and one note is a note', async () => {
    const dir = await folder({ 'a.md': '# Apples\n' });
    expect(await notesCommand(root.dir, ['index', '--dry-run', '--dir', dir])).toEqual({ code: 0, out: `Would index 1 note in ${dir}/index.md.\n`, err: '' });
    expect(await readdir(dir)).toEqual(['a.md']);
  });

  test('index with no folder indexes the folder it runs in', async () => {
    const dir = await folder({ 'a.md': '# A\n' });
    expect(await notesCommand(dir, ['index'])).toEqual({ code: 0, out: 'Indexed 1 note in ./index.md.\n', err: '' });
    expect(await readFile(join(dir, 'index.md'), 'utf8')).toBe('# Index\n\n- [A](a.md)\n');
  });

  test('list shows each note, or those with a tag, and writes nothing', async () => {
    const dir = await folder({ 'b.md': 'bananas #fruit #yellow\n', 'a.md': '# Apples\nCrisp. #fruit\n', 'c.md': 'plain\n' });
    expect(await notesCommand(root.dir, ['list', '--dir', dir])).toEqual({
      code: 0,
      out: `${dir}/a.md: Apples #fruit\n${dir}/b.md: b #fruit #yellow\n${dir}/c.md: c\n`,
      err: '',
    });
    expect(await notesCommand(root.dir, ['list', '--tag', 'yellow', '--dir', dir])).toEqual({ code: 0, out: `${dir}/b.md: b #fruit #yellow\n`, err: '' });
    expect(await notesCommand(root.dir, ['list', '--dir', dir, '--tag', 'red'])).toEqual({ code: 1, out: 'No notes.\n', err: '' });
    expect((await readdir(dir)).sort()).toEqual(['a.md', 'b.md', 'c.md']);
  });

  test('a mistake on the command line is exit code 2, and runs nothing', async () => {
    const dir = await folder({ 'a.md': '# A\n' });
    for (const [args, err] of [
      [['deploy'], `Unknown command "deploy".\n\n${USAGE}`],
      [['index', '--force'], 'notes index: unknown option "--force".\n'],
      [['index', '--dir'], 'notes index: --dir needs a <folder>.\n'],
      [['list', 'notes'], 'notes list: unexpected argument "notes".\n'],
      [['index', '--tag', 'x'], 'notes index: unknown option "--tag".\n'],
    ] as const) {
      expect(await notesCommand(dir, args)).toEqual({ code: 2, out: '', err });
    }
    expect(await readdir(dir)).toEqual(['a.md']);
  });
});
