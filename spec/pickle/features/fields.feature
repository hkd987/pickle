Feature: What a new record may be given
  A service's shape file may say, under fields, what a new record may be given in the body of the
  request that creates it: Tool.deposit: {default: 0, atLeast: 0} says that a new Tool's deposit is
  0 when the body leaves it out, and that the service refuses a deposit below 0. A whole number or
  money field may give default, atLeast and atMost; a text field default, and blank: false when it
  must not be blank; and a bool field default. The service checks only the body that creates a
  record, and the result of an operation is not checked yet, so a field whose new value is checked
  cannot be one that an operation changes. Pickle reads fields against the shape's entities and
  operations, gives each entity its settings, and reports in plain words what cannot work. The
  service's codec and contract are then written from the settings.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Shapes, entities, settings, problems and other values are written as JSON; an entity's
  settings are null when it has none. Unless a scenario says otherwise, the shape has the machine
  LoanStatus; the entities Member, with a name, an email and whether it is active; Tool, with a
  name, a deposit, a number of copies and an owner, which links to a Member; and Loan, which links
  to a Member in its field member, and has a number of days, a fee, which allow closes, and a
  status (LoanStatus). Its operations are extend and stretch on Loan, which change its days;
  giveBack on Loan, which changes its status and its fee; rename on Member, which changes its name;
  and ping, which acts on no entity.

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
       "types": []}
      """

  @id:fields-map
  Rule: fields maps names to settings, and fields left out or null sets nothing; fields that is not a mapping is a bad-field-map problem with the message '"fields" must map fields to what a new record may be given, such as Tool.deposit: {default: 0, atLeast: 0}.', and sets nothing; a name is an entity's name, a dot, and the name of one of that entity's fields, which is the field it sets; any other name is an unknown-setting problem with the message '"fields" names "', the name, '", which is not a field such as Tool.deposit.', and sets nothing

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

  @id:unsettable-field
  Rule: A name whose field is a machine field, a link, or a field the entity's closed list names is an unsettable-field problem, in place of any other problem with what fields maps it to, and sets nothing; its message is '"fields" names ', the name, ', ' and then, for a machine field, 'a machine field; a new ', the entity's name, ' starts in the initial state of its machine.'; for a link, 'a link, which has no default and no checks.'; and for a field the closed list names, 'which allow closes; a new ', the entity's name, ' starts with its zero, and only operations change it.'

    Scenario Outline: a field a new record is not given in the body
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings null

      Examples:
        | fields                                | entity | problems |
        | {"Loan.status": {"default": "out"}}   | Loan   | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.status, a machine field; a new Loan starts in the initial state of its machine."}] |
        | {"Loan.member": {"atLeast": 1}}       | Loan   | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.member, a link, which has no default and no checks."}] |
        | {"Tool.owner": "anyone"}              | Tool   | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Tool.owner, a link, which has no default and no checks."}] |
        | {"Loan.fee": {"default": 0}}          | Loan   | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it."}] |
        | {"Loan.fee": {}}                      | Loan   | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it."}] |

  @id:setting-entry
  Rule: What fields maps a field to is a mapping whose keys may be default, atLeast, atMost and blank, each of which may be left out; which keys a field takes, and what each must hold, depend on its type: an int takes default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero; a money field takes the same three, each a whole number of cents at most 9999999999999 either way from zero; a text field takes default, a text of at most 10000 characters, and blank, true or false; and a bool field takes default, true or false; anything else, such as a value that is not a mapping, a key the field does not take, or a key that does not hold what it must, null included, is a bad-setting problem, and sets nothing; its message is '"fields.', the name, '" may give ' and then, for an int, 'default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero.'; for money, 'default, atLeast and atMost, each a whole number of cents at most 9999999999999 either way from zero.'; for text, 'default, a text of at most 10000 characters, and blank, true or false.'; and for a bool, 'default, true or false.'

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
        | {"Tool.copies": {"atMost": 1000000000000000}}                              | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": {"default": 2.5}}                                          | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": {"default": "2"}}                                          | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": {"default": null}}                                         | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": {"blank": false}}                                          | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": {"min": 1}}                                                | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": 3}                                                         | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": null}                                                      | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.copies": [1, 2]}                                                    | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.copies\" may give default, atLeast and atMost, each a whole number at most 999999999999999 either way from zero."}] |
        | {"Tool.deposit": {"default": 0, "atLeast": 0}}                             | Tool   | [{"field": "deposit", "start": 0, "atLeast": 0}]                        | []       |
        | {"Tool.deposit": {"atMost": 9999999999999}}                                | Tool   | [{"field": "deposit", "atMost": 9999999999999}]                         | []       |
        | {"Tool.deposit": {"atLeast": -10000000000000}}                             | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give default, atLeast and atMost, each a whole number of cents at most 9999999999999 either way from zero."}] |
        | {"Tool.deposit": {"default": 12.5}}                                        | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give default, atLeast and atMost, each a whole number of cents at most 9999999999999 either way from zero."}] |
        | {"Tool.deposit": {"default": true}}                                        | Tool   | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Tool.deposit\" may give default, atLeast and atMost, each a whole number of cents at most 9999999999999 either way from zero."}] |
        | {"Member.email": {"blank": false}}                                         | Member | [{"field": "email", "notBlank": true}]                                  | []       |
        | {"Member.email": {"default": "none", "blank": false}}                      | Member | [{"field": "email", "start": "none", "notBlank": true}]                 | []       |
        | {"Member.email": {"default": ""}}                                          | Member | [{"field": "email", "start": ""}]                                       | []       |
        | {"Member.email": {"blank": "no"}}                                          | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give default, a text of at most 10000 characters, and blank, true or false."}] |
        | {"Member.email": {"default": 3}}                                           | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give default, a text of at most 10000 characters, and blank, true or false."}] |
        | {"Member.email": {"atLeast": 1}}                                           | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give default, a text of at most 10000 characters, and blank, true or false."}] |
        | {"Member.active": {"default": true}}                                       | Member | [{"field": "active", "start": true}]                                    | []       |
        | {"Member.active": {"default": false}}                                      | Member | [{"field": "active", "start": false}]                                   | []       |
        | {"Member.active": {"default": "yes"}}                                      | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |
        | {"Member.active": {"default": false, "blank": false}}                      | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |
        | {"Member.active": {"atMost": 1}}                                           | Member | null | [{"severity": "error", "code": "bad-setting", "message": "\"fields.Member.active\" may give default, true or false."}] |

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
  Rule: A setting that checks its field, by giving atLeast, atMost, or blank as false, has a check-on-changed problem for each operation on the field's entity whose changes include the field, in the order of the operations, with the message '"fields.', the name, '" checks what a new ', the entity's name, ' is given, but the operation ', the operation's name, ' changes ', the field's name, ', and the result of an operation is not checked yet.'; a setting with such a problem sets nothing; a setting that gives only a default, and an operation on another entity, make no such problem

    Scenario Outline: a checked field that an operation changes
      When field settings are read from <fields>
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> has the settings <settings>

      Examples:
        | fields                                      | entity | settings                                  | problems |
        | {"Loan.days": {"atLeast": 1}}               | Loan   | null                                      | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}] |
        | {"Loan.days": {"atMost": 28, "default": 7}} | Loan   | null                                      | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}] |
        | {"Loan.days": {"default": 7}}               | Loan   | [{"field": "days", "start": 7}]           | []       |
        | {"Member.name": {"blank": false}}           | Member | null                                      | [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Member.name\" checks what a new Member is given, but the operation rename changes name, and the result of an operation is not checked yet."}] |
        | {"Member.name": {"blank": true}}            | Member | null                                      | []       |
        | {"Member.name": {"default": "anon"}}        | Member | [{"field": "name", "start": "anon"}]      | []       |
        | {"Tool.name": {"blank": false}}             | Tool   | [{"field": "name", "notBlank": true}]     | []       |

  @id:settings-read
  Rule: The entities come back in the order they were given, each as it was given, with settings when fields gives it any: one for each of its fields, in the order the entity declares them, that fields names with no problem and whose mapping sets something; a setting has the field's name, start when the mapping gives a default, atLeast and atMost when it gives them, and notBlank, true, when blank is false; a mapping that gives none of these, such as {} or {blank: true}, sets nothing; the problems come in this order: the bad-field-map problem, and then, for each name in the order fields maps them, its unknown-setting problem, or its unsettable-field problem, or its bad-setting problem, or its setting-clash problem, or its check-on-changed problems

    Scenario: every kind of setting problem, in order
      When field settings are read from {"Loan.days": {"atLeast": 1}, "Ghost.x": {}, "Tool.copies": {"atLeast": 3, "atMost": 1}, "Loan.status": {}, "Member.email": {"default": 1}, "Tool.deposit": {"default": 0, "atLeast": 0}, "Member.name": {"default": "anon"}, "Member.active": {}, "Tool.name": {"blank": false}}
      Then the problems are:
        """
        [{"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation stretch changes days, and the result of an operation is not checked yet."}, {"severity": "error", "code": "unknown-setting", "message": "\"fields\" names \"Ghost.x\", which is not a field such as Tool.deposit."}, {"severity": "error", "code": "setting-clash", "message": "\"fields.Tool.copies\" gives atLeast 3, more than atMost 1."}, {"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.status, a machine field; a new Loan starts in the initial state of its machine."}, {"severity": "error", "code": "bad-setting", "message": "\"fields.Member.email\" may give default, a text of at most 10000 characters, and blank, true or false."}]
        """
      And the entities are:
        """
        [
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"email","type":{"kind":"scalar","scalar":"text"}},{"name":"active","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated","settings":[{"field":"name","start":"anon"}]},
          {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated","settings":[{"field":"name","notBlank":true},{"field":"deposit","start":0,"atLeast":0}]},
          {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"fee","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated","closed":["fee"]}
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
  Rule: A field's setting words are, in this order, each of these that applies, each after a comma and a space: "from ", atLeast, " to " and atMost when the entity's setting for the field gives both; atLeast and " or more" when it gives only atLeast; atMost and " or less" when it gives only atMost; "not blank" when it is notBlank; and the start written as JSON and " when left out" when it gives a start, or, when the field may hold null and no start is given, "null when left out"; so they are empty for a field with no setting that may not hold null; numbers are written in decimal, with a minus sign when below zero; the entity's setting for a field is the first of its settings whose field is the field's name

    Scenario Outline: writing what a field may be given in words
      When the setting words of the field "<field>" of this entity are written:
        """
        {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"deposit","type":{"kind":"scalar","scalar":"money"}},{"name":"copies","type":{"kind":"scalar","scalar":"int"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"label","type":{"kind":"scalar","scalar":"text"}},{"name":"spare","type":{"kind":"scalar","scalar":"bool"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"email","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"memo","type":{"kind":"scalar","scalar":"text"},"optional":true}],"access":"authenticated","settings":[{"field":"name","notBlank":true,"start":"tbd"},{"field":"deposit","start":0,"atLeast":0},{"field":"copies","atMost":-5},{"field":"days","atLeast":1,"atMost":28,"start":7},{"field":"label","start":""},{"field":"spare","start":false},{"field":"days","atLeast":2},{"field":"email","notBlank":true},{"field":"seats","atLeast":1,"start":2}]}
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
