Feature: Value specs
  A property check makes many inputs at random, and a library's scenarios call its functions with
  values the testkit checks. A value spec tells the testkit what values a type has: it is written
  in the generated test files as an object, so that the testkit can make and check values of any
  type the shape file declares, including types that contain themselves. These rules say how each
  spec is written. A line break is a line feed.

  Shapes, fields, types, ranges, assumptions, rule trees and rules are written as JSON. Unless a
  scenario says otherwise, the shape has the machines CartStatus and light; the entity Cart; the
  operations applyCoupon on Cart, splitBill on its own, and touch, on an entity the shape does not
  have; the functions keep, parse and ready; and the declared types Color, Report, Step, Memo and
  Nothing.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]},
        {"name":"light","states":["off","on"],"initial":"off","transitions":[],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total","status"],"output":[{"name":"discount","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
        {"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"},
        {"kind":"operation","name":"touch","on":"Ghost","input":[],"changes":["seen"],"output":[],"access":"public"}
       ],
       "functions": [
        {"kind":"function","name":"keep","params":[{"name":"value","type":{"kind":"json"}},{"name":"times","type":{"kind":"scalar","scalar":"int"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
        {"kind":"function","name":"parse","params":[{"name":"text","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}},"uses":[],"internal":false},
        {"kind":"function","name":"ready","params":[],"output":{"kind":"scalar","scalar":"bool"},"uses":[],"internal":true}
       ],
       "types": [
        {"kind":"enum","name":"Color","values":["red","blue"]},
        {"kind":"record","name":"Report","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":false},{"name":"note","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"steps","type":{"kind":"list","of":{"kind":"named","name":"Step"}},"optional":false},{"name":"light","type":{"kind":"machine","machine":"light"},"optional":false}]},
        {"kind":"union","name":"Step","variants":[{"name":"add","fields":[{"name":"amount","type":{"kind":"scalar","scalar":"int"},"optional":false},{"name":"by","type":{"kind":"named","name":"Report"},"optional":true}]},{"name":"memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}],"record":"Memo"},{"name":"stop","fields":[]}]},
        {"kind":"record","name":"Memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}],"tag":"memo"},
        {"kind":"record","name":"Nothing","fields":[]}
       ]}
      """

  @id:named-spec
  Rule: A named type's spec is "{ kind: 'ref', name: ", its name quoted, and " }" when the shape declares a type of that name, and "{ kind: 'json' }" otherwise

    Scenario Outline: the spec of a named type
      When the spec of the named type "<name>" is written
      Then the spec is "<spec>"

      Examples:
        | name    | spec                             |
        | Report  | { kind: 'ref', name: 'Report' }  |
        | Nothing | { kind: 'ref', name: 'Nothing' } |
        | Ghost   | { kind: 'json' }                 |
        |         | { kind: 'json' }                 |

  @id:record-spec
  Rule: A record's spec is "{ kind: 'object', fields: {", then, when it has any entries, a space, its entries separated by ", " and a space, then "}", then, when any of its fields may be left out, ", optional: [", their names quoted and separated by ", ", and "]", and then " }"; its entries are, for each tag, "kind: { kind: 'enum', values: [", the tag quoted, and "] }", then, for each field, its name, ": " and the spec of its type with no range, where the spec of an int or money field with a limit has ", limit: " and its limit put before its last " }"

    Scenario: fields, some of which may be left out
      When the spec of these fields is written with the tags []:
        """
        [{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":false},{"name":"note","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"steps","type":{"kind":"list","of":{"kind":"named","name":"Step"}},"optional":true}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: { total: { kind: 'money', min: -1000000000, max: 1000000000 }, note: { kind: 'text' }, steps: { kind: 'list', of: { kind: 'ref', name: 'Step' } } }, optional: ['note', 'steps'] }
        """

    Scenario: a tag comes before the fields
      When the spec of these fields is written with the tags ["memo"]:
        """
        [{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: { kind: { kind: 'enum', values: ['memo'] }, text: { kind: 'text' } } }
        """

    Scenario: fields with limits of their own
      When the spec of these fields is written with the tags []:
        """
        [{"name":"at","type":{"kind":"scalar","scalar":"int"},"optional":false,"limit":9007199254740991},{"name":"cost","type":{"kind":"scalar","scalar":"money"},"optional":true,"limit":999999999999999},{"name":"count","type":{"kind":"scalar","scalar":"int"},"optional":false}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: { at: { kind: 'int', min: -1000000, max: 1000000, limit: 9007199254740991 }, cost: { kind: 'money', min: -1000000000, max: 1000000000, limit: 999999999999999 }, count: { kind: 'int', min: -1000000, max: 1000000 } }, optional: ['cost'] }
        """

    Scenario: no fields and no tags
      When the spec of these fields is written with the tags []:
        """
        []
        """
      Then the spec is:
        """
        { kind: 'object', fields: {} }
        """

    Scenario: a tag and no fields
      When the spec of these fields is written with the tags ["stop"]:
        """
        []
        """
      Then the spec is:
        """
        { kind: 'object', fields: { kind: { kind: 'enum', values: ['stop'] } } }
        """

  @id:decl-spec
  Rule: A declared type's spec is, for an enum, "{ kind: 'enum', values: [", its values quoted and separated by ", ", and "] }"; for a record, the spec of its fields with its tag, if it has one, as the only tag; and for a union, "{ kind: 'union', variants: { ", each variant as its name quoted, ": " and the spec of its own fields with no tags, separated by ", ", and " } }"

    Scenario: the spec of the declared type Color
      When the spec of the declared type "Color" is written
      Then the spec is:
        """
        { kind: 'enum', values: ['red', 'blue'] }
        """

    Scenario: the spec of the declared type Report
      When the spec of the declared type "Report" is written
      Then the spec is:
        """
        { kind: 'object', fields: { total: { kind: 'money', min: -1000000000, max: 1000000000 }, note: { kind: 'text' }, steps: { kind: 'list', of: { kind: 'ref', name: 'Step' } }, light: { kind: 'enum', values: ['off', 'on'] } }, optional: ['note'] }
        """

    Scenario: the spec of the declared type Memo
      When the spec of the declared type "Memo" is written
      Then the spec is:
        """
        { kind: 'object', fields: { kind: { kind: 'enum', values: ['memo'] }, text: { kind: 'text' } } }
        """

    Scenario: the spec of the declared type Step
      When the spec of the declared type "Step" is written
      Then the spec is:
        """
        { kind: 'union', variants: { 'add': { kind: 'object', fields: { amount: { kind: 'int', min: -1000000, max: 1000000 }, by: { kind: 'ref', name: 'Report' } }, optional: ['by'] }, 'memo': { kind: 'object', fields: { text: { kind: 'text' } } }, 'stop': { kind: 'object', fields: {} } } }
        """

    Scenario: the spec of the declared type Nothing
      When the spec of the declared type "Nothing" is written
      Then the spec is:
        """
        { kind: 'object', fields: {} }
        """

  @id:value-types-file
  Rule: A value types file is the header of a file generated from "the shape file"; "import type { ValueTypes } from '@pickle/runtime';"; an empty line; "/** Every declared type, as property checks and scenario calls see it. */"; "export const VALUE_TYPES: ValueTypes = {"; for each declared type, two spaces, its name, ": ", its spec and ","; "};"; and an empty line; all joined by line breaks

    Scenario: the value types file
      When the value types file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { ValueTypes } from '@pickle/runtime';

        /** Every declared type, as property checks and scenario calls see it. */
        export const VALUE_TYPES: ValueTypes = {
          Color: { kind: 'enum', values: ['red', 'blue'] },
          Report: { kind: 'object', fields: { total: { kind: 'money', min: -1000000000, max: 1000000000 }, note: { kind: 'text' }, steps: { kind: 'list', of: { kind: 'ref', name: 'Step' } }, light: { kind: 'enum', values: ['off', 'on'] } }, optional: ['note'] },
          Step: { kind: 'union', variants: { 'add': { kind: 'object', fields: { amount: { kind: 'int', min: -1000000, max: 1000000 }, by: { kind: 'ref', name: 'Report' } }, optional: ['by'] }, 'memo': { kind: 'object', fields: { text: { kind: 'text' } } }, 'stop': { kind: 'object', fields: {} } } },
          Memo: { kind: 'object', fields: { kind: { kind: 'enum', values: ['memo'] }, text: { kind: 'text' } } },
          Nothing: { kind: 'object', fields: {} },
        };
        """

    Scenario: a shape with no declared types
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"ready","params":[],"output":{"kind":"scalar","scalar":"bool"},"uses":[],"internal":true}],"types":[]}
        """
      When the value types file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { ValueTypes } from '@pickle/runtime';

        /** Every declared type, as property checks and scenario calls see it. */
        export const VALUE_TYPES: ValueTypes = {
        };
        """

  @id:value-spec
  Rule: A value's spec, within a range, is: for a machine, "{ kind: 'enum', values: [", the states of the first machine of that name quoted and separated by ", ", and "] }", with no states when the shape has no such machine; for a list, "{ kind: 'list', of: ", the spec of its items with no range, and " }"; for json, "{ kind: 'json' }"; for a named type, the named type's spec; for a result, "{ kind: 'result', value: ", the spec of its value, ", error: ", the spec of its error, both with no range, and " }"; for text, "{ kind: 'text' }"; for bool, "{ kind: 'bool' }"; and for money or an int, "{ kind: '", money or int, "', min: ", the least, ", max: ", the most, and " }", where its limit is 1000000000 for money and 1000000 for an int, the least is the greater of the range's minimum and minus the limit, the most is the lesser of the range's maximum and the limit, a minimum or maximum the range leaves out counts as minus the limit or the limit, and numbers are written in decimal with a minus sign when below zero

    Scenario Outline: the spec of a value
      When the spec of the type <type> is written within the range <range>
      Then the spec is "<spec>"

      Examples:
        | type                                                                                                                       | range                                | spec                                                                                       |
        | {"kind":"scalar","scalar":"money"}                                                                                         | {}                                   | { kind: 'money', min: -1000000000, max: 1000000000 }                                       |
        | {"kind":"scalar","scalar":"int"}                                                                                           | {}                                   | { kind: 'int', min: -1000000, max: 1000000 }                                               |
        | {"kind":"scalar","scalar":"int"}                                                                                           | {"min":0,"max":100}                  | { kind: 'int', min: 0, max: 100 }                                                          |
        | {"kind":"scalar","scalar":"money"}                                                                                         | {"min":-2000000000,"max":2000000000} | { kind: 'money', min: -1000000000, max: 1000000000 }                                       |
        | {"kind":"scalar","scalar":"int"}                                                                                           | {"min":5}                            | { kind: 'int', min: 5, max: 1000000 }                                                      |
        | {"kind":"scalar","scalar":"int"}                                                                                           | {"max":7}                            | { kind: 'int', min: -1000000, max: 7 }                                                     |
        | {"kind":"scalar","scalar":"int"}                                                                                           | {"min":9,"max":3}                    | { kind: 'int', min: 9, max: 3 }                                                            |
        | {"kind":"scalar","scalar":"text"}                                                                                          | {"min":1}                            | { kind: 'text' }                                                                           |
        | {"kind":"scalar","scalar":"bool"}                                                                                          | {}                                   | { kind: 'bool' }                                                                           |
        | {"kind":"machine","machine":"CartStatus"}                                                                                  | {}                                   | { kind: 'enum', values: ['open', 'paid'] }                                                 |
        | {"kind":"machine","machine":"Ghost"}                                                                                       | {}                                   | { kind: 'enum', values: [] }                                                               |
        | {"kind":"list","of":{"kind":"scalar","scalar":"int"}}                                                                      | {"min":0}                            | { kind: 'list', of: { kind: 'int', min: -1000000, max: 1000000 } }                         |
        | {"kind":"json"}                                                                                                            | {}                                   | { kind: 'json' }                                                                           |
        | {"kind":"named","name":"Report"}                                                                                           | {}                                   | { kind: 'ref', name: 'Report' }                                                            |
        | {"kind":"named","name":"Ghost"}                                                                                            | {}                                   | { kind: 'json' }                                                                           |
        | {"kind":"result","value":{"kind":"scalar","scalar":"bool"},"error":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}} | {"max":1}                            | { kind: 'result', value: { kind: 'bool' }, error: { kind: 'list', of: { kind: 'text' } } } |

  @id:assumed-range
  Rule: The range the assumptions give a path comes from the assumptions on that path with no ref, since one with a ref bounds the path by another input's value and gives it no fixed range; the range has, as its minimum, the greatest of the minimums of those assumptions that have one, and as its maximum, the least of their maximums; it leaves out the minimum when none of them has one, and the maximum when none has one

    Scenario Outline: the range assumed on a path
      When the range assumed on "<path>" is found in the assumptions <assumptions>
      Then the range is <range>

      Examples:
        | path             | assumptions                                                                                                                      | range               |
        | input.percent    | []                                                                                                                               | {}                  |
        | input.percent    | [{"on":"input.total","min":0}]                                                                                                   | {}                  |
        | input.percent    | [{"on":"input.percent","min":0,"max":100}]                                                                                       | {"min":0,"max":100} |
        | input.percent    | [{"on":"input.percent","min":0},{"on":"input.percent","min":10},{"on":"input.percent","max":90},{"on":"input.percent","max":50}] | {"min":10,"max":50} |
        | input.cart.total | [{"on":"input.percent","min":-3},{"on":"input.cart.total","max":9}]                                                              | {"max":9}           |
        | input.percent    | [{"on":"input.percent"}]                                                                                                         | {}                  |
        | input.percent    | [{"on":"input.percent","ref":"input.total","min":0,"max":5},{"on":"input.percent","max":90}]                                     | {"max":90}          |
        | input.percent    | [{"on":"input.percent","ref":"input.total","min":0}]                                                                             | {}                  |

  @id:object-spec
  Rule: The spec of an entity's fields, under a prefix and with a padding, is "{ kind: 'object', fields: {", a line break, the fields' lines separated by line breaks, a line break, the padding, and "} }"; a field's line is the padding, two spaces, its name, ": ", the spec of its type within the range the assumptions give the path made of the prefix, a dot and its name, with ", limit: " and its limit put before that spec's last " }" when it is an int or money field with a limit, written for a field that may hold null inside "{ kind: 'nullable', of: " and " }", and ","

    Scenario: the spec of an entity's fields with assumptions on them
      When the spec of the fields of the entity "Cart" is written under "input.cart", padded by four spaces, with these assumptions:
        """
        [{"on":"input.cart.total","min":0},{"on":"input.total","max":5}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
              total: { kind: 'money', min: 0, max: 1000000000 },
              status: { kind: 'enum', values: ['open', 'paid'] },
              note: { kind: 'text' },
            } }
        """

    Scenario: the spec of a field that may hold null also takes null
      Given this shape:
        """
        {"machines": [], "operations": [], "functions": [], "types": [],
         "entities": [{"name":"Guest","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"email","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"vip","type":{"kind":"scalar","scalar":"bool"},"optional":true}],"access":"public"}]}
        """
      When the spec of the fields of the entity "Guest" is written under "input.guest", padded by two spaces, with these assumptions:
        """
        [{"on":"input.guest.seats","min":1,"max":12}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
            name: { kind: 'text' },
            email: { kind: 'nullable', of: { kind: 'text' } },
            seats: { kind: 'nullable', of: { kind: 'int', min: 1, max: 12 } },
            vip: { kind: 'nullable', of: { kind: 'bool' } },
          } }
        """

    Scenario: the spec of a field with a limit of its own holds it to that limit
      Given this shape:
        """
        {"machines": [], "operations": [], "functions": [], "types": [],
         "entities": [{"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"},"limit":9007199254740991},{"name":"tip","type":{"kind":"scalar","scalar":"money"},"optional":true,"limit":999999999999999},{"name":"name","type":{"kind":"scalar","scalar":"text"},"limit":20000},{"name":"uses","type":{"kind":"scalar","scalar":"int"},"limit":2000000000000000}],"access":"public"}]}
        """
      When the spec of the fields of the entity "Tool" is written under "input.tool", padded by two spaces, with these assumptions:
        """
        [{"on":"input.tool.deposit","min":0}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
            deposit: { kind: 'money', min: 0, max: 1000000000, limit: 9007199254740991 },
            tip: { kind: 'nullable', of: { kind: 'money', min: -1000000000, max: 1000000000, limit: 999999999999999 } },
            name: { kind: 'text' },
            uses: { kind: 'int', min: -1000000, max: 1000000, limit: 2000000000000000 },
          } }
        """

  @id:input-spec
  Rule: An operation's input spec is "{ kind: 'object', fields: {", a line break, its parts separated by line breaks, a line break, and "  } }"; its parts are, when the shape has the entity it is on, four spaces, the entity's parameter name, ": ", the spec of the entity's fields under "input." and the parameter name, padded by four spaces, and ","; then the part of each link it reads that is not from its input; then, for each input field, four spaces, its name, ": ", the spec of its type within the range the assumptions give "input." and its name, and ",", except that a field that is a link it reads has the part of that link in its place; the part of a link it reads is four spaces, the link's name, ": ", the spec of these fields under "input." and the link's name, padded by four spaces: a field named id whose type is an int that links to the link's entity, and then, when the shape has an entity with the link's entity as its name, the fields of the first such entity; and then ","

    Scenario: an operation on an entity
      When the input spec of the operation "applyCoupon" is written with these assumptions:
        """
        [{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100},{"on":"input.percent","max":50}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
            cart: { kind: 'object', fields: {
              total: { kind: 'money', min: 0, max: 1000000000 },
              status: { kind: 'enum', values: ['open', 'paid'] },
              note: { kind: 'text' },
            } },
            percent: { kind: 'int', min: 0, max: 50 },
          } }
        """

    Scenario: an operation on its own
      When the input spec of the operation "splitBill" is written with these assumptions:
        """
        [{"on":"input.ways","min":1,"max":12}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
            total: { kind: 'money', min: -1000000000, max: 1000000000 },
            ways: { kind: 'int', min: 1, max: 12 },
          } }
        """

    Scenario: an operation that reads linked records
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spare","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"ghost","type":{"kind":"scalar","scalar":"int","link":"Ghost"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"changes":["tool"],"output":[],"reads":["spare","ghost","tool"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the input spec of the operation "swap" is written with these assumptions:
        """
        [{"on":"input.tool.deposit","min":0},{"on":"input.spare.id","min":1},{"on":"input.days","max":30}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
            loan: { kind: 'object', fields: {
              tool: { kind: 'int', min: -1000000, max: 1000000 },
              days: { kind: 'int', min: -1000000, max: 1000000 },
            } },
            tool: { kind: 'object', fields: {
              id: { kind: 'int', min: -1000000, max: 1000000 },
              deposit: { kind: 'money', min: 0, max: 1000000000 },
            } },
            spare: { kind: 'object', fields: {
              id: { kind: 'int', min: 1, max: 1000000 },
              deposit: { kind: 'money', min: -1000000000, max: 1000000000 },
            } },
            ghost: { kind: 'object', fields: {
              id: { kind: 'int', min: -1000000, max: 1000000 },
            } },
            days: { kind: 'int', min: -1000000, max: 30 },
          } }
        """

    Scenario: an operation on an entity the shape does not have, with no input fields
      When the input spec of the operation "touch" is written with these assumptions:
        """
        []
        """
      Then the spec is:
        """
        { kind: 'object', fields: {

          } }
        """

  @id:params-spec
  Rule: A function's parameters spec, with a padding, is "{ kind: 'object', fields: {} }" when it has no parameters, and otherwise "{ kind: 'object', fields: {", a line break, a line for each parameter, separated by line breaks, a line break, the padding and "} }"; a parameter's line is the padding, two spaces, its name, ": ", the spec of its type within the range the assumptions give "input." and its name, and ","

    Scenario: a function with parameters
      When the parameters spec of the function "keep" is written, padded by two spaces, with these assumptions:
        """
        [{"on":"input.times","min":1},{"on":"input.value","max":3}]
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
            value: { kind: 'json' },
            times: { kind: 'int', min: 1, max: 1000000 },
          } }
        """

    Scenario: a padding of its own
      When the parameters spec of the function "parse" is written, padded by six spaces, with these assumptions:
        """
        []
        """
      Then the spec is:
        """
        { kind: 'object', fields: {
                text: { kind: 'text' },
              } }
        """

    Scenario: a function with no parameters
      When the parameters spec of the function "ready" is written, padded by two spaces, with these assumptions:
        """
        []
        """
      Then the spec is:
        """
        { kind: 'object', fields: {} }
        """
