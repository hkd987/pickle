Feature: Fields in generated code
  A service's generated code reads each field of a request or a stored record, stores it, gives it
  a column and a starting value, and finds the machine a machine field holds a state of. Generated
  code also indents blocks of lines and quotes texts. These rules say how each of those pieces of
  code is written. A line break is a line feed; a carriage return is an ordinary character.

  Fields, field types and shapes are written as JSON. Unless a scenario says otherwise, the shape
  has the machines CartStatus, starting in open, then Light, starting in off, then a second Light,
  starting in on.

  Background:
    Given this shape:
      """
      {"entities": [], "operations": [], "functions": [], "types": [],
       "machines": [
         {"name": "CartStatus", "states": ["open", "paid"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}], "requires": []},
         {"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [], "requires": []},
         {"name": "Light", "states": ["on"], "initial": "on", "transitions": [], "requires": []}
       ]}
      """

  @id:read-call
  Rule: A field's read call reads the field from a source and records any problem: for a machine field it is "readEnum(", the source, ", '", the field's name, "', ", the values constant of the field's machine and ", problems)"; for a scalar field it is the reader's name, "(", the source, ", '", the field's name, "', problems", then ", " and the field's limit when it has one, and ")", where the reader is readMoney for money, readInt for int, readText for text, and for bool readFlag when the field is stored and readBool when it is given; for a field that may hold null, that call is written inside "(", the source, "['", the field's name, "'] === undefined || ", the source, "['", the field's name, "'] === null ? null : " and ")", so a field that is missing or null reads as null

    Scenario Outline: writing a field's read call
      When the read call of this <kind> field from "<source>" is written:
        """
        <field>
        """
      Then the call is "<call>"

      Examples:
        | kind   | source | field                                                                     | call                                                  |
        | given  | body   | {"name": "status", "type": {"kind": "machine", "machine": "cart_status"}} | readEnum(body, 'status', CART_STATUS_VALUES, problems) |
        | stored | row    | {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}  | readEnum(row, 'status', CART_STATUS_VALUES, problems)  |
        | given  | input  | {"name": "total", "type": {"kind": "scalar", "scalar": "money"}}          | readMoney(input, 'total', problems)                   |
        | stored | row    | {"name": "total", "type": {"kind": "scalar", "scalar": "money"}}          | readMoney(row, 'total', problems)                     |
        | given  | body   | {"name": "count", "type": {"kind": "scalar", "scalar": "int"}}            | readInt(body, 'count', problems)                      |
        | stored | row    | {"name": "note", "type": {"kind": "scalar", "scalar": "text"}}            | readText(row, 'note', problems)                       |
        | stored | row    | {"name": "frozen", "type": {"kind": "scalar", "scalar": "bool"}}          | readFlag(row, 'frozen', problems)                     |
        | given  | body   | {"name": "frozen", "type": {"kind": "scalar", "scalar": "bool"}}          | readBool(body, 'frozen', problems)                    |
        | stored | row    | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "optional": true} | (row['email'] === undefined \|\| row['email'] === null ? null : readText(row, 'email', problems)) |
        | given  | source | {"name": "seats", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}  | (source['seats'] === undefined \|\| source['seats'] === null ? null : readInt(source, 'seats', problems)) |
        | given  | source | {"name": "tip", "type": {"kind": "scalar", "scalar": "money"}, "optional": true}  | (source['tip'] === undefined \|\| source['tip'] === null ? null : readMoney(source, 'tip', problems)) |
        | stored | row    | {"name": "gift", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}  | (row['gift'] === undefined \|\| row['gift'] === null ? null : readFlag(row, 'gift', problems)) |
        | given  | body   | {"name": "gift", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}  | (body['gift'] === undefined \|\| body['gift'] === null ? null : readBool(body, 'gift', problems)) |
        | stored | row    | {"name": "deposit", "type": {"kind": "scalar", "scalar": "money"}, "limit": 9007199254740991} | readMoney(row, 'deposit', problems, 9007199254740991) |
        | given  | source | {"name": "deposit", "type": {"kind": "scalar", "scalar": "money"}, "limit": 10000000000000} | readMoney(source, 'deposit', problems, 10000000000000) |
        | given  | body   | {"name": "count", "type": {"kind": "scalar", "scalar": "int"}, "limit": 2000000000000000} | readInt(body, 'count', problems, 2000000000000000) |
        | stored | row    | {"name": "note", "type": {"kind": "scalar", "scalar": "text"}, "limit": 1000000000} | readText(row, 'note', problems, 1000000000) |
        | stored | row    | {"name": "bio", "type": {"kind": "scalar", "scalar": "text"}, "optional": true, "limit": 20000} | (row['bio'] === undefined \|\| row['bio'] === null ? null : readText(row, 'bio', problems, 20000)) |

  @id:stored-value
  Rule: A field's stored value is "flag(", the value and ")" for a bool field, and the value itself for any other field; for a bool field that may hold null, it is "(", the value, " === null ? null : flag(", the value, "))", and for any other field that may hold null, the value itself

    Scenario Outline: writing a field's stored value
      When the stored value of this field is written for "<value>":
        """
        <field>
        """
      Then the stored value is "<stored>"

      Examples:
        | value         | field                                                                  | stored              |
        | output.frozen | {"name": "frozen", "type": {"kind": "scalar", "scalar": "bool"}}       | flag(output.frozen) |
        | output.total  | {"name": "total", "type": {"kind": "scalar", "scalar": "money"}}       | output.total        |
        | x             | {"name": "status", "type": {"kind": "machine", "machine": "Light"}}    | x                   |
        |               | {"name": "note", "type": {"kind": "scalar", "scalar": "text"}}         |                     |
        | fields.gift   | {"name": "gift", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true} | (fields.gift === null ? null : flag(fields.gift)) |
        | fields.email  | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "optional": true} | fields.email |
        | fields.seats  | {"name": "seats", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}  | fields.seats |

  @id:column-kind
  Rule: A field type's column kind is integer for money, int and bool, and text for text and for a machine

    Scenario Outline: finding a field type's column kind
      When the column kind of this field type is found:
        """
        <type>
        """
      Then the column kind is <kind>

      Examples:
        | type                                          | kind    |
        | {"kind": "scalar", "scalar": "money"}         | integer |
        | {"kind": "scalar", "scalar": "int"}           | integer |
        | {"kind": "scalar", "scalar": "bool"}          | integer |
        | {"kind": "scalar", "scalar": "text"}          | text    |
        | {"kind": "machine", "machine": "CartStatus"}  | text    |

  @id:initial-value
  Rule: A field type's initial value is, for a machine, the initial state of the first of the shape's machines with the machine's name, between single quotes, or two single quotes when no machine has that name; two single quotes for text; and 0 for money, int and bool

    Scenario Outline: writing a field type's initial value
      When the initial value of this field type is written:
        """
        <type>
        """
      Then the initial value is "<value>"

      Examples:
        | type                                          | value  |
        | {"kind": "machine", "machine": "CartStatus"}  | 'open' |
        | {"kind": "machine", "machine": "Light"}       | 'off'  |
        | {"kind": "machine", "machine": "Door"}        | ''     |
        | {"kind": "machine", "machine": "light"}       | ''     |
        | {"kind": "scalar", "scalar": "text"}          | ''     |
        | {"kind": "scalar", "scalar": "money"}         | 0      |
        | {"kind": "scalar", "scalar": "int"}           | 0      |
        | {"kind": "scalar", "scalar": "bool"}          | 0      |

  @id:field-machine
  Rule: A field type's machine is the first of the shape's machines with the name of the type's machine, as a list of one; there is none when no machine has that name, or when the type is a scalar

    Scenario Outline: finding a field type's machine
      When the machine of this field type is found:
        """
        <type>
        """
      Then the machines found are <machines>

      Examples:
        | type                                          | machines                                                                                                           |
        | {"kind": "machine", "machine": "Light"}       | [{"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [], "requires": []}]                  |
        | {"kind": "machine", "machine": "CartStatus"}  | [{"name": "CartStatus", "states": ["open", "paid"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}], "requires": []}] |
        | {"kind": "machine", "machine": "Door"}        | []                                                                                                                 |
        | {"kind": "scalar", "scalar": "text"}          | []                                                                                                                 |

  @id:indent
  Rule: Indenting a text puts the prefix before each of its lines that is not empty; lines are separated by line feeds alone, so a carriage return is part of its line, and an empty line stays empty

    Scenario: indenting a block of lines
      When this text is indented by four spaces:
        """
        if (x) {
          return 1;

        }
        """
      Then the indented text is:
        """
            if (x) {
              return 1;

            }
        """

    Scenario: indenting lines that hold carriage returns
      When this text, written as JSON, is indented by two spaces:
        """
        "a\rb\r\nc\n\r\n\nd\r"
        """
      Then the indented text, written as JSON, is:
        """
        "  a\rb\r\n  c\n  \r\n\n  d\r"
        """

    Scenario Outline: indenting one line
      When the text "<text>" is indented by "<prefix>"
      Then the indented text is "<indented>"

      Examples:
        | text  | prefix | indented |
        | x     | //     | //x      |
        |       | //     |          |
        | a b   |        | a b      |

  @id:quote
  Rule: A quoted text is the text between single quotes, with each backslash written as two backslashes, each single quote as a backslash and a single quote, and each line break as a backslash and n

    Scenario: quoting a text of several lines
      When this text is quoted:
        """
        it's a \ path
        and 'more'
        """
      Then the quoted text is:
        """
        'it\'s a \\ path\nand \'more\''
        """

    Scenario Outline: quoting a text
      When this text is quoted:
        """
        <text>
        """
      Then the quoted text is:
        """
        <quoted>
        """

      Examples:
        | text        | quoted         |
        | status      | 'status'       |
        |             | ''             |
        | a "b" c     | 'a "b" c'      |
        | \\n         | '\\\\n'          |
