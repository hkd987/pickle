Feature: A library's functions in words
  A library's scenarios call its functions directly. The test generator reads what each function
  takes and returns, and how the values of the declared types look, written once as data and once
  in words. These rules say how each of those is written.
  A workflow is a function that calls ports, which the code that imports the library provides; the
  contract says which ports each workflow calls, and what each port's methods take and answer.

  Shapes are written as JSON, and a list a shape leaves out is empty. Unless a scenario says
  otherwise, the library has the machine Light; the functions total, paint and check, and helper,
  which is internal; and the declared types Color, Report, Step, Memo, Point and Toggle.

  Background:
    Given this library:
      """
      {"machines": [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [], "requires": []}],
       "entities": [], "operations": [],
       "functions": [
        {"kind": "function", "name": "total", "params": [{"name": "prices", "type": {"kind": "list", "of": {"kind": "scalar", "scalar": "money"}}}, {"name": "tip", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "money"}, "uses": [], "internal": false},
        {"kind": "function", "name": "paint", "params": [{"name": "color", "type": {"kind": "named", "name": "Color"}}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}}], "output": {"kind": "named", "name": "Report"}, "uses": ["total"], "internal": false},
        {"kind": "function", "name": "check", "params": [{"name": "input", "type": {"kind": "json"}}], "output": {"kind": "result", "value": {"kind": "named", "name": "Report"}, "error": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}}, "uses": [], "internal": false},
        {"kind": "function", "name": "helper", "params": [], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": true}
       ],
       "types": [
        {"kind": "enum", "name": "Color", "values": ["red", "dark \"blue\"", "back\\slash"]},
        {"kind": "record", "name": "Report", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}, "optional": false}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "optional": false}]},
        {"kind": "union", "name": "Step", "variants": [{"name": "add", "fields": [{"name": "amount", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}, {"name": "memo", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "by", "type": {"kind": "machine", "machine": "Light"}, "optional": true}], "record": "Memo"}, {"name": "stop", "fields": []}]},
        {"kind": "record", "name": "Memo", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "by", "type": {"kind": "machine", "machine": "Light"}, "optional": true}], "tag": "memo"},
        {"kind": "record", "name": "Point", "fields": [{"name": "x", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "y", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]},
        {"kind": "union", "name": "Toggle", "variants": [{"name": "on", "fields": []}, {"name": "off", "fields": []}]}
       ]}
      """

  @id:type-entry
  Rule: A declared type's entry is an object: for an enum, "name", its name, and "values", its values; for a record, "name", its name, then "kind", its tag, when it has one, and "fields", its fields; for a union, "name", its name, and "variants", each an object with "kind", the variant's name, then "record", the record it names, when it names one, and "fields", the variant's fields; each field is an object with "name", the field's name, "type", its type in words, and "optional", whether it may be left out; the keys of every object are in the order given here

    Scenario: the entry of an enum
      When the entry of the declared type "Color" is written
      Then the entry is, with the keys of every object in this order:
        """
        {"name":"Color","values":["red","dark \"blue\"","back\\slash"]}
        """

    Scenario: the entry of a record
      When the entry of the declared type "Report" is written
      Then the entry is, with the keys of every object in this order:
        """
        {"name":"Report","fields":[{"name":"total","type":"money","optional":false},{"name":"note","type":"text","optional":true},{"name":"steps","type":"list of Step","optional":false}]}
        """

    Scenario: the entry of a record with a tag
      When the entry of the declared type "Memo" is written
      Then the entry is, with the keys of every object in this order:
        """
        {"name":"Memo","kind":"memo","fields":[{"name":"text","type":"text","optional":false},{"name":"by","type":"one of off | on","optional":true}]}
        """

    Scenario: the entry of a union
      When the entry of the declared type "Step" is written
      Then the entry is, with the keys of every object in this order:
        """
        {"name":"Step","variants":[{"kind":"add","fields":[{"name":"amount","type":"int","optional":false}]},{"kind":"memo","record":"Memo","fields":[{"name":"text","type":"text","optional":false},{"name":"by","type":"one of off | on","optional":true}]},{"kind":"stop","fields":[]}]}
        """

    Scenario: the entry of a union whose variants have no fields
      When the entry of the declared type "Toggle" is written
      Then the entry is, with the keys of every object in this order:
        """
        {"name":"Toggle","variants":[{"kind":"on","fields":[]},{"kind":"off","fields":[]}]}
        """

  @id:type-line
  Rule: A declared type's line is, for an enum, "- ", a backtick, its name, a backtick, " is one of ", each of its values written as a JSON string, separated by ", ", and "."; for a record, "- ", a backtick, its name, a backtick, " is an object ", its fields as an object in words, with its tag as the kind when it has one, and "."; for a union, "- ", a backtick, its name, a backtick, ' is an object whose "kind" says which of these it is: ', each variant's own fields as an object in words with the variant's name as the kind, separated by " or ", and "."; a variant's own fields are the fields it lists, also when it names a record; when any of the declaration's fields may be left out, its line ends with " A field marked ? may be left out."; an object in words is "{", then '"kind": ' and the kind written as a JSON string when there is a kind, and then each field as a quote, its name, a quote, "?" when it may be left out, ": " and its type in words, all separated by ", ", and then "}"

    Scenario: the line of an enum
      When the line of the declared type "Color" is written
      Then the line is:
        """
        - `Color` is one of "red", "dark \"blue\"", "back\\slash".
        """

    Scenario: the line of a record with a field that may be left out
      When the line of the declared type "Report" is written
      Then the line is:
        """
        - `Report` is an object {"total": money, "note"?: text, "steps": list of Step}. A field marked ? may be left out.
        """

    Scenario: the line of a record with a tag
      When the line of the declared type "Memo" is written
      Then the line is:
        """
        - `Memo` is an object {"kind": "memo", "text": text, "by"?: one of off | on}. A field marked ? may be left out.
        """

    Scenario: the line of a record whose fields are all needed
      When the line of the declared type "Point" is written
      Then the line is:
        """
        - `Point` is an object {"x": int, "y": int}.
        """

    Scenario: the line of a union
      When the line of the declared type "Step" is written
      Then the line is:
        """
        - `Step` is an object whose "kind" says which of these it is: {"kind": "add", "amount": int} or {"kind": "memo", "text": text, "by"?: one of off | on} or {"kind": "stop"}. A field marked ? may be left out.
        """

    Scenario: the line of a union whose variants have no fields
      When the line of the declared type "Toggle" is written
      Then the line is:
        """
        - `Toggle` is an object whose "kind" says which of these it is: {"kind": "on"} or {"kind": "off"}.
        """

    Scenario: a variant's own fields are written, also when it names a record
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[],"types":[{"kind":"record","name":"Memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}]},{"kind":"union","name":"Loose","variants":[{"name":"memo","fields":[{"name":"a","type":{"kind":"scalar","scalar":"int"},"optional":false}],"record":"Memo"},{"name":"gone","fields":[{"name":"b","type":{"kind":"scalar","scalar":"bool"},"optional":true}],"record":"Gone"}]}]}
        """
      When the line of the declared type "Loose" is written
      Then the line is:
        """
        - `Loose` is an object whose "kind" says which of these it is: {"kind": "memo", "a": int} or {"kind": "gone", "b"?: bool}. A field marked ? may be left out.
        """

  @id:library-contract-data
  Rule: A library's contract as data is an object with "library", the library's name, "money", "whole cents", "functions", each of its functions as an object with "name", its name, "params", each parameter as an object with "name", its name, and "type", its type in words, "output", its output's type in words, "exported", which is true unless the function is internal, and then, only for a workflow, "ports", the ports it lists; then "ports", each declared port as an object with "name", its name, and "methods", each of its methods as an object with "name", its name, "params", its parameters written as a function's are, "output", its output's type in words, or null when it has no output, and "optional", whether it may answer nothing, only when the library declares any ports; and then "types", the entry of each declared type, in order, only when the library declares any; the keys of every object are in the order given here

    Scenario: a library's contract as data
      When the contract of the library "reports" is written as data
      Then the contract is, with the keys of every object in this order:
        """
        {"library": "reports", "money": "whole cents",
         "functions": [
          {"name":"total","params":[{"name":"prices","type":"list of money"},{"name":"tip","type":"int"}],"output":"money","exported":true},
          {"name":"paint","params":[{"name":"color","type":"Color"},{"name":"light","type":"one of off | on"}],"output":"Report","exported":true},
          {"name":"check","params":[{"name":"input","type":"json"}],"output":"result<Report, list of text>","exported":true},
          {"name":"helper","params":[],"output":"bool","exported":false}
         ],
         "types": [
          {"name":"Color","values":["red","dark \"blue\"","back\\slash"]},
          {"name":"Report","fields":[{"name":"total","type":"money","optional":false},{"name":"note","type":"text","optional":true},{"name":"steps","type":"list of Step","optional":false}]},
          {"name":"Step","variants":[{"kind":"add","fields":[{"name":"amount","type":"int","optional":false}]},{"kind":"memo","record":"Memo","fields":[{"name":"text","type":"text","optional":false},{"name":"by","type":"one of off | on","optional":true}]},{"kind":"stop","fields":[]}]},
          {"name":"Memo","kind":"memo","fields":[{"name":"text","type":"text","optional":false},{"name":"by","type":"one of off | on","optional":true}]},
          {"name":"Point","fields":[{"name":"x","type":"int","optional":false},{"name":"y","type":"int","optional":false}]},
          {"name":"Toggle","variants":[{"kind":"on","fields":[]},{"kind":"off","fields":[]}]}
         ]}
        """

    Scenario: a library that declares no types has no types in its contract
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"add","params":[{"name":"a","type":{"kind":"scalar","scalar":"int"}},{"name":"b","type":{"kind":"scalar","scalar":"int"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false}],"types":[]}
        """
      When the contract of the library "math" is written as data
      Then the contract is, with the keys of every object in this order:
        """
        {"library":"math","money":"whole cents","functions":[{"name":"add","params":[{"name":"a","type":"int"},{"name":"b","type":"int"}],"output":"int","exported":true}]}
        """

    Scenario: a library with workflows and ports
      Given this library:
        """
        {"machines": [], "entities": [], "operations": [],
         "functions": [
          {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "named", "name": "Note"}}, "uses": ["title"], "internal": false, "ports": ["files", "clock"]},
          {"kind": "function", "name": "save", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": true, "ports": ["files"]}
         ],
         "ports": [
          {"name": "files", "methods": [
           {"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true},
           {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}
          ]},
          {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}
         ],
         "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}]}
        """
      When the contract of the library "notes" is written as data
      Then the contract is, with the keys of every object in this order:
        """
        {"library": "notes", "money": "whole cents",
         "functions": [
          {"name":"title","params":[{"name":"note","type":"Note"}],"output":"text","exported":true},
          {"name":"index","params":[{"name":"dir","type":"text"}],"output":"list of Note","exported":true,"ports":["files","clock"]},
          {"name":"save","params":[{"name":"path","type":"text"},{"name":"note","type":"Note"}],"output":"bool","exported":false,"ports":["files"]}
         ],
         "ports": [
          {"name":"files","methods":[{"name":"read","params":[{"name":"path","type":"text"}],"output":"Note","optional":true},{"name":"write","params":[{"name":"path","type":"text"},{"name":"note","type":"Note"}],"output":null,"optional":false}]},
          {"name":"clock","methods":[{"name":"now","params":[],"output":"int","optional":false}]}
         ],
         "types": [{"name":"Note","fields":[{"name":"title","type":"text","optional":false}]}]}
        """

  @id:library-type-lines
  Rule: A library's type lines are none when the names the library's types need from the types module include neither "Result" nor "Json" and it declares no types; otherwise they are an empty line, "## Types" and an empty line, then the result line when those names include "Result", the json line when they include "Json", and the line of each declared type, in order; the result line is '- A `result<value, error>` is either {"ok": true, "value": <value>} or {"ok": false, "error": <error>}.' and the json line is "- ", a backtick, "json", a backtick, " is any JSON value."

    Scenario: the type lines of a library
      When the type lines of the library are written
      Then the lines are:
        """
        [
         "",
         "## Types",
         "",
         "- A `result<value, error>` is either {\"ok\": true, \"value\": <value>} or {\"ok\": false, \"error\": <error>}.",
         "- `json` is any JSON value.",
         "- `Color` is one of \"red\", \"dark \\\"blue\\\"\", \"back\\\\slash\".",
         "- `Report` is an object {\"total\": money, \"note\"?: text, \"steps\": list of Step}. A field marked ? may be left out.",
         "- `Step` is an object whose \"kind\" says which of these it is: {\"kind\": \"add\", \"amount\": int} or {\"kind\": \"memo\", \"text\": text, \"by\"?: one of off | on} or {\"kind\": \"stop\"}. A field marked ? may be left out.",
         "- `Memo` is an object {\"kind\": \"memo\", \"text\": text, \"by\"?: one of off | on}. A field marked ? may be left out.",
         "- `Point` is an object {\"x\": int, \"y\": int}.",
         "- `Toggle` is an object whose \"kind\" says which of these it is: {\"kind\": \"on\"} or {\"kind\": \"off\"}."
        ]
        """

    Scenario: a library that needs neither result nor json and declares no types has no type lines
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"add","params":[{"name":"a","type":{"kind":"scalar","scalar":"int"}},{"name":"b","type":{"kind":"scalar","scalar":"int"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false}],"types":[]}
        """
      When the type lines of the library are written
      Then the lines are:
        """
        []
        """

    Scenario: a library whose types need json
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"keep","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false}],"types":[]}
        """
      When the type lines of the library are written
      Then the lines are:
        """
        ["","## Types","","- `json` is any JSON value."]
        """

    Scenario: a library whose types need result
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"parse","params":[{"name":"text","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"scalar","scalar":"int"},"error":{"kind":"scalar","scalar":"text"}},"uses":[],"internal":false}],"types":[]}
        """
      When the type lines of the library are written
      Then the lines are:
        """
        ["","## Types","","- A `result<value, error>` is either {\"ok\": true, \"value\": <value>} or {\"ok\": false, \"error\": <error>}."]
        """

    Scenario: a declared type's fields can need result and json
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"count","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false}],"types":[{"kind":"record","name":"Box","fields":[{"name":"held","type":{"kind":"list","of":{"kind":"result","value":{"kind":"json"},"error":{"kind":"scalar","scalar":"int"}}},"optional":false}]}]}
        """
      When the type lines of the library are written
      Then the lines are:
        """
        ["","## Types","","- A `result<value, error>` is either {\"ok\": true, \"value\": <value>} or {\"ok\": false, \"error\": <error>}.","- `json` is any JSON value.","- `Box` is an object {\"held\": list of result<json, int>}."]
        """

    Scenario: a library that declares types but needs neither result nor json
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[],"types":[{"kind":"record","name":"Point","fields":[{"name":"x","type":{"kind":"scalar","scalar":"int"},"optional":false}]}]}
        """
      When the type lines of the library are written
      Then the lines are:
        """
        ["","## Types","","- `Point` is an object {\"x\": int}."]
        """

    Scenario: a port's methods can need result and json
      Given this library:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"sync","params":[],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false,"ports":["store"]}],"ports":[{"name":"store","methods":[{"name":"get","params":[{"name":"key","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"json"},"error":{"kind":"scalar","scalar":"text"}},"optional":false}]}],"types":[]}
        """
      When the type lines of the library are written
      Then the lines are:
        """
        ["","## Types","","- A `result<value, error>` is either {\"ok\": true, \"value\": <value>} or {\"ok\": false, \"error\": <error>}.","- `json` is any JSON value."]
        """

  @id:method-line
  Rule: A port method's line is "- ", a backtick, the port's name, ".", the method's name, "(", each parameter as its name, ": " and its type in words against the library's shape, separated by ", ", ")", a backtick and " answers ", then its output's type in words against the library's shape and "." when it always answers, that and ", or nothing." when it may answer nothing, and "nothing." when it has no output

    Background:
      Given this library:
        """
        {"machines": [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [], "requires": []}], "entities": [], "operations": [],
         "functions": [
          {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "named", "name": "Note"}}, "uses": ["title"], "internal": false, "ports": ["files", "clock"]},
          {"kind": "function", "name": "save", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": true, "ports": ["files"]}
         ],
         "ports": [
          {"name": "files", "methods": [
           {"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true},
           {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}
          ]},
          {"name": "clock", "methods": [
           {"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false},
           {"name": "lamp", "params": [{"name": "at", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "machine", "machine": "Light"}, "optional": true}
          ]}
         ],
         "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}]}
        """

    Scenario Outline: the line of a port method
      When the line of the method "<method>" of the port "<port>" is written
      Then the line is:
        """
        <line>
        """

      Examples:
        | port  | method | line                                                       |
        | files | read   | - `files.read(path: text)` answers Note, or nothing.       |
        | files | write  | - `files.write(path: text, note: Note)` answers nothing.   |
        | clock | now    | - `clock.now()` answers int.                               |
        | clock | lamp   | - `clock.lamp(at: int)` answers one of off \| on, or nothing. |

  @id:library-contract-words
  Rule: A library's contract in words is "# ", the library's name and ": functions", an empty line, the four lines of the preamble shown below, then, when the library declares ports, the five lines about workflows shown below, an empty line, "## Functions", an empty line, a line for each of its functions, in order, then, when it declares ports, an empty line, "## Ports", an empty line and the line of each method of each port, in order, and then its type lines, each line followed by a line break; a function's line is "- ", a backtick, its name, "(", each parameter as its name, ": " and its type in words, separated by ", ", ")", a backtick, " returns ", its output's type in words and ".", then, for a workflow, " A workflow: it calls ", each port it lists as a backtick, its name and a backtick, separated by ", ", and ".", and then, for an internal function, " Internal: the library does not export it, but scenarios may call it."

    Scenario: a library's contract in words
      When the contract of the library "reports" is written in words
      Then the text is these lines, each followed by a line break:
        """
        # reports: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.

        ## Functions

        - `total(prices: list of money, tip: int)` returns money.
        - `paint(color: Color, light: one of off | on)` returns Report.
        - `check(input: json)` returns result<Report, list of text>.
        - `helper()` returns bool. Internal: the library does not export it, but scenarios may call it.

        ## Types

        - A `result<value, error>` is either {"ok": true, "value": <value>} or {"ok": false, "error": <error>}.
        - `json` is any JSON value.
        - `Color` is one of "red", "dark \"blue\"", "back\\slash".
        - `Report` is an object {"total": money, "note"?: text, "steps": list of Step}. A field marked ? may be left out.
        - `Step` is an object whose "kind" says which of these it is: {"kind": "add", "amount": int} or {"kind": "memo", "text": text, "by"?: one of off | on} or {"kind": "stop"}. A field marked ? may be left out.
        - `Memo` is an object {"kind": "memo", "text": text, "by"?: one of off | on}. A field marked ? may be left out.
        - `Point` is an object {"x": int, "y": int}.
        - `Toggle` is an object whose "kind" says which of these it is: {"kind": "on"} or {"kind": "off"}.
        """

    Scenario: a library with no functions and no types
      Given this library:
        """
        {}
        """
      When the contract of the library "empty" is written in words
      Then the text, written as a JSON string, is:
        """
        "# empty: functions\n\nScenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.\nArguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),\nbool is true or false, a list is an array, and a machine value is the name of its state.\nA call with the wrong number or types of arguments fails the scenario as a broken test.\n\n## Functions\n\n"
        """

    Scenario: a library with workflows and ports
      Given this library:
        """
        {"machines": [], "entities": [], "operations": [],
         "functions": [
          {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "named", "name": "Note"}}, "uses": ["title"], "internal": false, "ports": ["files", "clock"]},
          {"kind": "function", "name": "save", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": true, "ports": ["files"]}
         ],
         "ports": [
          {"name": "files", "methods": [
           {"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true},
           {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}
          ]},
          {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}
         ],
         "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}]}
        """
      When the contract of the library "notes" is written in words
      Then the text is these lines, each followed by a line break:
        """
        # notes: functions

        Scenarios call the library's functions directly: `world.call('<function>', [<arguments in order>])` returns the result.
        Arguments and results are plain values: text is a string, int is a whole number, money is a whole number of cents (10 dollars is 1000),
        bool is true or false, a list is an array, and a machine value is the name of its state.
        A call with the wrong number or types of arguments fails the scenario as a broken test.
        A workflow calls the library's ports: `await world.run('<workflow>', [<arguments in order>])` runs it on fake ports and returns its result; `world.call` cannot run one.
        `world.answer('<port>', '<method>', <answer>)` sets what a method answers: calls take the answers set in order, and the last one repeats.
        `world.answer('<port>', '<method>', <answer>, [<arguments in order>])` answers only calls with exactly those arguments, ahead of the others.
        A method that may answer nothing answers nothing until an answer is set, and null as its answer is nothing; a call to a method that must answer, with no answer set, or an answer of the wrong type, fails the scenario as a broken test.
        `world.calls('<port>', '<method>')` returns the arguments of each call the workflows made to the method, in order, each as an array.

        ## Functions

        - `title(note: Note)` returns text.
        - `index(dir: text)` returns list of Note. A workflow: it calls `files`, `clock`.
        - `save(path: text, note: Note)` returns bool. A workflow: it calls `files`. Internal: the library does not export it, but scenarios may call it.

        ## Ports

        - `files.read(path: text)` answers Note, or nothing.
        - `files.write(path: text, note: Note)` answers nothing.
        - `clock.now()` answers int.

        ## Types

        - `Note` is an object {"title": text}.
        """
