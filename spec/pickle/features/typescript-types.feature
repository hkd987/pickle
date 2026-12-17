Feature: Types in TypeScript
  The templates write the types of the shape language as TypeScript: in a library's types module,
  in each function's file, in its checks and in the prompts. A function's file reaches the types
  module as one namespace, T, so the names the types module defines get the prefix "T." there, and
  no prefix elsewhere. These rules say how each type is written, which names a type needs from the
  types module, and how a function's signature, its arguments and its calls are written.

  Types, functions and shapes are written as JSON. A function lists its parameters, its output, the
  functions it uses and whether it is internal; a shape lists its entities, machines, operations,
  functions and types, and a list a scenario leaves out is empty.

  @id:machine-type-name
  Rule: A machine's type name is its name in Pascal case

    Scenario Outline: naming a machine's type
      When the type name of the machine "<machine>" is found
      Then the type name is "<name>"

      Examples:
        | machine      | name        |
        | CartStatus   | CartStatus  |
        | cart_status  | CartStatus  |
        | aux          | Aux         |
        | light-switch | LightSwitch |
        |              |             |

  @id:written-types
  Rule: A type in TypeScript is written with a prefix before each name the types module defines: a machine is the prefix and its machine's type name; a list is "readonly ", its item's type and "[]", with the item's type in parentheses when it starts with "readonly "; json is the prefix and "Json"; a declared type is the prefix and its name; a result is the prefix, "Result<", its value's type, ", ", its error's type and ">"; money is the prefix and "Money"; int is "number", text is "string" and bool is "boolean", with no prefix

    Scenario Outline: writing a type in TypeScript
      When this type is written in TypeScript with the prefix "<prefix>":
        """
        <type>
        """
      Then the type is written "<written>"

      Examples:
        | type                                                                                                                                     | prefix | written                                         |
        | {"kind": "scalar", "scalar": "money"}                                                                                                    | T.     | T.Money                                         |
        | {"kind": "scalar", "scalar": "money"}                                                                                                    |        | Money                                           |
        | {"kind": "scalar", "scalar": "int"}                                                                                                      | T.     | number                                          |
        | {"kind": "scalar", "scalar": "text"}                                                                                                     | T.     | string                                          |
        | {"kind": "scalar", "scalar": "bool"}                                                                                                     |        | boolean                                         |
        | {"kind": "machine", "machine": "cart_status"}                                                                                            | T.     | T.CartStatus                                    |
        | {"kind": "json"}                                                                                                                         |        | Json                                            |
        | {"kind": "named", "name": "Report"}                                                                                                      | T.     | T.Report                                        |
        | {"kind": "list", "of": {"kind": "scalar", "scalar": "int"}}                                                                              | T.     | readonly number[]                               |
        | {"kind": "list", "of": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}}                                                     |        | readonly (readonly string[])[]                  |
        | {"kind": "list", "of": {"kind": "list", "of": {"kind": "list", "of": {"kind": "scalar", "scalar": "bool"}}}}                             |        | readonly (readonly (readonly boolean[])[])[]    |
        | {"kind": "list", "of": {"kind": "result", "value": {"kind": "list", "of": {"kind": "scalar", "scalar": "int"}}, "error": {"kind": "scalar", "scalar": "text"}}} | T. | readonly T.Result<readonly number[], string>[] |
        | {"kind": "result", "value": {"kind": "named", "name": "A"}, "error": {"kind": "machine", "machine": "Door"}}                             | x.     | x.Result<x.A, x.Door>                           |
        | {"kind": "list", "of": {"kind": "machine", "machine": "Door"}}                                                                           | readonly | readonly readonlyDoor[]                       |

  @id:type-imports
  Rule: The names some types need from the types module are each name once, sorted in order of their UTF-16 code units: a machine needs its machine's type name; a list, its item's names; json, "Json"; a declared type, its name; a result, "Result" and its value's and its error's names; money, "Money"; int, text and bool need none

    Scenario Outline: finding the names some types need
      When the names these types need from the types module are found:
        """
        <types>
        """
      Then the names are:
        """
        <names>
        """

      Examples:
        | types | names |
        | [] | [] |
        | [{"kind": "scalar", "scalar": "int"}, {"kind": "scalar", "scalar": "text"}, {"kind": "scalar", "scalar": "bool"}] | [] |
        | [{"kind": "scalar", "scalar": "money"}, {"kind": "scalar", "scalar": "money"}] | ["Money"] |
        | [{"kind": "machine", "machine": "cart_status"}, {"kind": "named", "name": "Report"}, {"kind": "json"}, {"kind": "list", "of": {"kind": "named", "name": "Report"}}] | ["CartStatus", "Json", "Report"] |
        | [{"kind": "result", "value": {"kind": "named", "name": "zeta"}, "error": {"kind": "machine", "machine": "Door"}}, {"kind": "named", "name": "Alpha"}] | ["Alpha", "Door", "Result", "zeta"] |
        | [{"kind": "list", "of": {"kind": "result", "value": {"kind": "scalar", "scalar": "money"}, "error": {"kind": "list", "of": {"kind": "json"}}}}] | ["Json", "Money", "Result"] |
        | [{"kind": "machine", "machine": "Money"}, {"kind": "scalar", "scalar": "money"}, {"kind": "named", "name": "Json"}] | ["Json", "Money"] |

  @id:own-signature-types
  Rule: The types of a function's own signature are the types of its parameters, in order, then its output's type; the functions it uses add nothing

    Scenario Outline: listing the types of a function's own signature
      When the types of this function's own signature are listed:
        """
        <function>
        """
      Then the types are:
        """
        <types>
        """

      Examples:
        | function | types |
        | {"kind": "function", "name": "alone", "params": [], "output": {"kind": "json"}, "uses": ["other"], "internal": false} | [{"kind": "json"}] |
        | {"kind": "function", "name": "pick", "params": [{"name": "first", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "rest", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": true} | [{"kind": "scalar", "scalar": "text"}, {"kind": "list", "of": {"kind": "named", "name": "Step"}}, {"kind": "scalar", "scalar": "text"}] |

  @id:uses-types-module
  Rule: A function's file uses the types module when the types of the function's own signature need at least one name from the types module, and a workflow's file always uses it, for the type of its ports

    Scenario Outline: telling whether a function's file uses the types module
      When it is found whether the file of this function uses the types module:
        """
        <function>
        """
      Then the answer is <answer>

      Examples:
        | function | answer |
        | {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": ["words"], "internal": false} | no |
        | {"kind": "function", "name": "none", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "bool"}}, "uses": [], "internal": false} | no |
        | {"kind": "function", "name": "total", "params": [{"name": "prices", "type": {"kind": "list", "of": {"kind": "scalar", "scalar": "money"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false} | yes |
        | {"kind": "function", "name": "light", "params": [], "output": {"kind": "machine", "machine": "Light"}, "uses": [], "internal": false} | yes |
        | {"kind": "function", "name": "tick", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false, "ports": ["clock"]} | yes |

  @id:function-signature
  Rule: A function's signature in TypeScript is its name, then, in parentheses, each parameter as its name, ": " and its type, joined by ", ", then ": " and its output's type; the types have the prefix "T." when the function's file uses the types module, and no prefix otherwise; a workflow's signature has, before its parameters, "ports: Pick<", the prefix, "Ports, ", each port it lists between single quotes, joined by " | ", and ">", and its output's type is "Promise<", that type and ">"

    Scenario Outline: writing a function's signature
      When the signature of this function is written:
        """
        <function>
        """
      Then the signature is "<signature>"

      Examples:
        | function | signature |
        | {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false} | kebabCase(name: string): string |
        | {"kind": "function", "name": "colours", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false} | colours(): readonly string[] |
        | {"kind": "function", "name": "decode", "params": [{"name": "value", "type": {"kind": "json"}}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "result", "value": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "error": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false} | decode(value: T.Json, limit: number): T.Result<readonly T.Step[], string> |
        | {"kind": "function", "name": "f", "params": [{"name": "a", "type": {"kind": "scalar", "scalar": "bool"}}, {"name": "b", "type": {"kind": "machine", "machine": "door"}}], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": true} | f(a: boolean, b: T.Door): boolean |
        | {"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files", "clock"]} | index(ports: Pick<T.Ports, 'files' \| 'clock'>, dir: string): Promise<number> |
        | {"kind": "function", "name": "tick", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false, "ports": ["clock"]} | tick(ports: Pick<T.Ports, 'clock'>): Promise<readonly string[]> |

  @id:args-type
  Rule: A function's arguments type is "Readonly<Record<string, never>>" when it has no parameters; otherwise it is "{ ", then each parameter as "readonly ", its name, ": " and its type with no prefix, joined by "; ", then " }"

    Scenario Outline: writing a function's arguments type
      When the arguments type of this function is written:
        """
        <function>
        """
      Then the arguments type is "<written>"

      Examples:
        | function | written |
        | {"kind": "function", "name": "colours", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false} | Readonly<Record<string, never>> |
        | {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false} | { readonly name: string } |
        | {"kind": "function", "name": "decode", "params": [{"name": "value", "type": {"kind": "json"}}, {"name": "steps", "type": {"kind": "list", "of": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false} | { readonly value: Json; readonly steps: readonly (readonly Step[])[] } |

  @id:spread-call
  Rule: A function's spread call from an object is its name and, in parentheses, each parameter as the object, a dot and the parameter's name, joined by ", "; a workflow's spread call has "ports" before its parameters

    Scenario Outline: writing a function's spread call
      When the spread call of this function from "<object>" is written:
        """
        <function>
        """
      Then the call is "<call>"

      Examples:
        | object | function | call |
        | input  | {"kind": "function", "name": "pick", "params": [{"name": "first", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "second", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false} | pick(input.first, input.second) |
        | args   | {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false} | kebabCase(args.name) |
        | input  | {"kind": "function", "name": "colours", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false} | colours() |
        | input  | {"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files", "clock"]} | index(ports, input.dir) |
        | input  | {"kind": "function", "name": "tick", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false, "ports": ["clock"]} | tick(ports) |

  @id:call-arrow
  Rule: A function's call arrow is "() => ", its name and "()" when it has no parameters; otherwise it is "(input) => " and the function's spread call from "input"; a workflow's call arrow is "(ports) => " and its spread call from "input" when it has no parameters, and otherwise "(ports, input) => " and that spread call

    Scenario Outline: writing a function's call arrow
      When the call arrow of this function is written:
        """
        <function>
        """
      Then the arrow is "<arrow>"

      Examples:
        | function | arrow |
        | {"kind": "function", "name": "colours", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false} | () => colours() |
        | {"kind": "function", "name": "pick", "params": [{"name": "first", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "second", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false} | (input) => pick(input.first, input.second) |
        | {"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files", "clock"]} | (ports, input) => index(ports, input.dir) |
        | {"kind": "function", "name": "tick", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false, "ports": ["clock"]} | (ports) => tick(ports) |

  @id:library-types
  Rule: A library's types are the types of each function's own signature, the functions in the order the shape declares them, then the type of each of the fields of each declared type, in the order the shape declares the types, then, for each port in order, for each of its methods in order, the types of its parameters, in order, and its output when it has one

    Scenario: listing a library's types
      When the types of this library are listed:
        """
        {"machines": [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [], "requires": []}],
         "functions": [
           {"kind": "function", "name": "pick", "params": [{"name": "first", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "machine", "machine": "Light"}, "uses": [], "internal": false},
           {"kind": "function", "name": "alone", "params": [], "output": {"kind": "json"}, "uses": [], "internal": false}
         ],
         "types": [
           {"kind": "enum", "name": "Color", "values": ["red"]},
           {"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "note", "type": {"kind": "named", "name": "Note"}, "optional": true}]},
           {"kind": "union", "name": "Shape", "variants": [{"name": "dot", "fields": [{"name": "at", "type": {"kind": "scalar", "scalar": "money"}, "optional": false}]}, {"name": "step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "note", "type": {"kind": "named", "name": "Note"}, "optional": true}], "record": "Step"}]}
         ]}
        """
      Then the types are:
        """
        [{"kind": "scalar", "scalar": "text"}, {"kind": "machine", "machine": "Light"}, {"kind": "json"},
         {"kind": "scalar", "scalar": "int"}, {"kind": "named", "name": "Note"},
         {"kind": "scalar", "scalar": "money"}, {"kind": "scalar", "scalar": "int"}, {"kind": "named", "name": "Note"}]
        """

    Scenario: a library with no functions and no types
      When the types of this library are listed:
        """
        {"machines": [{"name": "Light", "states": ["off"], "initial": "off", "transitions": [], "requires": []}]}
        """
      Then the types are:
        """
        []
        """

    Scenario: a library's types include its ports' methods
      When the types of this library are listed:
        """
        {"functions": [{"kind": "function", "name": "tick", "params": [], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "uses": [], "internal": false, "ports": ["clock"]}], "ports": [{"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "money"}, "optional": false}, {"name": "wait", "params": [{"name": "ms", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "why", "type": {"kind": "json"}}], "optional": false}]}, {"name": "files", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "result", "value": {"kind": "scalar", "scalar": "text"}, "error": {"kind": "scalar", "scalar": "text"}}, "optional": true}]}]}
        """
      Then the types are:
        """
        [{"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, {"kind": "scalar", "scalar": "money"}, {"kind": "scalar", "scalar": "int"}, {"kind": "json"}, {"kind": "scalar", "scalar": "text"}, {"kind": "result", "value": {"kind": "scalar", "scalar": "text"}, "error": {"kind": "scalar", "scalar": "text"}}]
        """

  @id:needs-types
  Rule: A library needs a types module when it declares machines, types or ports, or when its types need at least one name from the types module

    Scenario Outline: telling whether a library needs a types module
      When it is found whether this library needs a types module:
        """
        <shape>
        """
      Then the answer is <answer>

      Examples:
        | shape | answer |
        | {"functions": [{"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "scalar", "scalar": "bool"}}, "uses": [], "internal": false}]} | no |
        | {} | no |
        | {"machines": [{"name": "Light", "states": ["off"], "initial": "off", "transitions": [], "requires": []}]} | yes |
        | {"types": [{"kind": "enum", "name": "Color", "values": ["red"]}]} | yes |
        | {"ports": [{"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]} | yes |
        | {"functions": [{"kind": "function", "name": "total", "params": [], "output": {"kind": "scalar", "scalar": "money"}, "uses": [], "internal": false}]} | yes |
        | {"functions": [{"kind": "function", "name": "decode", "params": [{"name": "value", "type": {"kind": "json"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}]} | yes |
