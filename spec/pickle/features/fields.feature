Feature: What a new record may be given
  A service's shape file may say, under fields, what a new record may be given in the body of the
  request that creates it: Tool.deposit: {default: 0, atLeast: 0} says that a new Tool's deposit is
  0 when the body leaves it out, and that the service refuses a deposit below 0. A whole number or
  money field may give default, atLeast and atMost; a text field default, and blank: false when it
  must not be blank; and a bool field default. The service checks only the body that creates a
  record, and the result of an operation is not checked yet, so a field whose new value is checked
  cannot be one that an operation changes. A whole number, money or text field may also give limit,
  its own limit in place of its type's, higher or lower: Tool.deposit: {limit: 9007199254740991}
  lets a deposit be any whole number of cents JavaScript holds exactly, for a table that already
  holds such values, and Member.name: {limit: 80} holds a name to the 80 characters of its column.
  A limit is not a check on what a new record is given but its type's bound, which the service holds
  to wherever it reads or returns the field, so a field that operations change may give one, and
  so may a field that only operations change. Pickle reads fields against the shape's entities and
  operations, gives each entity its settings and each field its limit, and reports in plain words
  what cannot work. The service's codec and contract are then written from them.

  A library's declared records may give limit too, for a field that is an int or money, and
  nothing else, since no request creates them: Reading.at: {limit: 9007199254740991} lets a
  reading's time be a count of microseconds, which is past an int's limit, and a lower one holds
  it closer to zero. Property checks and
  scenario calls then hold the field to that limit.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Shapes, entities, settings, problems and other values are written as JSON; an entity's
  settings are null when it has none. Unless a scenario says otherwise, the shape has the machine
  LoanStatus; the entities Member, with a name, an email and whether it is active; Tool, with a
  name, a deposit, a number of copies and an owner, which links to a Member; and Loan, which links
  to a Member in its field member, and has a number of days, a fee, which allow closes, and a
  status (LoanStatus). Its operations are extend and stretch on Loan, which change its days;
  giveBack on Loan, which changes its status and its fee; rename on Member, which changes its name;
  and ping, which acts on no entity. It declares the record Reading, with a time at, an int; a cost,
  money, which may be left out; a label, text; tags, a list of ints; and a level, which is a Mood;
  and the enum Mood.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"LoanStatus","states":["out","returned"],"initial":"out","transitions":[{"from":"out","to":"returned"}],"requires":[]}
       ],
       "entities": [
        {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"email","type":{"kind":"scalar","scalar":"text"}},{"name":"active","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
        {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated"},
        {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated","closed":["fee"]}
       ],
       "operations": [
        {"kind":"operation","name":"extend","on":"Loan","input":[],"changes":["days"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"giveBack","on":"Loan","input":[],"changes":["status","fee"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"rename","on":"Member","input":[],"changes":["name"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"stretch","on":"Loan","input":[],"changes":["days"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"ping","input":[],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"access":"public"}
       ],
       "functions": [],
       "types": [
        {"kind":"record","name":"Reading","fields":[{"name":"at","type":{"kind":"scalar","scalar":"int"},"optional":false},{"name":"cost","type":{"kind":"scalar","scalar":"money"},"optional":true},{"name":"label","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"tags","type":{"kind":"list","of":{"kind":"scalar","scalar":"int"}},"optional":false},{"name":"level","type":{"kind":"named","name":"Mood"},"optional":false}]},
        {"kind":"enum","name":"Mood","values":["calm","cross"]}
       ]}
      """

  @id:fields-map
  Rule: fields maps names to settings, and fields left out or null sets nothing; fields that is not a mapping is a bad-field-map problem with the message '"fields" must map fields to what a new record may be given, such as Tool.deposit: {default: 0, atLeast: 0}.', and sets nothing; a name is an entity's name, a dot, and the name of one of that entity's fields, or a declared record's name, a dot, and the name of one of that record's fields, which is the field it sets; any other name is an unknown-setting problem with the message '"fields" names "', the name, '", which is not a field such as Tool.deposit.', and sets nothing

    Scenario Outline: reading what fields maps
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity Tool has the settings <tool>

      Examples:
        | fields                                                              | tool                                                                    | problems |
        | null                                                                | null                                                                    | []       |
        | {}                                                                  | null                                                                    | []       |
        | {"Tool.deposit": {"default": 0}}                                    | [{"field": "deposit", "start": 0}]                                      | []       |
        | {"Tool.copies": {"atLeast": 1}, "Tool.deposit": {"default": 500}}   | [{"field": "deposit", "start": 500}, {"field": "copies", "atLeast": 1}] | []       |
        | ["Tool.deposit"]                                                    | null                                                                    | [{"severity": "error", "code": "bad-field-map", "message": "\"fields\" must map fields to what a new record may be given, such as Tool.deposit: {default: 0, atLeast: 0}."}] |
        | "Tool.deposit"                                                      | null                                                                    | [{"severity": "error", "code": "bad-field-map", "message": "\"fields\" must map fields to what a new record may be given, such as Tool.deposit: {default: 0, atLeast: 0}."}] |
        | 3                                                                   | null                                                                    | [{"severity": "error", "code": "bad-field-map", "message": "\"fields\" must map fields to what a new record may be given, such as Tool.deposit: {default: 0, atLeast: 0}."}] |
        | {"Ghost.name": {"default": "x"}}                                    | null                                                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Ghost.name\", which is not a field such as Tool.deposit."}] |
        | {"Tool": {"default": 0}, "Tool.deposit": {"atLeast": 0}}            | [{"field": "deposit", "atLeast": 0}]                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Tool\", which is not a field such as Tool.deposit."}] |
        | {"tool.deposit": {"default": 0}}                                    | null                                                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"tool.deposit\", which is not a field such as Tool.deposit."}] |
        | {"Tool.deposit.cents": {"default": 0}}                              | null                                                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Tool.deposit.cents\", which is not a field such as Tool.deposit."}] |
        | {"Tool.ghost": {}, "Member.ghost": 4}                               | null                                                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Tool.ghost\", which is not a field such as Tool.deposit."}, {"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Member.ghost\", which is not a field such as Tool.deposit."}] |
        | {"Mood.calm": {"limit": 9007199254740991}}                          | null                                                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Mood.calm\", which is not a field such as Tool.deposit."}] |
        | {"Reading.ghost": {"limit": 9007199254740991}}                      | null                                                                    | [{"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Reading.ghost\", which is not a field such as Tool.deposit."}] |

  @id:unsettable-field
  Rule: A name whose field is an entity's machine field or link is an unsettable-field problem, and so is a name whose field the entity's closed list names, unless what fields maps it to is a mapping whose only key is limit; this problem comes in place of any other problem with what fields maps the name to, and sets nothing; its message is '"fields" names ', the name, ', ' and then, for a machine field, 'a machine field; a new ', the entity's name, ' starts in the initial state of its machine.'; for a link, 'a link, which has no default and no checks.'; and for a field the closed list names, 'which allow closes; a new ', the entity's name, ' starts with its zero, and only operations change it, so it may give only limit.'

    Scenario Outline: a field a new record is not given in the body
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings null
      And the field <field> of the entity <entity> has the limit <limit>

      Examples:
        | fields                                                     | entity | field  | limit            | problems |
        | {"Loan.status": {"default": "out"}}                        | Loan   | status | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.status, a machine field; a new Loan starts in the initial state of its machine."}] |
        | {"Loan.status": {"limit": 9007199254740991}}               | Loan   | status | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.status, a machine field; a new Loan starts in the initial state of its machine."}] |
        | {"Loan.member": {"atLeast": 1}}                            | Loan   | member | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.member, a link, which has no default and no checks."}] |
        | {"Loan.member": {"limit": 9007199254740991}}               | Loan   | member | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.member, a link, which has no default and no checks."}] |
        | {"Tool.owner": "anyone"}                                   | Tool   | owner  | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Tool.owner, a link, which has no default and no checks."}] |
        | {"Loan.fee": {"default": 0}}                               | Loan   | fee    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it, so it may give only limit."}] |
        | {"Loan.fee": {}}                                           | Loan   | fee    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it, so it may give only limit."}] |
        | {"Loan.fee": {"limit": 9007199254740991, "default": 0}}    | Loan   | fee    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it, so it may give only limit."}] |
        | {"Loan.fee": {"limit": 9999999999999, "atLeast": 0}}       | Loan   | fee    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it, so it may give only limit."}] |
        | {"Loan.fee": 9007199254740991}                             | Loan   | fee    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it, so it may give only limit."}] |
        | {"Loan.fee": {"limit": 9007199254740991}}                  | Loan   | fee    | 9007199254740991 | [] |
        | {"Loan.fee": {"limit": 10000000000000}}                    | Loan   | fee    | 10000000000000   | [] |
        | {"Loan.fee": {"limit": 9999999999999}}                     | Loan   | fee    | 9999999999999    | [] |
        | {"Loan.fee": {"limit": 500}}                               | Loan   | fee    | 500              | [] |
        | {"Loan.fee": {"limit": null}}                              | Loan   | fee    | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Loan.fee\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than its limit, or 9999999999999 when it gives none."}] |

  @id:record-field
  Rule: A name whose field is a declared record's is read only for its limit: when what fields maps it to is not a mapping whose only key is limit, it is an unsettable-field problem with the message '"fields" names ', the name, ', a field of the type ', the record's name, ', which may give only limit.'; otherwise, when the field's type is neither an int nor money, it is a bad-setting problem with the message '"fields.', the name, '" names a field that is neither an int nor money, so it has no limit.'; otherwise, when the limit is not a whole number from 1 to 9007199254740991, it is a bad-setting problem with the message '"fields.', the name, '" may give limit, a whole number from 1 to 9007199254740991.'; each of these sets nothing; otherwise the record's field has that limit as its limit; the record's other fields, and the entities, are left as they are

    Scenario Outline: a declared record's field takes only a limit
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the field <field> of the type Reading has the limit <limit>

      Examples:
        | fields                                                    | field | limit            | problems |
        | {"Reading.at": {"limit": 9007199254740991}}               | at    | 9007199254740991 | [] |
        | {"Reading.at": {"limit": 1000000000000000}}               | at    | 1000000000000000 | [] |
        | {"Reading.at": {"limit": 999999999999999}}                | at    | 999999999999999  | [] |
        | {"Reading.at": {"limit": 1}}                              | at    | 1                | [] |
        | {"Reading.at": {"limit": 0}}                              | at    | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.at\" may give limit, a whole number from 1 to 9007199254740991."}] |
        | {"Reading.at": {"limit": 9007199254740992}}               | at    | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.at\" may give limit, a whole number from 1 to 9007199254740991."}] |
        | {"Reading.at": {"limit": "9007199254740991"}}             | at    | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.at\" may give limit, a whole number from 1 to 9007199254740991."}] |
        | {"Reading.at": {"limit": null}}                           | at    | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.at\" may give limit, a whole number from 1 to 9007199254740991."}] |
        | {"Reading.at": {"default": 0}}                            | at    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Reading.at, a field of the type Reading, which may give only limit."}] |
        | {"Reading.at": {"limit": 9007199254740991, "atLeast": 0}} | at    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Reading.at, a field of the type Reading, which may give only limit."}] |
        | {"Reading.at": {}}                                        | at    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Reading.at, a field of the type Reading, which may give only limit."}] |
        | {"Reading.at": 9007199254740991}                          | at    | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Reading.at, a field of the type Reading, which may give only limit."}] |
        | {"Reading.cost": {"limit": 10000000000000}}               | cost  | 10000000000000   | [] |
        | {"Reading.cost": {"limit": 999999999999999}}              | cost  | 999999999999999  | [] |
        | {"Reading.cost": {"limit": 9007199254740991}}             | cost  | 9007199254740991 | [] |
        | {"Reading.cost": {"limit": 9999999999999}}                | cost  | 9999999999999    | [] |
        | {"Reading.cost": {"limit": -5}}                           | cost  | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.cost\" may give limit, a whole number from 1 to 9007199254740991."}] |
        | {"Reading.cost": {"limit": 10000000000000.5}}             | cost  | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.cost\" may give limit, a whole number from 1 to 9007199254740991."}] |
        | {"Reading.label": {"limit": 20000}}                       | label | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.label\" names a field that is neither an int nor money, so it has no limit."}] |
        | {"Reading.label": {"blank": false}}                       | label | null             | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Reading.label, a field of the type Reading, which may give only limit."}] |
        | {"Reading.tags": {"limit": 9007199254740991}}             | tags  | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.tags\" names a field that is neither an int nor money, so it has no limit."}] |
        | {"Reading.level": {"limit": 9007199254740991}}            | level | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.level\" names a field that is neither an int nor money, so it has no limit."}] |

  @id:setting-entry
  Rule: What fields maps an entity's field to is a mapping whose keys may be limit, default, atLeast, atMost and blank, each of which may be left out; which keys a field takes, and what each must hold, depend on its type, and on the field's limit, which is the limit the mapping gives, or else its type's: 999999999999999 for an int, 9999999999999 for money and 10000 for text; an int takes limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than the field's limit; a money field takes limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than the field's limit; a text field takes limit, a whole number from 1 to 1000000000, default, a text of at most the field's limit of characters, and blank, true or false; and a bool field takes default, true or false; anything else, such as a value that is not a mapping, a key the field does not take, or a key that does not hold what it must, null included, is a bad-setting problem, and sets nothing; its message is '"fields.', the name, '" may give ' and then, for an int, 'limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none.'; for money, 'limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than its limit, or 9999999999999 when it gives none.'; for text, 'limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false.'; and for a bool, 'default, true or false.'

    Scenario Outline: what each type of field may give
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings <settings>

      Examples:
        | fields                                                                     | entity | settings                                                                | problems |
        | {"Tool.copies": {"default": 1, "atLeast": 0, "atMost": 50}}                | Tool   | [{"field": "copies", "start": 1, "atLeast": 0, "atMost": 50}]           | []       |
        | {"Tool.copies": {"atLeast": -999999999999999, "atMost": 999999999999999}}  | Tool   | [{"field": "copies", "atLeast": -999999999999999, "atMost": 999999999999999}] | [] |
        | {"Tool.copies": {"atMost": 1000000000000000}}                              | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"default": 2.5}}                                          | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"default": "2"}}                                          | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"default": null}}                                         | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"blank": false}}                                          | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"min": 1}}                                                | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": 3}                                                         | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": null}                                                      | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": [1, 2]}                                                    | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.deposit": {"default": 0, "atLeast": 0}}                             | Tool   | [{"field": "deposit", "start": 0, "atLeast": 0}]                        | []       |
        | {"Tool.deposit": {"atMost": 9999999999999}}                                | Tool   | [{"field": "deposit", "atMost": 9999999999999}]                         | []       |
        | {"Tool.deposit": {"atLeast": -10000000000000}}                             | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than its limit, or 9999999999999 when it gives none."}] |
        | {"Tool.deposit": {"default": 12.5}}                                        | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than its limit, or 9999999999999 when it gives none."}] |
        | {"Tool.deposit": {"default": true}}                                        | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than its limit, or 9999999999999 when it gives none."}] |
        | {"Member.email": {"blank": false}}                                         | Member | [{"field": "email", "notBlank": true}]                                  | []       |
        | {"Member.email": {"default": "none", "blank": false}}                      | Member | [{"field": "email", "start": "none", "notBlank": true}]                 | []       |
        | {"Member.email": {"default": ""}}                                          | Member | [{"field": "email", "start": ""}]                                       | []       |
        | {"Member.email": {"blank": "no"}}                                          | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.email": {"default": 3}}                                           | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.email": {"atLeast": 1}}                                           | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.active": {"default": true}}                                       | Member | [{"field": "active", "start": true}]                                    | []       |
        | {"Member.active": {"default": false}}                                      | Member | [{"field": "active", "start": false}]                                   | []       |
        | {"Member.active": {"default": "yes"}}                                      | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |
        | {"Member.active": {"default": false, "blank": false}}                      | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |
        | {"Member.active": {"atMost": 1}}                                           | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |

    Scenario Outline: a field's own limit, in place of its type's
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings <settings>
      And the field <field> of the entity <entity> has the limit <limit>

      Examples:
        | fields                                                                                                   | entity | field   | settings                                                                        | limit            | problems |
        | {"Tool.copies": {"limit": 9007199254740991}}                                                             | Tool   | copies  | null                                                                            | 9007199254740991 | [] |
        | {"Tool.copies": {"limit": 1000000000000000, "atMost": 1000000000000000}}                                 | Tool   | copies  | [{"field": "copies", "atMost": 1000000000000000}]                               | 1000000000000000 | [] |
        | {"Tool.copies": {"limit": 2000000000000000, "default": -2000000000000000, "atLeast": -2000000000000000}} | Tool   | copies  | [{"field": "copies", "start": -2000000000000000, "atLeast": -2000000000000000}] | 2000000000000000 | [] |
        | {"Tool.copies": {"limit": 2000000000000000, "default": -2000000000000001}}                               | Tool   | copies  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"limit": 999999999999999}}                                                              | Tool   | copies  | null                                                                            | 999999999999999  | [] |
        | {"Tool.copies": {"limit": 32767, "atLeast": -32767, "atMost": 32767}}                                    | Tool   | copies  | [{"field": "copies", "atLeast": -32767, "atMost": 32767}]                       | 32767            | [] |
        | {"Tool.copies": {"limit": 32767, "atLeast": -32768}}                                                     | Tool   | copies  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"limit": 1}}                                                                            | Tool   | copies  | null                                                                            | 1                | [] |
        | {"Tool.copies": {"limit": 0}}                                                                            | Tool   | copies  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"limit": 9007199254740992}}                                                             | Tool   | copies  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"limit": 1500000000000000.5}}                                                           | Tool   | copies  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.copies": {"limit": "9007199254740991"}}                                                           | Tool   | copies  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number no further from zero than its limit, or 999999999999999 when it gives none."}] |
        | {"Tool.deposit": {"default": 0, "atLeast": 0, "limit": 9007199254740991}}                                | Tool   | deposit | [{"field": "deposit", "start": 0, "atLeast": 0}]                                | 9007199254740991 | [] |
        | {"Tool.deposit": {"limit": 10000000000000, "atMost": 10000000000000}}                                    | Tool   | deposit | [{"field": "deposit", "atMost": 10000000000000}]                                | 10000000000000   | [] |
        | {"Tool.deposit": {"limit": 10000000000000, "atMost": 10000000000001}}                                    | Tool   | deposit | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give limit, a whole number from 1 to 9007199254740991, and default, atLeast and atMost, each a whole number of cents no further from zero than its limit, or 9999999999999 when it gives none."}] |
        | {"Tool.deposit": {"limit": 9999999999999}}                                                               | Tool   | deposit | null                                                                            | 9999999999999    | [] |
        | {"Tool.deposit": {"limit": 2147483647, "default": 500}}                                                  | Tool   | deposit | [{"field": "deposit", "start": 500}]                                            | 2147483647       | [] |
        | {"Tool.deposit": {"limit": 999999999999999}}                                                             | Tool   | deposit | null                                                                            | 999999999999999  | [] |
        | {"Member.email": {"limit": 10001}}                                                                       | Member | email   | null                                                                            | 10001            | [] |
        | {"Member.email": {"limit": 1000000000, "blank": false}}                                                  | Member | email   | [{"field": "email", "notBlank": true}]                                          | 1000000000       | [] |
        | {"Member.email": {"limit": 10000}}                                                                       | Member | email   | null                                                                            | 10000            | [] |
        | {"Member.email": {"limit": 80, "default": "none"}}                                                       | Member | email   | [{"field": "email", "start": "none"}]                                           | 80               | [] |
        | {"Member.email": {"limit": 3, "default": "none"}}                                                        | Member | email   | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.email": {"limit": 0}}                                                                           | Member | email   | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.email": {"limit": 1000000001}}                                                                  | Member | email   | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.email": {"limit": 20000.5}}                                                                     | Member | email   | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}] |
        | {"Member.active": {"limit": 2}}                                                                          | Member | active  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |
        | {"Member.active": {"limit": 2, "default": true}}                                                         | Member | active  | null                                                                            | null             | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |

  @id:setting-clash
  Rule: A setting whose atLeast is more than its atMost is a setting-clash problem with the message '"fields.', the name, '" gives atLeast ', atLeast, ', more than atMost ', atMost, '.'; otherwise a default that is less than atLeast, more than atMost, or blank when blank is false is a setting-clash problem with the message '"fields.', the name, '" gives a default that its own checks refuse.'; either sets nothing; numbers are written in decimal, with a minus sign when below zero; a text is blank when it is empty once String.prototype.trim has trimmed it

    Scenario Outline: settings that refuse themselves
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings <settings>

      Examples:
        | fields                                                         | entity | settings                                                         | problems |
        | {"Tool.copies": {"atLeast": 5, "atMost": 2}}                   | Tool   | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.copies\" gives atLeast 5, more than atMost 2."}] |
        | {"Tool.copies": {"atLeast": -1, "atMost": -3}}                 | Tool   | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.copies\" gives atLeast -1, more than atMost -3."}] |
        | {"Tool.copies": {"atLeast": 2, "atMost": 2}}                   | Tool   | [{"field": "copies", "atLeast": 2, "atMost": 2}]                 | []       |
        | {"Tool.copies": {"default": 9, "atLeast": 10, "atMost": 1}}    | Tool   | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.copies\" gives atLeast 10, more than atMost 1."}] |
        | {"Tool.deposit": {"default": -1, "atLeast": 0}}                | Tool   | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.deposit\" gives a default that its own checks refuse."}] |
        | {"Tool.deposit": {"default": 100, "atMost": 99}}               | Tool   | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.deposit\" gives a default that its own checks refuse."}] |
        | {"Tool.deposit": {"default": 99, "atLeast": 99, "atMost": 99}} | Tool   | [{"field": "deposit", "start": 99, "atLeast": 99, "atMost": 99}] | []       |
        | {"Member.email": {"default": "", "blank": false}}              | Member | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Member.email\" gives a default that its own checks refuse."}] |
        | {"Member.email": {"default": "   ", "blank": false}}           | Member | null | [{"severity": "error", "code": "setting-clash", "message": "\"fields.Member.email\" gives a default that its own checks refuse."}] |
        | {"Member.email": {"default": "   ", "blank": true}}            | Member | [{"field": "email", "start": "   "}]                             | []       |
        | {"Member.email": {"default": " a ", "blank": false}}           | Member | [{"field": "email", "start": " a ", "notBlank": true}]           | []       |

  @id:check-on-changed
  Rule: A setting that checks its field, by giving atLeast, atMost, or blank as false, has a check-on-changed problem for each operation on the field's entity whose changes include the field, in the order of the operations, with the message '"fields.', the name, '" checks what a new ', the entity's name, ' is given, but the operation ', the operation's name, ' changes ', the field's name, ', and the result of an operation is not checked yet.'; a setting with such a problem sets nothing; a limit is not a check, so a setting that gives only a limit, a default, or both, and an operation on another entity, make no such problem

    Scenario Outline: a checked field that an operation changes
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings <settings>
      And the field <field> of the entity <entity> has the limit <limit>

      Examples:
        | fields                                      | entity | field | limit | settings                                  | problems |
        | {"Loan.days": {"atLeast": 1}}               | Loan   | days  | null  | null                                      | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}] |
        | {"Loan.days": {"atMost": 28, "default": 7}} | Loan   | days  | null  | null                                      | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}] |
        | {"Loan.days": {"default": 7}}               | Loan   | days  | null  | [{"field": "days", "start": 7}]           | []       |
        | {"Member.name": {"blank": false}}           | Member | name  | null  | null                                      | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Member.name\" checks what a new Member is given, but the operation rename changes name, and the result of an operation is not checked yet."}] |
        | {"Member.name": {"blank": true}}            | Member | name  | null  | null                                      | []       |
        | {"Member.name": {"default": "anon"}}        | Member | name  | null  | [{"field": "name", "start": "anon"}]      | []       |
        | {"Tool.name": {"blank": false}}             | Tool   | name  | null  | [{"field": "name", "notBlank": true}]     | []       |
        | {"Loan.days": {"limit": 2000000000000000}} | Loan | days | 2000000000000000 | null | [] |
        | {"Loan.days": {"limit": 2000000000000000, "default": 7}} | Loan | days | 2000000000000000 | [{"field": "days", "start": 7}] | [] |
        | {"Loan.days": {"limit": 2000000000000000, "atLeast": 1}} | Loan | days | null | null | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}] |
        | {"Member.name": {"limit": 20000}} | Member | name | 20000 | null | [] |

  @id:settings-read
  Rule: The entities come back in the order they were given, each as it was given, with settings when fields gives it any: one for each of its fields, in the order the entity declares them, that fields names with no problem and whose mapping sets something; a setting has the field's name, start when the mapping gives a default, atLeast and atMost when it gives them, and notBlank, true, when blank is false; a mapping that gives none of these, such as {}, {blank: true} or {limit: 20000}, sets nothing; and each of its fields that fields names with no problem, and whose mapping gives a limit, has that limit as its limit, with the field's other keys as they were given; the declared types come back in the order they were given, each as it was given, but with the limits that reading a declared record's fields gives them; the problems come in this order: the bad-field-map problem, and then, for each name in the order fields maps them, its unknown-setting problem, or its unsettable-field problem, or its bad-setting problem, or its setting-clash problem, or its check-on-changed problems

    Scenario: every kind of setting problem, in order
      When field settings are read from {"Loan.days": {"atLeast": 1, "limit": 2000000000000000}, "Ghost.x": {}, "Tool.copies": {"atLeast": 3, "atMost": 1, "limit": 2000000000000000}, "Loan.status": {}, "Member.email": {"default": 1, "limit": 20000}, "Tool.deposit": {"default": 0, "atLeast": 0}, "Reading.label": {"limit": 20000}, "Member.name": {"default": "anon"}, "Member.active": {}, "Tool.name": {"blank": false, "limit": 1000000000}, "Reading.cost": {"limit": 9007199254740991}, "Loan.fee": {"limit": 9007199254740991}}
      Then the problems are:
        """
        [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Ghost.x\", which is not a field such as Tool.deposit."}, {"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.copies\" gives atLeast 3, more than atMost 1."}, {"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.status, a machine field; a new Loan starts in the initial state of its machine."}, {"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give limit, a whole number from 1 to 1000000000, default, a text no longer than its limit, or 10000 characters when it gives none, and blank, true or false."}, {"severity": "error", "code": "bad-setting", "message": "\"fields.Reading.label\" names a field that is neither an int nor money, so it has no limit."}]
        """
      And the entities are:
        """
        [
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"email","type":{"kind":"scalar","scalar":"text"}},{"name":"active","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated","settings":[{"field":"name","start":"anon"}]},
          {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"},"limit":1000000000},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated","settings":[{"field":"name","notBlank":true},{"field":"deposit","start":0,"atLeast":0}]},
          {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"fee","type":{"kind":"scalar","scalar":"money"},"limit":9007199254740991},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated","closed":["fee"]}
        ]
        """
      And the types are:
        """
        [
          {"kind":"record","name":"Reading","fields":[{"name":"at","type":{"kind":"scalar","scalar":"int"},"optional":false},{"name":"cost","type":{"kind":"scalar","scalar":"money"},"optional":true,"limit":9007199254740991},{"name":"label","type":{"kind":"scalar","scalar":"text"},"optional":false},{"name":"tags","type":{"kind":"list","of":{"kind":"scalar","scalar":"int"}},"optional":false},{"name":"level","type":{"kind":"named","name":"Mood"},"optional":false}]},
          {"kind":"enum","name":"Mood","values":["calm","cross"]}
        ]
        """

  @id:create-read
  Rule: A field's read from the body that creates a record is, when the entity has a setting for the field that gives a start, "source['", the field's name, "'] === undefined ? ", the start written as JSON, " : " and the call that reads the field from "source" as sent; and otherwise that call alone; the entity's setting for a field is the first of its settings whose field is the field's name, and an entity with no settings has none

    Scenario Outline: reading a field from the body that creates a record
      When the create read of the field "<field>" of this entity is written:
        """
        {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"spare","type":{"kind":"scalar","scalar":"bool"}},{"name":"label","type":{"kind":"scalar","scalar":"text"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"note","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true}],"access":"authenticated","settings":[{"field":"name","notBlank":true},{"field":"deposit","start":0,"atLeast":0},{"field":"copies","start":-2},{"field":"spare","start":true},{"field":"label","start":"to do"},{"field":"label","start":"later"},{"field":"seats","start":2}]}
        """
      Then the code is:
        """
        <code>
        """

      Examples:
        | field   | code                                                                             |
        | name    | readText(source, 'name', problems)                                               |
        | deposit | source['deposit'] === undefined ? 0 : readMoney(source, 'deposit', problems)     |
        | copies  | source['copies'] === undefined ? -2 : readInt(source, 'copies', problems)        |
        | spare   | source['spare'] === undefined ? true : readBool(source, 'spare', problems)       |
        | label   | source['label'] === undefined ? "to do" : readText(source, 'label', problems)    |
        | owner   | readInt(source, 'owner', problems)                                               |
        | note    | (source['note'] === undefined \|\| source['note'] === null ? null : readText(source, 'note', problems)) |
        | seats   | source['seats'] === undefined ? 2 : (source['seats'] === undefined \|\| source['seats'] === null ? null : readInt(source, 'seats', problems)) |

    Scenario: an entity with no settings
      When the create read of the field "days" of this entity is written:
        """
        {"name":"Loan","fields":[{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
        """
      Then the code is:
        """
        readInt(source, 'days', problems)
        """

  @id:create-checks
  Rule: A field's create checks are, when the entity's setting for the field gives atLeast or atMost, three lines: "  if (", the guard, the test, ") {", "    problems.push(", the message quoted, ");" and "  }", where the message is a double quote, the field's name, a double quote, " must be ", the range and "."; when the setting gives both, the test is "(", the name, " < ", atLeast, " || ", the name, " > ", atMost, ")" and the range is "from ", atLeast, " to " and atMost; when it gives only atLeast, the test is the name, " < " and atLeast, and the range atLeast and " or more"; and when it gives only atMost, the test is the name, " > " and atMost, and the range atMost and " or less"; then, when the setting is notBlank, three more lines: "  if (", the guard, the name, ".trim() === '') {", "    problems.push(", the message quoted, ");" and "  }", where the message is a double quote, the name, a double quote and " must not be blank."; the guard is the name and " !== undefined && ", and then, for a field that may hold null, the name and " !== null && ", so null, like a value that could not be read, is not checked; a field with no setting, or whose setting gives none of these, has no checks; numbers are written in decimal, with a minus sign when below zero; the entity's setting for a field is the first of its settings whose field is the field's name

    Scenario Outline: checking what the body that creates a record gives
      When the create checks of the field "<field>" of this entity are written:
        """
        {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"label","type":{"kind":"scalar","scalar":"text"}},{"name":"spare","type":{"kind":"scalar","scalar":"bool"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"email","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"memo","type":{"kind":"scalar","scalar":"text"},"optional":true}],"access":"authenticated","settings":[{"field":"name","notBlank":true},{"field":"deposit","start":0,"atLeast":0},{"field":"copies","atMost":-5},{"field":"days","atLeast":1,"atMost":28},{"field":"label","start":"to do"},{"field":"spare","start":false},{"field":"name","atLeast":3},{"field":"email","notBlank":true},{"field":"seats","atLeast":1,"atMost":12,"start":2}]}
        """
      Then the lines are:
        """
        <lines>
        """

      Examples:
        | field   | lines |
        | name    | ["  if (name !== undefined && name.trim() === '') {", "    problems.push('\"name\" must not be blank.');", "  }"] |
        | deposit | ["  if (deposit !== undefined && deposit < 0) {", "    problems.push('\"deposit\" must be 0 or more.');", "  }"] |
        | copies  | ["  if (copies !== undefined && copies > -5) {", "    problems.push('\"copies\" must be -5 or less.');", "  }"] |
        | days    | ["  if (days !== undefined && (days < 1 \|\| days > 28)) {", "    problems.push('\"days\" must be from 1 to 28.');", "  }"] |
        | label   | [] |
        | spare   | [] |
        | owner   | [] |
        | email   | ["  if (email !== undefined && email !== null && email.trim() === '') {", "    problems.push('\"email\" must not be blank.');", "  }"] |
        | seats   | ["  if (seats !== undefined && seats !== null && (seats < 1 \|\| seats > 12)) {", "    problems.push('\"seats\" must be from 1 to 12.');", "  }"] |
        | memo    | [] |

    Scenario: a default adds no check
      When the create checks of the field "code" of this entity are written:
        """
        {"name":"Coupon","fields":[{"name":"code","type":{"kind":"scalar","scalar":"text"}},{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"access":"public","settings":[{"field":"code","notBlank":true,"start":"WELCOME"},{"field":"percent","start":10,"atLeast":1,"atMost":100}]}
        """
      Then the lines are:
        """
        ["  if (code !== undefined && code.trim() === '') {", "    problems.push('\"code\" must not be blank.');", "  }"]
        """

  @id:setting-words
  Rule: A field's setting words are, in this order, each of these that applies, each after a comma and a space: "at most ", the field's limit and " either way from zero" when it is an int or money field with a limit; "at most ", the field's limit and " characters" when it is a text field with a limit; "from ", atLeast, " to " and atMost when the entity's setting for the field gives both; atLeast and " or more" when it gives only atLeast; atMost and " or less" when it gives only atMost; "not blank" when it is notBlank; and the start written as JSON and " when left out" when it gives a start, or, when the field may hold null and no start is given, "null when left out"; so they are empty for a field with no limit and no setting that may not hold null; numbers are written in decimal, with a minus sign when below zero; the entity's setting for a field is the first of its settings whose field is the field's name

    Scenario Outline: writing what a field may be given in words
      When the setting words of the field "<field>" of this entity are written:
        """
        {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"label","type":{"kind":"scalar","scalar":"text"}},{"name":"spare","type":{"kind":"scalar","scalar":"bool"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"email","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"memo","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"big","type":{"kind":"scalar","scalar":"int"},"limit":2000000000000000},{"name":"cash","type":{"kind":"scalar","scalar":"money"},"limit":9007199254740991},{"name":"story","type":{"kind":"scalar","scalar":"text"},"optional":true,"limit":20000},{"name":"tally","type":{"kind":"scalar","scalar":"int"},"optional":true,"limit":1000000000000000}],"access":"authenticated","settings":[{"field":"name","notBlank":true,"start":"tbd"},{"field":"deposit","start":0,"atLeast":0},{"field":"copies","atMost":-5},{"field":"days","atLeast":1,"atMost":28,"start":7},{"field":"label","start":""},{"field":"spare","start":false},{"field":"days","atLeast":2},{"field":"email","notBlank":true},{"field":"seats","atLeast":1,"start":2},{"field":"big","atLeast":-2000000000000000,"atMost":2000000000000000,"start":0},{"field":"story","notBlank":true}]}
        """
      Then the words are '<words>'

      Examples:
        | field   | words                           |
        | name    | , not blank, "tbd" when left out |
        | deposit | , 0 or more, 0 when left out     |
        | copies  | , -5 or less                     |
        | days    | , from 1 to 28, 7 when left out  |
        | label   | , "" when left out               |
        | spare   | , false when left out            |
        | owner   |                                  |
        | email   | , not blank, null when left out  |
        | seats   | , 1 or more, 2 when left out     |
        | memo    | , null when left out             |
        | big     | , at most 2000000000000000 either way from zero, from -2000000000000000 to 2000000000000000, 0 when left out |
        | cash    | , at most 9007199254740991 either way from zero |
        | story   | , at most 20000 characters, not blank, null when left out |
        | tally   | , at most 1000000000000000 either way from zero, null when left out |
