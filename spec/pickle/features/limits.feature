Feature: Limits across records
  A service's shape file may limit how many of an entity's records name one record in a link: under
  limits, Loan.member: {atMost: 3, while: {status: [requested, out]}} says that at most 3 loans may
  name one member while their status is requested or out. The service refuses a write that would
  break a limit, in the same transaction as the write. Pickle reads limits against the shape's
  entities and machines, gives each entity its limits, and reports in plain words what cannot work:
  a name that is not a link, a limit with no whole number of records from 1 to 10000, a field or a
  state that is not the entity's, an owned entity, whose records each caller sees only their own
  of, and a job that would move a record into or out of a state a limit counts. The service counts
  by reading the records that count, at most atMost of them, so atMost is kept to 10000.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Shapes, limits, problems and other values are written as JSON; an entity's limits are
  null when it has none. Unless a scenario says otherwise, the shape has the machine LoanStatus,
  with the states requested, out and returned; the entities Member, with a name; Tool, with a name;
  Loan, which links to a Member in its field member and to a Tool in its field tool, and has a
  number of days, a status (LoanStatus) and a condition, whose machine Condition the shape does not
  declare; and Note, which is owned, has a text, and links to a Member in its field author. Its
  operations on Loan are handOver, which changes its status, and extend, which changes its days;
  its operation rename on Member changes its name. Its jobs, each on every Loan entering out, are
  handOverAll, which runs handOver, extendAll, which runs extend, and lostAll, which runs vanish,
  an operation the shape does not declare; and renameAll, on every Loan entering out, runs rename.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"LoanStatus","states":["requested","out","returned"],"initial":"requested","transitions":[{"from":"requested","to":"out"},{"from":"out","to":"returned"}],"requires":[]}
       ],
       "entities": [
        {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}},{"name":"condition","type":{"kind":"machine","machine":"Condition"}}],"access":"authenticated"},
        {"name":"Note","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"}},{"name":"author","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated","owned":true}
       ],
       "operations": [
        {"kind":"operation","name":"handOver","on":"Loan","input":[],"changes":["status"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"extend","on":"Loan","input":[],"changes":["days"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"rename","on":"Member","input":[],"changes":["name"],"output":[],"access":"authenticated"}
       ],
       "jobs": [
        {"name":"handOverAll","each":"Loan","trigger":{"kind":"enters","field":"status","state":"out"},"run":"handOver"},
        {"name":"extendAll","each":"Loan","trigger":{"kind":"enters","field":"status","state":"out"},"run":"extend"},
        {"name":"lostAll","each":"Loan","trigger":{"kind":"enters","field":"status","state":"out"},"run":"vanish"},
        {"name":"renameAll","each":"Loan","trigger":{"kind":"enters","field":"status","state":"out"},"run":"rename"}
       ],
       "functions": [],
       "types": []}
      """

  @id:limits-map
  Rule: limits maps names to limits, and limits left out or null limits nothing; limits that is not a mapping is a bad-limits problem with the message '"limits" must map links to the most records that may name one record, such as Loan.member: {atMost: 3}.', and limits nothing; a name is an entity's name, a dot, and the name of one of that entity's fields whose type links to an entity, which is the link it limits; any other name is an unknown-limit problem with the message '"limits" names "', the name, '", which is not a link such as Loan.member.', and limits nothing

    Scenario Outline: reading what limits maps
      When limits are read from <limits>
      Then the problems are:
        """
        <problems>
        """
      And the entity Loan has the limits <loan>

      Examples:
        | limits                                                  | loan                                                     | problems |
        | null                                                    | null                                                     | []       |
        | {}                                                      | null                                                     | []       |
        | {"Loan.member": {"atMost": 3}}                          | [{"link": "member", "atMost": 3}]                        | []       |
        | {"Loan.tool": {"atMost": 1}, "Loan.member": {"atMost": 3}} | [{"link": "tool", "atMost": 1}, {"link": "member", "atMost": 3}] | [] |
        | ["Loan.member"]                                         | null                                                     | [{"severity": "error", "code": "bad-limits", "message": "\"limits\" must map links to the most records that may name one record, such as Loan.member: {atMost: 3}."}] |
        | "Loan.member"                                           | null                                                     | [{"severity": "error", "code": "bad-limits", "message": "\"limits\" must map links to the most records that may name one record, such as Loan.member: {atMost: 3}."}] |
        | {"Ghost.member": {"atMost": 3}}                         | null                                                     | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Ghost.member\", which is not a link such as Loan.member."}] |
        | {"Loan.days": {"atMost": 3}}                            | null                                                     | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Loan.days\", which is not a link such as Loan.member."}] |
        | {"Loan": {"atMost": 3}, "Loan.member": {"atMost": 2}}   | [{"link": "member", "atMost": 2}]                        | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Loan\", which is not a link such as Loan.member."}] |
        | {"loan.member": {"atMost": 3}}                          | null                                                     | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"loan.member\", which is not a link such as Loan.member."}] |
        | {"Loan.member.id": {"atMost": 3}}                       | null                                                     | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Loan.member.id\", which is not a link such as Loan.member."}] |
        | {"Loan.ghost": {"atMost": 3}, "Member.name": {"atMost": 3}} | null                                                 | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Loan.ghost\", which is not a link such as Loan.member."}, {"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Member.name\", which is not a link such as Loan.member."}] |

  @id:limit-entry
  Rule: What limits maps a link to is a mapping with the key atMost, whose value is a whole number from 1 to 10000, and the key while, whose value is null or a mapping of exactly one name to a list of one or more texts, which may be left out; anything else, such as a value that is not a mapping, atMost left out, atMost that is not a number, not whole, less than 1 or more than 10000, while that is neither null nor such a mapping, or a key other than atMost and while, is a bad-limit problem with the message '"limits.', the name, '" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}.', and the name limits nothing; a limit has the link, atMost, and counting when while is a mapping

    Scenario Outline: giving the most records that may name one record
      When limits are read from {"Loan.member": <entry>}
      Then the problems are:
        """
        <problems>
        """
      And the entity Loan has the limits <loan>

      Examples:
        | entry                                                   | loan                                    | problems |
        | {"atMost": 1}                                           | [{"link": "member", "atMost": 1}]       | []       |
        | {"atMost": 250, "while": null}                          | [{"link": "member", "atMost": 250}]     | []       |
        | {"atMost": 3, "while": {"condition": ["good"]}}         | [{"link": "member", "atMost": 3, "counting": {"field": "condition", "states": ["good"]}}] | [] |
        | {"atMost": 10000}                                       | [{"link": "member", "atMost": 10000}]   | []       |
        | {"atMost": 10001}                                       | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 0}                                           | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": -2}                                          | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 2.5}                                         | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": "3"}                                         | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {}                                                      | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | 3                                                       | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | null                                                    | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "max": 4}                                 | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "while": "out"}                           | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "while": {}}                              | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "while": {"status": "out"}}               | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "while": {"status": []}}                  | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "while": {"status": ["out", 2]}}          | null                                    | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |
        | {"atMost": 3, "while": {"status": ["out"], "condition": ["good"]}} | null                         | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |

  @id:limit-while
  Rule: The name while maps is one of the entity's fields whose type is a machine, the field a limit counts by; any other name is an unknown-while problem with the message '"limits.', the limit's name, '.while" names "', the name, '", which is not a machine field of ', the entity's name, '.'; when the shape has a machine with the name the field's type gives, each text in while's list that is not one of the first such machine's states is an unknown-while problem with the message '"limits.', the limit's name, '.while.', the field's name, '" names "', the text, '", which is not a state of ', the machine's name, '.', once for each such text, in the order the list first gives them; when the shape has no such machine, the texts are not checked; a limit with any of these problems limits nothing; otherwise its counting has the field's name and the texts in the order the list first gives them, each once

    Scenario Outline: the states in which a record counts
      When limits are read from {"Loan.member": {"atMost": 3, "while": <while>}}
      Then the problems are:
        """
        <problems>
        """
      And the entity Loan has the limits <loan>

      Examples:
        | while                                         | loan                                    | problems |
        | {"status": ["requested", "out"]}              | [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["requested", "out"]}}] | [{"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}] |
        | {"status": ["out", "requested", "out"]}       | [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["out", "requested"]}}] | [{"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}] |
        | {"condition": ["worn", "new"]}                | [{"link": "member", "atMost": 3, "counting": {"field": "condition", "states": ["worn", "new"]}}] | [] |
        | {"days": ["1"]}                               | null                                    | [{"severity": "error", "code": "unknown-while", "message": "\"limits.Loan.member.while\" names \"days\", which is not a machine field of Loan."}] |
        | {"ghost": ["out"]}                            | null                                    | [{"severity": "error", "code": "unknown-while", "message": "\"limits.Loan.member.while\" names \"ghost\", which is not a machine field of Loan."}] |
        | {"status": ["out", "lost", "Out", "lost"]}    | null                                    | [{"severity": "error", "code": "unknown-while", "message": "\"limits.Loan.member.while.status\" names \"lost\", which is not a state of LoanStatus."}, {"severity": "error", "code": "unknown-while", "message": "\"limits.Loan.member.while.status\" names \"Out\", which is not a state of LoanStatus."}] |

  @id:owned-limit
  Rule: A name that names a link of an owned entity is an owned-limit problem with the message '"limits" names ', the name, ', but ', the entity's name, ' is owned: each caller sees only their own records, so the service could not count the others.', in place of any other problem with what limits maps it to, and limits nothing

    Scenario Outline: a limit on owned records
      When limits are read from <limits>
      Then the problems are:
        """
        <problems>
        """
      And the entity Note has the limits null

      Examples:
        | limits                                  | problems |
        | {"Note.author": {"atMost": 5}}          | [{"severity": "error", "code": "owned-limit", "message": "\"limits\" names Note.author, but Note is owned: each caller sees only their own records, so the service could not count the others."}] |
        | {"Note.author": "five"}                 | [{"severity": "error", "code": "owned-limit", "message": "\"limits\" names Note.author, but Note is owned: each caller sees only their own records, so the service could not count the others."}] |
        | {"Note.text": {"atMost": 5}}            | [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Note.text\", which is not a link such as Loan.member."}] |

  @id:limit-in-job
  Rule: For each job, in order, when the first operation named as its run acts on an entity, whichever entity the job reads and whether or not it has into, each limit that entity is given here, in order, whose counting's field is one of the operation's changes, is a limit-in-job problem with the message 'jobs.', the job's name, ' runs ', the operation's name, ', which changes ', the field, ', and limits.', the entity's name, '.', the limit's link, ' counts records by their ', the field, '; a job cannot check a limit yet.'; a job whose run names no operation has no such problem

    Scenario Outline: a job that moves a record a limit counts
      When limits are read from <limits>
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | limits | problems |
        | {"Loan.member": {"atMost": 3, "while": {"status": ["out"]}}} | [{"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}] |
        | {"Loan.member": {"atMost": 3}}                                | [] |
        | {"Loan.member": {"atMost": 3, "while": {"condition": ["new"]}}} | [] |
        | {"Loan.member": {"atMost": 3, "while": {"status": ["out"]}}, "Loan.tool": {"atMost": 1, "while": {"status": ["requested", "out"]}}} | [{"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.tool counts records by their status; a job cannot check a limit yet."}] |
        | {"Loan.member": {"atMost": 0, "while": {"status": ["out"]}}}  | [{"severity": "error", "code": "bad-limit", "message": "\"limits.Loan.member\" must give atMost, the most records that may name one record, from 1 to 10000, and may give while, one machine field and the states in which a record counts, such as {atMost: 3, while: {status: [requested, out]}}."}] |

    Scenario Outline: a job, with into or reading another entity, that moves a record a limit counts
      Given this shape:
        """
        {"machines": [
          {"name":"LoanStatus","states":["requested","out","returned"],"initial":"requested","transitions":[{"from":"requested","to":"out"},{"from":"out","to":"returned"}],"requires":[]}
         ],
         "entities": [
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated"},
          {"name":"Receipt","fields":[{"name":"loan","type":{"kind":"scalar","scalar":"int","link":"Loan"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated"}
         ],
         "operations": [
          {"kind":"operation","name":"close","on":"Loan","input":[],"changes":["status"],"output":[],"access":"authenticated"},
          {"kind":"operation","name":"issue","on":"Receipt","input":[],"changes":["status"],"output":[],"access":"authenticated"}
         ],
         "jobs": [
          {"name":"closeAll","each":"Loan","trigger":{"kind":"enters","field":"status","state":"out"},"run":"close"},
          {"name":"issueAll","each":"Loan","trigger":{"kind":"enters","field":"status","state":"out"},"into":"Receipt","run":"issue"},
          {"name":"sweepAll","each":"Receipt","trigger":{"kind":"schedule","schedule":{"text":"0 6 * * *","seconds":[0],"minutes":[0],"hours":[6],"days":[],"months":[],"weekdays":[]}},"run":"close"}
         ],
         "functions": [],
         "types": []}
        """
      When limits are read from <limits>
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | limits | problems |
        | {"Loan.member": {"atMost": 2, "while": {"status": ["out"]}}} | [{"severity": "error", "code": "limit-in-job", "message": "jobs.closeAll runs close, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.sweepAll runs close, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}] |
        | {"Receipt.loan": {"atMost": 1, "while": {"status": ["requested"]}}} | [{"severity": "error", "code": "limit-in-job", "message": "jobs.issueAll runs issue, which changes status, and limits.Receipt.loan counts records by their status; a job cannot check a limit yet."}] |
        | {"Receipt.loan": {"atMost": 1, "while": {"status": ["out"]}}, "Loan.member": {"atMost": 2, "while": {"status": ["out"]}}} | [{"severity": "error", "code": "limit-in-job", "message": "jobs.closeAll runs close, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.issueAll runs issue, which changes status, and limits.Receipt.loan counts records by their status; a job cannot check a limit yet."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.sweepAll runs close, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}] |
        | {"Receipt.loan": {"atMost": 1}, "Loan.member": {"atMost": 2}} | [] |

  @id:limits-read
  Rule: The entities come back in the order they were given, each as it was given, with limits when limits gives it any: one for each name limits maps to a link of the entity with no problem, in the order limits maps them; the problems come in this order: the bad-limits problem; then, for each name in the order limits maps them, its unknown-limit problem, or its owned-limit problem, or its bad-limit problem, or its unknown-while problems; and then the limit-in-job problems

    Scenario: every kind of limit problem, in order
      When limits are read from {"Loan.tool": {"atMost": 1, "while": {"status": ["out"]}}, "Loan.days": {"atMost": 1}, "Note.author": {"atMost": 2}, "Loan.member": {"atMost": 3, "while": {"status": ["requested", "out"]}}, "Tool.name": 1, "Loan.member.x": {"atMost": 0}}
      Then the problems are:
        """
        [{"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Loan.days\", which is not a link such as Loan.member."}, {"severity": "error", "code": "owned-limit", "message": "\"limits\" names Note.author, but Note is owned: each caller sees only their own records, so the service could not count the others."}, {"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Tool.name\", which is not a link such as Loan.member."}, {"severity": "error", "code": "unknown-limit", "message": "\"limits\" names \"Loan.member.x\", which is not a link such as Loan.member."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.tool counts records by their status; a job cannot check a limit yet."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.handOverAll runs handOver, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}]
        """
      And the entities are:
        """
        [
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Tool","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}},{"name":"condition","type":{"kind":"machine","machine":"Condition"}}],"access":"authenticated","limits":[{"link":"tool","atMost":1,"counting":{"field":"status","states":["out"]}},{"link":"member","atMost":3,"counting":{"field":"status","states":["requested","out"]}}]},
          {"name":"Note","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"}},{"name":"author","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated","owned":true}
        ]
        """

  @id:limits-changing
  Rule: The limits of an entity that change with some fields are its limits, in order, whose link is one of the fields or whose counting's field is one of them; an entity with no limits has none

    Scenario Outline: the limits a write can break
      When the limits of this entity that change with <fields> are found:
        """
        {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated","limits":[{"link":"member","atMost":3,"counting":{"field":"status","states":["requested","out"]}},{"link":"tool","atMost":1}]}
        """
      Then the limits are <limits>

      Examples:
        | fields                       | limits |
        | []                           | []     |
        | ["days"]                     | []     |
        | ["member"]                   | [{"link":"member","atMost":3,"counting":{"field":"status","states":["requested","out"]}}] |
        | ["status"]                   | [{"link":"member","atMost":3,"counting":{"field":"status","states":["requested","out"]}}] |
        | ["tool", "status"]           | [{"link":"member","atMost":3,"counting":{"field":"status","states":["requested","out"]}}, {"link":"tool","atMost":1}] |
        | ["days", "tool"]             | [{"link":"tool","atMost":1}] |

    Scenario: an entity with no limits
      When the limits of this entity that change with ["member", "status"] are found:
        """
        {"name":"Loan","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"status","type":{"kind":"machine","machine":"LoanStatus"}}],"access":"authenticated"}
        """
      Then the limits are []
