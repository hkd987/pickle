Feature: Names and types in the shape file
  The shape file names entities, machines, operations, functions, fields and types, and gives each
  field and parameter a type written as text. Pickle checks how each name is written, reads each
  type, and prints a type back as the shape file writes it.

  A problem is an object with a severity, a code and a message; every problem here has the
  severity "error". In the examples, types, problems and other values are written as JSON.

  The scalars are money, int, text and bool, in that order.

  @id:type-text
  Rule: A type is printed as the shape file writes it: a scalar, a machine or a declared type as its name, json as json, a list as the text of its item followed by [], and a result as result< then the value's text, a comma and one space, the error's text, and >

    Scenario Outline: printing a type
      When this type is printed:
        """
        <type>
        """
      Then the text is "<text>"

      Examples:
        | type                                                                                                                                  | text                            |
        | {"kind": "scalar", "scalar": "money"}                                                                                                 | money                           |
        | {"kind": "scalar", "scalar": "int"}                                                                                                   | int                             |
        | {"kind": "scalar", "scalar": "text"}                                                                                                  | text                            |
        | {"kind": "scalar", "scalar": "bool"}                                                                                                  | bool                            |
        | {"kind": "machine", "machine": "CartStatus"}                                                                                          | CartStatus                      |
        | {"kind": "named", "name": "Report"}                                                                                                   | Report                          |
        | {"kind": "json"}                                                                                                                      | json                            |
        | {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}                                                                          | text[]                          |
        | {"kind": "list", "of": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}                                                     | Step[][]                        |
        | {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "scalar", "scalar": "text"}}                                          | result<json, text>              |
        | {"kind": "list", "of": {"kind": "result", "value": {"kind": "scalar", "scalar": "int"}, "error": {"kind": "machine", "machine": "Light"}}} | result<int, Light>[]       |
        | {"kind": "result", "value": {"kind": "list", "of": {"kind": "named", "name": "Report"}}, "error": {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "list", "of": {"kind": "scalar", "scalar": "bool"}}}} | result<Report[], result<json, bool[]>> |

  @id:split-top-level
  Rule: Text is split at each comma that has as many < as > before it, and each part is trimmed of white space at both ends as JavaScript's trim does; text with no such comma is one part, and empty text is one empty part

    Scenario Outline: splitting text at its top-level commas
      When this text is split at its top-level commas:
        """
        <text>
        """
      Then the parts are:
        """
        <parts>
        """

      Examples:
        | text                    | parts                          |
        | a, b                    | ["a", "b"]                     |
        | a                       | ["a"]                          |
        |                         | [""]                           |
        | ,                       | ["", ""]                       |
        | a,,b                    | ["a", "", "b"]                 |
        | a , result<b, c>        | ["a", "result<b, c>"]          |
        | x<a,b>,y                | ["x<a,b>", "y"]                |
        | result<a, result<b, c>>, d | ["result<a, result<b, c>>", "d"] |
        | <, >                    | ["<, >"]                       |
        | a>, b                   | ["a>, b"]                      |
        | a<b>>,c                 | ["a<b>>,c"]                    |
        | a<<b>,c                 | ["a<<b>,c"]                    |
        | a>,<b,c                 | ["a>,<b", "c"]                 |
        | \na\n,\nb\n             | ["a", "b"]                     |

  @id:value-types
  Rule: A type in a function's signature or a declared type's field is text naming a scalar, json, a machine of the scope, or a type the scope declares, in that order of preference, with white space around it ignored; text ending in [] is a list of the type written before the [], and text that is result, any white space, < and then anything up to a final > is a result of the two types between the angle brackets, split at their top-level commas

    Scenario Outline: reading a type
      Given this scope:
        """
        {"machines": ["Light", "Door"], "types": ["Report", "Step"]}
        """
      When this type is read at "functions.f.input.x":
        """
        <value>
        """
      Then the type is:
        """
        <type>
        """

      Examples:
        | value                               | type                                                                                                                                  |
        | "money"                             | {"kind": "scalar", "scalar": "money"}                                                                                                 |
        | "int"                               | {"kind": "scalar", "scalar": "int"}                                                                                                   |
        | "text"                              | {"kind": "scalar", "scalar": "text"}                                                                                                  |
        | "bool"                              | {"kind": "scalar", "scalar": "bool"}                                                                                                  |
        | "  text \t"                         | {"kind": "scalar", "scalar": "text"}                                                                                                  |
        | "json"                              | {"kind": "json"}                                                                                                                      |
        | "Light"                             | {"kind": "machine", "machine": "Light"}                                                                                               |
        | "Step"                              | {"kind": "named", "name": "Step"}                                                                                                     |
        | "text[]"                            | {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}                                                                          |
        | "Report [] "                        | {"kind": "list", "of": {"kind": "named", "name": "Report"}}                                                                           |
        | "Door[][]"                          | {"kind": "list", "of": {"kind": "list", "of": {"kind": "machine", "machine": "Door"}}}                                                |
        | "result<json, text>"                | {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "scalar", "scalar": "text"}}                                          |
        | "result <Step[] ,Light>"            | {"kind": "result", "value": {"kind": "list", "of": {"kind": "named", "name": "Step"}}, "error": {"kind": "machine", "machine": "Light"}} |
        | "result<int, text>[]"               | {"kind": "list", "of": {"kind": "result", "value": {"kind": "scalar", "scalar": "int"}, "error": {"kind": "scalar", "scalar": "text"}}} |
        | "result<result<int, bool>, json>"   | {"kind": "result", "value": {"kind": "result", "value": {"kind": "scalar", "scalar": "int"}, "error": {"kind": "scalar", "scalar": "bool"}}, "error": {"kind": "json"}} |

    Scenario: a machine is preferred to a declared type of the same name
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Light"]}
        """
      When this type is read at "types.A.x":
        """
        "Light"
        """
      Then the type is:
        """
        {"kind": "machine", "machine": "Light"}
        """

  @id:value-type-problems
  Rule: A type that is not text is refused as bad-type, with the message where it is, then " must name a type: one of money, int, text, bool, json, a machine or a declared type."; text that names none is refused as unknown-type, with the message where it is, then ' has type "', the trimmed text, and '", which is not money, int, text, bool, json, a machine or a declared type.'; a result without exactly two types, neither of them empty, is refused as bad-result with the message where it is, then " must read result<value, error>, naming two types."; a result whose two types both have problems gives the value's problems before the error's

    Scenario Outline: refusing a type
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Report"]}
        """
      When this type is read at "<where>":
        """
        <value>
        """
      Then the type is refused with these problems:
        """
        <problems>
        """

      Examples:
        | where              | value                    | problems                                                                                                                                                                                                                                                             |
        | functions.f.output | 7                        | [{"severity": "error", "code": "bad-type", "message": "functions.f.output must name a type: one of money, int, text, bool, json, a machine or a declared type."}]                                                                                                       |
        | types.A.x          | null                     | [{"severity": "error", "code": "bad-type", "message": "types.A.x must name a type: one of money, int, text, bool, json, a machine or a declared type."}]                                                                                                                |
        | types.A.x          | ["text"]                 | [{"severity": "error", "code": "bad-type", "message": "types.A.x must name a type: one of money, int, text, bool, json, a machine or a declared type."}]                                                                                                                |
        | types.A.x          | "Missing"                | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"Missing\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                  |
        | types.A.x          | " Text "                 | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"Text\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                     |
        | types.A.x          | ""                       | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                         |
        | types.A.x          | "[]"                     | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                         |
        | types.A.x          | "text[ ]"                | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"text[ ]\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                  |
        | types.A.x          | "Result<int, text>"      | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"Result<int, text>\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                        |
        | types.A.x          | "result<int, text"       | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"result<int, text\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                         |
        | types.A.x          | "Missing[]"              | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"Missing\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                  |
        | types.A.x          | "result<>"               | [{"severity": "error", "code": "bad-result", "message": "types.A.x must read result<value, error>, naming two types."}]                                                                                                                                                |
        | types.A.x          | "result<text>"           | [{"severity": "error", "code": "bad-result", "message": "types.A.x must read result<value, error>, naming two types."}]                                                                                                                                                |
        | types.A.x          | "result<text, >"         | [{"severity": "error", "code": "bad-result", "message": "types.A.x must read result<value, error>, naming two types."}]                                                                                                                                                |
        | types.A.x          | "result<, text>"         | [{"severity": "error", "code": "bad-result", "message": "types.A.x must read result<value, error>, naming two types."}]                                                                                                                                                |
        | types.A.x          | "result<int, text, bool>"| [{"severity": "error", "code": "bad-result", "message": "types.A.x must read result<value, error>, naming two types."}]                                                                                                                                                |
        | types.A.x          | "result<int, result<>>"  | [{"severity": "error", "code": "bad-result", "message": "types.A.x must read result<value, error>, naming two types."}]                                                                                                                                                |
        | types.A.x          | "result<A, B>"           | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"A\", which is not money, int, text, bool, json, a machine or a declared type."}, {"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"B\", which is not money, int, text, bool, json, a machine or a declared type."}] |
        | types.A.x          | "result<int, b>>"        | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"b>\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                       |
        | types.A.x          | "result<text[ ], Light>" | [{"severity": "error", "code": "unknown-type", "message": "types.A.x has type \"text[ ]\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                                  |

  @id:field-types
  Rule: An entity's or operation's field has a field type: text that is exactly a scalar's name; or else one of the given machines; or else one of the given entities, a link to it, which is an int scalar with the entity as its link; a field type that is not text is refused as bad-type with the message where it is, then " must name a type: one of money, int, text, bool, a machine or an entity."; text that ends in [] once trimmed is refused as list-in-record with the message where it is, then " is a list; lists are allowed only in function signatures."; any other text is refused as unknown-type with the message where it is, then ' has type "', the text as written, and '", which is neither money, int, text, bool, a declared machine nor an entity.'

    Scenario Outline: reading a field type
      Given the machines are "Light" and "Door"
      And the entities are "Project", "Member" and "Door"
      When this field type is read at "entities.Cart.<field>":
        """
        <value>
        """
      Then the field type is:
        """
        <type>
        """

      Examples:
        | field  | value   | type                                     |
        | total  | "money" | {"kind": "scalar", "scalar": "money"}    |
        | count  | "int"   | {"kind": "scalar", "scalar": "int"}      |
        | note   | "text"  | {"kind": "scalar", "scalar": "text"}     |
        | open   | "bool"  | {"kind": "scalar", "scalar": "bool"}     |
        | status | "Door"  | {"kind": "machine", "machine": "Door"}   |
        | owner  | "Member" | {"kind": "scalar", "scalar": "int", "link": "Member"} |

    Scenario Outline: refusing a field type
      Given the machines are "Light" and "Door"
      And the entities are "Project", "Member" and "Door"
      When this field type is read at "entities.Cart.x":
        """
        <value>
        """
      Then the field type is refused with this problem:
        """
        <problem>
        """

      Examples:
        | value        | problem                                                                                                                                                          |
        | 5            | {"severity": "error", "code": "bad-type", "message": "entities.Cart.x must name a type: one of money, int, text, bool, a machine or an entity."}                              |
        | {"t": "int"} | {"severity": "error", "code": "bad-type", "message": "entities.Cart.x must name a type: one of money, int, text, bool, a machine or an entity."}                              |
        | "text[]"     | {"severity": "error", "code": "list-in-record", "message": "entities.Cart.x is a list; lists are allowed only in function signatures."}                           |
        | " Light[] "  | {"severity": "error", "code": "list-in-record", "message": "entities.Cart.x is a list; lists are allowed only in function signatures."}                           |
        | " text"      | {"severity": "error", "code": "unknown-type", "message": "entities.Cart.x has type \" text\", which is neither money, int, text, bool, a declared machine nor an entity."}     |
        | "json"       | {"severity": "error", "code": "unknown-type", "message": "entities.Cart.x has type \"json\", which is neither money, int, text, bool, a declared machine nor an entity."}     |
        | "Report"     | {"severity": "error", "code": "unknown-type", "message": "entities.Cart.x has type \"Report\", which is neither money, int, text, bool, a declared machine nor an entity."}   |
        | "Money"      | {"severity": "error", "code": "unknown-type", "message": "entities.Cart.x has type \"Money\", which is neither money, int, text, bool, a declared machine nor an entity."}    |
        | "project"    | {"severity": "error", "code": "unknown-type", "message": "entities.Cart.x has type \"project\", which is neither money, int, text, bool, a declared machine nor an entity."} |
        | "Member[]"   | {"severity": "error", "code": "list-in-record", "message": "entities.Cart.x is a list; lists are allowed only in function signatures."}                           |

  @id:fields
  Rule: The fields of an entity, or of an operation's input or output, are a mapping of field names to field types, read in order, each type read with the given machines and entities; a key that ends in "?" names a field that may hold null: its name is the key without that last "?", and the field is optional, while a field whose key does not end in "?" has its name as written and leaves optional out; a field's name must be a name in camelCase that is neither reserved nor a keyword, checked as "Field " followed by where the fields are, a dot and the name; a field whose type is refused is left out; a field that may hold null whose type is a machine or a link is refused as never-null with the message where the fields are, a dot, the name, ' always holds a value, so it cannot be null; remove the "?".', and is kept with optional left out; the problems come field by field, the name's, then the type's, then never-null; fields that are not a mapping are refused as bad-fields with the message where they are, then " must map field names to types.", and there are none

    Scenario Outline: reading fields
      Given the machines are "Light"
      And the entities are "Cart"
      When these fields are read at "operations.pay.input":
        """
        <value>
        """
      Then the fields are:
        """
        <fields>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                           | fields                                                                                                                              | problems                                                                                                                                                                                                                                          |
        | {}                                              | []                                                                                                                                  | []                                                                                                                                                                                                                                                |
        | {"cart": "Cart", "n": "int"}                    | [{"name": "cart", "type": {"kind": "scalar", "scalar": "int", "link": "Cart"}}, {"name": "n", "type": {"kind": "scalar", "scalar": "int"}}] | [] |
        | {"amount": "money", "light": "Light"}           | [{"name": "amount", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}}] | []                                                                                                                                                                                                                                       |
        | {"Amount": "money"}                             | [{"name": "Amount", "type": {"kind": "scalar", "scalar": "money"}}]                                                                 | [{"severity": "error", "code": "bad-name", "message": "Field operations.pay.input.Amount \"Amount\" must be written in camelCase, starting with a lowercase letter."}]                                                                            |
        | {"id": "int"}                                   | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}]                                                                       | [{"severity": "error", "code": "reserved-name", "message": "Field operations.pay.input.id \"id\" uses a reserved word; choose another name."}]                                                                                                     |
        | {"delete": "bool", "note": "text[]"}            | [{"name": "delete", "type": {"kind": "scalar", "scalar": "bool"}}]                                                                  | [{"severity": "error", "code": "reserved-name", "message": "Field operations.pay.input.delete \"delete\" uses a reserved word; choose another name."}, {"severity": "error", "code": "list-in-record", "message": "operations.pay.input.note is a list; lists are allowed only in function signatures."}] |
        | {"Bad_name": 3, "ok": "int"}                    | [{"name": "ok", "type": {"kind": "scalar", "scalar": "int"}}]                                                                       | [{"severity": "error", "code": "bad-name", "message": "Field operations.pay.input.Bad_name \"Bad_name\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "bad-type", "message": "operations.pay.input.Bad_name must name a type: one of money, int, text, bool, a machine or an entity."}] |
        | {"email?": "text", "age?": "int", "n": "money"} | [{"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "age", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "n", "type": {"kind": "scalar", "scalar": "money"}}] | [] |
        | {"done?": "bool", "paid?": "money"}             | [{"name": "done", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}, {"name": "paid", "type": {"kind": "scalar", "scalar": "money"}, "optional": true}] | [] |
        | {"light?": "Light", "cart?": "Cart", "n?": "int"} | [{"name": "light", "type": {"kind": "machine", "machine": "Light"}}, {"name": "cart", "type": {"kind": "scalar", "scalar": "int", "link": "Cart"}}, {"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}] | [{"severity": "error", "code": "never-null", "message": "operations.pay.input.light always holds a value, so it cannot be null; remove the \"?\"."}, {"severity": "error", "code": "never-null", "message": "operations.pay.input.cart always holds a value, so it cannot be null; remove the \"?\"."}] |
        | {"Note?": "text", "x??": "int", "?": "bool"}    | [{"name": "Note", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "x?", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}] | [{"severity": "error", "code": "bad-name", "message": "Field operations.pay.input.Note \"Note\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "bad-name", "message": "Field operations.pay.input.x? \"x?\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "bad-name", "message": "Field operations.pay.input. \"\" must be written in camelCase, starting with a lowercase letter."}] |
        | {"id?": "int", "light?": "Lamp"}                | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}] | [{"severity": "error", "code": "reserved-name", "message": "Field operations.pay.input.id \"id\" uses a reserved word; choose another name."}, {"severity": "error", "code": "unknown-type", "message": "operations.pay.input.light has type \"Lamp\", which is neither money, int, text, bool, a declared machine nor an entity."}] |
        | []                                              | []                                                                                                                                  | [{"severity": "error", "code": "bad-fields", "message": "operations.pay.input must map field names to types."}]                                                                                                                                   |
        | "amount: money"                                 | []                                                                                                                                  | [{"severity": "error", "code": "bad-fields", "message": "operations.pay.input must map field names to types."}]                                                                                                                                   |
        | null                                            | []                                                                                                                                  | [{"severity": "error", "code": "bad-fields", "message": "operations.pay.input must map field names to types."}]                                                                                                                                   |

  @id:name-forms
  Rule: A name written in camelCase is checked as a camel name, and one written in PascalCase as a pascal name; a name not in its form is refused as bad-name with the message: the kind of thing it names, a space, the name in double quotes, and " must be written in camelCase, starting with a lowercase letter." for camelCase or " must be written in PascalCase." for PascalCase; a name in its form has no problem, whatever words it uses

    Scenario Outline: checking a name's form
      When the name "<name>" of "<kind>" is checked to be <form>
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | name    | kind                     | form   | problems                                                                                                                                  |
        | total   | Field types.A.total      | camel  | []                                                                                                                                        |
        | id      | Field types.A.id         | camel  | []                                                                                                                                        |
        | class   | Field types.A.class      | camel  | []                                                                                                                                        |
        | Total   | Field types.A.Total      | camel  | [{"severity": "error", "code": "bad-name", "message": "Field types.A.Total \"Total\" must be written in camelCase, starting with a lowercase letter."}] |
        | to_do   | Parameter functions.f.to_do | camel | [{"severity": "error", "code": "bad-name", "message": "Parameter functions.f.to_do \"to_do\" must be written in camelCase, starting with a lowercase letter."}] |
        |         | Field types.A.           | camel  | [{"severity": "error", "code": "bad-name", "message": "Field types.A. \"\" must be written in camelCase, starting with a lowercase letter."}] |
        | Report  | Type Report              | pascal | []                                                                                                                                        |
        | Map     | Type Map                 | pascal | []                                                                                                                                        |
        | report  | Type report              | pascal | [{"severity": "error", "code": "bad-name", "message": "Type report \"report\" must be written in PascalCase."}]                           |
        | My_Type | Type My_Type             | pascal | [{"severity": "error", "code": "bad-name", "message": "Type My_Type \"My_Type\" must be written in PascalCase."}]                        |

  @id:names-in-code
  Rule: A name that generated code uses as a variable, column or function name must be in its form, and then must be neither a reserved name nor a keyword; a name not in its form has only the form's problem, and a reserved name or keyword in its form is refused as reserved-name with the message: the kind of thing it names, a space, the name in double quotes, and " uses a reserved word; choose another name."

    Scenario Outline: checking a name that code uses
      When the name "<name>" of "<kind>" is checked to be <form> and not reserved
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | name    | kind              | form   | problems                                                                                                                                          |
        | total   | Field Cart.total  | camel  | []                                                                                                                                                |
        | id      | Field Cart.id     | camel  | [{"severity": "error", "code": "reserved-name", "message": "Field Cart.id \"id\" uses a reserved word; choose another name."}]                   |
        | class   | Function class    | camel  | [{"severity": "error", "code": "reserved-name", "message": "Function class \"class\" uses a reserved word; choose another name."}]               |
        | default | Operation default | camel  | [{"severity": "error", "code": "reserved-name", "message": "Operation default \"default\" uses a reserved word; choose another name."}]           |
        | Id      | Field Cart.Id     | camel  | [{"severity": "error", "code": "bad-name", "message": "Field Cart.Id \"Id\" must be written in camelCase, starting with a lowercase letter."}]    |
        | Cart    | Entity Cart       | pascal | []                                                                                                                                                |
        | Request | Entity Request    | pascal | [{"severity": "error", "code": "reserved-name", "message": "Entity Request \"Request\" uses a reserved word; choose another name."}]             |
        | cart    | Entity cart       | pascal | [{"severity": "error", "code": "bad-name", "message": "Entity cart \"cart\" must be written in PascalCase."}]                                    |
