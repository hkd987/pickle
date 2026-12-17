Feature: Machines in the shape file
  A shape file declares its state machines under machines. Each machine lists its states, the first
  of which is where every record starts; the transitions between them, each written "from -> to";
  and, for a state, the states that must come before it. Pickle reads each machine and reports what
  is wrong with it in plain words.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Machines, problems and other values are written as JSON. A state name starts with a
  lowercase letter, and every other character is a lowercase letter, a digit or an underscore.

  @id:machine-names
  Rule: A machine's name must be a name in PascalCase that is neither reserved nor a keyword, checked as "Machine " and the name; a machine whose name has problems is still read

    Scenario Outline: reading a machine's name
      When the machine "<name>" is read from:
        """
        {"states": ["open"]}
        """
      Then the machine is:
        """
        {"name": "<name>", "states": ["open"], "initial": "open", "transitions": [], "requires": []}
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | name       | problems                                                                                                                                 |
        | CartStatus | []                                                                                                                                       |
        | cartStatus | [{"severity": "error", "code": "bad-name", "message": "Machine cartStatus \"cartStatus\" must be written in PascalCase."}]               |
        | Request    | [{"severity": "error", "code": "reserved-name", "message": "Machine Request \"Request\" uses a reserved word; choose another name."}]     |

  @id:machine-states
  Rule: A machine is a mapping; anything else is refused as bad-machine, with the message where it is ("machines." and its name), then " must have states and transitions.", and declares nothing; keys other than states, transitions and requires are an unknown-key problem with the message where it is, " has unknown keys: ", those keys in order joined by a comma and a space, and "."; its states must be a list of at least one piece of text, or it is refused as bad-states with the message where it is, then ".states must list at least one state.", and declares nothing; the states are checked one by one, in order, each for both of these before the next: a state that is not a state name is a bad-state problem with the message 'State "', the state, '" in ', where the machine is, and " must be lowercase words joined by underscores."; then a state listed earlier is a duplicate-state problem with the message 'State "', the state, '" is listed twice in ', where the machine is, and "."; the states are kept as listed, and the first is the initial state

    Scenario Outline: reading a machine's states
      When the machine "Status" is read from:
        """
        <value>
        """
      Then the machine is:
        """
        <machine>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                        | machine                                                                                                              | problems |
        | {"states": ["open", "paid", "on_hold2"]}     | {"name": "Status", "states": ["open", "paid", "on_hold2"], "initial": "open", "transitions": [], "requires": []}     | []       |
        | {"states": ["Open", "", "a-b", "1a"]}        | {"name": "Status", "states": ["Open", "", "a-b", "1a"], "initial": "Open", "transitions": [], "requires": []}        | [{"severity": "error", "code": "bad-state", "message": "State \"Open\" in machines.Status must be lowercase words joined by underscores."}, {"severity": "error", "code": "bad-state", "message": "State \"\" in machines.Status must be lowercase words joined by underscores."}, {"severity": "error", "code": "bad-state", "message": "State \"a-b\" in machines.Status must be lowercase words joined by underscores."}, {"severity": "error", "code": "bad-state", "message": "State \"1a\" in machines.Status must be lowercase words joined by underscores."}] |
        | {"states": ["a", "b", "a", "a"]}             | {"name": "Status", "states": ["a", "b", "a", "a"], "initial": "a", "transitions": [], "requires": []}                | [{"severity": "error", "code": "duplicate-state", "message": "State \"a\" is listed twice in machines.Status."}, {"severity": "error", "code": "duplicate-state", "message": "State \"a\" is listed twice in machines.Status."}] |
        | {"states": ["open", "open", "1a"]}           | {"name": "Status", "states": ["open", "open", "1a"], "initial": "open", "transitions": [], "requires": []}           | [{"severity": "error", "code": "duplicate-state", "message": "State \"open\" is listed twice in machines.Status."}, {"severity": "error", "code": "bad-state", "message": "State \"1a\" in machines.Status must be lowercase words joined by underscores."}] |
        | {"states": ["A", "A"]}                       | {"name": "Status", "states": ["A", "A"], "initial": "A", "transitions": [], "requires": []}                          | [{"severity": "error", "code": "bad-state", "message": "State \"A\" in machines.Status must be lowercase words joined by underscores."}, {"severity": "error", "code": "bad-state", "message": "State \"A\" in machines.Status must be lowercase words joined by underscores."}, {"severity": "error", "code": "duplicate-state", "message": "State \"A\" is listed twice in machines.Status."}] |
        | {"states": ["a"], "initial": "a", "events": []} | {"name": "Status", "states": ["a"], "initial": "a", "transitions": [], "requires": []}                            | [{"severity": "error", "code": "unknown-key", "message": "machines.Status has unknown keys: initial, events."}]                                                                                                                       |

    Scenario Outline: refusing a machine
      When the machine "Status" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                             | problems                                                                                                                                                                                         |
        | ["open", "paid"]                  | [{"severity": "error", "code": "bad-machine", "message": "machines.Status must have states and transitions."}]                                                                                    |
        | null                              | [{"severity": "error", "code": "bad-machine", "message": "machines.Status must have states and transitions."}]                                                                                    |
        | {}                                | [{"severity": "error", "code": "bad-states", "message": "machines.Status.states must list at least one state."}]                                                                                  |
        | {"states": []}                    | [{"severity": "error", "code": "bad-states", "message": "machines.Status.states must list at least one state."}]                                                                                  |
        | {"states": "open"}                | [{"severity": "error", "code": "bad-states", "message": "machines.Status.states must list at least one state."}]                                                                                  |
        | {"states": ["open", 2], "x": 1}   | [{"severity": "error", "code": "unknown-key", "message": "machines.Status has unknown keys: x."}, {"severity": "error", "code": "bad-states", "message": "machines.Status.states must list at least one state."}] |

  @id:machine-transitions
  Rule: A machine's transitions are a list of text, and transitions left out or null are none; anything else is a bad-transitions problem with the message where the machine is, then '.transitions must list transitions such as "open -> paid".', and gives none; each transition must read a state name, the arrow ->, and a state name, with any white space that JavaScript's trim removes around each, or it is a bad-transition problem with the message 'Transition "', the transition, '" in ', where the machine is, and ' must read "from -> to".', and is left out; otherwise, for its from state and then its to state, a state the machine does not list is an unknown-state problem with the message 'Transition "', the transition, '" in ', where the machine is, ' names unknown state "', the state, and '".'; a transition from a state to itself is a self-transition problem with the message 'Transition "', the transition, '" in ', where the machine is, and " goes nowhere."; a transition between the same two states, in the same direction, as an earlier one is a duplicate-transition problem with the message 'Transition "', the transition, '" is listed twice in ', where the machine is, and "."; the transition is kept, whatever its problems

    Scenario Outline: reading a machine's transitions
      When the machine "Status" is read from:
        """
        {"states": ["open", "paid", "done"], "transitions": <transitions>}
        """
      Then the transitions are:
        """
        <kept>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | transitions                                     | kept                                                                                   | problems |
        | ["open -> paid", "paid->done", " open  ->  done "] | [{"from": "open", "to": "paid"}, {"from": "paid", "to": "done"}, {"from": "open", "to": "done"}] | [] |
        | null                                            | []                                                                                     | []       |
        | []                                              | []                                                                                     | []       |
        | "open -> paid"                                  | []                                                                                     | [{"severity": "error", "code": "bad-transitions", "message": "machines.Status.transitions must list transitions such as \"open -> paid\"."}] |
        | ["open -> paid", 3]                             | []                                                                                     | [{"severity": "error", "code": "bad-transitions", "message": "machines.Status.transitions must list transitions such as \"open -> paid\"."}] |
        | ["open to paid", "open -> Paid", "open -> paid -> done", "-> paid", "open->"] | []                                       | [{"severity": "error", "code": "bad-transition", "message": "Transition \"open to paid\" in machines.Status must read \"from -> to\"."}, {"severity": "error", "code": "bad-transition", "message": "Transition \"open -> Paid\" in machines.Status must read \"from -> to\"."}, {"severity": "error", "code": "bad-transition", "message": "Transition \"open -> paid -> done\" in machines.Status must read \"from -> to\"."}, {"severity": "error", "code": "bad-transition", "message": "Transition \"-> paid\" in machines.Status must read \"from -> to\"."}, {"severity": "error", "code": "bad-transition", "message": "Transition \"open->\" in machines.Status must read \"from -> to\"."}] |
        | ["lost -> found"]                               | [{"from": "lost", "to": "found"}]                                                      | [{"severity": "error", "code": "unknown-state", "message": "Transition \"lost -> found\" in machines.Status names unknown state \"lost\"."}, {"severity": "error", "code": "unknown-state", "message": "Transition \"lost -> found\" in machines.Status names unknown state \"found\"."}] |
        | ["gone -> gone"]                                | [{"from": "gone", "to": "gone"}]                                                       | [{"severity": "error", "code": "unknown-state", "message": "Transition \"gone -> gone\" in machines.Status names unknown state \"gone\"."}, {"severity": "error", "code": "unknown-state", "message": "Transition \"gone -> gone\" in machines.Status names unknown state \"gone\"."}, {"severity": "error", "code": "self-transition", "message": "Transition \"gone -> gone\" in machines.Status goes nowhere."}] |
        | ["open -> open"]                                | [{"from": "open", "to": "open"}]                                                       | [{"severity": "error", "code": "self-transition", "message": "Transition \"open -> open\" in machines.Status goes nowhere."}] |
        | ["open -> paid", "paid -> open", "open->paid"]  | [{"from": "open", "to": "paid"}, {"from": "paid", "to": "open"}, {"from": "open", "to": "paid"}] | [{"severity": "error", "code": "duplicate-transition", "message": "Transition \"open->paid\" is listed twice in machines.Status."}] |

  @id:machine-requires
  Rule: A machine's requires maps a state to the states that must come before it, and requires left out are none; requires that are not a mapping, null among them, are a bad-requires problem with the message where the machine is, then ".requires must map a state to the states that must come before it.", and give none; for each state it maps, in order, a state the machine does not list is an unknown-state problem with the message where the machine is, '.requires names unknown state "', the state, and '".'; states before it that are not a list of at least one piece of text are a bad-requires problem with the message where the machine is, ".requires.", the state, and " must list states.", and that state requires nothing; otherwise each state before it that the machine does not list is an unknown-state problem with the message where the machine is, ".requires.", the state, ' names unknown state "', the state before it, and '".', and the states before it are kept as listed

    Scenario Outline: reading what a machine's states require
      When the machine "Status" is read from:
        """
        {"states": ["open", "paid", "done"], "requires": <requires>}
        """
      Then the states required are:
        """
        <kept>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | requires                                  | kept                                                                                 | problems |
        | {"done": ["paid", "open"], "paid": ["open"]} | [{"state": "done", "after": ["paid", "open"]}, {"state": "paid", "after": ["open"]}] | []    |
        | {}                                        | []                                                                                   | []       |
        | null                                      | []                                                                                   | [{"severity": "error", "code": "bad-requires", "message": "machines.Status.requires must map a state to the states that must come before it."}] |
        | ["paid"]                                  | []                                                                                   | [{"severity": "error", "code": "bad-requires", "message": "machines.Status.requires must map a state to the states that must come before it."}] |
        | {"done": []}                              | []                                                                                   | [{"severity": "error", "code": "bad-requires", "message": "machines.Status.requires.done must list states."}] |
        | {"done": "paid", "paid": ["open", 1]}     | []                                                                                   | [{"severity": "error", "code": "bad-requires", "message": "machines.Status.requires.done must list states."}, {"severity": "error", "code": "bad-requires", "message": "machines.Status.requires.paid must list states."}] |
        | {"lost": ["gone", "open"]}                | [{"state": "lost", "after": ["gone", "open"]}]                                       | [{"severity": "error", "code": "unknown-state", "message": "machines.Status.requires names unknown state \"lost\"."}, {"severity": "error", "code": "unknown-state", "message": "machines.Status.requires.lost names unknown state \"gone\"."}] |
        | {"lost": 5}                               | []                                                                                   | [{"severity": "error", "code": "unknown-state", "message": "machines.Status.requires names unknown state \"lost\"."}, {"severity": "error", "code": "bad-requires", "message": "machines.Status.requires.lost must list states."}] |

  @id:machine-problems
  Rule: A machine's problems come in this order: its name's, its keys', its states', its transitions', and then those of what its states require

    Scenario: a machine with something wrong everywhere
      When the machine "status" is read from:
        """
        {"requires": {"x": ["open"]}, "transitions": ["open -> x"], "states": ["open", "open"], "extra": true}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "bad-name", "message": "Machine status \"status\" must be written in PascalCase."}, {"severity": "error", "code": "unknown-key", "message": "machines.status has unknown keys: extra."}, {"severity": "error", "code": "duplicate-state", "message": "State \"open\" is listed twice in machines.status."}, {"severity": "error", "code": "unknown-state", "message": "Transition \"open -> x\" in machines.status names unknown state \"x\"."}, {"severity": "error", "code": "unknown-state", "message": "machines.status.requires names unknown state \"x\"."}]
        """
