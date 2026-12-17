Feature: Records that belong to the user who created them
  A service's shape file lists under owned the entities whose records each belong to the user who
  created them. The service stores who that is beside each record and never shows it, and the
  database itself shows a record only to its owner. Pickle reads owned against the shape's
  entities, operations and jobs, and reports in plain words what cannot work: a record nobody who
  is signed out could own, a field that would clash with the owner pickle stores, and a job that
  would move records between users or out of their reach.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Entities, operations, jobs, problems and other values are written as JSON. Unless a
  scenario says otherwise, the shape declares the entities Todo, with a title (text), Digest, with
  open (int), Note, with a body (text), Account, with an owner (text), and Page, with a body
  (text), which needs no sign-in; the operations rename, on Todo, which changes its title; peek, on
  Todo, which needs no sign-in and gives its title; ping, on no entity, which needs no sign-in; and
  tally, on Digest, which changes open; and the jobs sweep, which runs rename on each Todo, and
  summarize, which runs tally on a new Digest for each Todo.

  Background:
    Given the shape declares these entities, operations and jobs:
      """
      {"entities": [
        {"name": "Todo", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
        {"name": "Digest", "fields": [{"name": "open", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated"},
        {"name": "Note", "fields": [{"name": "body", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
        {"name": "Account", "fields": [{"name": "owner", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
        {"name": "Page", "fields": [{"name": "body", "type": {"kind": "scalar", "scalar": "text"}}], "access": "public"}
       ],
       "operations": [
        {"kind": "operation", "name": "rename", "on": "Todo", "input": [], "changes": ["title"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "peek", "on": "Todo", "input": [], "changes": [], "output": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "access": "public"},
        {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"},
        {"kind": "operation", "name": "tally", "on": "Digest", "input": [], "changes": ["open"], "output": [], "access": "authenticated"}
       ],
       "jobs": [
        {"name": "sweep", "each": "Todo", "trigger": {"kind": "schedule", "schedule": {"text": "0 * * * *", "seconds": [0], "minutes": [0], "hours": [], "days": [], "months": [], "weekdays": []}}, "run": "rename"},
        {"name": "summarize", "each": "Todo", "trigger": {"kind": "schedule", "schedule": {"text": "0 * * * *", "seconds": [0], "minutes": [0], "hours": [], "days": [], "months": [], "weekdays": []}}, "into": "Digest", "run": "tally"}
       ]}
      """

  @id:owned-list
  Rule: owned lists, as text, the entities whose records belong to the user who created them, and owned left out or null lists none; owned that is not a list of text is a bad-owned problem with the message '"owned" must list the entities whose records belong to the user who created them.', and owns none; a name that is not a declared entity is an unknown-owned problem with the message '"owned" names "', the name, '", which is not a declared entity.'; the owned entities are the declared entities owned names, each once, in the order owned first names them

    Scenario Outline: reading owned
      When owned is read from:
        """
        <owned>
        """
      Then the owned entities are:
        """
        <entities>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | owned                    | entities         | problems |
        | null                     | []               | []       |
        | []                       | []               | []       |
        | ["Note"]                 | ["Note"]         | []       |
        | ["Nope", "Note", "Nada"] | ["Note"]         | [{"severity": "error", "code": "unknown-owned", "message": "\"owned\" names \"Nope\", which is not a declared entity."}, {"severity": "error", "code": "unknown-owned", "message": "\"owned\" names \"Nada\", which is not a declared entity."}] |
        | ["ping"]                 | []               | [{"severity": "error", "code": "unknown-owned", "message": "\"owned\" names \"ping\", which is not a declared entity."}] |
        | "Note"                   | []               | [{"severity": "error", "code": "bad-owned", "message": "\"owned\" must list the entities whose records belong to the user who created them."}] |
        | ["Note", 1]              | []               | [{"severity": "error", "code": "bad-owned", "message": "\"owned\" must list the entities whose records belong to the user who created them."}] |
        | {"Note": true}           | []               | [{"severity": "error", "code": "bad-owned", "message": "\"owned\" must list the entities whose records belong to the user who created them."}] |

    Scenario: naming an entity more than once
      Given the operation peek needs sign-in
      When owned is read from:
        """
        ["Todo", "Note", "Digest", "Todo", "Note"]
        """
      Then the owned entities are:
        """
        ["Todo", "Note", "Digest"]
        """
      And the problems are:
        """
        []
        """

  @id:owned-public
  Rule: An owned entity that needs no sign-in is an owned-public problem with the message "Entity ", its name, " is owned and needs no sign-in; a caller who has not signed in owns no records."; an operation that needs no sign-in and acts on an owned entity is an owned-public problem with the message "Operation ", its name, " needs no sign-in but acts on ", the entity, ", which is owned; a caller who has not signed in owns no records."; an operation that acts on no entity may need no sign-in

    Scenario Outline: owning what needs no sign-in
      When owned is read from:
        """
        <owned>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | owned               | problems |
        | ["Page"]            | [{"severity": "error", "code": "owned-public", "message": "Entity Page is owned and needs no sign-in; a caller who has not signed in owns no records."}] |
        | ["Todo", "Digest"]  | [{"severity": "error", "code": "owned-public", "message": "Operation peek needs no sign-in but acts on Todo, which is owned; a caller who has not signed in owns no records."}] |
        | ["Digest", "Note"]  | [{"severity": "error", "code": "job-ownership", "message": "jobs.summarize reads Todo and stores Digest; both must be owned, or neither."}] |

  @id:owner-field
  Rule: An owned entity with a field named owner is an owner-field problem with the message "Entity ", its name, ' is owned, so pickle stores its owner itself; rename its field "owner".'; an entity that is not owned may have a field named owner

    Scenario Outline: a field named owner
      When owned is read from:
        """
        <owned>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | owned       | problems |
        | ["Account"] | [{"severity": "error", "code": "owner-field", "message": "Entity Account is owned, so pickle stores its owner itself; rename its field \"owner\"."}] |
        | ["Note"]    | []       |

  @id:job-ownership
  Rule: A job that stores new records (into) must store an owned entity when the entity it reads (each) is owned, and an entity that is not owned when it is not; otherwise it is a job-ownership problem with the message "jobs.", its name, " reads ", the entity it reads, " and stores ", the entity it stores, "; both must be owned, or neither."; a job that stores no new records may read any entity

    Scenario Outline: what a job reads and stores
      Given the operation peek needs sign-in
      When owned is read from:
        """
        <owned>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | owned              | problems |
        | ["Todo"]           | [{"severity": "error", "code": "job-ownership", "message": "jobs.summarize reads Todo and stores Digest; both must be owned, or neither."}] |
        | ["Digest"]         | [{"severity": "error", "code": "job-ownership", "message": "jobs.summarize reads Todo and stores Digest; both must be owned, or neither."}] |
        | ["Todo", "Digest"] | []       |

  @id:owned-order
  Rule: owned's problems come in this order: those of the list itself, in the order it names them; then each entity's, in the order the shape declares them, an entity's owned-public problem before its owner-field problem; then each operation's, in the order the shape declares them; then each job's, in the order the shape declares them

    Scenario: something wrong in every part
      When owned is read from:
        """
        ["Page", "Account", "Nope", "Todo"]
        """
      Then the owned entities are:
        """
        ["Page", "Account", "Todo"]
        """
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-owned", "message": "\"owned\" names \"Nope\", which is not a declared entity."}, {"severity": "error", "code": "owner-field", "message": "Entity Account is owned, so pickle stores its owner itself; rename its field \"owner\"."}, {"severity": "error", "code": "owned-public", "message": "Entity Page is owned and needs no sign-in; a caller who has not signed in owns no records."}, {"severity": "error", "code": "owned-public", "message": "Operation peek needs no sign-in but acts on Todo, which is owned; a caller who has not signed in owns no records."}, {"severity": "error", "code": "job-ownership", "message": "jobs.summarize reads Todo and stores Digest; both must be owned, or neither."}]
        """

    Scenario: an entity both public and with a field named owner
      Given the entity Page has a field named owner
      When owned is read from:
        """
        ["Page"]
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "owned-public", "message": "Entity Page is owned and needs no sign-in; a caller who has not signed in owns no records."}, {"severity": "error", "code": "owner-field", "message": "Entity Page is owned, so pickle stores its owner itself; rename its field \"owner\"."}]
        """
