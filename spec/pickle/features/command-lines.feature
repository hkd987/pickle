Feature: Command lines
  A library may be run as a command as well as imported as a module. Its shape file's command says
  what the command line is called, what it does in a line, the notes its usage ends with, and its
  commands. Each command runs one workflow of the library, whose parameters are the command's
  options: a flag is a bool, and an option that takes a value, such as <folder>, is text. The
  workflow gives the exit code. docs/adr/0010-command-lines.md has the design.

  A name is in kebab case when it is not empty and writing it in kebab case leaves it as it is.
  Every problem here is an error, located nowhere.

  Background:
    Given the shape:
      """
      {"entities": [], "machines": [], "operations": [], "types": [],
       "ports": [{"name": "files", "methods": [{"name": "list", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "optional": false}]}],
       "functions": [{"name": "indexCommand", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "dryRun", "type": {"kind": "scalar", "scalar": "bool"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files"]},
                     {"name": "listCommand", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false, "ports": ["files"]},
                     {"name": "count", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "dryRun", "type": {"kind": "scalar", "scalar": "bool"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}]}
      """

  @id:command-line
  Rule: A shape file's command line is read from the value of its command, for the shape and the kind of app; for a service it is the problem command-in-service, with the message 'A service has no command line of its own: it runs with serve and run. Take "command" out of the shape file.', and no command line; for a library, a value that is not a mapping, or that has keys other than name, summary, notes and commands, or whose name is not text in kebab case, or whose summary is not text, or whose notes are neither left out, null nor a list of text, or whose commands are not a mapping of at least one command, is the problem bad-command-line, with the message '"command" must have a name in kebab case, a summary, notes as a list of text if it has any, and at least one command.', and no command line; otherwise the problems are those of its commands, each read in the order written, and when there are none the command line has its name, its summary, its notes, none when they are left out or null, and its commands, in order

    Scenario: a library's command line
      When this command is read for a library:
        """
        {"name": "notes", "summary": "indexes a folder of notes.", "notes": ["The index is written to index.json.", "It reads every .md file."],
         "commands": {"index": {"help": "Index the notes in a folder", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}}
        """
      Then there are no problems
      And the command line is:
        """
        {"name": "notes", "summary": "indexes a folder of notes.", "notes": ["The index is written to index.json.", "It reads every .md file."],
         "commands": [{"name": "index", "help": "Index the notes in a folder", "runs": "indexCommand", "options": [{"name": "dir", "value": "folder"}, {"name": "dryRun"}]}]}
        """

    Scenario: notes left out
      When this command is read for a library:
        """
        {"name": "notes", "summary": "indexes a folder of notes.", "notes": null,
         "commands": {"index": {"help": "Index the notes in a folder", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}}
        """
      Then there are no problems
      And the command line's notes are []

    Scenario: a service has no command line
      When this command is read for a service:
        """
        {"name": "shop", "summary": "sells things.", "commands": {}}
        """
      Then there is no command line
      And the problems are:
        """
        [{"severity": "error", "code": "command-in-service", "message": "A service has no command line of its own: it runs with serve and run. Take \"command\" out of the shape file."}]
        """

    Scenario Outline: refusing a command line
      When this command is read for a library:
        """
        <value>
        """
      Then there is no command line
      And the problems are:
        """
        [{"severity": "error", "code": "bad-command-line", "message": "\"command\" must have a name in kebab case, a summary, notes as a list of text if it has any, and at least one command."}]
        """

      Examples:
        | value |
        | "notes" |
        | null |
        | {"name": "Notes", "summary": "s", "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}} |
        | {"name": "", "summary": "s", "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}} |
        | {"name": "notes", "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}} |
        | {"name": "notes", "summary": "s", "notes": "one", "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}} |
        | {"name": "notes", "summary": "s", "notes": ["one", 2], "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}} |
        | {"name": "notes", "summary": "s", "commands": {}} |
        | {"name": "notes", "summary": "s", "commands": ["index"]} |
        | {"name": "notes", "summary": "s", "usage": "x", "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}} |

  @id:command-entry
  Rule: A command of a command line is refused as the problem bad-command, with the message 'Command "', its name, '" must be named in kebab case, not help, and have help and runs, and options if it takes any.', when its name is not in kebab case or is help, or its value is not a mapping, has keys other than help, runs and options, has help or runs that is not text, or has options that are neither left out, null nor a mapping; otherwise each of its options, in order, is a flag when its value is "flag", and takes a value when its value is text that starts with "<" and ends with ">" with a name in kebab case between them, which is the name of its value; any other option is the problem bad-option, with the message 'Option "', its name, '" of command "', the command's name, '" must be flag, or a placeholder such as <folder>.'; a command with options left out or null has none; the problems of a command line's commands come in the order of its commands, and of a command's options in the order of its options

    Scenario Outline: refusing a command
      When this command is read for a library:
        """
        {"name": "notes", "summary": "s", "commands": {<command>}}
        """
      Then there is no command line
      And the problems are:
        """
        [{"severity": "error", "code": "bad-command", "message": "Command \"<name>\" must be named in kebab case, not help, and have help and runs, and options if it takes any."}]
        """

      Examples:
        | command                                                                     | name  |
        | "Index": {"help": "h", "runs": "indexCommand"}                              | Index |
        | "help": {"help": "h", "runs": "indexCommand"}                               | help  |
        | "index": "indexCommand"                                                     | index |
        | "index": {"help": "h"}                                                      | index |
        | "index": {"help": 1, "runs": "indexCommand"}                                | index |
        | "index": {"help": "h", "runs": "indexCommand", "options": ["dir"]}          | index |
        | "index": {"help": "h", "runs": "indexCommand", "summary": "s"}              | index |

    Scenario Outline: refusing an option
      When this command is read for a library:
        """
        {"name": "notes", "summary": "s", "commands": {"index": {"help": "h", "runs": "indexCommand", "options": {"dir": <value>, "dryRun": "flag"}}}}
        """
      Then there is no command line
      And the problems are:
        """
        [{"severity": "error", "code": "bad-option", "message": "Option \"dir\" of command \"index\" must be flag, or a placeholder such as <folder>."}]
        """

      Examples:
        | value      |
        | "folder"   |
        | "<Folder>" |
        | "<>"       |
        | "<folder"  |
        | true       |
        | null       |

    Scenario: every command's problems, in order
      When this command is read for a library:
        """
        {"name": "notes", "summary": "s", "commands": {"Index": {"help": "h", "runs": "indexCommand"}, "list": {"help": "h", "runs": "listCommand", "options": {"dir": "dir", "all": 1}}}}
        """
      Then there is no command line
      And the problems are:
        """
        [{"severity": "error", "code": "bad-command", "message": "Command \"Index\" must be named in kebab case, not help, and have help and runs, and options if it takes any."},
         {"severity": "error", "code": "bad-option", "message": "Option \"dir\" of command \"list\" must be flag, or a placeholder such as <folder>."},
         {"severity": "error", "code": "bad-option", "message": "Option \"all\" of command \"list\" must be flag, or a placeholder such as <folder>."}]
        """

  @id:command-runs
  Rule: A command whose options are all read runs the function of the shape that its runs names; when the shape has no such function, or the function lists no ports, or its parameters are not the command's options with the same names in the same order, each a bool for a flag and text for an option that takes a value, or it does not give an int, that is the problem command-mismatch, with the message 'Command "', its name, '" runs ', its runs, ", which must be a workflow that takes the command's options in order, a flag as bool and any other as text, and gives an int."

    Scenario Outline: a command that does not fit its workflow
      When this command is read for a library:
        """
        {"name": "notes", "summary": "s", "commands": {"index": {"help": "h", "runs": "<runs>", "options": <options>}}}
        """
      Then there is no command line
      And the problems are:
        """
        [{"severity": "error", "code": "command-mismatch", "message": "Command \"index\" runs <runs>, which must be a workflow that takes the command's options in order, a flag as bool and any other as text, and gives an int."}]
        """

      Examples:
        | runs         | options                                  |
        | nothing      | {"dir": "<folder>", "dryRun": "flag"}    |
        | count        | {"dir": "<folder>", "dryRun": "flag"}    |
        | listCommand  | {"dir": "<folder>"}                      |
        | indexCommand | {"dryRun": "flag", "dir": "<folder>"}    |
        | indexCommand | {"dir": "<folder>"}                      |
        | indexCommand | {"dir": "flag", "dryRun": "flag"}        |
        | indexCommand | {"dir": "<folder>", "dryRun": "<value>"} |
        | indexCommand | {"folder": "<folder>", "dryRun": "flag"} |
        | indexCommand | null                                     |

    Scenario: a command with no options runs a workflow with no parameters
      Given the shape also has the workflow reindex, which lists the ports files, takes nothing and gives an int
      When this command is read for a library:
        """
        {"name": "notes", "summary": "s", "commands": {"reindex": {"help": "Index again", "runs": "reindex"}}}
        """
      Then there are no problems
      And the command line's commands are:
        """
        [{"name": "reindex", "help": "Index again", "runs": "reindex", "options": []}]
        """
