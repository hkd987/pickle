Feature: Signatures of operations and functions
  A rule tree names the values a rule is about by their paths in a signature: what the operation or
  function takes in, under input, and what it gives back, under output. Pickle lists every path of
  a signature with its type, its side and how it reads in a sentence. It also finds the fields an
  operation gives back, and the parameter an idempotent function's result is fed back into.

  Shapes, fields, parameters and types are written as JSON. Unless a scenario says otherwise, the
  shape is this: the entity Cart, with the fields total (money), status (the machine CartStatus) and
  couponCode (text); the operations applyCoupon, splitBill and suspend; and the functions total,
  kebabCase, pick and isCamelName.

  Background:
    Given this shape:
      """
      {
        "entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "couponCode", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}],
        "machines": [{"name": "CartStatus", "states": ["open", "suspended"], "initial": "open", "transitions": [{"from": "open", "to": "suspended"}], "requires": []}],
        "operations": [
          {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "percent", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "code", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["total"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
          {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "people", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "remainder", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"},
          {"kind": "operation", "name": "suspend", "on": "Cart", "input": [], "changes": ["status"], "output": [], "access": "authenticated"}
        ],
        "functions": [
          {"kind": "function", "name": "total", "params": [{"name": "prices", "type": {"kind": "list", "of": {"kind": "scalar", "scalar": "int"}}}, {"name": "taxRate", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false},
          {"kind": "function", "name": "kebabCase", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "pick", "params": [{"name": "first", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "second", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false},
          {"kind": "function", "name": "isCamelName", "params": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "bool"}, "uses": [], "internal": false}
        ],
        "types": []
      }
      """

  @id:signature-words
  Rule: The words of a signature read each name with a space put between each lowercase letter from a to z, or digit, and a capital letter from A to Z right after it, and then with every letter in lower case

    Scenario Outline: reading a parameter's name as words
      Given this shape:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "f", "params": [{"name": "<name>", "type": {"kind": "scalar", "scalar": "int"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false}], "types": []}
        """
      When the signature of "f" is listed
      Then the words of each path are:
        """
        {"input.<name>": "the <words>", "output": "the result"}
        """

      Examples:
        | name         | words          |
        | price        | price          |
        | taxRate      | tax rate       |
        | lineItemCost | line item cost |
        | x2Y          | x2 y           |
        | http2Server  | http2 server   |
        | aBC          | a bc           |
        | userID       | user id        |
        | ABc          | abc            |

  @id:signature-function
  Rule: A function's signature lists each of its parameters, in order, with the path "input." and its name, its type, the side input, and the words "the " and its name as words; and then the path "output", the function's output type, the side output, and the words "the result"

    Scenario: listing a function's signature
      When the signature of "total" is listed
      Then the signature is:
        """
        [
          {"path": "input.prices", "type": {"kind": "list", "of": {"kind": "scalar", "scalar": "int"}}, "side": "input", "words": "the prices"},
          {"path": "input.taxRate", "type": {"kind": "scalar", "scalar": "int"}, "side": "input", "words": "the tax rate"},
          {"path": "output", "type": {"kind": "scalar", "scalar": "int"}, "side": "output", "words": "the result"}
        ]
        """

    Scenario: listing the signature of a function with no parameters
      Given this shape:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "seed", "params": [], "output": {"kind": "json"}, "uses": [], "internal": true}], "types": []}
        """
      When the signature of "seed" is listed
      Then the signature is:
        """
        [{"path": "output", "type": {"kind": "json"}, "side": "output", "words": "the result"}]
        """

  @id:signature-operation
  Rule: An operation's signature lists, when it acts on an entity the shape declares, each of that entity's fields in order, with the path "input.", the entity's name in camelCase, ".", and the field's name, the field's type, the side input, and the words "the ", the entity's name as words, "'s ", the field's name as words, and " before"; then the fields of each link it reads that is not from its input; then each field of its input, with the path "input." and the field's name, its type, the side input, and the words "the " and its name as words, except that a field that is a link it reads gives the fields of that link in its place; then, for each of its changes in order, the first field of its entity with that name, when it has one, with the path "output." and its name, the entity field's type, the side output, and the words "the ", its name as words, and " after"; then each field of its output, with the path "output." and the field's name, its type, the side output, and the words "the resulting " and its name as words; the fields of a link it reads are its id, with the path "input.", the link's name and ".id", the type of an int that links to the link's entity, the side input, and the words "the ", the link's name as words, and "'s id"; and then, when the shape has an entity with the link's entity as its name, each field of the first such entity, in order, with the path "input.", the link's name, ".", and the field's name, the field's type, the side input, and the words "the ", the link's name as words, "'s ", and the field's name as words

    Scenario: listing the signature of an operation on an entity
      When the signature of "applyCoupon" is listed
      Then the signature is:
        """
        [
          {"path": "input.cart.total", "type": {"kind": "scalar", "scalar": "money"}, "side": "input", "words": "the cart's total before"},
          {"path": "input.cart.status", "type": {"kind": "machine", "machine": "CartStatus"}, "side": "input", "words": "the cart's status before"},
          {"path": "input.cart.couponCode", "type": {"kind": "scalar", "scalar": "text"}, "side": "input", "words": "the cart's coupon code before"},
          {"path": "input.percent", "type": {"kind": "scalar", "scalar": "int"}, "side": "input", "words": "the percent"},
          {"path": "input.code", "type": {"kind": "scalar", "scalar": "text"}, "side": "input", "words": "the code"},
          {"path": "output.total", "type": {"kind": "scalar", "scalar": "money"}, "side": "output", "words": "the total after"},
          {"path": "output.discount", "type": {"kind": "scalar", "scalar": "money"}, "side": "output", "words": "the resulting discount"}
        ]
        """

    Scenario: listing the signature of an operation on no entity
      When the signature of "splitBill" is listed
      Then the signature is:
        """
        [
          {"path": "input.total", "type": {"kind": "scalar", "scalar": "money"}, "side": "input", "words": "the total"},
          {"path": "input.people", "type": {"kind": "scalar", "scalar": "int"}, "side": "input", "words": "the people"},
          {"path": "output.share", "type": {"kind": "scalar", "scalar": "money"}, "side": "output", "words": "the resulting share"},
          {"path": "output.remainder", "type": {"kind": "scalar", "scalar": "money"}, "side": "output", "words": "the resulting remainder"}
        ]
        """

    Scenario: an entity's name with several words
      Given this shape:
        """
        {"entities": [{"name": "LineItem", "fields": [{"name": "unitPrice", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"}], "machines": [], "operations": [{"kind": "operation", "name": "reprice", "on": "LineItem", "input": [], "changes": ["unitPrice"], "output": [], "access": "public"}], "functions": [], "types": []}
        """
      When the signature of "reprice" is listed
      Then the signature is:
        """
        [
          {"path": "input.lineItem.unitPrice", "type": {"kind": "scalar", "scalar": "money"}, "side": "input", "words": "the line item's unit price before"},
          {"path": "output.unitPrice", "type": {"kind": "scalar", "scalar": "money"}, "side": "output", "words": "the unit price after"}
        ]
        """

    Scenario: an operation lists only changes its entity has
      Given this shape:
        """
        {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"}], "machines": [], "operations": [{"kind": "operation", "name": "clear", "on": "Cart", "input": [], "changes": ["note", "total"], "output": [], "access": "public"}, {"kind": "operation", "name": "drift", "on": "Ghost", "input": [{"name": "by", "type": {"kind": "scalar", "scalar": "int"}}], "changes": ["total"], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}], "functions": [], "types": []}
        """
      When the signature of "clear" is listed
      Then the words of each path are:
        """
        {"input.cart.total": "the cart's total before", "output.total": "the total after"}
        """
      When the signature of "drift" is listed
      Then the words of each path are:
        """
        {"input.by": "the by", "output.ok": "the resulting ok"}
        """

    Scenario: an operation that reads linked records lists their ids and fields
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"lentOut","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spareTool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"changes":["tool"],"output":[],"reads":["spareTool","tool"],"access":"authenticated"},
                        {"kind":"operation","name":"haunt","on":"Loan","input":[{"name":"ghost","type":{"kind":"scalar","scalar":"int","link":"Ghost"}}],"changes":["days"],"output":[],"reads":["ghost"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the signature of "swap" is listed
      Then the signature is:
        """
        [
          {"path": "input.loan.tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}, "side": "input", "words": "the loan's tool before"},
          {"path": "input.loan.days", "type": {"kind": "scalar", "scalar": "int"}, "side": "input", "words": "the loan's days before"},
          {"path": "input.tool.id", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}, "side": "input", "words": "the tool's id"},
          {"path": "input.tool.deposit", "type": {"kind": "scalar", "scalar": "money"}, "side": "input", "words": "the tool's deposit"},
          {"path": "input.tool.lentOut", "type": {"kind": "scalar", "scalar": "bool"}, "side": "input", "words": "the tool's lent out"},
          {"path": "input.spareTool.id", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}, "side": "input", "words": "the spare tool's id"},
          {"path": "input.spareTool.deposit", "type": {"kind": "scalar", "scalar": "money"}, "side": "input", "words": "the spare tool's deposit"},
          {"path": "input.spareTool.lentOut", "type": {"kind": "scalar", "scalar": "bool"}, "side": "input", "words": "the spare tool's lent out"},
          {"path": "input.note", "type": {"kind": "scalar", "scalar": "text"}, "side": "input", "words": "the note"},
          {"path": "output.tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}, "side": "output", "words": "the tool after"}
        ]
        """
      When the signature of "haunt" is listed
      Then the words of each path are:
        """
        {"input.loan.tool": "the loan's tool before", "input.loan.days": "the loan's days before", "input.ghost.id": "the ghost's id", "output.days": "the days after"}
        """

  @id:output-fields
  Rule: An operation's output fields are, for each of its changes in order, the first field of its entity with that name, and then the fields of its output; a change its entity does not have, and every change of an operation whose entity the shape does not declare, gives no field

    Scenario Outline: finding an operation's output fields
      When the output fields of "<operation>" are found
      Then the output fields are:
        """
        <fields>
        """

      Examples:
        | operation   | fields                                                                                                                                  |
        | applyCoupon | [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}] |
        | splitBill   | [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "remainder", "type": {"kind": "scalar", "scalar": "money"}}] |
        | suspend     | [{"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}]                                                                |

    Scenario: changes are found in the order the operation lists them
      Given this shape:
        """
        {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}}], "access": "public"}], "machines": [], "operations": [{"kind": "operation", "name": "reset", "on": "Cart", "input": [], "changes": ["note", "missing", "total"], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}, {"kind": "operation", "name": "drift", "on": "Ghost", "input": [], "changes": ["total"], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}], "functions": [], "types": []}
        """
      When the output fields of "reset" are found
      Then the output fields are:
        """
        [{"name": "note", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}]
        """
      When the output fields of "drift" are found
      Then the output fields are:
        """
        [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}]
        """

  @id:idempotent-param
  Rule: The parameter an idempotent function's result is fed back into is its one parameter whose type is written the same as the function's output type; a function with no such parameter, or more than one, has none, and its name is empty text

    Scenario Outline: finding the parameter a result is fed back into
      When the parameter of "<function>" that its result is fed back into is found
      Then its name is "<param>"

      Examples:
        | function    | param   |
        | kebabCase   | name    |
        | total       | taxRate |
        | pick        |         |
        | isCamelName |         |

    Scenario Outline: types are compared as they are written
      Given this shape:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "f", "params": [{"name": "a", "type": <a>}, {"name": "b", "type": <b>}], "output": <output>, "uses": [], "internal": false}], "types": []}
        """
      When the parameter of "f" that its result is fed back into is found
      Then its name is "<param>"

      Examples:
        | a                                                         | b                                                          | output                                                    | param |
        | {"kind": "list", "of": {"kind": "named", "name": "Step"}} | {"kind": "named", "name": "Step"}                          | {"kind": "list", "of": {"kind": "named", "name": "Step"}} | a     |
        | {"kind": "machine", "machine": "Light"}                   | {"kind": "named", "name": "Light"}                         | {"kind": "named", "name": "Light"}                        |       |
        | {"kind": "json"}                                          | {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "scalar", "scalar": "text"}} | {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "scalar", "scalar": "text"}} | b |
