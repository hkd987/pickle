Feature: Functions in the shape file
  A library's shape file declares its functions under functions. Each function names its
  parameters and their types, in order, its output type, the other functions it may call, and
  whether it is internal. Pickle reads each function, checks how the functions use each other and
  what the shape may declare for the kind of app it builds, and finds the part of the shape a
  function's body works with.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Functions, shapes, types, problems and other values are written as JSON. A shape lists
  its entities, machines, operations, functions and types; a list a scenario leaves out is empty.

  @id:function-names
  Rule: A function's name must be a name in camelCase that is neither reserved nor a keyword, checked as "Function " and the name; check, calls, ok, err, isObject and isJsonArray are names the generated library uses itself, and a function with one of them is a reserved-name problem with the message 'Function "', the name, '" has a name the generated library uses itself; choose another name.', after the name's own problems; a function whose name has problems is still read

    Scenario Outline: reading a function's name
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the function "<name>" is read from:
        """
        {"input": {"x": "int"}, "output": "int"}
        """
      Then the function is:
        """
        {"kind": "function", "name": "<name>", "params": [{"name": "x", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | name        | problems                                                                                                                                                       |
        | sumAll      | []                                                                                                                                                             |
        | Sum         | [{"severity": "error", "code": "bad-name", "message": "Function Sum \"Sum\" must be written in camelCase, starting with a lowercase letter."}]                  |
        | class       | [{"severity": "error", "code": "reserved-name", "message": "Function class \"class\" uses a reserved word; choose another name."}]                             |
        | id          | [{"severity": "error", "code": "reserved-name", "message": "Function id \"id\" uses a reserved word; choose another name."}]                                    |
        | check       | [{"severity": "error", "code": "reserved-name", "message": "Function \"check\" has a name the generated library uses itself; choose another name."}]           |
        | calls       | [{"severity": "error", "code": "reserved-name", "message": "Function \"calls\" has a name the generated library uses itself; choose another name."}]           |
        | ok          | [{"severity": "error", "code": "reserved-name", "message": "Function \"ok\" has a name the generated library uses itself; choose another name."}]              |
        | err         | [{"severity": "error", "code": "reserved-name", "message": "Function \"err\" has a name the generated library uses itself; choose another name."}]             |
        | isObject    | [{"severity": "error", "code": "reserved-name", "message": "Function \"isObject\" has a name the generated library uses itself; choose another name."}]        |
        | isJsonArray | [{"severity": "error", "code": "reserved-name", "message": "Function \"isJsonArray\" has a name the generated library uses itself; choose another name."}]     |
        | isjsonarray | []                                                                                                                                                             |

  @id:function-keys
  Rule: A function is a mapping; anything else is refused as bad-function, with the message where it is ("functions." and its name), then " must give its input and output.", and declares nothing; keys other than input, output, uses, ports and internal are an unknown-key problem with the message where it is, " has unknown keys: ", those keys in order joined by a comma and a space, and "."; a function with no output is a no-output problem with the message where it is, then " must declare its output type.", declares nothing, and has its uses, ports and internal left unchecked; a function's problems come in this order: its name's, its keys', its input's, its output's, its uses', its ports', its internal's

    Scenario Outline: refusing a function
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the function "f" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                        | problems                                                                                                                                                                                                                                                       |
        | "text"                                       | [{"severity": "error", "code": "bad-function", "message": "functions.f must give its input and output."}]                                                                                                                                                       |
        | null                                         | [{"severity": "error", "code": "bad-function", "message": "functions.f must give its input and output."}]                                                                                                                                                       |
        | ["input", "output"]                          | [{"severity": "error", "code": "bad-function", "message": "functions.f must give its input and output."}]                                                                                                                                                       |
        | {}                                           | [{"severity": "error", "code": "no-output", "message": "functions.f must declare its output type."}]                                                                                                                                                            |
        | {"input": {"x": "int"}, "uses": 3}           | [{"severity": "error", "code": "no-output", "message": "functions.f must declare its output type."}]                                                                                                                                                            |
        | {"input": 3, "extra": 1}                     | [{"severity": "error", "code": "unknown-key", "message": "functions.f has unknown keys: extra."}, {"severity": "error", "code": "bad-fields", "message": "functions.f.input must map parameter names to types, in order."}, {"severity": "error", "code": "no-output", "message": "functions.f must declare its output type."}] |

    Scenario Outline: reading a function with unknown keys
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the function "f" is read from:
        """
        <value>
        """
      Then the function is:
        """
        {"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                    | problems                                                                                                     |
        | {"output": "json"}                                       | []                                                                                                           |
        | {"returns": "int", "output": "json", "pure": true}       | [{"severity": "error", "code": "unknown-key", "message": "functions.f has unknown keys: returns, pure."}]     |

  @id:function-parameters
  Rule: A function's input maps parameter names to types, in order, and a function with no input has no parameters; an input that is there but is not a mapping is a bad-fields problem with the message where the function is, then ".input must map parameter names to types, in order.", and gives no parameters; each parameter's problems come in this order: its name must be in camelCase, checked as "Parameter ", where the function is, a dot and the name; a name in camelCase that is a keyword is a reserved-name problem with the message "Parameter ", where the function is, a dot, the name, and " is a JavaScript keyword; choose another name."; then its type is read at where the function is, ".input." and the name, and a parameter whose type is refused has the type's problems and is left out; a name that is reserved but is not a keyword is allowed, and a parameter whose name has problems is kept

    Scenario Outline: reading a function's parameters
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Report"]}
        """
      When the function "f" is read from:
        """
        {"input": <input>, "output": "int"}
        """
      Then the parameters are:
        """
        <params>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | input                                                | params                                                                                                                                                                                                                         | problems |
        | {"a": "text", "b": "Light[]", "c": "result<Report, json>"} | [{"name": "a", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "b", "type": {"kind": "list", "of": {"kind": "machine", "machine": "Light"}}}, {"name": "c", "type": {"kind": "result", "value": {"kind": "named", "name": "Report"}, "error": {"kind": "json"}}}] | [] |
        | {}                                                   | []                                                                                                                                                                                                                             | []       |
        | {"id": "int", "request": "json"}                     | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "request", "type": {"kind": "json"}}]                                                                                                                   | []       |
        | {"Bad": "int", "class": "text", "await": "bool"}     | [{"name": "Bad", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "class", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "await", "type": {"kind": "scalar", "scalar": "bool"}}]                                | [{"severity": "error", "code": "bad-name", "message": "Parameter functions.f.Bad \"Bad\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "reserved-name", "message": "Parameter functions.f.class is a JavaScript keyword; choose another name."}, {"severity": "error", "code": "reserved-name", "message": "Parameter functions.f.await is a JavaScript keyword; choose another name."}] |
        | {"a": "Nope", "b": "int"}                            | [{"name": "b", "type": {"kind": "scalar", "scalar": "int"}}]                                                                                                                                                                   | [{"severity": "error", "code": "unknown-type", "message": "functions.f.input.a has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}] |
        | {"Bad": 3}                                           | []                                                                                                                                                                                                                             | [{"severity": "error", "code": "bad-name", "message": "Parameter functions.f.Bad \"Bad\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "bad-type", "message": "functions.f.input.Bad must name a type: one of money, int, text, bool, json, a machine or a declared type."}] |
        | null                                                 | []                                                                                                                                                                                                                             | [{"severity": "error", "code": "bad-fields", "message": "functions.f.input must map parameter names to types, in order."}] |
        | ["a", "b"]                                           | []                                                                                                                                                                                                                             | [{"severity": "error", "code": "bad-fields", "message": "functions.f.input must map parameter names to types, in order."}] |
        | "int"                                                | []                                                                                                                                                                                                                             | [{"severity": "error", "code": "bad-fields", "message": "functions.f.input must map parameter names to types, in order."}] |

  @id:function-output
  Rule: A function's output is a type read at where the function is, then ".output"; a refused output gives the type's problems, and the function declares nothing, though its uses, ports and internal are still checked

    Scenario Outline: reading a function's output
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Report"]}
        """
      When the function "f" is read from:
        """
        {"output": <output>}
        """
      Then the function's output is:
        """
        <type>
        """

      Examples:
        | output                     | type                                                                                                         |
        | "Report[]"                 | {"kind": "list", "of": {"kind": "named", "name": "Report"}}                                                  |
        | "result<Light, text>"      | {"kind": "result", "value": {"kind": "machine", "machine": "Light"}, "error": {"kind": "scalar", "scalar": "text"}} |
        | " money "                  | {"kind": "scalar", "scalar": "money"}                                                                        |

    Scenario Outline: refusing a function's output
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Report"]}
        """
      When the function "f" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                        | problems |
        | {"output": "Nope"}                                           | [{"severity": "error", "code": "unknown-type", "message": "functions.f.output has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}] |
        | {"output": null}                                             | [{"severity": "error", "code": "bad-type", "message": "functions.f.output must name a type: one of money, int, text, bool, json, a machine or a declared type."}] |
        | {"output": "result<int>", "uses": "g", "internal": "yes"}    | [{"severity": "error", "code": "bad-result", "message": "functions.f.output must read result<value, error>, naming two types."}, {"severity": "error", "code": "bad-uses", "message": "functions.f.uses must list other functions by name."}, {"severity": "error", "code": "bad-internal", "message": "functions.f.internal must be true or false."}] |

  @id:uses-and-internal
  Rule: A function's uses list, as text, the other functions it may call, and its internal says whether the library keeps it to itself; uses left out or null are none, and internal left out or null is false; uses that are not a list of text are a bad-uses problem with the message where the function is, then ".uses must list other functions by name.", and are none; an internal that is not true or false is a bad-internal problem with the message where the function is, then ".internal must be true or false.", and is false; uses are kept as listed

    Scenario Outline: reading what a function uses and whether it is internal
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the function "f" is read from:
        """
        <value>
        """
      Then the function uses <uses> and is <internal>
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                  | uses              | internal     | problems |
        | {"output": "int", "uses": ["g", "h", "g"], "internal": true} | ["g", "h", "g"] | internal     | []       |
        | {"output": "int", "uses": [], "internal": false}       | []                | not internal | []       |
        | {"output": "int", "uses": null, "internal": null}      | []                | not internal | []       |
        | {"output": "int", "uses": ["g", 1]}                    | []                | not internal | [{"severity": "error", "code": "bad-uses", "message": "functions.f.uses must list other functions by name."}] |
        | {"output": "int", "uses": "g"}                         | []                | not internal | [{"severity": "error", "code": "bad-uses", "message": "functions.f.uses must list other functions by name."}] |
        | {"output": "int", "internal": "true"}                  | []                | not internal | [{"severity": "error", "code": "bad-internal", "message": "functions.f.internal must be true or false."}] |
        | {"output": "int", "internal": 1}                       | []                | not internal | [{"severity": "error", "code": "bad-internal", "message": "functions.f.internal must be true or false."}] |

  @id:function-ports
  Rule: A function's ports list, as text, the ports it may call, which makes it a workflow; ports left out, null or empty are none, and a function with none lists no ports at all; ports that are not a list of text are a bad-ports problem with the message where the function is, then ".ports must list ports by name.", and are none; ports are kept as listed

    Scenario Outline: reading the ports a function lists
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the function "f" is read from:
        """
        <value>
        """
      Then the function is:
        """
        <function>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                              | function                                                                                                                   | problems |
        | {"output": "int", "ports": ["files", "clock", "files"]} | {"kind": "function", "name": "f", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files", "clock", "files"]} | [] |
        | {"output": "int", "ports": []}                     | {"kind": "function", "name": "f", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false} | []       |
        | {"output": "int", "ports": null}                   | {"kind": "function", "name": "f", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false} | []       |
        | {"output": "int", "ports": "files", "uses": 1}     | {"kind": "function", "name": "f", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false} | [{"severity": "error", "code": "bad-uses", "message": "functions.f.uses must list other functions by name."}, {"severity": "error", "code": "bad-ports", "message": "functions.f.ports must list ports by name."}] |
        | {"output": "int", "ports": [1], "internal": 2}     | {"kind": "function", "name": "f", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false} | [{"severity": "error", "code": "bad-ports", "message": "functions.f.ports must list ports by name."}, {"severity": "error", "code": "bad-internal", "message": "functions.f.internal must be true or false."}] |

    Scenario: a function with no readable output still has its ports checked
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the function "f" is read from:
        """
        {"output": "Nope", "ports": {"files": true}}
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-type", "message": "functions.f.output has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}, {"severity": "error", "code": "bad-ports", "message": "functions.f.ports must list ports by name."}]
        """

  @id:uses-check
  Rule: Each function may use only other declared functions, each once; for each function in order, each name it uses, in order, has the first of these problems that applies: its own name is a uses-itself problem with the message "functions.", the function, ".uses names the function itself; it may call itself without that."; a name no function has is an unknown-function problem with the message "functions.", the function, '.uses names "', the name, '", which is not a declared function.'; a name it uses earlier is a duplicate-use problem with the message "functions.", the function, '.uses lists "', the name, '" twice.'; then each of its parameters, in order, that has its own name or a name it uses is a name-clash problem with the message "Parameter functions.", the function, a dot, the parameter, and " has the name of a function it calls; choose another name."

    Scenario Outline: checking how functions use each other
      When the uses of these functions are checked:
        """
        <functions>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | functions | problems |
        | [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": ["g"], "internal": false}, {"kind": "function", "name": "g", "params": [], "output": {"kind": "json"}, "uses": [], "internal": true}] | [] |
        | [] | [] |
        | [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": ["f", "f"], "internal": false}] | [{"severity": "error", "code": "uses-itself", "message": "functions.f.uses names the function itself; it may call itself without that."}, {"severity": "error", "code": "uses-itself", "message": "functions.f.uses names the function itself; it may call itself without that."}] |
        | [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": ["h", "h"], "internal": false}] | [{"severity": "error", "code": "unknown-function", "message": "functions.f.uses names \"h\", which is not a declared function."}, {"severity": "error", "code": "unknown-function", "message": "functions.f.uses names \"h\", which is not a declared function."}] |
        | [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": ["g", "g", "g"], "internal": false}, {"kind": "function", "name": "g", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}] | [{"severity": "error", "code": "duplicate-use", "message": "functions.f.uses lists \"g\" twice."}, {"severity": "error", "code": "duplicate-use", "message": "functions.f.uses lists \"g\" twice."}] |
        | [{"kind": "function", "name": "f", "params": [{"name": "g", "type": {"kind": "json"}}, {"name": "x", "type": {"kind": "json"}}, {"name": "f", "type": {"kind": "json"}}, {"name": "h", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": ["g", "h"], "internal": false}, {"kind": "function", "name": "g", "params": [{"name": "f", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": ["g"], "internal": false}] | [{"severity": "error", "code": "unknown-function", "message": "functions.f.uses names \"h\", which is not a declared function."}, {"severity": "error", "code": "name-clash", "message": "Parameter functions.f.g has the name of a function it calls; choose another name."}, {"severity": "error", "code": "name-clash", "message": "Parameter functions.f.f has the name of a function it calls; choose another name."}, {"severity": "error", "code": "name-clash", "message": "Parameter functions.f.h has the name of a function it calls; choose another name."}, {"severity": "error", "code": "uses-itself", "message": "functions.g.uses names the function itself; it may call itself without that."}] |

  @id:kind-problems
  Rule: A library declares functions, types, ports and machines only: entities or operations are a not-a-library problem with the message 'A library has functions, types, ports and machines only; entities and operations belong to a service. Set "kind": "service" in pickle.json, or remove them.', and no functions are an empty-library problem with the message 'A library needs at least one function under "functions".'; a service declares no functions, no types and no ports: functions are a functions-in-service problem with the message 'Functions are built into libraries for now. Set "kind": "library" in pickle.json, or remove "functions".', types a types-in-service problem with the message 'Declared types are used by functions, which are built into libraries for now. Set "kind": "library" in pickle.json, or remove "types".', and ports a ports-in-service problem with the message 'Ports are called by workflows, which are built into libraries. Set "kind": "library" in pickle.json, or remove "ports".'; the problems come in that order

    Scenario Outline: checking what the shape declares for the kind of app
      When the problems of this shape for a <kind> are found:
        """
        <shape>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | kind    | shape | problems |
        | library | {"functions": [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}], "types": [{"kind": "enum", "name": "Color", "values": ["red"]}], "machines": [{"name": "Light", "states": ["off"], "initial": "off", "transitions": [], "requires": []}]} | [] |
        | library | {} | [{"severity": "error", "code": "empty-library", "message": "A library needs at least one function under \"functions\"."}] |
        | library | {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}]} | [{"severity": "error", "code": "not-a-library", "message": "A library has functions, types, ports and machines only; entities and operations belong to a service. Set \"kind\": \"service\" in pickle.json, or remove them."}, {"severity": "error", "code": "empty-library", "message": "A library needs at least one function under \"functions\"."}] |
        | library | {"operations": [{"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}], "functions": [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}]} | [{"severity": "error", "code": "not-a-library", "message": "A library has functions, types, ports and machines only; entities and operations belong to a service. Set \"kind\": \"service\" in pickle.json, or remove them."}] |
        | service | {} | [] |
        | service | {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}], "machines": [{"name": "Light", "states": ["off"], "initial": "off", "transitions": [], "requires": []}]} | [] |
        | service | {"functions": [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}], "types": [{"kind": "enum", "name": "Color", "values": ["red"]}]} | [{"severity": "error", "code": "functions-in-service", "message": "Functions are built into libraries for now. Set \"kind\": \"library\" in pickle.json, or remove \"functions\"."}, {"severity": "error", "code": "types-in-service", "message": "Declared types are used by functions, which are built into libraries for now. Set \"kind\": \"library\" in pickle.json, or remove \"types\"."}] |
        | service | {"types": [{"kind": "enum", "name": "Color", "values": ["red"]}]} | [{"severity": "error", "code": "types-in-service", "message": "Declared types are used by functions, which are built into libraries for now. Set \"kind\": \"library\" in pickle.json, or remove \"types\"."}] |
        | library | {"functions": [{"kind": "function", "name": "f", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["files"]}], "ports": [{"name": "files", "methods": [{"name": "read", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "optional": false}]}]} | [] |
        | service | {"ports": [{"name": "files", "methods": [{"name": "read", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "optional": false}]}]} | [{"severity": "error", "code": "ports-in-service", "message": "Ports are called by workflows, which are built into libraries. Set \"kind\": \"library\" in pickle.json, or remove \"ports\"."}] |

  @id:signature-types
  Rule: The types in a function's signature are the types of its parameters, in order, then its output, followed by those of each function of the shape whose name it uses, in the order the shape declares them; a name it uses that no function has adds nothing, and a function it uses twice adds its types once; a workflow's signature then has the types of the methods of each port of the shape that it lists, in the order the shape declares the ports: for each method in order, the types of its parameters, in order, then its output when it has one

    Scenario Outline: listing the types in a function's signature
      Given this shape:
        """
        {"machines": [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [{"from": "off", "to": "on"}], "requires": []}, {"name": "Door", "states": ["shut"], "initial": "shut", "transitions": [], "requires": []}, {"name": "Lamp", "states": ["dim"], "initial": "dim", "transitions": [], "requires": []}], "functions": [{"kind": "function", "name": "count", "params": [{"name": "items", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": true}, {"kind": "function", "name": "summary", "params": [{"name": "report", "type": {"kind": "named", "name": "Report"}}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": ["paint", "count", "count"], "internal": false}, {"kind": "function", "name": "paint", "params": [{"name": "color", "type": {"kind": "named", "name": "Color"}}], "output": {"kind": "result", "value": {"kind": "named", "name": "Color"}, "error": {"kind": "machine", "machine": "Door"}}, "uses": [], "internal": false}, {"kind": "function", "name": "alone", "params": [], "output": {"kind": "json"}, "uses": ["missing"], "internal": false}], "types": [{"kind": "record", "name": "Report", "fields": [{"name": "rule", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "optional": true}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}, "optional": false}]}, {"kind": "enum", "name": "Color", "values": ["red"]}, {"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}, {"kind": "record", "name": "Unused", "fields": [{"name": "lamp", "type": {"kind": "machine", "machine": "Lamp"}, "optional": false}]}]}
        """
      When the types in the signature of "<function>" are listed
      Then the types are:
        """
        <types>
        """

      Examples:
        | function | types |
        | count    | [{"kind": "list", "of": {"kind": "named", "name": "Step"}}, {"kind": "scalar", "scalar": "int"}] |
        | summary  | [{"kind": "named", "name": "Report"}, {"kind": "scalar", "scalar": "int"}, {"kind": "scalar", "scalar": "text"}, {"kind": "list", "of": {"kind": "named", "name": "Step"}}, {"kind": "scalar", "scalar": "int"}, {"kind": "named", "name": "Color"}, {"kind": "result", "value": {"kind": "named", "name": "Color"}, "error": {"kind": "machine", "machine": "Door"}}] |
        | paint    | [{"kind": "named", "name": "Color"}, {"kind": "result", "value": {"kind": "named", "name": "Color"}, "error": {"kind": "machine", "machine": "Door"}}] |
        | alone    | [{"kind": "json"}] |

    Scenario: the types in a workflow's signature include its ports'
      Given this shape:
        """
        {"machines": [], "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}, {"kind": "enum", "name": "Stamp", "values": ["early", "late"]}, {"kind": "enum", "name": "Spare", "values": ["x"]}], "ports": [{"name": "files", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true}, {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}]}, {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "named", "name": "Stamp"}, "optional": false}]}, {"name": "spare", "methods": [{"name": "get", "params": [], "output": {"kind": "named", "name": "Spare"}, "optional": false}]}], "functions": [{"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["title"], "internal": false, "ports": ["clock", "files"]}, {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false}], "entities": [], "operations": []}
        """
      When the types in the signature of "index" are listed
      Then the types are:
        """
        [{"kind": "scalar", "scalar": "text"}, {"kind": "scalar", "scalar": "int"}, {"kind": "named", "name": "Note"}, {"kind": "scalar", "scalar": "text"}, {"kind": "scalar", "scalar": "text"}, {"kind": "named", "name": "Note"}, {"kind": "scalar", "scalar": "text"}, {"kind": "named", "name": "Note"}, {"kind": "named", "name": "Stamp"}]
        """

  @id:function-types
  Rule: The declared types a function's body works with are the types reached from the types in its signature, in the order the shape declares them

    Scenario Outline: finding the declared types a function works with
      Given this shape:
        """
        {"machines": [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [{"from": "off", "to": "on"}], "requires": []}, {"name": "Door", "states": ["shut"], "initial": "shut", "transitions": [], "requires": []}, {"name": "Lamp", "states": ["dim"], "initial": "dim", "transitions": [], "requires": []}], "functions": [{"kind": "function", "name": "count", "params": [{"name": "items", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": true}, {"kind": "function", "name": "summary", "params": [{"name": "report", "type": {"kind": "named", "name": "Report"}}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": ["paint", "count", "count"], "internal": false}, {"kind": "function", "name": "paint", "params": [{"name": "color", "type": {"kind": "named", "name": "Color"}}], "output": {"kind": "result", "value": {"kind": "named", "name": "Color"}, "error": {"kind": "machine", "machine": "Door"}}, "uses": [], "internal": false}, {"kind": "function", "name": "alone", "params": [], "output": {"kind": "json"}, "uses": ["missing"], "internal": false}], "types": [{"kind": "record", "name": "Report", "fields": [{"name": "rule", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "optional": true}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}, "optional": false}]}, {"kind": "enum", "name": "Color", "values": ["red"]}, {"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}, {"kind": "record", "name": "Unused", "fields": [{"name": "lamp", "type": {"kind": "machine", "machine": "Lamp"}, "optional": false}]}]}
        """
      When the declared types "<function>" works with are found
      Then they are named:
        """
        <names>
        """

      Examples:
        | function | names                         |
        | count    | ["Step"]                      |
        | summary  | ["Report", "Color", "Step"]   |
        | paint    | ["Color"]                     |
        | alone    | []                            |

  @id:function-view
  Rule: The view of the shape a function's body works with has no entities and no operations; its machines are the shape's machines, in order, that the types in the function's signature name, or the fields of the declared types it works with; its functions are the shape's functions, in order, that are the function or that it uses; its types are the declared types it works with; and a workflow's view has the shape's ports, in order, that it lists, while the view of a function that lists no ports has no ports at all, as a shape that declares none

    Scenario Outline: finding the part of the shape a function works with
      Given this shape:
        """
        {"entities": [{"name": "Cart", "fields": [{"name": "light", "type": {"kind": "machine", "machine": "Lamp"}}], "access": "authenticated"}], "operations": [{"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}], "machines": [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [{"from": "off", "to": "on"}], "requires": []}, {"name": "Door", "states": ["shut"], "initial": "shut", "transitions": [], "requires": []}, {"name": "Lamp", "states": ["dim"], "initial": "dim", "transitions": [], "requires": []}], "functions": [{"kind": "function", "name": "count", "params": [{"name": "items", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": true}, {"kind": "function", "name": "summary", "params": [{"name": "report", "type": {"kind": "named", "name": "Report"}}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": ["paint", "count", "count"], "internal": false}, {"kind": "function", "name": "paint", "params": [{"name": "color", "type": {"kind": "named", "name": "Color"}}], "output": {"kind": "result", "value": {"kind": "named", "name": "Color"}, "error": {"kind": "machine", "machine": "Door"}}, "uses": [], "internal": false}, {"kind": "function", "name": "alone", "params": [], "output": {"kind": "json"}, "uses": ["missing"], "internal": false}], "types": [{"kind": "record", "name": "Report", "fields": [{"name": "rule", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "optional": true}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}, "optional": false}]}, {"kind": "enum", "name": "Color", "values": ["red"]}, {"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}, {"kind": "record", "name": "Unused", "fields": [{"name": "lamp", "type": {"kind": "machine", "machine": "Lamp"}, "optional": false}]}]}
        """
      When the view of the shape for "<function>" is found
      Then the view has no entities or operations, and these machines, functions and types, as the shape declares them:
        """
        <view>
        """

      Examples:
        | function | view                                                                                                   |
        | count    | {"machines": [], "functions": ["count"], "types": ["Step"]}                                            |
        | summary  | {"machines": ["Light", "Door"], "functions": ["count", "summary", "paint"], "types": ["Report", "Color", "Step"]} |
        | paint    | {"machines": ["Door"], "functions": ["paint"], "types": ["Color"]}                                     |
        | alone    | {"machines": [], "functions": ["alone"], "types": []}                                                  |

    Scenario Outline: a workflow's view of the shape has its ports
      Given this shape:
        """
        {"machines": [], "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}, {"kind": "enum", "name": "Stamp", "values": ["early", "late"]}, {"kind": "enum", "name": "Spare", "values": ["x"]}], "ports": [{"name": "files", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true}, {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}]}, {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "named", "name": "Stamp"}, "optional": false}]}, {"name": "spare", "methods": [{"name": "get", "params": [], "output": {"kind": "named", "name": "Spare"}, "optional": false}]}], "functions": [{"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["title"], "internal": false, "ports": ["clock", "files"]}, {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false}], "entities": [], "operations": []}
        """
      When the view of the shape for "<function>" is found
      Then the view has no entities or operations, and these machines, functions and types, as the shape declares them:
        """
        <view>
        """
      And the view's ports are named <ports>

      Examples:
        | function | view                                                              | ports                |
        | index    | {"machines": [], "functions": ["index", "title"], "types": ["Note", "Stamp"]} | ["files", "clock"]   |
        | title    | {"machines": [], "functions": ["title"], "types": ["Note"]}       | []                   |
