Feature: Command files
  A library whose shape file declares a command line gets src/command.ts, written by a template and
  never by the model. It reads a command line into a typed call of one command, writes the help and
  the mistakes itself, asks the code that runs it to bind the ports for that call, and runs the
  command's workflow, whose result is the exit code. docs/adr/0010-command-lines.md has the design;
  features/command-lines.feature says how the command line is read from the shape file.

  Command lines and their help are written as JSON. A name in kebab case is the name written with a
  hyphen before each capital and all in lower case: dryRun is dry-run.

  Background:
    Given the shape:
      """
      {"entities": [], "machines": [], "operations": [], "types": [],
       "ports": [{"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]},
                 {"name": "files", "methods": [{"name": "list", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "optional": false}]},
                 {"name": "terminal", "methods": [{"name": "show", "params": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}}], "optional": false}]}],
       "functions": [{"name": "indexCommand", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "dryRun", "type": {"kind": "scalar", "scalar": "bool"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files", "terminal"]},
                     {"name": "listCommand", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "tag", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["terminal", "files"]},
                     {"name": "stampCommand", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["clock", "files"]}]}
      """

  @id:command-help
  Rule: A command line's help is the lines: its name, ": " and its summary; an empty line; "Usage:"; the usage of each command, in order, followed by its help; the usage of help followed by "Show this help"; and, when it has notes, an empty line and each note, in order. A command's usage is two spaces, the command line's name, a space and the command's name, then for each of its options, in order, " [--", the option's name in kebab case, " <", the name of its value and ">" when it takes a value, and "]"; the usage of help is two spaces, the command line's name and " help"; every usage is padded with spaces to three more than the length of the longest usage, help's included, before what follows it

    Scenario: the help of a command line with options and notes
      When the help of this command line is written:
        """
        {"name": "notes", "summary": "keeps an index of a folder of Markdown notes.", "notes": ["A folder left out is the current folder."],
         "commands": [{"name": "index", "help": "Write the folder's index.md", "runs": "indexCommand", "options": [{"name": "dir", "value": "folder"}, {"name": "dryRun"}]},
                      {"name": "list", "help": "Show each note's title and tags", "runs": "listCommand", "options": [{"name": "dir", "value": "folder"}, {"name": "tag", "value": "tag"}]}]}
        """
      Then the lines are:
        """
        [
         "notes: keeps an index of a folder of Markdown notes.",
         "",
         "Usage:",
         "  notes index [--dir <folder>] [--dry-run]    Write the folder's index.md",
         "  notes list [--dir <folder>] [--tag <tag>]   Show each note's title and tags",
         "  notes help                                  Show this help",
         "",
         "A folder left out is the current folder."
        ]
        """

    Scenario: the help of a command line with no options and no notes
      When the help of this command line is written:
        """
        {"name": "stamp", "summary": "writes the time into stamp.txt.", "notes": [],
         "commands": [{"name": "write", "help": "Write the time now", "runs": "stampCommand", "options": []},
                      {"name": "touch", "help": "The same as write", "runs": "stampCommand", "options": []}]}
        """
      Then the lines are:
        """
        [
         "stamp: writes the time into stamp.txt.",
         "",
         "Usage:",
         "  stamp write   Write the time now",
         "  stamp touch   The same as write",
         "  stamp help    Show this help"
        ]
        """

  @id:command-file
  Rule: A command file, for a command line and the shape, is the header of a file generated from "the shape file", an empty line, "import type * as T from './types/index.ts';", and for each workflow the commands run, once, in the order of the commands, "import { ", its name, " } from './logic/", its name in kebab case and ".ts';"; then the lines shown below, each followed by a line break, in which: the command call has a member for each command, in order, with the command's name, quoted, as its command, and each of its options, in order, as a boolean for a flag and a string for any other; the command ports pick, joined by " | ", each port the commands' workflows list, quoted, once, in the order of the commands and of the ports each workflow lists; the usage holds each line of the command line's help, quoted, and then an empty text; the command name is the command line's name, quoted; each command has an entry with its name, quoted, its options, each with its name, its flag ("--" and its name in kebab case) and, when it takes a value, the name of its value, each quoted, or "options: []," when it has none, and a call that gives its member of the command call, reading a flag with flag and any other option with text, and that takes no values when the command has no options; and running a call has a case for each command, in order, which runs its workflow with the ports and the call's options, in order

    Scenario: the command file of a command line with options and notes
      When the command file of this command line is written:
        """
        {"name": "notes", "summary": "keeps an index of a folder of Markdown notes.", "notes": ["A folder left out is the current folder."],
         "commands": [{"name": "index", "help": "Write the folder's index.md", "runs": "indexCommand", "options": [{"name": "dir", "value": "folder"}, {"name": "dryRun"}]},
                      {"name": "list", "help": "Show each note's title and tags", "runs": "listCommand", "options": [{"name": "dir", "value": "folder"}, {"name": "tag", "value": "tag"}]}]}
        """
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type * as T from './types/index.ts';
        import { indexCommand } from './logic/index-command.ts';
        import { listCommand } from './logic/list-command.ts';

        /** A call of the command line: the command and its options. */
        export type CommandCall =
          | { readonly command: 'index'; readonly dir: string; readonly dryRun: boolean }
          | { readonly command: 'list'; readonly dir: string; readonly tag: string };

        /** The ports the commands' workflows take, which the code that runs the command line binds. */
        export type CommandPorts = Pick<T.Ports, 'files' | 'terminal'>;

        /** The ports bound for a call, or why they could not be. */
        export type CommandBinding =
          | { readonly ok: true; readonly value: CommandPorts }
          | { readonly ok: false; readonly error: string };

        /** Where the command line writes its help and its mistakes. */
        export interface CommandIo {
          out(text: string): void;
          err(text: string): void;
        }

        /** A command line read: the call it asks for, or what to write and the exit code. */
        export type CommandRead =
          | { readonly ok: true; readonly call: CommandCall }
          | { readonly ok: false; readonly exit: number; readonly out: string; readonly err: string };

        /** The command line's help. */
        export const commandUsage = [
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

        const commandName = 'notes';

        interface OptionEntry {
          readonly name: string;
          readonly flag: string;
          readonly value?: string;
        }

        interface OptionValues {
          text(name: string): string;
          flag(name: string): boolean;
        }

        interface CommandEntry {
          readonly name: string;
          readonly options: readonly OptionEntry[];
          readonly call: (values: OptionValues) => CommandCall;
        }

        const commands: readonly CommandEntry[] = [
          {
            name: 'index',
            options: [
              { name: 'dir', flag: '--dir', value: 'folder' },
              { name: 'dryRun', flag: '--dry-run' },
            ],
            call: (values) => ({ command: 'index', dir: values.text('dir'), dryRun: values.flag('dryRun') }),
          },
          {
            name: 'list',
            options: [
              { name: 'dir', flag: '--dir', value: 'folder' },
              { name: 'tag', flag: '--tag', value: 'tag' },
            ],
            call: (values) => ({ command: 'list', dir: values.text('dir'), tag: values.text('tag') }),
          },
        ];

        /** Reads a command line: the call it asks for, or what to write and the exit code. */
        export function parseCommandLine(argv: readonly string[]): CommandRead {
          const first = argv[0];
          if (first === undefined) {
            return { ok: false, exit: 2, out: '', err: commandUsage };
          }
          if (first === 'help' || first === '--help') {
            return { ok: false, exit: 0, out: commandUsage, err: '' };
          }
          const command = commands.find((entry) => entry.name === first);
          if (command === undefined) {
            return { ok: false, exit: 2, out: '', err: `Unknown command "${first}".\n\n${commandUsage}` };
          }
          const texts = new Map<string, string>();
          const flags = new Set<string>();
          let at = 1;
          while (at < argv.length) {
            const arg = argv[at] ?? '';
            const option = command.options.find((entry) => entry.flag === arg);
            if (option === undefined) {
              const what = arg.startsWith('-') ? 'unknown option' : 'unexpected argument';
              return { ok: false, exit: 2, out: '', err: `${commandName} ${command.name}: ${what} "${arg}".\n` };
            }
            if (option.value === undefined) {
              flags.add(option.name);
              at += 1;
            } else {
              const value = argv[at + 1];
              if (value === undefined) {
                return { ok: false, exit: 2, out: '', err: `${commandName} ${command.name}: ${option.flag} needs a <${option.value}>.\n` };
              }
              texts.set(option.name, value);
              at += 2;
            }
          }
          const values: OptionValues = { text: (name) => texts.get(name) ?? '', flag: (name) => flags.has(name) };
          return { ok: true, call: command.call(values) };
        }

        /** Runs a command line: reads it, binds the ports for the call, and runs the command's workflow. */
        export async function runCommandLine(
          argv: readonly string[],
          bind: (call: CommandCall) => Promise<CommandBinding>,
          io: CommandIo,
        ): Promise<number> {
          const read = parseCommandLine(argv);
          if (!read.ok) {
            if (read.out !== '') {
              io.out(read.out);
            }
            if (read.err !== '') {
              io.err(read.err);
            }
            return read.exit;
          }
          const bound = await bind(read.call);
          if (!bound.ok) {
            io.err(`${bound.error}\n`);
            return 2;
          }
          return runCall(read.call, bound.value);
        }

        function runCall(call: CommandCall, ports: CommandPorts): Promise<number> {
          switch (call.command) {
            case 'index':
              return indexCommand(ports, call.dir, call.dryRun);
            case 'list':
              return listCommand(ports, call.dir, call.tag);
          }
        }
        """

    Scenario: two commands that run the same workflow, with no options
      When the command file of this command line is written:
        """
        {"name": "stamp", "summary": "writes the time into stamp.txt.", "notes": [],
         "commands": [{"name": "write", "help": "Write the time now", "runs": "stampCommand", "options": []},
                      {"name": "touch", "help": "The same as write", "runs": "stampCommand", "options": []}]}
        """
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type * as T from './types/index.ts';
        import { stampCommand } from './logic/stamp-command.ts';

        /** A call of the command line: the command and its options. */
        export type CommandCall =
          | { readonly command: 'write' }
          | { readonly command: 'touch' };

        /** The ports the commands' workflows take, which the code that runs the command line binds. */
        export type CommandPorts = Pick<T.Ports, 'clock' | 'files'>;

        /** The ports bound for a call, or why they could not be. */
        export type CommandBinding =
          | { readonly ok: true; readonly value: CommandPorts }
          | { readonly ok: false; readonly error: string };

        /** Where the command line writes its help and its mistakes. */
        export interface CommandIo {
          out(text: string): void;
          err(text: string): void;
        }

        /** A command line read: the call it asks for, or what to write and the exit code. */
        export type CommandRead =
          | { readonly ok: true; readonly call: CommandCall }
          | { readonly ok: false; readonly exit: number; readonly out: string; readonly err: string };

        /** The command line's help. */
        export const commandUsage = [
          'stamp: writes the time into stamp.txt.',
          '',
          'Usage:',
          '  stamp write   Write the time now',
          '  stamp touch   The same as write',
          '  stamp help    Show this help',
          '',
        ].join('\n');

        const commandName = 'stamp';

        interface OptionEntry {
          readonly name: string;
          readonly flag: string;
          readonly value?: string;
        }

        interface OptionValues {
          text(name: string): string;
          flag(name: string): boolean;
        }

        interface CommandEntry {
          readonly name: string;
          readonly options: readonly OptionEntry[];
          readonly call: (values: OptionValues) => CommandCall;
        }

        const commands: readonly CommandEntry[] = [
          {
            name: 'write',
            options: [],
            call: () => ({ command: 'write' }),
          },
          {
            name: 'touch',
            options: [],
            call: () => ({ command: 'touch' }),
          },
        ];

        /** Reads a command line: the call it asks for, or what to write and the exit code. */
        export function parseCommandLine(argv: readonly string[]): CommandRead {
          const first = argv[0];
          if (first === undefined) {
            return { ok: false, exit: 2, out: '', err: commandUsage };
          }
          if (first === 'help' || first === '--help') {
            return { ok: false, exit: 0, out: commandUsage, err: '' };
          }
          const command = commands.find((entry) => entry.name === first);
          if (command === undefined) {
            return { ok: false, exit: 2, out: '', err: `Unknown command "${first}".\n\n${commandUsage}` };
          }
          const texts = new Map<string, string>();
          const flags = new Set<string>();
          let at = 1;
          while (at < argv.length) {
            const arg = argv[at] ?? '';
            const option = command.options.find((entry) => entry.flag === arg);
            if (option === undefined) {
              const what = arg.startsWith('-') ? 'unknown option' : 'unexpected argument';
              return { ok: false, exit: 2, out: '', err: `${commandName} ${command.name}: ${what} "${arg}".\n` };
            }
            if (option.value === undefined) {
              flags.add(option.name);
              at += 1;
            } else {
              const value = argv[at + 1];
              if (value === undefined) {
                return { ok: false, exit: 2, out: '', err: `${commandName} ${command.name}: ${option.flag} needs a <${option.value}>.\n` };
              }
              texts.set(option.name, value);
              at += 2;
            }
          }
          const values: OptionValues = { text: (name) => texts.get(name) ?? '', flag: (name) => flags.has(name) };
          return { ok: true, call: command.call(values) };
        }

        /** Runs a command line: reads it, binds the ports for the call, and runs the command's workflow. */
        export async function runCommandLine(
          argv: readonly string[],
          bind: (call: CommandCall) => Promise<CommandBinding>,
          io: CommandIo,
        ): Promise<number> {
          const read = parseCommandLine(argv);
          if (!read.ok) {
            if (read.out !== '') {
              io.out(read.out);
            }
            if (read.err !== '') {
              io.err(read.err);
            }
            return read.exit;
          }
          const bound = await bind(read.call);
          if (!bound.ok) {
            io.err(`${bound.error}\n`);
            return 2;
          }
          return runCall(read.call, bound.value);
        }

        function runCall(call: CommandCall, ports: CommandPorts): Promise<number> {
          switch (call.command) {
            case 'write':
              return stampCommand(ports);
            case 'touch':
              return stampCommand(ports);
          }
        }
        """
