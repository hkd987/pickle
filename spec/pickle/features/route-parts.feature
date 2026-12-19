Feature: Route parts
  A service answers HTTP requests with routes, which the template writes from the shape file. A
  route decodes the request, loads the record it is about, calls the operation's logic between the
  checks of its assumptions and invariants, and replies. These rules say how the parts that several
  routes share are written. A line break is a line feed. In a step, roles are written as their
  names separated by a comma and a space, and no roles as nothing.

  Shapes are written as JSON. Unless a scenario says otherwise, the shape has the machines
  CartStatus and light; the entities Cart, which has a CartStatus, Box, which is public, and
  LineItem, which has a light; the operations applyCoupon and pay on Cart, recount on LineItem,
  splitBill and ping on no entity, and touch, on an entity the shape does not have.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]},
        {"name":"light","states":["off","on"],"initial":"off","transitions":[],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"name":"Box","fields":[{"name":"size","type":{"kind":"scalar","scalar":"int"}}],"access":"public"},
        {"name":"LineItem","fields":[{"name":"qty","type":{"kind":"scalar","scalar":"int"}},{"name":"glow","type":{"kind":"machine","machine":"light"}}],"access":"public"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"pay","on":"Cart","input":[],"changes":["status","note"],"output":[{"name":"receipt","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"kind":"operation","name":"recount","on":"LineItem","input":[{"name":"by","type":{"kind":"scalar","scalar":"int"}}],"changes":["qty","glow"],"output":[],"access":"public"},
        {"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"},
        {"kind":"operation","name":"ping","input":[],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
        {"kind":"operation","name":"touch","on":"Ghost","input":[],"changes":["seen"],"output":[],"access":"public"}
       ],
       "functions": [],
       "types": []}
      """

  @id:route-policy
  Rule: A route's policy is "{ access: 'public', reason: 'declared public in the shape file' }" for public access, whatever roles it is given; for authenticated access, it is "{ access: 'authenticated' }" when it needs no roles, and otherwise "{ access: 'authenticated', roles: [", the roles it needs, each quoted, separated by ", ", and "] }"

    Scenario Outline: the policy for an access
      When the policy for <access> access needing the roles "<roles>" is written
      Then the policy is "<policy>"

      Examples:
        | access        | roles          | policy                                                            |
        | public        |                | { access: 'public', reason: 'declared public in the shape file' } |
        | public        | lead           | { access: 'public', reason: 'declared public in the shape file' } |
        | authenticated |                | { access: 'authenticated' }                                       |
        | authenticated | lead           | { access: 'authenticated', roles: ['lead'] }                      |
        | authenticated | lead, member   | { access: 'authenticated', roles: ['lead', 'member'] }            |

  @id:checked-call-lines
  Rule: An operation's checked call is these lines: "const input: ", its input type, " = { ", its input's entries separated by ", ", " };"; "const unmet = unmet", its name in Pascal case, "Assumptions(input);"; "if (unmet.length > 0) {"; two spaces and the early reply of "preconditionFailed(unmet)"; "}"; "const output = ", its name, "(input);"; when it refuses, "if ('refused' in output) {", two spaces and the early reply of "refused(output.refused)", and "}"; "const broken = broken", its name in Pascal case, "Invariants(input, output);"; "if (broken.length > 0) {"; "  ports.logger.error('invariant-broken', { operation: ", its name quoted, ", broken });"; two spaces and the early reply of "internalError()"; and "}"; its input's entries are, when the shape has an entity with the name it is on, one entry for that entity: the entity's parameter name, ": ", the parameter name, "Fields(", the parameter name and ")"; then, for each link it reads that is not from its input, the link's name, ": linked" and the link's name in Pascal case; then, for each input field, its name, ": request." and its name, or, for a field that is a link it reads, its name, ": linked" and its name in Pascal case; the early reply of a call is "return Promise.resolve(", the call and ");" when the replies are promised, and "return ", the call and ";" when they are not

    Scenario: an operation on an entity, whose replies are not promised
      When the checked call of the operation "applyCoupon" is written, with replies not promised
      Then the lines are:
        """
        [
         "const input: ApplyCouponInput = { cart: cartFields(cart), percent: request.percent };",
         "const unmet = unmetApplyCouponAssumptions(input);",
         "if (unmet.length > 0) {",
         "  return preconditionFailed(unmet);",
         "}",
         "const output = applyCoupon(input);",
         "const broken = brokenApplyCouponInvariants(input, output);",
         "if (broken.length > 0) {",
         "  ports.logger.error('invariant-broken', { operation: 'applyCoupon', broken });",
         "  return internalError();",
         "}"
        ]
        """

    Scenario: an operation on an entity with no input, whose replies are promised
      When the checked call of the operation "pay" is written, with replies promised
      Then the lines are:
        """
        [
         "const input: PayInput = { cart: cartFields(cart) };",
         "const unmet = unmetPayAssumptions(input);",
         "if (unmet.length > 0) {",
         "  return Promise.resolve(preconditionFailed(unmet));",
         "}",
         "const output = pay(input);",
         "const broken = brokenPayInvariants(input, output);",
         "if (broken.length > 0) {",
         "  ports.logger.error('invariant-broken', { operation: 'pay', broken });",
         "  return Promise.resolve(internalError());",
         "}"
        ]
        """

    Scenario: an operation on no entity, whose replies are promised
      When the checked call of the operation "splitBill" is written, with replies promised
      Then the lines are:
        """
        [
         "const input: SplitBillInput = { total: request.total, ways: request.ways };",
         "const unmet = unmetSplitBillAssumptions(input);",
         "if (unmet.length > 0) {",
         "  return Promise.resolve(preconditionFailed(unmet));",
         "}",
         "const output = splitBill(input);",
         "const broken = brokenSplitBillInvariants(input, output);",
         "if (broken.length > 0) {",
         "  ports.logger.error('invariant-broken', { operation: 'splitBill', broken });",
         "  return Promise.resolve(internalError());",
         "}"
        ]
        """

    Scenario: an operation on an entity the shape does not have has no entry for it
      When the checked call of the operation "touch" is written, with replies not promised
      Then the lines are:
        """
        [
         "const input: TouchInput = {  };",
         "const unmet = unmetTouchAssumptions(input);",
         "if (unmet.length > 0) {",
         "  return preconditionFailed(unmet);",
         "}",
         "const output = touch(input);",
         "const broken = brokenTouchInvariants(input, output);",
         "if (broken.length > 0) {",
         "  ports.logger.error('invariant-broken', { operation: 'touch', broken });",
         "  return internalError();",
         "}"
        ]
        """

    Scenario: an operation that may refuse, whose replies are promised
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Account","fields":[{"name":"balance","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}],
         "operations": [{"kind":"operation","name":"redeem","on":"Account","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":["balance"],"output":[],"refuses":["notEnoughPoints"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the checked call of the operation "redeem" is written, with replies promised
      Then the lines are:
        """
        [
         "const input: RedeemInput = { account: accountFields(account), cost: request.cost };",
         "const unmet = unmetRedeemAssumptions(input);",
         "if (unmet.length > 0) {",
         "  return Promise.resolve(preconditionFailed(unmet));",
         "}",
         "const output = redeem(input);",
         "if ('refused' in output) {",
         "  return Promise.resolve(refused(output.refused));",
         "}",
         "const broken = brokenRedeemInvariants(input, output);",
         "if (broken.length > 0) {",
         "  ports.logger.error('invariant-broken', { operation: 'redeem', broken });",
         "  return Promise.resolve(internalError());",
         "}"
        ]
        """

    Scenario: an operation that reads linked records passes them in
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"club_member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"borrower","type":{"kind":"scalar","scalar":"int","link":"club_member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spareTool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"changes":["tool"],"output":[],"reads":["spareTool","borrower"],"access":"authenticated"},
                        {"kind":"operation","name":"extend","on":"Loan","input":[{"name":"by","type":{"kind":"scalar","scalar":"int"}}],"changes":["days"],"output":[],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the checked call of the operation "swap" is written, with replies not promised
      Then the lines are:
        """
        [
         "const input: SwapInput = { loan: loanFields(loan), borrower: linkedBorrower, spareTool: linkedSpareTool, days: request.days };",
         "const unmet = unmetSwapAssumptions(input);",
         "if (unmet.length > 0) {",
         "  return preconditionFailed(unmet);",
         "}",
         "const output = swap(input);",
         "const broken = brokenSwapInvariants(input, output);",
         "if (broken.length > 0) {",
         "  ports.logger.error('invariant-broken', { operation: 'swap', broken });",
         "  return internalError();",
         "}"
        ]
        """

  @id:linked-record-lines
  Rule: The lines that read the records an operation reads are, for each link it reads, in order, these lines: "const linked", R, "Row = await tx.get('", T, "', ", I, ");"; "if (linked", R, "Row === undefined) {"; "  return linkNotFound('", the link's name, "', '", the link's entity, "', ", I, ");"; "}"; "const linked", R, " = decode", the link's entity in Pascal case, "Row(linked", R, "Row, problems);"; "if (linked", R, " === undefined) {"; "  ports.logger.error('stored-record-invalid', { table: '", T, "', id: ", I, ", problems });"; "  return internalError();"; and "}"; where R is the link's name in Pascal case, T the table name of the link's entity, and I, the id it holds, is "request." and the link's name for a link from its input, and otherwise the parameter name of the entity the operation is on, ".", and the link's name; an operation that reads no links has no lines

    Scenario: the lines that read a link of the entity and a link in the input
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"club_member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"borrower","type":{"kind":"scalar","scalar":"int","link":"club_member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spareTool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"changes":["tool"],"output":[],"reads":["spareTool","borrower"],"access":"authenticated"},
                        {"kind":"operation","name":"extend","on":"Loan","input":[{"name":"by","type":{"kind":"scalar","scalar":"int"}}],"changes":["days"],"output":[],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the lines that read the records the operation "swap" reads are written
      Then the lines are:
        """
        [
         "const linkedSpareToolRow = await tx.get('tool', request.spareTool);",
         "if (linkedSpareToolRow === undefined) {",
         "  return linkNotFound('spareTool', 'Tool', request.spareTool);",
         "}",
         "const linkedSpareTool = decodeToolRow(linkedSpareToolRow, problems);",
         "if (linkedSpareTool === undefined) {",
         "  ports.logger.error('stored-record-invalid', { table: 'tool', id: request.spareTool, problems });",
         "  return internalError();",
         "}",
         "const linkedBorrowerRow = await tx.get('club_member', loan.borrower);",
         "if (linkedBorrowerRow === undefined) {",
         "  return linkNotFound('borrower', 'club_member', loan.borrower);",
         "}",
         "const linkedBorrower = decodeClubMemberRow(linkedBorrowerRow, problems);",
         "if (linkedBorrower === undefined) {",
         "  ports.logger.error('stored-record-invalid', { table: 'club_member', id: loan.borrower, problems });",
         "  return internalError();",
         "}"
        ]
        """

    Scenario: an operation that reads no links
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"club_member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"borrower","type":{"kind":"scalar","scalar":"int","link":"club_member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spareTool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"changes":["tool"],"output":[],"reads":["spareTool","borrower"],"access":"authenticated"},
                        {"kind":"operation","name":"extend","on":"Loan","input":[{"name":"by","type":{"kind":"scalar","scalar":"int"}}],"changes":["days"],"output":[],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the lines that read the records the operation "extend" reads are written
      Then the lines are:
        """
        []
        """

  @id:limit-check-lines
  Rule: The limit checks of an entity on some fields, before B and after A, are no lines when none of its limits changes with the fields, and otherwise these four lines: "const limited = await reachedLimit(tx, [", then, for each of its limits that changes with the fields, in order, "{ entity: '", the entity's name, "', table: TABLE, link: '", the limit's link, "', linksTo: '", the entity linked to by the first of the entity's fields whose name is the link, "', linksToTable: '", that entity's table name, "', atMost: ", the limit's atMost, then, when it has counting, ", counting: { field: '", the counting's field, "', states: [", its states, each between single quotes, separated by ", ", "] }", and then " }", separated by ", ", and then "], ", B, ", ", A, ");"; "if (limited !== undefined) {"; "  return limited;"; and "}"

    Scenario Outline: the limits a write could break are checked before it
      When the limit checks of this entity on <fields>, before "<before>" and after "<after>", are written:
        """
        {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated","limits":[{"link":"member","atMost":3,"counting":{"field":"status","states":["requested","out"]}},{"link":"tool","atMost":1}]}
        """
      Then the lines are <lines>

      Examples:
        | fields                     | before        | after              | lines |
        | ["days"]                   | loanRow(loan) | loanRow(updated)   | [] |
        | ["status"]                 | loanRow(loan) | loanRow(updated)   | ["const limited = await reachedLimit(tx, [{ entity: 'Loan', table: TABLE, link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 3, counting: { field: 'status', states: ['requested', 'out'] } }], loanRow(loan), loanRow(updated));", "if (limited !== undefined) {", "  return limited;", "}"] |
        | ["tool"]                   | loanRow(loan) | loanRow(updated)   | ["const limited = await reachedLimit(tx, [{ entity: 'Loan', table: TABLE, link: 'tool', linksTo: 'Tool', linksToTable: 'tool', atMost: 1 }], loanRow(loan), loanRow(updated));", "if (limited !== undefined) {", "  return limited;", "}"] |
        | ["member", "tool", "days", "status"] | undefined | loanRow(fields) | ["const limited = await reachedLimit(tx, [{ entity: 'Loan', table: TABLE, link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 3, counting: { field: 'status', states: ['requested', 'out'] } }, { entity: 'Loan', table: TABLE, link: 'tool', linksTo: 'Tool', linksToTable: 'tool', atMost: 1 }], undefined, loanRow(fields));", "if (limited !== undefined) {", "  return limited;", "}"] |

    Scenario: an entity with no limits checks none
      When the limit checks of this entity on ["member"], before "undefined" and after "loanRow(fields)", are written:
        """
        {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated"}
        """
      Then the lines are []

  @id:load-row-lines
  Rule: The lines that load an entity's row are "const row = await tx.get(TABLE, id);"; "if (row === undefined) {"; "  return notFound(`No ", its name in lower case, " has id ${id}.`);"; "}"; "const ", its parameter name, " = decode", its name in Pascal case, "Row(row, problems);"; "if (", its parameter name, " === undefined) {"; "  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });"; "  return internalError();"; and "}"

    Scenario: the lines that load a cart
      When the lines that load a row of the entity "Cart" are written
      Then the lines are:
        """
        [
         "const row = await tx.get(TABLE, id);",
         "if (row === undefined) {",
         "  return notFound(`No cart has id ${id}.`);",
         "}",
         "const cart = decodeCartRow(row, problems);",
         "if (cart === undefined) {",
         "  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });",
         "  return internalError();",
         "}"
        ]
        """

    Scenario: the lines that load an entity whose name has two words
      When the lines that load a row of the entity "LineItem" are written
      Then the lines are:
        """
        [
         "const row = await tx.get(TABLE, id);",
         "if (row === undefined) {",
         "  return notFound(`No lineitem has id ${id}.`);",
         "}",
         "const lineItem = decodeLineItemRow(row, problems);",
         "if (lineItem === undefined) {",
         "  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });",
         "  return internalError();",
         "}"
        ]
        """
