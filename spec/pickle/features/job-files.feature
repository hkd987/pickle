Feature: Job files
  A service's jobs file holds every job of its shape, as the runtime runs them: what starts each
  one, the table of the records it reads, and its work, which runs inside one transaction. A job
  without into runs its operation on each record it reads and saves what changed. A job with into
  starts a record of another entity from its fields' initial values, runs its operation on it once
  for each record it reads, and stores it when the operation ran at least once. These rules say how
  each part and the file are written. A line break is a line feed.

  Shapes are written as JSON. Unless a scenario says otherwise, the shape has the machines
  TodoStatus and NoticeState; the entities Todo, Digest, which has a bool, and Notice, which has a
  NoticeState; the operations archive on Todo, tally on Digest, which takes a TodoStatus, and
  announce on Notice, which takes a title and changes a machine field; and four jobs:
  archiveFinished and countTodos on a schedule, and announceDone and archiveOnDone when a Todo's
  status becomes done.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"TodoStatus","states":["open","done","archived"],"initial":"open","transitions":[{"from":"open","to":"done"},{"from":"done","to":"archived"}],"requires":[]},
        {"name":"NoticeState","states":["draft","sent"],"initial":"draft","transitions":[{"from":"draft","to":"sent"}],"requires":[]}
       ],
       "entities": [
        {"name":"Todo","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"}},{"name":"status","type":{"kind":"machine","machine":"TodoStatus"}}],"access":"authenticated"},
        {"name":"Digest","fields":[{"name":"open","type":{"kind":"scalar","scalar":"int"}},{"name":"done","type":{"kind":"scalar","scalar":"int"}},{"name":"busy","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
        {"name":"Notice","fields":[{"name":"message","type":{"kind":"scalar","scalar":"text"}},{"name":"state","type":{"kind":"machine","machine":"NoticeState"}}],"access":"authenticated"}
       ],
       "operations": [
        {"kind":"operation","name":"archive","on":"Todo","input":[],"changes":["status"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"tally","on":"Digest","input":[{"name":"status","type":{"kind":"machine","machine":"TodoStatus"}}],"changes":["open","done"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"announce","on":"Notice","input":[{"name":"title","type":{"kind":"scalar","scalar":"text"}}],"changes":["message","state"],"output":[],"access":"authenticated"}
       ],
       "functions": [],
       "types": [],
       "jobs": [
        {"name":"archiveFinished","each":"Todo","trigger":{"kind":"schedule","schedule":{"text":"0 * * * *","seconds":[0],"minutes":[0],"hours":[],"days":[],"months":[],"weekdays":[]}},"run":"archive"},
        {"name":"countTodos","each":"Todo","trigger":{"kind":"schedule","schedule":{"text":"0 6 * * *","seconds":[0],"minutes":[0],"hours":[6],"days":[],"months":[],"weekdays":[]}},"into":"Digest","run":"tally"},
        {"name":"announceDone","each":"Todo","trigger":{"kind":"enters","field":"status","state":"done"},"into":"Notice","run":"announce"},
        {"name":"archiveOnDone","each":"Todo","trigger":{"kind":"enters","field":"status","state":"done"},"run":"archive"}
       ]}
      """

  @id:schedule-code
  Rule: A schedule's code is "{ text: ", its text quoted, then, for each of its seconds, minutes, hours, days, months and weekdays in that order, ", ", the field's name, ": [", its values separated by ", ", and "]", and then " }"

    Scenario Outline: writing a schedule's code
      When the code of this schedule is written:
        """
        <schedule>
        """
      Then the code is:
        """
        <code>
        """

      Examples:
        | schedule | code |
        | {"text": "0 * * * *", "seconds": [0], "minutes": [0], "hours": [], "days": [], "months": [], "weekdays": []} | { text: '0 * * * *', seconds: [0], minutes: [0], hours: [], days: [], months: [], weekdays: [] } |
        | {"text": "0 30 6 1,15 * 1-5", "seconds": [0], "minutes": [30], "hours": [6], "days": [1, 15], "months": [], "weekdays": [1, 2, 3, 4, 5]} | { text: '0 30 6 1,15 * 1-5', seconds: [0], minutes: [30], hours: [6], days: [1, 15], months: [], weekdays: [1, 2, 3, 4, 5] } |
        | {"text": "*/30 * * * * *", "seconds": [0, 30], "minutes": [], "hours": [], "days": [], "months": [], "weekdays": []} | { text: '*/30 * * * * *', seconds: [0, 30], minutes: [], hours: [], days: [], months: [], weekdays: [] } |

  @id:job-code-head
  Rule: A job's code is these lines, joined by line breaks: "{"; "  kind: 'schedule'," for a job on a schedule, or "  kind: 'queue'," for one that runs when a record enters a state; "  name: ", its name in kebab case, quoted, ","; "  summary: ", its summary quoted, ","; "  table: ", the table name of the entity it reads, quoted, ","; for a job on a schedule, "  schedule: ", its schedule's code, ","; for one that runs when a record enters a state, "  field: ", the field quoted, "," and "  state: ", the state quoted, ","; "  run: async (tx, rows) => {"; the lines of its work, each after four spaces; "  },"; and "}"; its summary is, without into, "Runs ", its operation's name, " on every ", the entity it reads, "." for a schedule, or "Runs ", its operation's name, " on each ", the entity, " whose ", the field, " becomes ", the state, "."; and with into, "Makes a ", its into entity, " by running ", its operation's name, " for every ", the entity it reads, "." for a schedule, or "Makes a ", its into entity, " by running ", its operation's name, " for each ", the entity, " whose ", the field, " becomes ", the state, "."; a job whose entity, into entity or operation the shape does not have has no code: the empty text

    Scenario: a job on a schedule that runs an operation on each record it reads
      When the code of the job "archiveFinished" is written
      Then the code is:
        """
        {
          kind: 'schedule',
          name: 'archive-finished',
          summary: 'Runs archive on every Todo.',
          table: 'todo',
          schedule: { text: '0 * * * *', seconds: [0], minutes: [0], hours: [], days: [], months: [], weekdays: [] },
          run: async (tx, rows) => {
            const problems: string[] = [];
            const result = { records: 0, changed: 0 };
            for await (const row of rows) {
              result.records += 1;
              const todo = decodeTodoRow(row, problems);
              if (todo === undefined) {
                return jobFailed('stored-record-invalid', { table: 'todo', problems });
              }
              const input: ArchiveInput = { todo: todoFields(todo) };
              if (unmetArchiveAssumptions(input).length > 0) {
                continue;
              }
              const output = archive(input);
              const broken = brokenArchiveInvariants(input, output);
              if (broken.length > 0) {
                return jobFailed('invariant-broken', { operation: 'archive', broken });
              }
              if (output.status !== todo.status && !canTransition(TODO_STATUS_TRANSITIONS, todo.status, output.status)) {
                return jobFailed('transition-not-allowed', { field: 'status', from: todo.status, to: output.status });
              }
              if (output.status === todo.status) {
                continue;
              }
              const updated: Todo = { ...todo, status: output.status };
              await tx.update('todo', todo.id, todoRow(updated));
              result.changed += 1;
            }
            return result;
          },
        }
        """

    Scenario: a job that runs when a record enters a state, on that record
      When the code of the job "archiveOnDone" is written
      Then the code starts with these lines:
        """
        {
          kind: 'queue',
          name: 'archive-on-done',
          summary: 'Runs archive on each Todo whose status becomes done.',
          table: 'todo',
          field: 'status',
          state: 'done',
          run: async (tx, rows) => {
            const problems: string[] = [];
            const result = { records: 0, changed: 0 };
        """

    Scenario: a job whose operation the shape does not have has no code
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Todo","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"}], "operations": [], "functions": [], "types": [],
         "jobs": [{"name":"tidy","each":"Todo","trigger":{"kind":"enters","field":"status","state":"done"},"run":"sweep"}]}
        """
      When the code of the job "tidy" is written
      Then the code is empty

  @id:job-work-on-records
  Rule: The work of a job without into is these lines: "const problems: string[] = [];"; "const result = { records: 0, changed: 0 };"; "for await (const row of rows) {"; "  result.records += 1;"; then, each after two spaces, the lines that read its record, its checked call, and the transition checks of its operation against P; then "  if (", for each of its operation's changes, "output.", the change, " === ", P, ".", the change, separated by " && ", or true when it changes none, ") {"; "    continue;"; "  }"; "  const updated: ", the entity's name in Pascal case, " = { ...", P, then, for each change, ", ", the change, ": output." and the change, and " };"; "  await tx.update(", the entity's table name quoted, ", ", P, ".id, ", P, "Row(updated));"; "  result.changed += 1;"; "}"; and "return result;"; where P is the parameter name of the entity the job reads

    Scenario: the work of a job on each record it reads
      When the work of the job "archiveOnDone" is written
      Then the code is:
        """
        const problems: string[] = [];
        const result = { records: 0, changed: 0 };
        for await (const row of rows) {
          result.records += 1;
          const todo = decodeTodoRow(row, problems);
          if (todo === undefined) {
            return jobFailed('stored-record-invalid', { table: 'todo', problems });
          }
          const input: ArchiveInput = { todo: todoFields(todo) };
          if (unmetArchiveAssumptions(input).length > 0) {
            continue;
          }
          const output = archive(input);
          const broken = brokenArchiveInvariants(input, output);
          if (broken.length > 0) {
            return jobFailed('invariant-broken', { operation: 'archive', broken });
          }
          if (output.status !== todo.status && !canTransition(TODO_STATUS_TRANSITIONS, todo.status, output.status)) {
            return jobFailed('transition-not-allowed', { field: 'status', from: todo.status, to: output.status });
          }
          if (output.status === todo.status) {
            continue;
          }
          const updated: Todo = { ...todo, status: output.status };
          await tx.update('todo', todo.id, todoRow(updated));
          result.changed += 1;
        }
        return result;
        """

  @id:job-work-into
  Rule: The work of a job with into is these lines: "const problems: string[] = [];"; "const result = { records: 0, used: 0 };"; "let ", Q, ": ", the into entity's name in Pascal case, "Fields = { ", for each of its fields, its name, ": " and, for a bool field, false, or else its initial value, separated by ", ", " };"; "for await (const row of rows) {"; "  result.records += 1;"; then, each after two spaces, the lines that read its record, its checked call, and the transition checks of its operation against Q; then "  ", Q, " = { ...", Q, then, for each of its operation's changes, ", ", the change, ": output." and the change, and " };"; "  result.used += 1;"; "}"; "if (result.used === 0) {"; "  return { ...result, created: null };"; "}"; "const id = await tx.insert(", the into entity's table name quoted, ", ", Q, "Row(", Q, "));"; and "return { ...result, created: { ...", Q, ", id } };"; where Q is the parameter name of the into entity

    Scenario: the work of a job on a schedule that makes a record
      When the work of the job "countTodos" is written
      Then the code is:
        """
        const problems: string[] = [];
        const result = { records: 0, used: 0 };
        let digest: DigestFields = { open: 0, done: 0, busy: false };
        for await (const row of rows) {
          result.records += 1;
          const todo = decodeTodoRow(row, problems);
          if (todo === undefined) {
            return jobFailed('stored-record-invalid', { table: 'todo', problems });
          }
          const input: TallyInput = { digest, status: todo.status };
          if (unmetTallyAssumptions(input).length > 0) {
            continue;
          }
          const output = tally(input);
          const broken = brokenTallyInvariants(input, output);
          if (broken.length > 0) {
            return jobFailed('invariant-broken', { operation: 'tally', broken });
          }
          digest = { ...digest, open: output.open, done: output.done };
          result.used += 1;
        }
        if (result.used === 0) {
          return { ...result, created: null };
        }
        const id = await tx.insert('digest', digestRow(digest));
        return { ...result, created: { ...digest, id } };
        """

    Scenario: the work of a job that makes a record with a machine field
      When the work of the job "announceDone" is written
      Then the code is:
        """
        const problems: string[] = [];
        const result = { records: 0, used: 0 };
        let notice: NoticeFields = { message: '', state: 'draft' };
        for await (const row of rows) {
          result.records += 1;
          const todo = decodeTodoRow(row, problems);
          if (todo === undefined) {
            return jobFailed('stored-record-invalid', { table: 'todo', problems });
          }
          const input: AnnounceInput = { notice, title: todo.title };
          if (unmetAnnounceAssumptions(input).length > 0) {
            continue;
          }
          const output = announce(input);
          const broken = brokenAnnounceInvariants(input, output);
          if (broken.length > 0) {
            return jobFailed('invariant-broken', { operation: 'announce', broken });
          }
          if (output.state !== notice.state && !canTransition(NOTICE_STATE_TRANSITIONS, notice.state, output.state)) {
            return jobFailed('transition-not-allowed', { field: 'state', from: notice.state, to: output.state });
          }
          notice = { ...notice, message: output.message, state: output.state };
          result.used += 1;
        }
        if (result.used === 0) {
          return { ...result, created: null };
        }
        const id = await tx.insert('notice', noticeRow(notice));
        return { ...result, created: { ...notice, id } };
        """

  @id:job-work-parts
  Rule: The lines that read a job's record are "const ", P, " = decode", the entity's name in Pascal case, "Row(row, problems);"; "if (", P, " === undefined) {"; "  return jobFailed('stored-record-invalid', { table: ", its table name quoted, ", problems });"; and "}", where P is the parameter name of the entity the job reads; a job's checked call is "const input: ", its operation's input type, " = { ", its input entries separated by ", ", " };"; "if (unmet", the operation's name in Pascal case, "Assumptions(input).length > 0) {"; "  continue;"; "}"; "const output = ", the operation's name, "(input);"; "const broken = broken", the operation's name in Pascal case, "Invariants(input, output);"; "if (broken.length > 0) {"; "  return jobFailed('invariant-broken', { operation: ", the operation's name quoted, ", broken });"; and "}"; its input entries are, without into, P, ": ", P, "Fields(", P, ")"; and with into, the into entity's parameter name, then, for each input field of the operation, its name, ": ", P, "." and its name; the transition checks of an operation against a name R are, for each of its changes that names a field of the entity it acts on, the first field of that name, when the shape has the machine that field's type names, these three lines: "if (output.", F, " !== ", R, ".", F, " && !canTransition(", that machine's transitions constant, ", ", R, ".", F, ", output.", F, ")) {"; "  return jobFailed('transition-not-allowed', { field: ", F quoted, ", from: ", R, ".", F, ", to: output.", F, " });"; and "}"; where F is the change

    Scenario: an operation that changes no machine field has no transition checks
      When the work of the job "countTodos" is written
      Then the code has no line with "canTransition"

  @id:jobs-file
  Rule: The jobs file is the header of a file generated from "the shape file"; an empty line; "import type { Job } from '@pickle/runtime';"; "import { ", its runtime names separated by ", ", " } from '@pickle/runtime';" when it uses any; for each operation that one of its jobs runs, each once, in order of their names' UTF-16 code units, "import { ", the operation's name, " } from '../logic/", the name in kebab case, ".ts';"; "import type { ", its type names separated by ", ", " } from '../types/index.ts';" when it uses any; "import { ", its machine constants separated by ", ", " } from '../types/index.ts';" when it uses any; "import { ", its codec names separated by ", ", " } from './codec.ts';" when it uses any; an empty line; with no jobs, "export const jobs: readonly Job[] = [];"; otherwise "export const jobs: readonly Job[] = [", the code of each job, with two spaces before each of its lines, each job's last line followed by ",", and "];"; and an empty line; all joined by line breaks. Its jobs are those of the shape, none when it lists none, whose code is not empty, in order. Each list of names it uses holds the candidates that are whole words of its jobs' code, a word being a run of letters, digits and underscores, each once, in order of their UTF-16 code units: its runtime names from canTransition and jobFailed; its type names from, for each job, its operation's input type, the name in Pascal case of the entity it reads, and its into entity's name in Pascal case followed by "Fields"; its machine constants from the transitions constant of each of the shape's machines; and its codec names from, for each job, "decode", the name in Pascal case of the entity it reads and "Row", that entity's parameter name and "Fields", that entity's parameter name and "Row", its into entity's parameter name and "Row", "unmet", its operation's name in Pascal case and "Assumptions", and "broken", its operation's name in Pascal case and "Invariants"

    Scenario: the jobs file of a shape with jobs
      When the jobs file is written
      Then the file starts with these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Job } from '@pickle/runtime';
        import { canTransition, jobFailed } from '@pickle/runtime';
        import { announce } from '../logic/announce.ts';
        import { archive } from '../logic/archive.ts';
        import { tally } from '../logic/tally.ts';
        import type { AnnounceInput, ArchiveInput, DigestFields, NoticeFields, TallyInput, Todo } from '../types/index.ts';
        import { NOTICE_STATE_TRANSITIONS, TODO_STATUS_TRANSITIONS } from '../types/index.ts';
        import { brokenAnnounceInvariants, brokenArchiveInvariants, brokenTallyInvariants, decodeTodoRow, digestRow, noticeRow, todoFields, todoRow, unmetAnnounceAssumptions, unmetArchiveAssumptions, unmetTallyAssumptions } from './codec.ts';

        export const jobs: readonly Job[] = [
          {
            kind: 'schedule',
            name: 'archive-finished',
        """
      And the file has 4 lines that are this text:
        """
          },
        """
      And the file ends with these lines, each followed by a line break:
        """
                result.changed += 1;
              }
              return result;
            },
          },
        ];
        """

    Scenario: the jobs file of a shape with one job that changes no machine field
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Todo","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Digest","fields":[{"name":"count","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [
          {"kind":"operation","name":"tally","on":"Digest","input":[{"name":"title","type":{"kind":"scalar","scalar":"text"}}],"changes":["count"],"output":[],"access":"authenticated"}
         ],
         "functions": [], "types": [],
         "jobs": [{"name":"countTodos","each":"Todo","trigger":{"kind":"schedule","schedule":{"text":"* * * * *","seconds":[0],"minutes":[],"hours":[],"days":[],"months":[],"weekdays":[]}},"into":"Digest","run":"tally"}]}
        """
      When the jobs file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Job } from '@pickle/runtime';
        import { jobFailed } from '@pickle/runtime';
        import { tally } from '../logic/tally.ts';
        import type { DigestFields, TallyInput } from '../types/index.ts';
        import { brokenTallyInvariants, decodeTodoRow, digestRow, unmetTallyAssumptions } from './codec.ts';

        export const jobs: readonly Job[] = [
          {
            kind: 'schedule',
            name: 'count-todos',
            summary: 'Makes a Digest by running tally for every Todo.',
            table: 'todo',
            schedule: { text: '* * * * *', seconds: [0], minutes: [], hours: [], days: [], months: [], weekdays: [] },
            run: async (tx, rows) => {
              const problems: string[] = [];
              const result = { records: 0, used: 0 };
              let digest: DigestFields = { count: 0 };
              for await (const row of rows) {
                result.records += 1;
                const todo = decodeTodoRow(row, problems);
                if (todo === undefined) {
                  return jobFailed('stored-record-invalid', { table: 'todo', problems });
                }
                const input: TallyInput = { digest, title: todo.title };
                if (unmetTallyAssumptions(input).length > 0) {
                  continue;
                }
                const output = tally(input);
                const broken = brokenTallyInvariants(input, output);
                if (broken.length > 0) {
                  return jobFailed('invariant-broken', { operation: 'tally', broken });
                }
                digest = { ...digest, count: output.count };
                result.used += 1;
              }
              if (result.used === 0) {
                return { ...result, created: null };
              }
              const id = await tx.insert('digest', digestRow(digest));
              return { ...result, created: { ...digest, id } };
            },
          },
        ];
        """

    Scenario Outline: the jobs file of a shape with no jobs
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Todo","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"}], "operations": [], "functions": [], "types": []<jobs>}
        """
      When the jobs file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Job } from '@pickle/runtime';

        export const jobs: readonly Job[] = [];
        """

      Examples:
        | jobs        |
        |             |
        | , "jobs": [] |
        | , "jobs": [{"name":"tidy","each":"Todo","trigger":{"kind":"enters","field":"status","state":"done"},"run":"sweep"}] |
