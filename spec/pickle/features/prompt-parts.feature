Feature: Prompt parts
  Pickle asks the model for three things: a rule's tree, a body and a feature's step definitions.
  Each request is a prompt. These rules say how the parts that prompts share are written: a type
  and a callable in words, a rule's scenarios as a feature file writes them, what went wrong with a
  previous answer, and the form of each pattern the model fills in.

  Types, callables, cells, steps, rules, repairs, words and lines are written as JSON. Unless a
  scenario says otherwise, the shape has the machine CartStatus, whose states are open and paid;
  the machine Empty, which has no states; and a second machine named CartStatus, whose only state
  is void.

  Background:
    Given this shape:
      """
      { "machines": [ { "name": "CartStatus", "states": [ "open", "paid" ], "initial": "open", "transitions": [ { "from": "open", "to": "paid" } ], "requires": [] }, { "name": "Empty", "states": [], "initial": "", "transitions": [], "requires": [] }, { "name": "CartStatus", "states": [ "void" ], "initial": "void", "transitions": [], "requires": [] } ], "entities": [ { "name": "Cart", "fields": [ { "name": "total", "type": { "kind": "scalar", "scalar": "money" } }, { "name": "status", "type": { "kind": "machine", "machine": "CartStatus" } } ], "access": "authenticated" } ], "operations": [ { "kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [ { "name": "percent", "type": { "kind": "scalar", "scalar": "int" } } ], "changes": [ "total" ], "output": [], "access": "authenticated" }, { "kind": "operation", "name": "quote", "input": [ { "name": "amount", "type": { "kind": "scalar", "scalar": "money" } } ], "changes": [], "output": [ { "name": "fee", "type": { "kind": "scalar", "scalar": "money" } }, { "name": "tax", "type": { "kind": "scalar", "scalar": "money" } } ], "access": "public" } ], "functions": [], "types": [] }
      """

  @id:prompt-type-words
  Rule: A type's words in a prompt are, for a scalar, the scalar's name; for any JSON value, "any JSON value"; for a named type, its name; for a list, "list of " and the words in a prompt of its items' type; for a result, "result<", the words in a prompt of its value's type, ", ", those of its error's type, and ">"; and for a machine, the machine's name, ": one of " and the states of the shape's first machine with that name, each between single quotes, separated by " | ", with nothing after ": one of " when the shape has no machine with that name

    Scenario: a scalar is its name
      When the type {"kind":"scalar","scalar":"money"} is put in a prompt's words
      Then the words are "money"

    Scenario: any JSON value
      When the type {"kind":"json"} is put in a prompt's words
      Then the words are "any JSON value"

    Scenario: a named type is its name
      When the type {"kind":"named","name":"Report"} is put in a prompt's words
      Then the words are "Report"

    Scenario: a list of lists
      When the type {"kind":"list","of":{"kind":"list","of":{"kind":"scalar","scalar":"int"}}} is put in a prompt's words
      Then the words are "list of list of int"

    Scenario: a result names its value and its error
      When the type {"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}} is put in a prompt's words
      Then the words are "result<Report, list of text>"

    Scenario: a machine lists the first machine's states
      When the type {"kind":"machine","machine":"CartStatus"} is put in a prompt's words
      Then the words are "CartStatus: one of 'open' | 'paid'"

    Scenario: a list of a machine
      When the type {"kind":"list","of":{"kind":"machine","machine":"CartStatus"}} is put in a prompt's words
      Then the words are "list of CartStatus: one of 'open' | 'paid'"

    Scenario: a machine with no states
      When the type {"kind":"machine","machine":"Empty"} is put in a prompt's words
      Then the words are "Empty: one of "

    Scenario: a machine the shape does not have
      When the type {"kind":"machine","machine":"Ghost"} is put in a prompt's words
      Then the words are "Ghost: one of "

  @id:callable-label
  Rule: A callable's label is, for a function, its name and " (a function)"; for an operation that acts on an entity, its name, " (acts on one ", the entity's name and ")"; and for any other operation, its name

    Scenario: a function
      When the label of this callable is written:
        """
        { "kind": "function", "name": "kebabCase", "params": [ { "name": "name", "type": { "kind": "scalar", "scalar": "text" } } ], "output": { "kind": "scalar", "scalar": "text" }, "uses": [ "words" ], "internal": false }
        """
      Then the label is "kebabCase (a function)"

    Scenario: an operation on an entity
      When the label of this callable is written:
        """
        { "kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [ { "name": "percent", "type": { "kind": "scalar", "scalar": "int" } } ], "changes": [ "total" ], "output": [], "access": "authenticated" }
        """
      Then the label is "applyCoupon (acts on one Cart)"

    Scenario: an operation on no entity
      When the label of this callable is written:
        """
        { "kind": "operation", "name": "quote", "input": [ { "name": "amount", "type": { "kind": "scalar", "scalar": "money" } } ], "changes": [], "output": [ { "name": "fee", "type": { "kind": "scalar", "scalar": "money" } }, { "name": "tax", "type": { "kind": "scalar", "scalar": "money" } } ], "access": "public" }
        """
      Then the label is "quote"

  @id:prompt-table-row
  Rule: A row of a table in a prompt is "| ", its cells separated by " | ", and " |", where in each cell every backslash is written twice, then every pipe is written after a backslash, and then every line feed is written as a backslash and the letter n, while a carriage return is kept as it is

    Scenario: plain cells
      When the cells ["a b","c"] are written as a row of a table
      Then the row is:
        """
        "| a b | c |"
        """

    Scenario: no cells
      When the cells [] are written as a row of a table
      Then the row is:
        """
        "|  |"
        """

    Scenario: an empty cell
      When the cells ["","x"] are written as a row of a table
      Then the row is:
        """
        "|  | x |"
        """

    Scenario: a pipe, a backslash and a line break
      When the cells ["x|y","back\\slash","two\nlines"] are written as a row of a table
      Then the row is:
        """
        "| x\\|y | back\\\\slash | two\\nlines |"
        """

    Scenario: a backslash before a pipe is doubled first
      When the cells ["\\|"] are written as a row of a table
      Then the row is:
        """
        "| \\\\\\| |"
        """

    Scenario: a backslash and an n are not a line break
      When the cells ["\\n"] are written as a row of a table
      Then the row is:
        """
        "| \\\\n |"
        """

    Scenario: a carriage return is kept as it is
      When the cells ["a\rb","c\r\nd"] are written as a row of a table
      Then the row is:
        """
        "| a\rb | c\r\\nd |"
        """

  @id:doc-string-lines
  Rule: A step's doc string lines, with a pad, are none when the step has no doc string; otherwise they are three double quotes after the pad, then each line of the doc string, split at each line feed, with any carriage return kept in its line, after the pad unless the line is empty, which stays empty, and then three double quotes after the pad

    Scenario: a step with no doc string
      When the doc string lines of this step are written with a pad of two spaces:
        """
        { "keyword": "When", "text": "it runs", "line": 3 }
        """
      Then the lines are:
        """
        []
        """

    Scenario: a doc string with an empty line and an indented line
      When the doc string lines of this step are written with a pad of two spaces:
        """
        { "keyword": "Given", "text": "this text:", "line": 3, "docString": "first line\n\n  indented" }
        """
      Then the lines are:
        """
        [
         "  \u0022\u0022\u0022",
         "  first line",
         "",
         "    indented",
         "  \u0022\u0022\u0022"
        ]
        """

    Scenario: an empty doc string
      When the doc string lines of this step are written with a pad of four spaces:
        """
        { "keyword": "Given", "text": "this text:", "line": 3, "docString": "" }
        """
      Then the lines are:
        """
        [
         "    \u0022\u0022\u0022",
         "",
         "    \u0022\u0022\u0022"
        ]
        """

    Scenario: no pad
      When the doc string lines of this step are written with no pad:
        """
        { "keyword": "Given", "text": "this text:", "line": 3, "docString": "a\nb" }
        """
      Then the lines are:
        """
        [
         "\u0022\u0022\u0022",
         "a",
         "b",
         "\u0022\u0022\u0022"
        ]
        """

    Scenario: a carriage return stays in its line
      When the doc string lines of this step are written with a pad of two spaces:
        """
        { "keyword": "Given", "text": "this text:", "line": 3, "docString": "a\r\nb\rc" }
        """
      Then the lines are:
        """
        [
         "  \u0022\u0022\u0022",
         "  a\r",
         "  b\rc",
         "  \u0022\u0022\u0022"
        ]
        """

  @id:scenario-lines
  Rule: A rule's scenario lines, with a pad, are for each of its scenarios in order: the pad, "Scenario Outline" when the scenario has examples tables and "Scenario" when it has none, ": " and its name; then for each of its steps, the pad, two spaces, the step's keyword, a space and its text, followed by the step's doc string lines with the pad and four more spaces; and then for each of its examples tables, the pad, two spaces and "Examples:", followed by its header and each of its rows as a row of a table in a prompt, after the pad and four more spaces

    Scenario: a plain scenario
      When the scenario lines of this rule are written with a pad of two spaces:
        """
        { "id": "kebab-joins", "text": "Kebab case joins the words with hyphens", "assumes": [], "level": "standard", "scenarios": [ { "name": "two words", "line": 6, "steps": [ { "keyword": "When", "text": "the name \"a b\" is written in kebab case", "line": 7 }, { "keyword": "Then", "text": "it is \"a-b\"", "line": 8 } ], "examples": [] } ], "feature": "features/names.feature", "location": { "file": "features/names.feature", "line": 4 } }
        """
      Then the lines are:
        """
        [
         "  Scenario: two words",
         "    When the name \"a b\" is written in kebab case",
         "    Then it is \"a-b\""
        ]
        """

    Scenario: an outline, with its rows written as a table writes them
      When the scenario lines of this rule are written with no pad:
        """
        { "id": "kebab-stable", "text": "Kebab case of a name in kebab case is the same name", "assumes": [ "The name has at most twenty letters" ], "level": "standard", "scenarios": [ { "name": "stable names", "line": 13, "steps": [ { "keyword": "When", "text": "the name \"<name>\" is written in kebab case twice", "line": 14 }, { "keyword": "Then", "text": "both are \"<kebab>\"", "line": 15 } ], "examples": [ { "header": [ "name", "kebab" ], "rows": [ [ "a b", "a-b" ], [ "x|y", "x|y" ], [ "back\\slash", "back\\slash" ] ] } ] } ], "feature": "features/names.feature", "location": { "file": "features/names.feature", "line": 11 }, "pattern": "idempotent" }
        """
      Then the lines are:
        """
        [
         "Scenario Outline: stable names",
         "  When the name \"<name>\" is written in kebab case twice",
         "  Then both are \"<kebab>\"",
         "  Examples:",
         "    | name | kebab |",
         "    | a b | a-b |",
         "    | x\\|y | x\\|y |",
         "    | back\\\\slash | back\\\\slash |"
        ]
        """

    Scenario: a step with a doc string
      When the scenario lines of this rule are written with a pad of five spaces:
        """
        { "id": "words-split", "text": "Words split at spaces", "assumes": [], "level": "standard", "scenarios": [ { "name": "a long name", "line": 22, "steps": [ { "keyword": "When", "text": "this name is split:", "line": 23, "docString": "first line\n\n  indented" }, { "keyword": "Then", "text": "there are 3 words", "line": 28 } ], "examples": [] } ], "feature": "features/names.feature", "location": { "file": "features/names.feature", "line": 20 } }
        """
      Then the lines are:
        """
        [
         "     Scenario: a long name",
         "       When this name is split:",
         "         \u0022\u0022\u0022",
         "         first line",
         "",
         "           indented",
         "         \u0022\u0022\u0022",
         "       Then there are 3 words"
        ]
        """

    Scenario: two examples tables, then another scenario
      When the scenario lines of this rule are written with a pad of one space:
        """
        { "id": "kebab-stable", "text": "Kebab case of a name in kebab case is the same name", "assumes": [ "The name has at most twenty letters" ], "level": "standard", "scenarios": [ { "name": "stable names", "line": 13, "steps": [ { "keyword": "When", "text": "the name \"<name>\" is written in kebab case twice", "line": 14 }, { "keyword": "Then", "text": "both are \"<kebab>\"", "line": 15 } ], "examples": [ { "header": [ "name", "kebab" ], "rows": [ [ "a b", "a-b" ], [ "x|y", "x|y" ], [ "back\\slash", "back\\slash" ] ] }, { "header": [ "name", "kebab" ], "rows": [] } ] }, { "name": "two words", "line": 6, "steps": [ { "keyword": "When", "text": "the name \"a b\" is written in kebab case", "line": 7 }, { "keyword": "Then", "text": "it is \"a-b\"", "line": 8 } ], "examples": [] } ], "feature": "features/names.feature", "location": { "file": "features/names.feature", "line": 11 }, "pattern": "idempotent" }
        """
      Then the lines are:
        """
        [
         " Scenario Outline: stable names",
         "   When the name \"<name>\" is written in kebab case twice",
         "   Then both are \"<kebab>\"",
         "   Examples:",
         "     | name | kebab |",
         "     | a b | a-b |",
         "     | x\\|y | x\\|y |",
         "     | back\\\\slash | back\\\\slash |",
         "   Examples:",
         "     | name | kebab |",
         " Scenario: two words",
         "   When the name \"a b\" is written in kebab case",
         "   Then it is \"a-b\""
        ]
        """

    Scenario: a rule with no scenarios
      When the scenario lines of this rule are written with a pad of two spaces:
        """
        { "id": "kebab-joins", "text": "Kebab case joins the words with hyphens", "assumes": [], "level": "standard", "scenarios": [], "feature": "features/names.feature", "location": { "file": "features/names.feature", "line": 4 } }
        """
      Then the lines are:
        """
        []
        """

  @id:repair-lines
  Rule: A repair's lines, for what was answered, are: an empty line; "Your previous ", what was answered, and " failed the checks:"; three backticks; the previous answer with the white space at both of its ends removed; three backticks; an empty line; "The failures, each found by a deterministic check:"; "- " and each failure, in order; an empty line; and "Fix every failure. Change only what the failures require."

    Scenario: two failures
      When the lines of this repair are written for "body":
        """
        { "previous": "return 1;", "failures": [ "line 1: bad", "kebab-joins failed" ] }
        """
      Then the lines are:
        """
        [
         "",
         "Your previous body failed the checks:",
         "```",
         "return 1;",
         "```",
         "",
         "The failures, each found by a deterministic check:",
         "- line 1: bad",
         "- kebab-joins failed",
         "",
         "Fix every failure. Change only what the failures require."
        ]
        """

    Scenario: the previous answer is trimmed
      When the lines of this repair are written for "answer":
        """
        { "previous": "\n  {\"bad\": true}\t \n", "failures": [ "pattern.on is wrong" ] }
        """
      Then the lines are:
        """
        [
         "",
         "Your previous answer failed the checks:",
         "```",
         "{\"bad\": true}",
         "```",
         "",
         "The failures, each found by a deterministic check:",
         "- pattern.on is wrong",
         "",
         "Fix every failure. Change only what the failures require."
        ]
        """

    Scenario: no failures
      When the lines of this repair are written for "module":
        """
        { "previous": "", "failures": [] }
        """
      Then the lines are:
        """
        [
         "",
         "Your previous module failed the checks:",
         "```",
         "",
         "```",
         "",
         "The failures, each found by a deterministic check:",
         "",
         "Fix every failure. Change only what the failures require."
        ]
        """

  @id:pattern-form
  Rule: A pattern's form is the text shown below for it: for each supported pattern, the object the model fills in, and for round-trip, which is not supported yet, "(not supported yet)"

    Scenario: the form of bounds
      When the form of the pattern "bounds" is written
      Then the form is:
        """
        {"kind": "bounds", "on": "<output path>", "min": {"value": <integer>} or {"ref": "<path>"}, "max": {"value": <integer>} or {"ref": "<path>"}} (give min, max or both)
        """

    Scenario: the form of monotonic
      When the form of the pattern "monotonic" is written
      Then the form is:
        """
        {"kind": "monotonic", "in": "<input path>", "on": "<output path>", "direction": "increasing" or "decreasing"}
        """

    Scenario: the form of conservation
      When the form of the pattern "conservation" is written
      Then the form is:
        """
        {"kind": "conservation", "from": ["<input path>", ...], "to": ["<output path>", ...]}
        """

    Scenario: the form of idempotent
      When the form of the pattern "idempotent" is written
      Then the form is:
        """
        {"kind": "idempotent"}
        """

    Scenario: the form of total
      When the form of the pattern "total" is written
      Then the form is:
        """
        {"kind": "total"}
        """

    Scenario: the form of round-trip
      When the form of the pattern "round-trip" is written
      Then the form is:
        """
        (not supported yet)
        """
