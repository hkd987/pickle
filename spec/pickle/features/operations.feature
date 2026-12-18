Feature: Operations in the shape file
  A service's shape file declares its operations under operations. An operation may act on one
  entity; it has an input and an output, each a mapping of field names to field types, and it may
  list the fields of its entity that it changes, the links whose records it reads, and the reasons
  it may refuse a request. Pickle reads each operation against the entities and machines the shape
  declares, and reports what is wrong with it in plain words.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Entities, operations, problems and other values are written as JSON. Unless a scenario
  says otherwise, the shape declares the entity Cart, with the fields total (money), status (the
  machine CartStatus) and note (text), and the machine CartStatus.

  Background:
    Given the shape declares these entities and machines:
      """
      {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}], "machines": ["CartStatus"]}
      """

  @id:operation-names
  Rule: An operation's name must be a name in camelCase that is neither reserved nor a keyword, checked as "Operation " and the name; an operation whose name has problems is still read

    Scenario Outline: reading an operation's name
      When the operation "<name>" is read from:
        """
        {"output": {"ok": "bool"}}
        """
      Then the operation is:
        """
        {"kind": "operation", "name": "<name>", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "authenticated"}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | name        | problems                                                                                                                                          |
        | applyCoupon | []                                                                                                                                                |
        | ApplyCoupon | [{"severity": "error", "code": "bad-name", "message": "Operation ApplyCoupon \"ApplyCoupon\" must be written in camelCase, starting with a lowercase letter."}] |
        | default     | [{"severity": "error", "code": "reserved-name", "message": "Operation default \"default\" uses a reserved word; choose another name."}]           |

  @id:operation-keys
  Rule: An operation is a mapping; anything else is refused as bad-operation, with the message where it is ("operations." and its name), then " must describe its input, changes or output.", and declares nothing; keys other than on, input, changes, output, refuses and reads are an unknown-key problem with the message where it is, " has unknown keys: ", those keys in order joined by a comma and a space, and "."

    Scenario Outline: refusing an operation that is not a mapping
      When the operation "pay" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "bad-operation", "message": "operations.pay must describe its input, changes or output."}]
        """

      Examples:
        | value       |
        | "pay"       |
        | null        |
        | ["input"]   |

    Scenario: an operation with keys pickle does not know
      When the operation "pay" is read from:
        """
        {"output": {"ok": "bool"}, "method": "POST", "path": "/pay"}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "unknown-key", "message": "operations.pay has unknown keys: method, path."}]
        """

  @id:operation-entity
  Rule: An operation's on, when it is there, must be the name of an entity the shape declares, written as text; anything else is an unknown-entity problem with the message where the operation is, ".on names ", the value written as JSON with no white space and its keys in the order written, and ", which is not a declared entity.", and the operation declares nothing; an operation without on acts on no entity

    Scenario Outline: refusing what an operation acts on
      When the operation "pay" is read from:
        """
        {"on": <on>, "changes": ["total"]}
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-entity", "message": "operations.pay.on names <named>, which is not a declared entity."}]
        """

      Examples:
        | on                  | named               |
        | "Order"             | \"Order\"           |
        | "cart"              | \"cart\"            |
        | null                | null                |
        | 3                   | 3                   |
        | {"b": 1, "a": [2]}  | {\"b\":1,\"a\":[2]} |

    Scenario: an operation that acts on an entity
      When the operation "pay" is read from:
        """
        {"on": "Cart", "changes": ["status"]}
        """
      Then the operation is:
        """
        {"kind": "operation", "name": "pay", "on": "Cart", "input": [], "changes": ["status"], "output": [], "access": "authenticated"}
        """
      And the problems are:
        """
        []
        """

  @id:operation-fields
  Rule: An operation's input and output are fields, read at where the operation is, then ".input" or ".output", with the machines the shape declares and the names of the given entities; an input or output left out or null has no fields; a field of either that may hold null is refused as optional-in-operation with the message where the operation is, ".input." or ".output.", the field's name and ' may hold null, but only the fields of an entity may; remove the "?".', and is kept with optional left out; the input's problems, those of reading its fields and then its optional-in-operation problems, come before the output's

    Scenario Outline: reading an operation's input and output
      When the operation "quote" is read from:
        """
        {"input": <input>, "output": <output>}
        """
      Then the operation's input is:
        """
        <in>
        """
      And the operation's output is:
        """
        <out>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | input                                 | output                          | in                                                                                                                          | out                                                                          | problems |
        | {"code": "text", "state": "CartStatus"} | {"total": "money"}            | [{"name": "code", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "state", "type": {"kind": "machine", "machine": "CartStatus"}}] | [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}] | [] |
        | {"to": "Cart", "n": "int"}            | {"from": "Cart"}                | [{"name": "to", "type": {"kind": "scalar", "scalar": "int", "link": "Cart"}}, {"name": "n", "type": {"kind": "scalar", "scalar": "int"}}] | [{"name": "from", "type": {"kind": "scalar", "scalar": "int", "link": "Cart"}}] | [] |
        | null                                  | {"total": "money"}              | []                                                                                                                          | [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}]          | []       |
        | {"code": "float"}                     | {"lines": "text[]", "n": "int"} | []                                                                                                                          | [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}}]                 | [{"severity": "error", "code": "unknown-type", "message": "operations.quote.input.code has type \"float\", which is neither money, int, text, bool, a declared machine nor an entity."}, {"severity": "error", "code": "list-in-record", "message": "operations.quote.output.lines is a list; lists are allowed only in function signatures."}] |
        | ["code"]                              | {"total": "money"}              | []                                                                                                                          | [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}]          | [{"severity": "error", "code": "bad-fields", "message": "operations.quote.input must map field names to types."}] |
        | {"state?": "CartStatus", "code?": "text"} | {"total?": "money", "n": "int"} | [{"name": "state", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "code", "type": {"kind": "scalar", "scalar": "text"}}] | [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "n", "type": {"kind": "scalar", "scalar": "int"}}] | [{"severity": "error", "code": "never-null", "message": "operations.quote.input.state always holds a value, so it cannot be null; remove the \"?\"."}, {"severity": "error", "code": "optional-in-operation", "message": "operations.quote.input.code may hold null, but only the fields of an entity may; remove the \"?\"."}, {"severity": "error", "code": "optional-in-operation", "message": "operations.quote.output.total may hold null, but only the fields of an entity may; remove the \"?\"."}] |

  @id:operation-changes
  Rule: An operation's changes list, as text, the fields of its entity that it changes, and changes left out or null are none; changes that are not a list of text are a bad-changes problem with the message where the operation is, then ".changes must list fields of the entity.", and are none; changes listed by an operation that acts on no entity are a changes-without-entity problem with the message where the operation is, then ' lists changes but acts on no entity; add "on".', and are none; otherwise, change by change, each change that is not a field of the entity is an unknown-field problem with the message where the operation is, '.changes names "', the change, '", which ', the entity, " does not have.", and is left out, and each change that names a field of the entity that may hold null is a changes-optional problem with the message where the operation is, '.changes names "', the change, '", which may hold null; an operation cannot change a field that may hold null yet.', and is left out

    Scenario Outline: reading what an operation changes
      When the operation "pay" is read from:
        """
        <value>
        """
      Then the operation changes <kept>
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                          | kept                  | problems |
        | {"on": "Cart", "changes": ["status", "total", "status"]}       | ["status", "total", "status"] | [{"severity": "error", "code": "duplicate-field", "message": "operations.pay uses the name \"status\" twice."}] |
        | {"on": "Cart", "changes": ["owner", "note"]}                   | ["note"]              | [{"severity": "error", "code": "unknown-field", "message": "operations.pay.changes names \"owner\", which Cart does not have."}] |
        | {"on": "Cart", "changes": null, "output": {"ok": "bool"}}      | []                    | []       |
        | {"on": "Cart", "changes": "total", "output": {"ok": "bool"}}   | []                    | [{"severity": "error", "code": "bad-changes", "message": "operations.pay.changes must list fields of the entity."}] |
        | {"changes": ["total"], "output": {"ok": "bool"}}               | []                    | [{"severity": "error", "code": "changes-without-entity", "message": "operations.pay lists changes but acts on no entity; add \"on\"."}] |
        | {"changes": [], "output": {"ok": "bool"}}                      | []                    | []       |

    Scenario: an operation cannot change a field that may hold null
      Given the shape declares these entities and machines:
        """
        {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "coupon", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}], "access": "authenticated"}], "machines": ["CartStatus"]}
        """
      When the operation "pay" is read from:
        """
        {"on": "Cart", "changes": ["coupon", "total", "code"]}
        """
      Then the operation changes ["total"]
      And the problems are:
        """
        [{"severity": "error", "code": "changes-optional", "message": "operations.pay.changes names \"coupon\", which may hold null; an operation cannot change a field that may hold null yet."}, {"severity": "error", "code": "unknown-field", "message": "operations.pay.changes names \"code\", which Cart does not have."}]
        """

  @id:operation-refusals
  Rule: An operation's refuses lists, as text, the reasons it may refuse a request, and refuses left out or null are none; refuses that are not a list of text are a bad-refuses problem with the message where the operation is, then ".refuses must list the reasons it refuses, such as [notEnoughPoints].", and are none; otherwise each reason must be a name in camelCase that is neither reserved nor a keyword, checked as where the operation is, ".refuses" and the reason's position in the list counted from 0 between square brackets, and a reason with problems is left out; a reason that repeats one kept before it is a duplicate-reason problem with the message where the operation is, '.refuses names "', the reason, '" twice.', and is left out; an operation that keeps any reason and gives back a name "refused" has a refused-field problem with the message where the operation is, ' may refuse, so it cannot give back a field named "refused".'

    Scenario Outline: reading the reasons an operation refuses
      When the operation "redeem" is read from:
        """
        <value>
        """
      Then the operation refuses <kept>
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | kept | problems |
        | {"on": "Cart", "changes": ["total"], "refuses": ["notEnoughPoints", "closed"]} | ["notEnoughPoints", "closed"] | [] |
        | {"on": "Cart", "changes": ["total"]} | [] | [] |
        | {"on": "Cart", "changes": ["total"], "refuses": null} | [] | [] |
        | {"on": "Cart", "changes": ["total"], "refuses": []} | [] | [] |
        | {"on": "Cart", "changes": ["total"], "refuses": "closed"} | [] | [{"severity": "error", "code": "bad-refuses", "message": "operations.redeem.refuses must list the reasons it refuses, such as [notEnoughPoints]."}] |
        | {"on": "Cart", "changes": ["total"], "refuses": ["closed", 3]} | [] | [{"severity": "error", "code": "bad-refuses", "message": "operations.redeem.refuses must list the reasons it refuses, such as [notEnoughPoints]."}] |
        | {"on": "Cart", "changes": ["total"], "refuses": ["Closed", "closed", "default"]} | ["closed"] | [{"severity": "error", "code": "bad-name", "message": "operations.redeem.refuses[0] \"Closed\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "reserved-name", "message": "operations.redeem.refuses[2] \"default\" uses a reserved word; choose another name."}] |
        | {"on": "Cart", "changes": ["total"], "refuses": ["closed", "empty", "closed", "empty"]} | ["closed", "empty"] | [{"severity": "error", "code": "duplicate-reason", "message": "operations.redeem.refuses names \"closed\" twice."}, {"severity": "error", "code": "duplicate-reason", "message": "operations.redeem.refuses names \"empty\" twice."}] |

    Scenario Outline: a field named refused, in an operation that may refuse
      When the operation "redeem" is read from:
        """
        <value>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"on": "Cart", "changes": ["total"], "output": {"refused": "bool"}, "refuses": ["closed"]} | [{"severity": "error", "code": "refused-field", "message": "operations.redeem may refuse, so it cannot give back a field named \"refused\"."}] |
        | {"on": "Cart", "changes": ["total"], "output": {"refused": "bool"}} | [] |
        | {"on": "Cart", "changes": ["total"], "output": {"refused": "bool"}, "refuses": ["Closed"]} | [{"severity": "error", "code": "bad-name", "message": "operations.redeem.refuses[0] \"Closed\" must be written in camelCase, starting with a lowercase letter."}] |
        | {"on": "Cart", "input": {"refused": "bool"}, "changes": ["total"], "refuses": ["closed"]} | [] |

  @id:operation-reads
  Rule: An operation's reads list, as text, the links whose records its logic reads, and reads left out or null are none; reads that are not a list of text are a bad-reads problem with the message where the operation is, then ".reads must list links whose records it reads, such as [tool].", and are none; otherwise each name must name a link: the first field of its input with that name, when its input has one, and otherwise the first field with that name of the entity it acts on, when it acts on one, must have a type that links to an entity; a name that names no link is an unknown-read problem with the message where the operation is, '.reads names "', the name, '", which is not a link of ', then the entity's name and " or of its input" when it acts on an entity, or "its input" when it does not, and ".", and is left out; a name that repeats one kept before it is a duplicate-read problem with the message where the operation is, '.reads names "', the name, '" twice.', and is left out

    Scenario Outline: reading the links an operation reads
      Given the shape declares these entities and machines:
        """
        {"entities": [{"name": "Tool", "fields": [{"name": "deposit", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}, {"name": "Loan", "fields": [{"name": "tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}, {"name": "days", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "loan", "type": {"kind": "scalar", "scalar": "int", "link": "Loan"}}], "access": "authenticated"}], "machines": []}
        """
      When the operation "handOver" is read from:
        """
        <value>
        """
      Then the operation reads <kept>
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | kept | problems |
        | {"on": "Loan", "reads": ["tool"], "changes": ["days"]} | ["tool"] | [] |
        | {"on": "Loan", "input": {"swap": "Tool"}, "reads": ["swap", "tool"], "changes": ["days"]} | ["swap", "tool"] | [] |
        | {"on": "Loan", "changes": ["days"]} | [] | [] |
        | {"on": "Loan", "reads": null, "changes": ["days"]} | [] | [] |
        | {"on": "Loan", "reads": [], "changes": ["days"]} | [] | [] |
        | {"on": "Loan", "reads": "tool", "changes": ["days"]} | [] | [{"severity": "error", "code": "bad-reads", "message": "operations.handOver.reads must list links whose records it reads, such as [tool]."}] |
        | {"on": "Loan", "reads": ["tool", 3], "changes": ["days"]} | [] | [{"severity": "error", "code": "bad-reads", "message": "operations.handOver.reads must list links whose records it reads, such as [tool]."}] |
        | {"on": "Loan", "reads": ["days", "owner", "tool"], "changes": ["days"]} | ["tool"] | [{"severity": "error", "code": "unknown-read", "message": "operations.handOver.reads names \"days\", which is not a link of Loan or of its input."}, {"severity": "error", "code": "unknown-read", "message": "operations.handOver.reads names \"owner\", which is not a link of Loan or of its input."}] |
        | {"on": "Loan", "input": {"tool": "int"}, "reads": ["tool"], "changes": ["days"]} | [] | [{"severity": "error", "code": "unknown-read", "message": "operations.handOver.reads names \"tool\", which is not a link of Loan or of its input."}] |
        | {"on": "Loan", "reads": ["tool", "tool"], "changes": ["days"]} | ["tool"] | [{"severity": "error", "code": "duplicate-read", "message": "operations.handOver.reads names \"tool\" twice."}] |
        | {"input": {"tool": "Tool"}, "reads": ["tool"], "output": {"ok": "bool"}} | ["tool"] | [] |
        | {"input": {"code": "text"}, "reads": ["code"], "output": {"ok": "bool"}} | [] | [{"severity": "error", "code": "unknown-read", "message": "operations.handOver.reads names \"code\", which is not a link of its input."}] |

  @id:operation-names-used
  Rule: The names an operation takes in are its entity's name in camelCase, when it acts on one, then each name it reads, as kept, that is not the name of a field of its input, and then its input's field names; the names it gives back are its changes and then its output's field names; in each of those two lists, a name that repeats one before it is a duplicate-field problem with the message where the operation is, ' uses the name "', the first name that repeats one before it, and '" twice.', once for each list; then an operation with no changes and no output is a no-output problem with the message where the operation is, then " must change an entity field or declare an output."

    Scenario Outline: checking the names an operation uses
      When the operation "pay" is read from:
        """
        <value>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"on": "Cart", "input": {"cart": "text"}, "changes": ["total"], "output": {"total": "money"}} | [{"severity": "error", "code": "duplicate-field", "message": "operations.pay uses the name \"cart\" twice."}, {"severity": "error", "code": "duplicate-field", "message": "operations.pay uses the name \"total\" twice."}] |
        | {"input": {"cart": "text", "code": "text"}, "output": {"ok": "bool"}} | [] |
        | {"on": "Cart", "changes": ["note", "total", "total", "note"]} | [{"severity": "error", "code": "duplicate-field", "message": "operations.pay uses the name \"total\" twice."}] |
        | {"input": {"code": "text"}} | [{"severity": "error", "code": "no-output", "message": "operations.pay must change an entity field or declare an output."}] |
        | {"on": "Cart", "changes": ["owner"]} | [{"severity": "error", "code": "unknown-field", "message": "operations.pay.changes names \"owner\", which Cart does not have."}, {"severity": "error", "code": "no-output", "message": "operations.pay must change an entity field or declare an output."}] |
        | {} | [{"severity": "error", "code": "no-output", "message": "operations.pay must change an entity field or declare an output."}] |

    Scenario Outline: a record an operation reads takes its name in the input
      Given the shape declares these entities and machines:
        """
        {"entities": [{"name": "Tool", "fields": [{"name": "deposit", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"}, {"name": "Loan", "fields": [{"name": "tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}, {"name": "days", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "loan", "type": {"kind": "scalar", "scalar": "int", "link": "Loan"}}], "access": "authenticated"}], "machines": []}
        """
      When the operation "renew" is read from:
        """
        <value>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"on": "Loan", "reads": ["loan"], "changes": ["days"]} | [{"severity": "error", "code": "duplicate-field", "message": "operations.renew uses the name \"loan\" twice."}] |
        | {"on": "Loan", "reads": ["tool"], "input": {"days": "int"}, "changes": ["days"]} | [] |
        | {"on": "Loan", "reads": ["tool"], "input": {"tool": "Tool"}, "changes": ["days"]} | [] |

  @id:operation-problems
  Rule: An operation's problems come in this order: its name's, its keys', what it acts on, its input's, its output's, its changes', its refuses', its reads', its names', no-output, and refused-field; the operation is declared, whatever its problems, unless it is refused; it has the kind operation, its name, the entity it acts on when it acts on one, its input, the changes kept, its output, the reasons kept when it keeps any, the reads kept when it keeps any, and the access authenticated

    Scenario: an operation with something wrong everywhere
      When the operation "Pay" is read from:
        """
        {"verb": "POST", "on": "Cart", "input": {"code": "float"}, "output": {"lines": "int[]"}, "changes": ["owner"], "refuses": ["closed", "Closed", "closed"], "reads": ["note"]}
        """
      Then the operation is:
        """
        {"kind": "operation", "name": "Pay", "on": "Cart", "input": [], "changes": [], "output": [], "refuses": ["closed"], "access": "authenticated"}
        """
      And the problems are:
        """
        [{"severity": "error", "code": "bad-name", "message": "Operation Pay \"Pay\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "unknown-key", "message": "operations.Pay has unknown keys: verb."}, {"severity": "error", "code": "unknown-type", "message": "operations.Pay.input.code has type \"float\", which is neither money, int, text, bool, a declared machine nor an entity."}, {"severity": "error", "code": "list-in-record", "message": "operations.Pay.output.lines is a list; lists are allowed only in function signatures."}, {"severity": "error", "code": "unknown-field", "message": "operations.Pay.changes names \"owner\", which Cart does not have."}, {"severity": "error", "code": "bad-name", "message": "operations.Pay.refuses[1] \"Closed\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "duplicate-reason", "message": "operations.Pay.refuses names \"closed\" twice."}, {"severity": "error", "code": "unknown-read", "message": "operations.Pay.reads names \"note\", which is not a link of Cart or of its input."}, {"severity": "error", "code": "no-output", "message": "operations.Pay must change an entity field or declare an output."}]
        """

    Scenario: an operation on an entity the shape does not declare, when the shape declares none
      Given the shape declares these entities and machines:
        """
        {"entities": [], "machines": []}
        """
      When the operation "pay" is read from:
        """
        {"on": "Cart", "output": {"ok": "bool"}}
        """
      Then nothing is declared
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-entity", "message": "operations.pay.on names \"Cart\", which is not a declared entity."}]
        """
