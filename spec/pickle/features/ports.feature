Feature: Ports
  A library's shape file may declare ports: the ways out of the library, each a set of methods that
  the library's workflows call and the code importing the library provides. Under ports, each port's
  name maps to its methods, and each method's name maps to its input and its output. Every method
  is asynchronous. A method's output is a type; written output?, the method may answer nothing; a
  method with no output answers nothing.

  Shape file values are written as JSON, as the shape file reads once parsed. A scope lists the
  names of the machines and the declared types a type may name. A parameter, a method and a port are
  written as JSON as pickle holds them: a type as its kind and what that kind needs, such as
  {"kind": "scalar", "scalar": "text"} or {"kind": "named", "name": "Note"}.

  @id:method-keys
  Rule: A method is a mapping; anything else is refused as bad-method, with the message where it is ("ports.", the port, a dot and the method's name), then " must be a mapping of its input and its output.", and declares nothing; keys other than input, output and output? are an unknown-key problem with the message where it is, " has unknown keys: ", those keys in order joined by a comma and a space, and "."; a method with both output and output? is a two-outputs problem with the message where it is, then ' gives both "output" and "output?"; keep one.', and declares nothing; a method's problems come in this order: its name's, its keys', its input's, its output's

    Scenario Outline: refusing a method
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the method "read" of the port "files" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                               | problems                                                                                                                                                                                                             |
        | "text"                                              | [{"severity": "error", "code": "bad-method", "message": "ports.files.read must be a mapping of its input and its output."}]                                                                                          |
        | null                                                | [{"severity": "error", "code": "bad-method", "message": "ports.files.read must be a mapping of its input and its output."}]                                                                                          |
        | ["input"]                                           | [{"severity": "error", "code": "bad-method", "message": "ports.files.read must be a mapping of its input and its output."}]                                                                                          |
        | {"output": "text", "output?": "text"}               | [{"severity": "error", "code": "two-outputs", "message": "ports.files.read gives both \"output\" and \"output?\"; keep one."}]                                                                                        |
        | {"input": 3, "output": "text", "output?": "int", "x": 1} | [{"severity": "error", "code": "unknown-key", "message": "ports.files.read has unknown keys: x."}, {"severity": "error", "code": "bad-fields", "message": "ports.files.read.input must map parameter names to types, in order."}, {"severity": "error", "code": "two-outputs", "message": "ports.files.read gives both \"output\" and \"output?\"; keep one."}] |

    Scenario Outline: reading a method with unknown keys
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the method "read" of the port "files" is read from:
        """
        <value>
        """
      Then the method is:
        """
        {"name": "read", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "optional": false}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                     | problems                                                                                                         |
        | {"output": "text"}                        | []                                                                                                               |
        | {"output": "text", "returns": 1, "sync": true} | [{"severity": "error", "code": "unknown-key", "message": "ports.files.read has unknown keys: returns, sync."}] |

  @id:method-name
  Rule: A method's name must be a name in camelCase that is neither reserved nor a keyword, checked as "Method ports.", the port, a dot and the name; a method whose name has problems is still read

    Scenario Outline: reading a method's name
      Given this scope:
        """
        {"machines": [], "types": []}
        """
      When the method "<name>" of the port "files" is read from:
        """
        {}
        """
      Then the method is:
        """
        {"name": "<name>", "params": [], "optional": false}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | name      | problems                                                                                                                                     |
        | readText  | []                                                                                                                                           |
        | ReadText  | [{"severity": "error", "code": "bad-name", "message": "Method ports.files.ReadText \"ReadText\" must be written in camelCase, starting with a lowercase letter."}] |
        | delete    | [{"severity": "error", "code": "reserved-name", "message": "Method ports.files.delete \"delete\" uses a reserved word; choose another name."}] |
        | check     | []                                                                                                                                           |

  @id:method-input
  Rule: A method's input maps parameter names to types, in order, and a method with no input, or an input of null, has no parameters; an input that is not a mapping is a bad-fields problem with the message where the method is, then ".input must map parameter names to types, in order.", and gives no parameters; each parameter's problems come in this order: its name must be in camelCase, checked as "Parameter ", where the method is, a dot and the name; a name in camelCase that is a keyword is a reserved-name problem with the message "Parameter ", where the method is, a dot, the name, and " is a JavaScript keyword; choose another name."; then its type is read at where the method is, ".input." and the name, and a parameter whose type is refused has the type's problems and is left out; a name that is reserved but is not a keyword is allowed, and a parameter whose name has problems is kept

    Scenario Outline: reading a method's parameters
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Note"]}
        """
      When the method "save" of the port "files" is read from:
        """
        {"input": <input>}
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
        | input                                           | params                                                                                                                                                                          | problems |
        | {"path": "text", "notes": "Note[]", "at": "Light"} | [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "notes", "type": {"kind": "list", "of": {"kind": "named", "name": "Note"}}}, {"name": "at", "type": {"kind": "machine", "machine": "Light"}}] | [] |
        | {}                                              | []                                                                                                                                                                              | []       |
        | null                                            | []                                                                                                                                                                              | []       |
        | {"id": "int"}                                   | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}]                                                                                                                   | []       |
        | {"Path": "text", "new": "int"}                  | [{"name": "Path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "new", "type": {"kind": "scalar", "scalar": "int"}}]                                                  | [{"severity": "error", "code": "bad-name", "message": "Parameter ports.files.save.Path \"Path\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "reserved-name", "message": "Parameter ports.files.save.new is a JavaScript keyword; choose another name."}] |
        | {"path": "Nope", "size": "int"}                 | [{"name": "size", "type": {"kind": "scalar", "scalar": "int"}}]                                                                                                                 | [{"severity": "error", "code": "unknown-type", "message": "ports.files.save.input.path has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}] |
        | ["path"]                                        | []                                                                                                                                                                              | [{"severity": "error", "code": "bad-fields", "message": "ports.files.save.input must map parameter names to types, in order."}] |
        | "text"                                          | []                                                                                                                                                                              | [{"severity": "error", "code": "bad-fields", "message": "ports.files.save.input must map parameter names to types, in order."}] |

  @id:method-output
  Rule: A method's output is a type read at where the method is, then ".output", and it always gives that type; written output?, it is read at where the method is, then ".output?", and the method may answer nothing; a method with neither has no output and is not optional; a refused output gives the type's problems, and the method declares nothing

    Scenario Outline: reading a method's output
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Note"]}
        """
      When the method "read" of the port "files" is read from:
        """
        <value>
        """
      Then the method is:
        """
        <method>
        """
      And the problems are:
        """
        []
        """

      Examples:
        | value                                      | method                                                                                                                                                               |
        | {"output": "Note[]"}                       | {"name": "read", "params": [], "output": {"kind": "list", "of": {"kind": "named", "name": "Note"}}, "optional": false}                                              |
        | {"output?": " text "}                      | {"name": "read", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "optional": true}                                                                     |
        | {"input": {"path": "text"}, "output": "result<json, text>"} | {"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "scalar", "scalar": "text"}}, "optional": false} |
        | {"input": {"path": "text", "text": "text"}} | {"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "text", "type": {"kind": "scalar", "scalar": "text"}}], "optional": false} |

    Scenario Outline: refusing a method's output
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Note"]}
        """
      When the method "read" of the port "files" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                   | problems                                                                                                                                                     |
        | {"output": "Nope"}                      | [{"severity": "error", "code": "unknown-type", "message": "ports.files.read.output has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}] |
        | {"output?": null}                       | [{"severity": "error", "code": "bad-type", "message": "ports.files.read.output? must name a type: one of money, int, text, bool, json, a machine or a declared type."}] |
        | {"input": {"Bad": "int"}, "output": "result<int>"} | [{"severity": "error", "code": "bad-name", "message": "Parameter ports.files.read.Bad \"Bad\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "bad-result", "message": "ports.files.read.output must read result<value, error>, naming two types."}] |

  @id:port-section
  Rule: The ports section maps each port's name to its methods, and each port is read in the order written; ports that are not a mapping are a bad-ports problem with the message '"ports" must map port names to their methods.', and are none; a port's name must be a name in camelCase that is neither reserved nor a keyword, checked as "Port " and the name; a port whose name in PascalCase is Ports, or the name of a declared type, is a name-clash problem with the message 'Port "', its name, '" gives the generated code a type named ', that name in PascalCase, ', which is taken; choose another name.'; a port whose methods are not a mapping is a bad-port problem with the message "ports.", its name, " must map method names to their inputs and outputs.", and has no methods; a port whose methods are a mapping with none in it is an empty-port problem with the message "ports.", its name, " must declare at least one method."; otherwise each of its methods is read in order, and the methods that declare nothing are left out; a port is kept whatever its problems; a port's problems come in this order: its name's, then its methods', and the ports' problems come in the order of the ports; when there is at least one port, a declared type named Ports is a name-clash problem with the message '"Ports" is the name of the type of every port together in the generated code; rename the declared type.', after the ports' problems

    Scenario: reading ports
      Given this scope:
        """
        {"machines": [], "types": ["Note"]}
        """
      When the ports are read from:
        """
        {"files": {"readText": {"input": {"path": "text"}, "output?": "text"}, "writeText": {"input": {"path": "text", "content": "text"}}}, "clock": {"now": {"output": "int"}}}
        """
      Then the ports are:
        """
        [{"name": "files", "methods": [{"name": "readText", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "writeText", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "content", "type": {"kind": "scalar", "scalar": "text"}}], "optional": false}]}, {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]
        """
      And the problems are:
        """
        []
        """

    Scenario Outline: refusing ports
      Given this scope:
        """
        {"machines": [], "types": ["Note", "Store", "Ports"]}
        """
      When the ports are read from:
        """
        <value>
        """
      Then the ports are:
        """
        <ports>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                    | ports                                                                                                     | problems |
        | ["files"]                                                | []                                                                                                        | [{"severity": "error", "code": "bad-ports", "message": "\"ports\" must map port names to their methods."}] |
        | "files"                                                  | []                                                                                                        | [{"severity": "error", "code": "bad-ports", "message": "\"ports\" must map port names to their methods."}] |
        | {}                                                       | []                                                                                                        | [] |
        | {"files": null}                                          | [{"name": "files", "methods": []}]                                                                        | [{"severity": "error", "code": "bad-port", "message": "ports.files must map method names to their inputs and outputs."}, {"severity": "error", "code": "name-clash", "message": "\"Ports\" is the name of the type of every port together in the generated code; rename the declared type."}] |
        | {"files": {}}                                            | [{"name": "files", "methods": []}]                                                                        | [{"severity": "error", "code": "empty-port", "message": "ports.files must declare at least one method."}, {"severity": "error", "code": "name-clash", "message": "\"Ports\" is the name of the type of every port together in the generated code; rename the declared type."}] |
        | {"store": {"get": {"output": "Note"}}, "Files": {"x": {"output": "Nope"}, "y": {}}} | [{"name": "store", "methods": [{"name": "get", "params": [], "output": {"kind": "named", "name": "Note"}, "optional": false}]}, {"name": "Files", "methods": [{"name": "y", "params": [], "optional": false}]}] | [{"severity": "error", "code": "name-clash", "message": "Port \"store\" gives the generated code a type named Store, which is taken; choose another name."}, {"severity": "error", "code": "bad-name", "message": "Port Files \"Files\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "unknown-type", "message": "ports.Files.x.output has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}, {"severity": "error", "code": "name-clash", "message": "\"Ports\" is the name of the type of every port together in the generated code; rename the declared type."}] |

    Scenario Outline: a port with a name that clashes
      Given this scope:
        """
        {"machines": [], "types": ["Note"]}
        """
      When the ports are read from:
        """
        {"<name>": {"go": {}}}
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | name    | problems                                                                                                                                         |
        | ports   | [{"severity": "error", "code": "reserved-name", "message": "Port ports \"ports\" uses a reserved word; choose another name."}, {"severity": "error", "code": "name-clash", "message": "Port \"ports\" gives the generated code a type named Ports, which is taken; choose another name."}] |
        | note    | [{"severity": "error", "code": "name-clash", "message": "Port \"note\" gives the generated code a type named Note, which is taken; choose another name."}]   |
        | notes   | []                                                                                                                                               |
        | default | [{"severity": "error", "code": "reserved-name", "message": "Port default \"default\" uses a reserved word; choose another name."}]               |

  @id:workflow-ports
  Rule: Each workflow may list only declared ports, each once, and may use only what its ports allow; the functions' problems come function by function, in order, and each function's in this order: each port it lists, in order, has the first of these problems that applies: a name no port has is an unknown-port problem with the message "functions.", the function, '.ports names "', the name, '", which is not a declared port.'; a port it lists earlier is a duplicate-port problem with the message "functions.", the function, '.ports lists "', the name, '" twice.'; then a workflow's parameter named ports is a name-clash problem with the message "Parameter functions.", the function, ".ports has the name the workflow's ports are given; choose another name."; then each name it uses, in order, of a function that lists ports: when it lists none itself, a uses-workflow problem with the message "functions.", the function, '.uses names "', the name, '", a workflow, but only a workflow may use one: give ', the function, ' the ports it needs.'; otherwise, for each port that function lists, in order, that it does not list, a missing-port problem with the message "functions.", the function, '.uses names "', the name, '", which needs the port "', the port, '"; list it under ports.'; a name it uses that no function has adds nothing

    Scenario Outline: checking the ports of workflows
      Given these ports:
        """
        [{"name": "files", "methods": [{"name": "read", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "optional": false}]}, {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]
        """
      When the ports of these functions are checked:
        """
        <functions>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | functions | problems |
        | [{"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "json"}, "uses": ["title"], "internal": false, "ports": ["files", "clock"]}, {"kind": "function", "name": "title", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false}] | [] |
        | [{"kind": "function", "name": "index", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["files", "disk", "files", "clock", "disk"]}] | [{"severity": "error", "code": "unknown-port", "message": "functions.index.ports names \"disk\", which is not a declared port."}, {"severity": "error", "code": "duplicate-port", "message": "functions.index.ports lists \"files\" twice."}, {"severity": "error", "code": "unknown-port", "message": "functions.index.ports names \"disk\", which is not a declared port."}] |
        | [{"kind": "function", "name": "index", "params": [{"name": "ports", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["files"]}, {"kind": "function", "name": "pure", "params": [{"name": "ports", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": [], "internal": false}] | [{"severity": "error", "code": "name-clash", "message": "Parameter functions.index.ports has the name the workflow's ports are given; choose another name."}] |
        | [{"kind": "function", "name": "title", "params": [], "output": {"kind": "json"}, "uses": ["index", "nobody", "stamp"], "internal": false}, {"kind": "function", "name": "index", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["files", "clock"]}, {"kind": "function", "name": "stamp", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["clock"]}] | [{"severity": "error", "code": "uses-workflow", "message": "functions.title.uses names \"index\", a workflow, but only a workflow may use one: give title the ports it needs."}, {"severity": "error", "code": "uses-workflow", "message": "functions.title.uses names \"stamp\", a workflow, but only a workflow may use one: give title the ports it needs."}] |
        | [{"kind": "function", "name": "run", "params": [], "output": {"kind": "json"}, "uses": ["index", "stamp"], "internal": false, "ports": ["files"]}, {"kind": "function", "name": "index", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["clock", "files"]}, {"kind": "function", "name": "stamp", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false, "ports": ["files"]}] | [{"severity": "error", "code": "missing-port", "message": "functions.run.uses names \"index\", which needs the port \"clock\"; list it under ports."}] |
