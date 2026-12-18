Feature: The codec
  A service's codec reads each request into the input its operation takes, reads each stored row
  back, and checks every call: the preconditions its input must meet, and the invariants its result
  must keep before it is stored. It is written from the shape file and the rule trees, the same way
  each time, so the model never writes it. These rules say how each part is written. A line break
  is a line feed.

  Shapes, rule trees and bounds are written as JSON, and lines as a JSON list of texts. Unless a
  scenario says otherwise, the shape has the machine CartStatus, the entities Cart and line_item,
  and the operations applyCoupon and pay on Cart and splitBill on its own; the rule trees are
  those shown in the background.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}},{"name":"gift","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
        {"name":"line_item","fields":[{"name":"qty","type":{"kind":"scalar","scalar":"int"}}],"access":"public"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"pay","on":"Cart","input":[],"changes":["status"],"output":[{"name":"paidNote","type":{"kind":"scalar","scalar":"text"}},{"name":"gifted","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
        {"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}
       ],
       "functions": [],
       "types": []}
      """
    And these rule trees:
      """
      [
       {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100}]},
       {"rule":"percent-off","operation":"applyCoupon","assumes":[{"on":"input.percent","min":0,"max":100}]},
       {"rule":"share-at-most-total","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","max":{"kind":"ref","ref":"input.total"}},"assumes":[]},
       {"rule":"pay-once","operation":"pay","pattern":{"kind":"idempotent"},"assumes":[]},
       {"rule":"ways-at-least-one","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","min":{"kind":"value","value":-5}},"assumes":[{"on":"input.ways","max":12}]}
      ]
      """

  @id:entity-codec
  Rule: An entity's codec lines are, in order: "/** A stored ", its name, ", read back and checked. */"; "export function decode", its name in Pascal case, "Row(row: Row, problems: string[]): ", its name in Pascal case, " | undefined {"; "  const id = rowId(row);"; for each field, "  const ", its name, " = ", the call that reads it from "row" as stored, and ";"; "  if (", the conditions that id and each field is undefined, as "<name> === undefined", separated by " || ", ") {"; "    return undefined;"; "  }"; "  return { ", "id" and the field names, separated by ", ", " };"; "}"; an empty line; "export function ", its parameter name, "Row(fields: ", its fields type, "): Row {"; "  return { ", each field as its name, ": " and the expression that stores "fields." and its name, separated by ", ", " };"; "}"; an empty line; "export function ", its parameter name, "Fields(record: ", its name in Pascal case, "): ", its fields type, " {"; "  return { ", each field as its name, ": record." and its name, separated by ", ", " };"; "}"; an empty line; "/** The body of a request that creates a ", its name, ". ", each of its fields that is not sent, in order, as its name, " starts as " and its starting value, separated by "; ", " */"; "export function decode", its name in Pascal case, "Create(body: JsonValue | undefined, problems: string[]): ", its fields type, " | undefined {"; "  const source = readObject(body, problems);"; "  onlyKeys(source, [", the names of its fields that are sent, quoted and separated by ", ", "], problems);"; for each of those fields, "  const ", its name, " = ", its create read, and ";"; for each of those fields, its create checks; "  if (", the conditions that each of those fields is undefined and "problems.length > 0", separated by " || ", ") {"; "    return undefined;"; "  }"; "  return { ", each field, as its name when it is sent, and otherwise as its name, ": " and its starting value, separated by ", ", " };"; "}"; and an empty line; a field is sent unless it is a machine field or the entity's closed list names it; the starting value of a machine field is its type's initial value, and of any other field false for a bool and otherwise its type's initial value

    Scenario: the codec lines of an entity with a machine field
      When the codec lines of the entity "Cart" are written
      Then the lines are:
        """
        [
         "/** A stored Cart, read back and checked. */",
         "export function decodeCartRow(row: Row, problems: string[]): Cart | undefined {",
         "  const id = rowId(row);",
         "  const total = readMoney(row, 'total', problems);",
         "  const status = readEnum(row, 'status', CART_STATUS_VALUES, problems);",
         "  const note = readText(row, 'note', problems);",
         "  const gift = readFlag(row, 'gift', problems);",
         "  if (id === undefined || total === undefined || status === undefined || note === undefined || gift === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id, total, status, note, gift };",
         "}",
         "",
         "export function cartRow(fields: CartFields): Row {",
         "  return { total: fields.total, status: fields.status, note: fields.note, gift: flag(fields.gift) };",
         "}",
         "",
         "export function cartFields(record: Cart): CartFields {",
         "  return { total: record.total, status: record.status, note: record.note, gift: record.gift };",
         "}",
         "",
         "/** The body of a request that creates a Cart. status starts as 'open' */",
         "export function decodeCartCreate(body: JsonValue | undefined, problems: string[]): CartFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['total', 'note', 'gift'], problems);",
         "  const total = readMoney(source, 'total', problems);",
         "  const note = readText(source, 'note', problems);",
         "  const gift = readBool(source, 'gift', problems);",
         "  if (total === undefined || note === undefined || gift === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { total, status: 'open', note, gift };",
         "}",
         ""
        ]
        """

    Scenario: the codec lines of an entity with closed fields
      Given this shape:
        """
        {"machines": [
          {"name":"LoanStatus","states":["out","back"],"initial":"out","transitions":[{"from":"out","to":"back"}],"requires":[]}
         ],
         "entities": [
          {"name":"Loan","fields":[{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}},{"name":"late","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated","closed":["late","fee","note"]}
         ],
         "operations": [
          {"kind":"operation","name":"giveBack","on":"Loan","input":[],"changes":["status","fee","note","late"],"output":[],"access":"authenticated"}
         ],
         "functions": [],
         "types": []}
        """
      When the codec lines of the entity "Loan" are written
      Then the lines are:
        """
        [
         "/** A stored Loan, read back and checked. */",
         "export function decodeLoanRow(row: Row, problems: string[]): Loan | undefined {",
         "  const id = rowId(row);",
         "  const fee = readMoney(row, 'fee', problems);",
         "  const days = readInt(row, 'days', problems);",
         "  const status = readEnum(row, 'status', LOAN_STATUS_VALUES, problems);",
         "  const note = readText(row, 'note', problems);",
         "  const late = readFlag(row, 'late', problems);",
         "  if (id === undefined || fee === undefined || days === undefined || status === undefined || note === undefined || late === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id, fee, days, status, note, late };",
         "}",
         "",
         "export function loanRow(fields: LoanFields): Row {",
         "  return { fee: fields.fee, days: fields.days, status: fields.status, note: fields.note, late: flag(fields.late) };",
         "}",
         "",
         "export function loanFields(record: Loan): LoanFields {",
         "  return { fee: record.fee, days: record.days, status: record.status, note: record.note, late: record.late };",
         "}",
         "",
         "/** The body of a request that creates a Loan. fee starts as 0; status starts as 'out'; note starts as ''; late starts as false */",
         "export function decodeLoanCreate(body: JsonValue | undefined, problems: string[]): LoanFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['days'], problems);",
         "  const days = readInt(source, 'days', problems);",
         "  if (days === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { fee: 0, days, status: 'out', note: '', late: false };",
         "}",
         ""
        ]
        """

    Scenario: the codec lines of an entity with field settings
      Given this shape:
        """
        {"machines": [{"name":"ToolStatus","states":["shelf","lent"],"initial":"shelf","transitions":[{"from":"shelf","to":"lent"}],"requires":[]}],
         "entities": [
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"spare","type":{"kind":"scalar","scalar":"bool"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"status","type":{"kind":"machine","machine":"ToolStatus"}}],"access":"authenticated","settings":[{"field":"name","notBlank":true},{"field":"deposit","start":0,"atLeast":0},{"field":"copies","start":1,"atLeast":1,"atMost":9},{"field":"spare","start":false}]}
         ],
         "operations": [], "functions": [], "types": []}
        """
      When the codec lines of the entity "Tool" are written
      Then the lines are:
        """
        [
         "/** A stored Tool, read back and checked. */",
         "export function decodeToolRow(row: Row, problems: string[]): Tool | undefined {",
         "  const id = rowId(row);",
         "  const name = readText(row, 'name', problems);",
         "  const deposit = readMoney(row, 'deposit', problems);",
         "  const copies = readInt(row, 'copies', problems);",
         "  const spare = readFlag(row, 'spare', problems);",
         "  const owner = readInt(row, 'owner', problems);",
         "  const status = readEnum(row, 'status', TOOL_STATUS_VALUES, problems);",
         "  if (id === undefined || name === undefined || deposit === undefined || copies === undefined || spare === undefined || owner === undefined || status === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id, name, deposit, copies, spare, owner, status };",
         "}",
         "",
         "export function toolRow(fields: ToolFields): Row {",
         "  return { name: fields.name, deposit: fields.deposit, copies: fields.copies, spare: flag(fields.spare), owner: fields.owner, status: fields.status };",
         "}",
         "",
         "export function toolFields(record: Tool): ToolFields {",
         "  return { name: record.name, deposit: record.deposit, copies: record.copies, spare: record.spare, owner: record.owner, status: record.status };",
         "}",
         "",
         "/** The body of a request that creates a Tool. status starts as 'shelf' */",
         "export function decodeToolCreate(body: JsonValue | undefined, problems: string[]): ToolFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['name', 'deposit', 'copies', 'spare', 'owner'], problems);",
         "  const name = readText(source, 'name', problems);",
         "  const deposit = source['deposit'] === undefined ? 0 : readMoney(source, 'deposit', problems);",
         "  const copies = source['copies'] === undefined ? 1 : readInt(source, 'copies', problems);",
         "  const spare = source['spare'] === undefined ? false : readBool(source, 'spare', problems);",
         "  const owner = readInt(source, 'owner', problems);",
         "  if (name !== undefined && name.trim() === '') {",
         "    problems.push('\"name\" must not be blank.');",
         "  }",
         "  if (deposit !== undefined && deposit < 0) {",
         "    problems.push('\"deposit\" must be 0 or more.');",
         "  }",
         "  if (copies !== undefined && (copies < 1 || copies > 9)) {",
         "    problems.push('\"copies\" must be from 1 to 9.');",
         "  }",
         "  if (name === undefined || deposit === undefined || copies === undefined || spare === undefined || owner === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { name, deposit, copies, spare, owner, status: 'shelf' };",
         "}",
         ""
        ]
        """

    Scenario: the codec lines of an entity with fields that may hold null
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Guest","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"email","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"vip","type":{"kind":"scalar","scalar":"bool"},"optional":true}],"access":"public","settings":[{"field":"email","notBlank":true},{"field":"seats","start":1,"atLeast":1}]}
         ],
         "operations": [], "functions": [], "types": []}
        """
      When the codec lines of the entity "Guest" are written
      Then the lines are:
        """
        [
         "/** A stored Guest, read back and checked. */",
         "export function decodeGuestRow(row: Row, problems: string[]): Guest | undefined {",
         "  const id = rowId(row);",
         "  const name = readText(row, 'name', problems);",
         "  const email = (row['email'] === undefined || row['email'] === null ? null : readText(row, 'email', problems));",
         "  const seats = (row['seats'] === undefined || row['seats'] === null ? null : readInt(row, 'seats', problems));",
         "  const vip = (row['vip'] === undefined || row['vip'] === null ? null : readFlag(row, 'vip', problems));",
         "  if (id === undefined || name === undefined || email === undefined || seats === undefined || vip === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id, name, email, seats, vip };",
         "}",
         "",
         "export function guestRow(fields: GuestFields): Row {",
         "  return { name: fields.name, email: fields.email, seats: fields.seats, vip: (fields.vip === null ? null : flag(fields.vip)) };",
         "}",
         "",
         "export function guestFields(record: Guest): GuestFields {",
         "  return { name: record.name, email: record.email, seats: record.seats, vip: record.vip };",
         "}",
         "",
         "/** The body of a request that creates a Guest.  */",
         "export function decodeGuestCreate(body: JsonValue | undefined, problems: string[]): GuestFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['name', 'email', 'seats', 'vip'], problems);",
         "  const name = readText(source, 'name', problems);",
         "  const email = (source['email'] === undefined || source['email'] === null ? null : readText(source, 'email', problems));",
         "  const seats = source['seats'] === undefined ? 1 : (source['seats'] === undefined || source['seats'] === null ? null : readInt(source, 'seats', problems));",
         "  const vip = (source['vip'] === undefined || source['vip'] === null ? null : readBool(source, 'vip', problems));",
         "  if (email !== undefined && email !== null && email.trim() === '') {",
         "    problems.push('\"email\" must not be blank.');",
         "  }",
         "  if (seats !== undefined && seats !== null && seats < 1) {",
         "    problems.push('\"seats\" must be 1 or more.');",
         "  }",
         "  if (name === undefined || email === undefined || seats === undefined || vip === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { name, email, seats, vip };",
         "}",
         ""
        ]
        """

    Scenario: the codec lines of an entity whose every field is closed
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tally","fields":[{"name":"count","type":{"kind":"scalar","scalar":"int"}}],"access":"public","closed":["count"]}
         ],
         "operations": [
          {"kind":"operation","name":"bump","on":"Tally","input":[],"changes":["count"],"output":[],"access":"public"}
         ],
         "functions": [],
         "types": []}
        """
      When the codec lines of the entity "Tally" are written
      Then the lines are:
        """
        [
         "/** A stored Tally, read back and checked. */",
         "export function decodeTallyRow(row: Row, problems: string[]): Tally | undefined {",
         "  const id = rowId(row);",
         "  const count = readInt(row, 'count', problems);",
         "  if (id === undefined || count === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id, count };",
         "}",
         "",
         "export function tallyRow(fields: TallyFields): Row {",
         "  return { count: fields.count };",
         "}",
         "",
         "export function tallyFields(record: Tally): TallyFields {",
         "  return { count: record.count };",
         "}",
         "",
         "/** The body of a request that creates a Tally. count starts as 0 */",
         "export function decodeTallyCreate(body: JsonValue | undefined, problems: string[]): TallyFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, [], problems);",
         "  if (problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { count: 0 };",
         "}",
         ""
        ]
        """

    Scenario: the codec lines of an entity with no fields
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Box","fields":[],"access":"authenticated"}], "operations": [], "functions": [], "types": []}
        """
      When the codec lines of the entity "Box" are written
      Then the lines are:
        """
        [
         "/** A stored Box, read back and checked. */",
         "export function decodeBoxRow(row: Row, problems: string[]): Box | undefined {",
         "  const id = rowId(row);",
         "  if (id === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id };",
         "}",
         "",
         "export function boxRow(fields: BoxFields): Row {",
         "  return {  };",
         "}",
         "",
         "export function boxFields(record: Box): BoxFields {",
         "  return {  };",
         "}",
         "",
         "/** The body of a request that creates a Box.  */",
         "export function decodeBoxCreate(body: JsonValue | undefined, problems: string[]): BoxFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, [], problems);",
         "  if (problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return {  };",
         "}",
         ""
        ]
        """

    Scenario: the codec lines of an entity with no machine fields
      When the codec lines of the entity "line_item" are written
      Then the lines are:
        """
        [
         "/** A stored line_item, read back and checked. */",
         "export function decodeLineItemRow(row: Row, problems: string[]): LineItem | undefined {",
         "  const id = rowId(row);",
         "  const qty = readInt(row, 'qty', problems);",
         "  if (id === undefined || qty === undefined) {",
         "    return undefined;",
         "  }",
         "  return { id, qty };",
         "}",
         "",
         "export function lineItemRow(fields: LineItemFields): Row {",
         "  return { qty: fields.qty };",
         "}",
         "",
         "export function lineItemFields(record: LineItem): LineItemFields {",
         "  return { qty: record.qty };",
         "}",
         "",
         "/** The body of a request that creates a line_item.  */",
         "export function decodeLineItemCreate(body: JsonValue | undefined, problems: string[]): LineItemFields | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['qty'], problems);",
         "  const qty = readInt(source, 'qty', problems);",
         "  if (qty === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { qty };",
         "}",
         ""
        ]
        """

  @id:bound-text
  Rule: A bound's text is its value written in decimal, with a minus sign when it is below zero, or the name it refers to

    Scenario Outline: writing a bound
      When the text of this bound is written:
        """
        <bound>
        """
      Then the text is "<text>"

      Examples:
        | bound                                   | text             |
        | {"kind":"value","value":0}              | 0                |
        | {"kind":"value","value":-5}             | -5               |
        | {"kind":"value","value":1250}           | 1250             |
        | {"kind":"ref","ref":"input.cart.total"} | input.cart.total |

  @id:output-checks
  Rule: An operation's output checks are, for each of its output fields, three lines: for a machine field, "  if (!", the values constant of its machine, ".includes(output.", its name, ")) {", "    broken.push('", its name, " is not a ", its machine, " state');" and "  }"; for a money field, "  if (!isMoney(output.", its name, ")) {" when it has no limit, or "  if (!isWithin(output.", its name, ", ", its limit, ")) {" when it has one, then "    broken.push('", its name, " is not money');" and "  }"; for an int field, "  if (!isInt(output.", its name, ")) {" when it has no limit, or "  if (!isWithin(output.", its name, ", ", its limit, ")) {" when it has one, then "    broken.push('", its name, " is not an int');" and "  }"; for a text field that is one of its changes, so it is stored, "  if (output.", its name, ".length > ", MAX_TEXT when it has no limit, or its limit when it has one, ") {", "    broken.push('", its name, " is too long');" and "  }"; and none for a text field that is not one of its changes, which is only returned, or for a bool field; then, for each rule tree whose pattern is bounds, "  if (!(", its conditions separated by " && ", ")) {", "    broken.push(", the text "rule ", the tree's rule, ": " and the tree restated, quoted, ");" and "  }", where the conditions are the bounded value, " >= " and the minimum's text when it has a minimum, and the bounded value, " <= " and the maximum's text when it has a maximum

    Scenario: the output checks of an operation with a bound on a changed field
      When the output checks of the operation "applyCoupon" are written with these rule trees:
        """
        [
         {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100}]},
         {"rule":"percent-off","operation":"applyCoupon","assumes":[{"on":"input.percent","min":0,"max":100}]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!isMoney(output.total)) {",
         "    broken.push('total is not money');",
         "  }",
         "  if (!(output.total >= 0 && output.total <= input.cart.total)) {",
         "    broken.push('rule discount-never-negative: For any call to apply coupon where the cart\\'s total before is at least 0.00, and the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart\\'s total before.');",
         "  }"
        ]
        """

    Scenario: a machine field, a text field that is only returned and a bool field, and a tree with another pattern
      When the output checks of the operation "pay" are written with these rule trees:
        """
        [
         {"rule":"pay-once","operation":"pay","pattern":{"kind":"idempotent"},"assumes":[]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!CART_STATUS_VALUES.includes(output.status)) {",
         "    broken.push('status is not a CartStatus state');",
         "  }"
        ]
        """

    Scenario: bounds with only a maximum, and with only a minimum
      When the output checks of the operation "splitBill" are written with these rule trees:
        """
        [
         {"rule":"share-at-most-total","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","max":{"kind":"ref","ref":"input.total"}},"assumes":[]},
         {"rule":"ways-at-least-one","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","min":{"kind":"value","value":-5}},"assumes":[{"on":"input.ways","max":12}]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!isMoney(output.share)) {",
         "    broken.push('share is not money');",
         "  }",
         "  if (!(output.share <= input.total)) {",
         "    broken.push('rule share-at-most-total: For any call to split bill, the resulting share is at most the total.');",
         "  }",
         "  if (!(output.share >= -5)) {",
         "    broken.push('rule ways-at-least-one: For any call to split bill where the ways is at most 12, the resulting share is at least -0.05.');",
         "  }"
        ]
        """

    Scenario: every tree given is checked, whichever operation it is for
      When the output checks of the operation "pay" are written with these rule trees:
        """
        [
         {"rule":"share-at-most-total","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","max":{"kind":"ref","ref":"input.total"}},"assumes":[]},
         {"rule":"ways-at-least-one","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","min":{"kind":"value","value":-5}},"assumes":[{"on":"input.ways","max":12}]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!CART_STATUS_VALUES.includes(output.status)) {",
         "    broken.push('status is not a CartStatus state');",
         "  }",
         "  if (!(output.share <= input.total)) {",
         "    broken.push('rule share-at-most-total: For any call to split bill, the resulting share is at most the total.');",
         "  }",
         "  if (!(output.share >= -5)) {",
         "    broken.push('rule ways-at-least-one: For any call to split bill where the ways is at most 12, the resulting share is at least -0.05.');",
         "  }"
        ]
        """

    Scenario: a text field the operation changes, and an int output field
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Note","fields":[{"name":"body","type":{"kind":"scalar","scalar":"text"}}],"access":"public"}
         ],
         "operations": [
          {"kind":"operation","name":"edit","on":"Note","input":[{"name":"words","type":{"kind":"scalar","scalar":"int"}}],"changes":["body"],"output":[{"name":"count","type":{"kind":"scalar","scalar":"int"}}],"access":"public"}
         ],
         "functions": [], "types": []}
        """
      When the output checks of the operation "edit" are written with these rule trees:
        """
        []
        """
      Then the lines are:
        """
        [
         "  if (output.body.length > MAX_TEXT) {",
         "    broken.push('body is too long');",
         "  }",
         "  if (!isInt(output.count)) {",
         "    broken.push('count is not an int');",
         "  }"
        ]
        """

    Scenario: fields the operation changes that have limits of their own
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Loan","fields":[{"name":"note","type":{"kind":"scalar","scalar":"text"},"limit":20000},{"name":"lateFee","type":{"kind":"scalar","scalar":"money"},"limit":9007199254740991},{"name":"days","type":{"kind":"scalar","scalar":"int"},"limit":2000000000000000},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"public","closed":["lateFee"]}
         ],
         "operations": [
          {"kind":"operation","name":"giveBack","on":"Loan","input":[{"name":"daysKept","type":{"kind":"scalar","scalar":"int"}}],"changes":["lateFee","days","note","deposit"],"output":[{"name":"kept","type":{"kind":"scalar","scalar":"int"}}],"access":"public"}
         ],
         "functions": [], "types": []}
        """
      When the output checks of the operation "giveBack" are written with these rule trees:
        """
        []
        """
      Then the lines are:
        """
        [
         "  if (!isWithin(output.lateFee, 9007199254740991)) {",
         "    broken.push('lateFee is not money');",
         "  }",
         "  if (!isWithin(output.days, 2000000000000000)) {",
         "    broken.push('days is not an int');",
         "  }",
         "  if (output.note.length > 20000) {",
         "    broken.push('note is too long');",
         "  }",
         "  if (!isMoney(output.deposit)) {",
         "    broken.push('deposit is not money');",
         "  }",
         "  if (!isInt(output.kept)) {",
         "    broken.push('kept is not an int');",
         "  }"
        ]
        """

  @id:assumed-condition
  Rule: An assumption's condition is the path it is on, " >= " and its bound for its min when it has a min, and the path it is on, " <= " and its bound for its max when it has a max, separated by " && "; with no ref, a bound is the amount as JavaScript's String writes it; with a ref, a bound is the ref, then nothing when the amount is zero, " + " and the amount when it is above zero, or " - " and the amount with its minus sign left off when it is below zero

    Scenario Outline: the condition of an assumption
      When the condition of the assumption <assumption> is written
      Then the condition is "<condition>"

      Examples:
        | assumption                                                                 | condition                                                       |
        | {"on": "input.percent", "min": 0, "max": 100}                              | input.percent >= 0 && input.percent <= 100                      |
        | {"on": "input.cart.total", "min": -150}                                    | input.cart.total >= -150                                        |
        | {"on": "input.ways", "max": 12}                                            | input.ways <= 12                                                |
        | {"on": "input.daysKept", "ref": "input.loan.days", "max": 180143985094819} | input.daysKept <= input.loan.days + 180143985094819             |
        | {"on": "input.x", "ref": "input.y", "min": -5, "max": 0}                   | input.x >= input.y - 5 && input.x <= input.y                    |
        | {"on": "input.x", "ref": "input.y", "min": 0}                              | input.x >= input.y                                              |
        | {"on": "input.x", "ref": "input.y", "min": 3, "max": -999999999999999}     | input.x >= input.y + 3 && input.x <= input.y - 999999999999999  |
        | {"on": "input.x", "max": -999999999999999}                                 | input.x <= -999999999999999                                     |

  @id:assumption-checks
  Rule: An operation's assumption checks are, for each assumption of each rule tree in order, three lines: "  if (!(", its condition, ")) {"; "    unmet.push(", the assumption described for the operation and quoted, ");"; and "  }"; an assumption whose condition is the same as an earlier one's is left out

    Scenario: an assumption that two trees share is checked once
      When the assumption checks of the operation "applyCoupon" are written with these rule trees:
        """
        [
         {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100}]},
         {"rule":"percent-off","operation":"applyCoupon","assumes":[{"on":"input.percent","min":0,"max":100}]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!(input.cart.total >= 0)) {",
         "    unmet.push('the cart\\'s total before is at least 0.00');",
         "  }",
         "  if (!(input.percent >= 0 && input.percent <= 100)) {",
         "    unmet.push('the percent is at least 0 and at most 100');",
         "  }"
        ]
        """

    Scenario: an assumption with only a maximum
      When the assumption checks of the operation "splitBill" are written with these rule trees:
        """
        [
         {"rule":"share-at-most-total","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","max":{"kind":"ref","ref":"input.total"}},"assumes":[]},
         {"rule":"ways-at-least-one","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","min":{"kind":"value","value":-5}},"assumes":[{"on":"input.ways","max":12}]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!(input.ways <= 12)) {",
         "    unmet.push('the ways is at most 12');",
         "  }"
        ]
        """

    Scenario: an assumption that bounds one input by another
      When the assumption checks of the operation "splitBill" are written with these rule trees:
        """
        [
         {"rule":"ways-within-total","operation":"splitBill","assumes":[{"on":"input.ways","min":1},{"on":"input.ways","ref":"input.total","max":0}]},
         {"rule":"ways-at-most-total","operation":"splitBill","assumes":[{"on":"input.ways","ref":"input.total","max":0},{"on":"input.ways","max":0}]}
        ]
        """
      Then the lines are:
        """
        [
         "  if (!(input.ways >= 1)) {",
         "    unmet.push('the ways is at least 1');",
         "  }",
         "  if (!(input.ways <= input.total)) {",
         "    unmet.push('the ways is at most the total');",
         "  }",
         "  if (!(input.ways <= 0)) {",
         "    unmet.push('the ways is at most 0');",
         "  }"
        ]
        """

    Scenario: no trees, no checks
      When the assumption checks of the operation "pay" are written with no rule trees
      Then the lines are:
        """
        []
        """

  @id:operation-codec
  Rule: An operation's codec lines are, in order: "export function decode", its name in Pascal case, "Request(body: JsonValue | undefined, problems: string[]): ", its request type, " | undefined {"; "  const source = readObject(body, problems);"; "  onlyKeys(source, [", its input field names quoted and separated by ", ", "], problems);"; for each input field, "  const ", its name, " = ", the call that reads it from "source" as sent, and ";"; "  if (", the conditions that each input field is undefined and "problems.length > 0", separated by " || ", ") {"; "    return undefined;"; "  }"; "  return { ", the input field names separated by ", ", " };"; "}"; an empty line; "/** The preconditions of ", its name, "'s rules (their Assumes: lines) that the input does not meet. */"; "export function unmet", its name in Pascal case, "Assumptions(", the input's parameter name, ": ", its input type, "): readonly string[] {"; "  const unmet: string[] = [];"; its assumption checks; "  return unmet;"; "}"; an empty line; "/** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */"; "export function broken", its name in Pascal case, "Invariants(", the input's parameter name, ": ", its input type, ", ", the output's parameter name, ": ", its output type, "): readonly string[] {"; "  const broken: string[] = [];"; its output checks; "  return broken;"; "}"; and an empty line; the input's parameter name is "input" when one of the checks that follow it has "input." in it, and "_input" otherwise; the output's parameter name is "output" when one of its output checks has "output." in it, and "_output" otherwise

    Scenario: an operation whose checks read its input
      When the codec lines of the operation "applyCoupon" are written with these rule trees:
        """
        [
         {"rule":"discount-never-negative","operation":"applyCoupon","pattern":{"kind":"bounds","on":"output.total","min":{"kind":"value","value":0},"max":{"kind":"ref","ref":"input.cart.total"}},"assumes":[{"on":"input.cart.total","min":0},{"on":"input.percent","min":0,"max":100}]},
         {"rule":"percent-off","operation":"applyCoupon","assumes":[{"on":"input.percent","min":0,"max":100}]}
        ]
        """
      Then the lines are:
        """
        [
         "export function decodeApplyCouponRequest(body: JsonValue | undefined, problems: string[]): ApplyCouponRequest | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['percent'], problems);",
         "  const percent = readInt(source, 'percent', problems);",
         "  if (percent === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { percent };",
         "}",
         "",
         "/** The preconditions of applyCoupon's rules (their Assumes: lines) that the input does not meet. */",
         "export function unmetApplyCouponAssumptions(input: ApplyCouponInput): readonly string[] {",
         "  const unmet: string[] = [];",
         "  if (!(input.cart.total >= 0)) {",
         "    unmet.push('the cart\\'s total before is at least 0.00');",
         "  }",
         "  if (!(input.percent >= 0 && input.percent <= 100)) {",
         "    unmet.push('the percent is at least 0 and at most 100');",
         "  }",
         "  return unmet;",
         "}",
         "",
         "/** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */",
         "export function brokenApplyCouponInvariants(input: ApplyCouponInput, output: ApplyCouponOutput): readonly string[] {",
         "  const broken: string[] = [];",
         "  if (!isMoney(output.total)) {",
         "    broken.push('total is not money');",
         "  }",
         "  if (!(output.total >= 0 && output.total <= input.cart.total)) {",
         "    broken.push('rule discount-never-negative: For any call to apply coupon where the cart\\'s total before is at least 0.00, and the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart\\'s total before.');",
         "  }",
         "  return broken;",
         "}",
         ""
        ]
        """

    Scenario: an operation with no input fields whose checks do not read its input
      When the codec lines of the operation "pay" are written with these rule trees:
        """
        [
         {"rule":"pay-once","operation":"pay","pattern":{"kind":"idempotent"},"assumes":[]}
        ]
        """
      Then the lines are:
        """
        [
         "export function decodePayRequest(body: JsonValue | undefined, problems: string[]): PayRequest | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, [], problems);",
         "  if (problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return {  };",
         "}",
         "",
         "/** The preconditions of pay's rules (their Assumes: lines) that the input does not meet. */",
         "export function unmetPayAssumptions(_input: PayInput): readonly string[] {",
         "  const unmet: string[] = [];",
         "  return unmet;",
         "}",
         "",
         "/** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */",
         "export function brokenPayInvariants(_input: PayInput, output: PayOutput): readonly string[] {",
         "  const broken: string[] = [];",
         "  if (!CART_STATUS_VALUES.includes(output.status)) {",
         "    broken.push('status is not a CartStatus state');",
         "  }",
         "  return broken;",
         "}",
         ""
        ]
        """

    Scenario: an operation whose checks read neither its input nor its output
      Given this shape:
        """
        {"machines": [], "entities": [],
         "operations": [
          {"kind":"operation","name":"greet","input":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"changes":[],"output":[{"name":"message","type":{"kind":"scalar","scalar":"text"}}],"access":"public"}
         ],
         "functions": [], "types": []}
        """
      When the codec lines of the operation "greet" are written with these rule trees:
        """
        []
        """
      Then the lines are:
        """
        [
         "export function decodeGreetRequest(body: JsonValue | undefined, problems: string[]): GreetRequest | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['name'], problems);",
         "  const name = readText(source, 'name', problems);",
         "  if (name === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { name };",
         "}",
         "",
         "/** The preconditions of greet's rules (their Assumes: lines) that the input does not meet. */",
         "export function unmetGreetAssumptions(_input: GreetInput): readonly string[] {",
         "  const unmet: string[] = [];",
         "  return unmet;",
         "}",
         "",
         "/** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */",
         "export function brokenGreetInvariants(_input: GreetInput, _output: GreetOutput): readonly string[] {",
         "  const broken: string[] = [];",
         "  return broken;",
         "}",
         ""
        ]
        """

    Scenario: only the invariants read the input
      When the codec lines of the operation "splitBill" are written with these rule trees:
        """
        [
         {"rule":"share-at-most-total","operation":"splitBill","pattern":{"kind":"bounds","on":"output.share","max":{"kind":"ref","ref":"input.total"}},"assumes":[]}
        ]
        """
      Then the lines are:
        """
        [
         "export function decodeSplitBillRequest(body: JsonValue | undefined, problems: string[]): SplitBillRequest | undefined {",
         "  const source = readObject(body, problems);",
         "  onlyKeys(source, ['total', 'ways'], problems);",
         "  const total = readMoney(source, 'total', problems);",
         "  const ways = readInt(source, 'ways', problems);",
         "  if (total === undefined || ways === undefined || problems.length > 0) {",
         "    return undefined;",
         "  }",
         "  return { total, ways };",
         "}",
         "",
         "/** The preconditions of splitBill's rules (their Assumes: lines) that the input does not meet. */",
         "export function unmetSplitBillAssumptions(_input: SplitBillInput): readonly string[] {",
         "  const unmet: string[] = [];",
         "  return unmet;",
         "}",
         "",
         "/** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */",
         "export function brokenSplitBillInvariants(input: SplitBillInput, output: SplitBillOutput): readonly string[] {",
         "  const broken: string[] = [];",
         "  if (!isMoney(output.share)) {",
         "    broken.push('share is not money');",
         "  }",
         "  if (!(output.share <= input.total)) {",
         "    broken.push('rule share-at-most-total: For any call to split bill, the resulting share is at most the total.');",
         "  }",
         "  return broken;",
         "}",
         ""
        ]
        """

  @id:words-in
  Rule: The names found in a text are those of the names given that occur in its code as a whole word, in the order the names are given: a name occurs as a whole word when it is not empty and the code has it somewhere with no ASCII letter, digit or underscore just before or just after it; the text's code is the text with its comments and quoted texts passed over, reading from the start: a comment runs from // to the end of its line, or from /* to the next */; a quoted text runs from a single or double quote to the next quote of the same kind, and inside it a backslash and the character after it are passed over together; a quote inside a comment, and // or /* inside a quoted text, starts nothing; anything passed over separates words, so it counts as neither a letter, nor a digit, nor an underscore

    Scenario Outline: finding names in a text: <case>
      When the names <names> are looked for in "<text>"
      Then the names found are <found>

      Examples:
        | case                                                            | names                                  | text                                               | found                  |
        | names that occur as whole words, in the order given             | ["flag","readText","rowId"]            | const id = rowId(row); const note = readText(row); | ["readText","rowId"]   |
        | a name that is only part of a longer word                       | ["STATUS_VALUES","CART_STATUS_VALUES"] | if (!CART_STATUS_VALUES.includes(x))               | ["CART_STATUS_VALUES"] |
        | a name found as a whole word after being found as part of one   | ["Money"]                              | type Moneys = number; const a: Money = 1;          | ["Money"]              |
        | a name that is the whole text                                   | ["isWhole"]                            | isWhole                                            | ["isWhole"]            |
        | an underscore or a digit next to a name makes it part of a word | ["Cart","CartFields"]                  | record: Cart_x, fields: CartFields2                | []                     |
        | a dot or a semicolon next to a name does not                    | ["Cart"]                               | x.Cart;                                            | ["Cart"]               |
        | a letter outside A to Z does not either                         | ["Cart"]                               | éCartß                                             | ["Cart"]               |
        | an empty name is never found                                    | ["","x"]                               | x                                                  | ["x"]                  |
        | nothing is found in an empty text                               | ["Row"]                                |                                                    | []                     |
        | a name only inside quoted text is not found                     | ["broken","TodoStatus"]                | broken.push('status is not a TodoStatus state');   | ["broken"]             |
        | a name only inside a comment is not found                       | ["Todo","rowId"]                       | /** A stored Todo's row */ const id = rowId(row);  | ["rowId"]              |
        | a comment or a quote ends where it ends                         | ["Cart","Money"]                       | 'Cart'Money/* x */Cart                             | ["Cart","Money"]       |

    Scenario: comments and quoted texts over several lines
      When the names ["Todo", "Money", "rowId", "TodoStatus", "Notice"] are looked for in:
        """
        // A Todo's id, read from its 'row'
        const id = rowId(row);
        const note = 'it\'s a Todo, not Money';
        broken.push("a \"TodoStatus\" state");
        const m: Money = 1; // Notice
        """
      Then the names found are ["Money", "rowId"]

    Scenario: a quote that is never closed hides the rest of the text
      When the names ["Todo", "Money"] are looked for in:
        """
        const m: Money = 'unclosed Todo
        """
      Then the names found are ["Money"]

  @id:codec-file
  Rule: A codec file is the header of a file generated from "the shape file and the rule trees"; "import type { ", the runtime types its body uses, separated by ", ", and " } from '@pickle/runtime';" when it uses any; "import { ", the runtime names its body uses, separated by ", ", and " } from '@pickle/runtime';" when it uses any; "import type { ", the type names its body uses, separated by ", ", and " } from '../types/index.ts';" when it uses any; "import { ", the values constants its body uses, separated by ", ", and " } from '../types/index.ts';" when it uses any; an empty line; and its body; all joined by line breaks, with the white space at the end replaced by one line break. Its body is the codec lines of each entity, then the codec lines of each operation with the rule trees for that operation, joined by line breaks. The names its body uses are those of this list that are found in it, each once, where it first comes in the list: for the runtime types, JsonValue and Row; for the runtime, MAX_TEXT, flag, isInt, isMoney, isWithin, onlyKeys, readBool, readEnum, readFlag, readInt, readMoney, readObject, readText and rowId; for the types, "Money", each machine's type name, each entity's name in Pascal case and its fields type, and each operation's input, output and request types; and for the values, each machine's values constant

    Scenario: the codec file of a service
      When the codec file is written with the rule trees
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file and the rule trees. Do not edit: change the shape file and the rule trees instead.

        import type { JsonValue, Row } from '@pickle/runtime';
        import { flag, isMoney, onlyKeys, readBool, readEnum, readFlag, readInt, readMoney, readObject, readText, rowId } from '@pickle/runtime';
        import type { Cart, CartFields, LineItem, LineItemFields, ApplyCouponInput, ApplyCouponOutput, ApplyCouponRequest, PayInput, PayOutput, PayRequest, SplitBillInput, SplitBillOutput, SplitBillRequest } from '../types/index.ts';
        import { CART_STATUS_VALUES } from '../types/index.ts';

        /** A stored Cart, read back and checked. */
        export function decodeCartRow(row: Row, problems: string[]): Cart | undefined {
          const id = rowId(row);
          const total = readMoney(row, 'total', problems);
          const status = readEnum(row, 'status', CART_STATUS_VALUES, problems);
          const note = readText(row, 'note', problems);
          const gift = readFlag(row, 'gift', problems);
          if (id === undefined || total === undefined || status === undefined || note === undefined || gift === undefined) {
            return undefined;
          }
          return { id, total, status, note, gift };
        }

        export function cartRow(fields: CartFields): Row {
          return { total: fields.total, status: fields.status, note: fields.note, gift: flag(fields.gift) };
        }

        export function cartFields(record: Cart): CartFields {
          return { total: record.total, status: record.status, note: record.note, gift: record.gift };
        }

        /** The body of a request that creates a Cart. status starts as 'open' */
        export function decodeCartCreate(body: JsonValue | undefined, problems: string[]): CartFields | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, ['total', 'note', 'gift'], problems);
          const total = readMoney(source, 'total', problems);
          const note = readText(source, 'note', problems);
          const gift = readBool(source, 'gift', problems);
          if (total === undefined || note === undefined || gift === undefined || problems.length > 0) {
            return undefined;
          }
          return { total, status: 'open', note, gift };
        }

        /** A stored line_item, read back and checked. */
        export function decodeLineItemRow(row: Row, problems: string[]): LineItem | undefined {
          const id = rowId(row);
          const qty = readInt(row, 'qty', problems);
          if (id === undefined || qty === undefined) {
            return undefined;
          }
          return { id, qty };
        }

        export function lineItemRow(fields: LineItemFields): Row {
          return { qty: fields.qty };
        }

        export function lineItemFields(record: LineItem): LineItemFields {
          return { qty: record.qty };
        }

        /** The body of a request that creates a line_item.  */
        export function decodeLineItemCreate(body: JsonValue | undefined, problems: string[]): LineItemFields | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, ['qty'], problems);
          const qty = readInt(source, 'qty', problems);
          if (qty === undefined || problems.length > 0) {
            return undefined;
          }
          return { qty };
        }

        export function decodeApplyCouponRequest(body: JsonValue | undefined, problems: string[]): ApplyCouponRequest | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, ['percent'], problems);
          const percent = readInt(source, 'percent', problems);
          if (percent === undefined || problems.length > 0) {
            return undefined;
          }
          return { percent };
        }

        /** The preconditions of applyCoupon's rules (their Assumes: lines) that the input does not meet. */
        export function unmetApplyCouponAssumptions(input: ApplyCouponInput): readonly string[] {
          const unmet: string[] = [];
          if (!(input.cart.total >= 0)) {
            unmet.push('the cart\'s total before is at least 0.00');
          }
          if (!(input.percent >= 0 && input.percent <= 100)) {
            unmet.push('the percent is at least 0 and at most 100');
          }
          return unmet;
        }

        /** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */
        export function brokenApplyCouponInvariants(input: ApplyCouponInput, output: ApplyCouponOutput): readonly string[] {
          const broken: string[] = [];
          if (!isMoney(output.total)) {
            broken.push('total is not money');
          }
          if (!(output.total >= 0 && output.total <= input.cart.total)) {
            broken.push('rule discount-never-negative: For any call to apply coupon where the cart\'s total before is at least 0.00, and the percent is at least 0 and at most 100, the total after is at least 0.00 and at most the cart\'s total before.');
          }
          return broken;
        }

        export function decodePayRequest(body: JsonValue | undefined, problems: string[]): PayRequest | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, [], problems);
          if (problems.length > 0) {
            return undefined;
          }
          return {  };
        }

        /** The preconditions of pay's rules (their Assumes: lines) that the input does not meet. */
        export function unmetPayAssumptions(_input: PayInput): readonly string[] {
          const unmet: string[] = [];
          return unmet;
        }

        /** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */
        export function brokenPayInvariants(_input: PayInput, output: PayOutput): readonly string[] {
          const broken: string[] = [];
          if (!CART_STATUS_VALUES.includes(output.status)) {
            broken.push('status is not a CartStatus state');
          }
          return broken;
        }

        export function decodeSplitBillRequest(body: JsonValue | undefined, problems: string[]): SplitBillRequest | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, ['total', 'ways'], problems);
          const total = readMoney(source, 'total', problems);
          const ways = readInt(source, 'ways', problems);
          if (total === undefined || ways === undefined || problems.length > 0) {
            return undefined;
          }
          return { total, ways };
        }

        /** The preconditions of splitBill's rules (their Assumes: lines) that the input does not meet. */
        export function unmetSplitBillAssumptions(input: SplitBillInput): readonly string[] {
          const unmet: string[] = [];
          if (!(input.ways <= 12)) {
            unmet.push('the ways is at most 12');
          }
          return unmet;
        }

        /** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */
        export function brokenSplitBillInvariants(input: SplitBillInput, output: SplitBillOutput): readonly string[] {
          const broken: string[] = [];
          if (!isMoney(output.share)) {
            broken.push('share is not money');
          }
          if (!(output.share <= input.total)) {
            broken.push('rule share-at-most-total: For any call to split bill, the resulting share is at most the total.');
          }
          if (!(output.share >= -5)) {
            broken.push('rule ways-at-least-one: For any call to split bill where the ways is at most 12, the resulting share is at least -0.05.');
          }
          return broken;
        }
        """

    Scenario: a service with one operation and no rule trees
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[{"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"}],"functions":[],"types":[]}
        """
      When the codec file is written with no rule trees
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file and the rule trees. Do not edit: change the shape file and the rule trees instead.

        import type { JsonValue } from '@pickle/runtime';
        import { isMoney, onlyKeys, readInt, readMoney, readObject } from '@pickle/runtime';
        import type { SplitBillInput, SplitBillOutput, SplitBillRequest } from '../types/index.ts';

        export function decodeSplitBillRequest(body: JsonValue | undefined, problems: string[]): SplitBillRequest | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, ['total', 'ways'], problems);
          const total = readMoney(source, 'total', problems);
          const ways = readInt(source, 'ways', problems);
          if (total === undefined || ways === undefined || problems.length > 0) {
            return undefined;
          }
          return { total, ways };
        }

        /** The preconditions of splitBill's rules (their Assumes: lines) that the input does not meet. */
        export function unmetSplitBillAssumptions(_input: SplitBillInput): readonly string[] {
          const unmet: string[] = [];
          return unmet;
        }

        /** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */
        export function brokenSplitBillInvariants(_input: SplitBillInput, output: SplitBillOutput): readonly string[] {
          const broken: string[] = [];
          if (!isMoney(output.share)) {
            broken.push('share is not money');
          }
          return broken;
        }
        """

    Scenario: a service whose fields have limits of their own
      Given this shape:
        """
        {"machines":[],"entities":[{"name":"Box","fields":[{"name":"cash","type":{"kind":"scalar","scalar":"money"},"limit":9007199254740991},{"name":"label","type":{"kind":"scalar","scalar":"text"},"limit":20000}],"access":"public"}],"operations":[{"kind":"operation","name":"fill","on":"Box","input":[],"changes":["cash","label"],"output":[],"access":"public"}],"functions":[],"types":[]}
        """
      When the codec file is written with no rule trees
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file and the rule trees. Do not edit: change the shape file and the rule trees instead.

        import type { JsonValue, Row } from '@pickle/runtime';
        import { isWithin, onlyKeys, readMoney, readObject, readText, rowId } from '@pickle/runtime';
        import type { Box, BoxFields, FillInput, FillOutput, FillRequest } from '../types/index.ts';

        /** A stored Box, read back and checked. */
        export function decodeBoxRow(row: Row, problems: string[]): Box | undefined {
          const id = rowId(row);
          const cash = readMoney(row, 'cash', problems, 9007199254740991);
          const label = readText(row, 'label', problems, 20000);
          if (id === undefined || cash === undefined || label === undefined) {
            return undefined;
          }
          return { id, cash, label };
        }

        export function boxRow(fields: BoxFields): Row {
          return { cash: fields.cash, label: fields.label };
        }

        export function boxFields(record: Box): BoxFields {
          return { cash: record.cash, label: record.label };
        }

        /** The body of a request that creates a Box.  */
        export function decodeBoxCreate(body: JsonValue | undefined, problems: string[]): BoxFields | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, ['cash', 'label'], problems);
          const cash = readMoney(source, 'cash', problems, 9007199254740991);
          const label = readText(source, 'label', problems, 20000);
          if (cash === undefined || label === undefined || problems.length > 0) {
            return undefined;
          }
          return { cash, label };
        }

        export function decodeFillRequest(body: JsonValue | undefined, problems: string[]): FillRequest | undefined {
          const source = readObject(body, problems);
          onlyKeys(source, [], problems);
          if (problems.length > 0) {
            return undefined;
          }
          return {  };
        }

        /** The preconditions of fill's rules (their Assumes: lines) that the input does not meet. */
        export function unmetFillAssumptions(_input: FillInput): readonly string[] {
          const unmet: string[] = [];
          return unmet;
        }

        /** Invariants checked on every result before it is stored: declared types, and the rules' bounds. */
        export function brokenFillInvariants(_input: FillInput, output: FillOutput): readonly string[] {
          const broken: string[] = [];
          if (!isWithin(output.cash, 9007199254740991)) {
            broken.push('cash is not money');
          }
          if (output.label.length > 20000) {
            broken.push('label is too long');
          }
          return broken;
        }
        """
