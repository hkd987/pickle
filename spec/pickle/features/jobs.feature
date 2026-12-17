Feature: Jobs in the shape file
  A service's shape file declares work that no request starts under jobs. A job reads the records
  of one entity, named by each. It runs on a schedule, or whenever one of those records moves into
  a state of one of its machine fields (enters). For each record it runs an operation (run): on the
  record itself, or, when into names another entity, on a new record of that entity, which the job
  then stores. Pickle reads each job against the entities, machines and operations the shape
  declares, and reports what is wrong with it in plain words.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Entities, machines, operations, jobs, problems and other values are written as JSON.
  Unless a scenario says otherwise, the shape declares the machine TodoStatus, with the states open,
  done and archived; the entities Todo, with a title (text) and a status (TodoStatus), Digest, with
  open and done (int), and Notice, with a message (text); and the operations archive, on Todo, which
  changes its status; rename, on Todo, which takes a title and changes it; tally, on Digest, which
  takes a status (TodoStatus) and changes open and done; announce, on Notice, which takes a title
  (text) and changes the message; and ping, on no entity, which gives ok (bool).

  Background:
    Given the shape declares these entities, machines and operations:
      """
      {"machines": [{"name": "TodoStatus", "states": ["open", "done", "archived"], "initial": "open", "transitions": [{"from": "open", "to": "done"}, {"from": "done", "to": "archived"}], "requires": []}],
       "entities": [
        {"name": "Todo", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "status", "type": {"kind": "machine", "machine": "TodoStatus"}}], "access": "authenticated"},
        {"name": "Digest", "fields": [{"name": "open", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "done", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated"},
        {"name": "Notice", "fields": [{"name": "message", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}
       ],
       "operations": [
        {"kind": "operation", "name": "archive", "on": "Todo", "input": [], "changes": ["status"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "rename", "on": "Todo", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["title"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "tally", "on": "Digest", "input": [{"name": "status", "type": {"kind": "machine", "machine": "TodoStatus"}}], "changes": ["open", "done"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "announce", "on": "Notice", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["message"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "authenticated"}
       ]}
      """

  @id:job-names
  Rule: A job's name must be a name in camelCase that is neither reserved nor a keyword, checked as "Job " and the name; a job whose name has problems is still read

    Scenario Outline: reading a job's name
      When the job "<name>" is read from:
        """
        {"each": "Todo", "schedule": "0 * * * *", "run": "archive"}
        """
      Then the job is:
        """
        {"name": "<name>", "each": "Todo", "trigger": {"kind": "schedule", "schedule": {"text": "0 * * * *", "seconds": [0], "minutes": [0], "hours": [], "days": [], "months": [], "weekdays": []}}, "run": "archive"}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | name            | problems |
        | archiveFinished | []       |
        | ArchiveFinished | [{"severity": "error", "code": "bad-name", "message": "Job ArchiveFinished \"ArchiveFinished\" must be written in camelCase, starting with a lowercase letter."}] |
        | default         | [{"severity": "error", "code": "reserved-name", "message": "Job default \"default\" uses a reserved word; choose another name."}] |

  @id:job-keys
  Rule: A job is a mapping; anything else is refused as bad-job, with the message where it is ("jobs." and its name), then ' must say what it reads ("each"), when it runs ("schedule" or "enters") and what it runs ("run").', and declares nothing; keys other than each, schedule, enters, into and run are an unknown-key problem with the message where it is, " has unknown keys: ", those keys in order joined by a comma and a space, and "."

    Scenario Outline: refusing a job that is not a mapping
      When the job "archiveFinished" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "bad-job", "message": "jobs.archiveFinished must say what it reads (\"each\"), when it runs (\"schedule\" or \"enters\") and what it runs (\"run\")."}]
        """

      Examples:
        | value       |
        | "archive"   |
        | null        |
        | ["each"]    |

    Scenario: a job with unknown keys is still read
      When the job "archiveFinished" is read from:
        """
        {"each": "Todo", "every": "hour", "schedule": "0 * * * *", "run": "archive", "retries": 3}
        """
      Then the job is:
        """
        {"name": "archiveFinished", "each": "Todo", "trigger": {"kind": "schedule", "schedule": {"text": "0 * * * *", "seconds": [0], "minutes": [0], "hours": [], "days": [], "months": [], "weekdays": []}}, "run": "archive"}
        """
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-key", "message": "jobs.archiveFinished has unknown keys: every, retries."}]
        """

  @id:job-each
  Rule: A job's each must be the name of an entity the shape declares, written as text; each left out is a missing-each problem with the message where the job is, ' must name the entity whose records it reads in "each".'; anything else is an unknown-entity problem with the message where the job is, ".each names ", the value written as JSON with no white space and its keys in the order written, and ", which is not a declared entity."; either way the job declares nothing

    Scenario Outline: refusing what a job reads
      When the job "archiveFinished" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                      | problems |
        | {"schedule": "0 * * * *", "run": "archive"}                | [{"severity": "error", "code": "missing-each", "message": "jobs.archiveFinished must name the entity whose records it reads in \"each\"."}] |
        | {"each": "Order", "schedule": "0 * * * *", "run": "archive"} | [{"severity": "error", "code": "unknown-entity", "message": "jobs.archiveFinished.each names \"Order\", which is not a declared entity."}] |
        | {"each": ["Todo"], "schedule": "0 * * * *", "run": "archive"} | [{"severity": "error", "code": "unknown-entity", "message": "jobs.archiveFinished.each names [\"Todo\"], which is not a declared entity."}] |
        | {"each": null, "schedule": "0 * * * *", "run": "archive"}  | [{"severity": "error", "code": "unknown-entity", "message": "jobs.archiveFinished.each names null, which is not a declared entity."}] |
        | {"each": "todo", "enters": {"status": "gone"}, "run": "archive"} | [{"severity": "error", "code": "unknown-entity", "message": "jobs.archiveFinished.each names \"todo\", which is not a declared entity."}] |

  @id:job-trigger
  Rule: A job has either schedule or enters; both are a bad-trigger problem with the message where the job is, ' must have "schedule" or "enters", not both.', and neither is a bad-trigger problem with the message where the job is, ' must say when it runs, with "schedule" or "enters".'; a schedule that is not text is a bad-schedule problem with the message where the job is, '.schedule must be a cron expression, such as "0 * * * *".'; a schedule that is text is read as a schedule, and each of its problems is a bad-schedule problem with the message where the job is, ".schedule ", its text written as JSON, ": ", the problem and "."; enters must be a mapping with exactly one key, or it is a bad-enters problem with the message where the job is, ".enters must map one machine field of ", the entity each names, " to one of its states, such as {status: done}."; that key must be a field of the entity whose type is a machine, the first of the shape's machines with that machine's name, or it is a not-a-machine-field problem with the message where the job is, '.enters names "', the key, '", which is not a machine field of ', the entity, "."; its value must be text that is one of that machine's states, or it is an unknown-state problem with the message where the job is, ".enters names ", the value written as JSON with no white space and its keys in the order written, ", which is not a state of ", the machine's name, "."; a job whose trigger has a problem declares nothing; otherwise its trigger is its schedule, read, or the field and the state it enters

    Scenario Outline: reading when a job runs
      When the job "watch" is read from:
        """
        {"each": "Todo", <trigger>, "run": "archive"}
        """
      Then the job's trigger is:
        """
        <read>
        """
      And the problems are:
        """
        []
        """

      Examples:
        | trigger                         | read |
        | "schedule": "*/5 * * * * *"     | {"kind": "schedule", "schedule": {"text": "*/5 * * * * *", "seconds": [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55], "minutes": [], "hours": [], "days": [], "months": [], "weekdays": []}} |
        | "schedule": "30 6 * * 1-5"      | {"kind": "schedule", "schedule": {"text": "30 6 * * 1-5", "seconds": [0], "minutes": [30], "hours": [6], "days": [], "months": [], "weekdays": [1, 2, 3, 4, 5]}} |
        | "enters": {"status": "done"}    | {"kind": "enters", "field": "status", "state": "done"} |
        | "enters": {"status": "open"}    | {"kind": "enters", "field": "status", "state": "open"} |

    Scenario Outline: refusing when a job runs
      When the job "watch" is read from:
        """
        {"each": "Todo", <trigger>"run": "archive"}
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | trigger                                          | problems |
        |                                                  | [{"severity": "error", "code": "bad-trigger", "message": "jobs.watch must say when it runs, with \"schedule\" or \"enters\"."}] |
        | "schedule": "0 * * * *", "enters": {"status": "done"}, | [{"severity": "error", "code": "bad-trigger", "message": "jobs.watch must have \"schedule\" or \"enters\", not both."}] |
        | "schedule": 5,                                   | [{"severity": "error", "code": "bad-schedule", "message": "jobs.watch.schedule must be a cron expression, such as \"0 * * * *\"."}] |
        | "schedule": null,                                | [{"severity": "error", "code": "bad-schedule", "message": "jobs.watch.schedule must be a cron expression, such as \"0 * * * *\"."}] |
        | "schedule": "0 99 * * MON",                      | [{"severity": "error", "code": "bad-schedule", "message": "jobs.watch.schedule \"0 99 * * MON\": the hour field allows 0 to 23, not 99."}, {"severity": "error", "code": "bad-schedule", "message": "jobs.watch.schedule \"0 99 * * MON\": the weekday field \"MON\" must be \"*\", or numbers, ranges a-b and steps */n or a-b/n, separated by commas."}] |
        | "schedule": "hourly",                            | [{"severity": "error", "code": "bad-schedule", "message": "jobs.watch.schedule \"hourly\": must have five fields (minute hour day month weekday) or six (second minute hour day month weekday)."}] |
        | "enters": "done",                                | [{"severity": "error", "code": "bad-enters", "message": "jobs.watch.enters must map one machine field of Todo to one of its states, such as {status: done}."}] |
        | "enters": {},                                    | [{"severity": "error", "code": "bad-enters", "message": "jobs.watch.enters must map one machine field of Todo to one of its states, such as {status: done}."}] |
        | "enters": {"status": "done", "title": "x"},      | [{"severity": "error", "code": "bad-enters", "message": "jobs.watch.enters must map one machine field of Todo to one of its states, such as {status: done}."}] |
        | "enters": {"title": "done"},                     | [{"severity": "error", "code": "not-a-machine-field", "message": "jobs.watch.enters names \"title\", which is not a machine field of Todo."}] |
        | "enters": {"owner": "done"},                     | [{"severity": "error", "code": "not-a-machine-field", "message": "jobs.watch.enters names \"owner\", which is not a machine field of Todo."}] |
        | "enters": {"status": "closed"},                  | [{"severity": "error", "code": "unknown-state", "message": "jobs.watch.enters names \"closed\", which is not a state of TodoStatus."}] |
        | "enters": {"status": ["done"]},                  | [{"severity": "error", "code": "unknown-state", "message": "jobs.watch.enters names [\"done\"], which is not a state of TodoStatus."}] |

  @id:job-run
  Rule: A job's run must be the name of an operation the shape declares, written as text, or it is an unknown-operation problem with the message where the job is, ".run names ", the value written as JSON with no white space and its keys in the order written, or null when run is left out, and ", which is not a declared operation."; its into, when it is there, must be the name of an entity the shape declares, written as text, or it is an unknown-entity problem with the message where the job is, ".into names ", the value written the same way, and ", which is not a declared entity."; an into that names the entity each names is a same-entity problem with the message where the job is, ' makes a record of the entity it reads; "into" must name another entity.'; a job with any of these problems declares nothing

    Scenario Outline: refusing what a job runs
      When the job "countTodos" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"each": "Todo", "schedule": "0 * * * *"} | [{"severity": "error", "code": "unknown-operation", "message": "jobs.countTodos.run names null, which is not a declared operation."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "run": "count"} | [{"severity": "error", "code": "unknown-operation", "message": "jobs.countTodos.run names \"count\", which is not a declared operation."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "run": {"op": "tally"}} | [{"severity": "error", "code": "unknown-operation", "message": "jobs.countTodos.run names {\"op\":\"tally\"}, which is not a declared operation."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "into": "Report", "run": "tally"} | [{"severity": "error", "code": "unknown-entity", "message": "jobs.countTodos.into names \"Report\", which is not a declared entity."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "into": null, "run": "tally"} | [{"severity": "error", "code": "unknown-entity", "message": "jobs.countTodos.into names null, which is not a declared entity."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "into": "Todo", "run": "archive"} | [{"severity": "error", "code": "same-entity", "message": "jobs.countTodos makes a record of the entity it reads; \"into\" must name another entity."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "into": "Report", "run": "count"} | [{"severity": "error", "code": "unknown-operation", "message": "jobs.countTodos.run names \"count\", which is not a declared operation."}, {"severity": "error", "code": "unknown-entity", "message": "jobs.countTodos.into names \"Report\", which is not a declared entity."}] |

    Scenario: a job that makes a record of another entity
      When the job "countTodos" is read from:
        """
        {"each": "Todo", "schedule": "0 6 * * *", "into": "Digest", "run": "tally"}
        """
      Then the job is:
        """
        {"name": "countTodos", "each": "Todo", "trigger": {"kind": "schedule", "schedule": {"text": "0 6 * * *", "seconds": [0], "minutes": [0], "hours": [6], "days": [], "months": [], "weekdays": []}}, "into": "Digest", "run": "tally"}
        """
      And the problems are:
        """
        []
        """

  @id:job-fit
  Rule: When a job is not refused for its each, its trigger, its run or its into, the operation it runs must fit it, and each way it does not is a job-mismatch problem, in this order; without into, the operation must act on the entity each names, or the message is where the job is, " runs ", the operation's name, ", which does not act on ", that entity, '; without "into", a job runs an operation on the records it reads.', and it must take no input, or the message is where the job is, " runs ", the operation's name, ", which takes input; an operation run on the records a job reads takes none."; with into, the operation must act on the entity into names, or the message is where the job is, " runs ", the operation's name, ", which does not act on ", that entity, '; with "into", a job runs an operation on the record it makes.', and each of its input fields, in order, must have the name and the type of a field of the entity each names, or the message is where the job is, " runs ", the operation's name, ', whose input "', the input field's name, '" is not a field of ', the entity each names, " with the same type."; a job whose operation does not fit is still declared

    Scenario Outline: checking that the operation fits the job
      When the job "work" is read from:
        """
        <value>
        """
      Then the job is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"each": "Todo", "schedule": "0 * * * *", "run": "archive"} | [] |
        | {"each": "Todo", "enters": {"status": "done"}, "run": "archive"} | [] |
        | {"each": "Todo", "schedule": "0 * * * *", "into": "Digest", "run": "tally"} | [] |
        | {"each": "Todo", "enters": {"status": "done"}, "into": "Notice", "run": "announce"} | [] |
        | {"each": "Todo", "schedule": "0 * * * *", "run": "tally"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs tally, which does not act on Todo; without \"into\", a job runs an operation on the records it reads."}, {"severity": "error", "code": "job-mismatch", "message": "jobs.work runs tally, which takes input; an operation run on the records a job reads takes none."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "run": "rename"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs rename, which takes input; an operation run on the records a job reads takes none."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "run": "ping"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs ping, which does not act on Todo; without \"into\", a job runs an operation on the records it reads."}] |
        | {"each": "Todo", "schedule": "0 * * * *", "into": "Digest", "run": "archive"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs archive, which does not act on Digest; with \"into\", a job runs an operation on the record it makes."}] |
        | {"each": "Digest", "schedule": "0 * * * *", "into": "Notice", "run": "announce"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs announce, whose input \"title\" is not a field of Digest with the same type."}] |
        | {"each": "Notice", "schedule": "0 * * * *", "into": "Digest", "run": "tally"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs tally, whose input \"status\" is not a field of Notice with the same type."}] |
        | {"each": "Notice", "schedule": "0 * * * *", "into": "Todo", "run": "rename"} | [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs rename, whose input \"title\" is not a field of Notice with the same type."}] |

    Scenario: an input field with the name of a field of another type does not fit
      Given the shape declares these entities, machines and operations:
        """
        {"machines": [],
         "entities": [
          {"name": "Todo", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated"},
          {"name": "Notice", "fields": [{"name": "message", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}
         ],
         "operations": [
          {"kind": "operation", "name": "announce", "on": "Notice", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["message"], "output": [], "access": "authenticated"}
         ]}
        """
      When the job "work" is read from:
        """
        {"each": "Todo", "schedule": "0 * * * *", "into": "Notice", "run": "announce"}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "job-mismatch", "message": "jobs.work runs announce, whose input \"title\" is not a field of Todo with the same type."}]
        """

  @id:job-problems
  Rule: A job's problems come in this order: its name's, its keys', its each's, its trigger's, its run's, its into's, and its fit's; when its each has a problem, nothing else about it is checked; the job is declared, whatever its problems, unless it is refused; it has its name, its each, its trigger, its into when it has one, and its run

    Scenario: a job with something wrong in several places
      When the job "Work" is read from:
        """
        {"each": "Todo", "when": "later", "schedule": "0 0 * * 9", "run": "count"}
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "bad-name", "message": "Job Work \"Work\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "unknown-key", "message": "jobs.Work has unknown keys: when."}, {"severity": "error", "code": "bad-schedule", "message": "jobs.Work.schedule \"0 0 * * 9\": the weekday field allows 0 to 7, not 9."}, {"severity": "error", "code": "unknown-operation", "message": "jobs.Work.run names \"count\", which is not a declared operation."}]
        """

    Scenario: a job whose each is wrong has nothing else checked
      When the job "work" is read from:
        """
        {"each": "Order", "enters": {"status": "gone"}, "into": "Report", "run": "count"}
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-entity", "message": "jobs.work.each names \"Order\", which is not a declared entity."}]
        """

    Scenario: a queue job that makes a notice
      When the job "announceDone" is read from:
        """
        {"run": "announce", "into": "Notice", "enters": {"status": "done"}, "each": "Todo"}
        """
      Then the job is:
        """
        {"name": "announceDone", "each": "Todo", "trigger": {"kind": "enters", "field": "status", "state": "done"}, "into": "Notice", "run": "announce"}
        """
      And the problems are:
        """
        []
        """
