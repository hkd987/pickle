Feature: The shape file
  The shape file declares what a project is made of: its machines, entities, operations and jobs
  for a service, and its functions and types for a library, and which entities and operations need
  no sign-in. Pickle reads the whole file, part by part, and declares the shape only when nothing in
  it is wrong. Each part of the shape is then hashed on its own, so a change to one part rebuilds
  only what reads it.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". The shape file is given as JSON, as it reads once parsed from YAML. Shapes, units,
  problems and other values are written as JSON; a shape lists its entities, machines, operations,
  functions and types, and a list a scenario leaves out is empty; a shape lists its jobs only when
  it has some.

  @id:shape-keys
  Rule: The shape file is a mapping; anything else is refused as bad-shape with the message "The shape file must be a mapping with entities, machines and operations.", and declares no shape; keys other than entities, machines, operations, jobs, functions, types, ports, public, owned, roles, allow, tables, limits, fields, externals and command are an unknown-key problem with the message "The shape file has unknown keys: ", those keys in order joined by a comma and a space, and "."; externals that map at least one name are an externals-unsupported problem with the message 'External systems declared by contract arrive in version 2; remove "externals" for now.'

    Scenario Outline: refusing a shape file
      When this shape file is read:
        """
        <value>
        """
      Then no shape is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                   | problems |
        | "entities"                              | [{"severity": "error", "code": "bad-shape", "message": "The shape file must be a mapping with entities, machines and operations."}] |
        | null                                    | [{"severity": "error", "code": "bad-shape", "message": "The shape file must be a mapping with entities, machines and operations."}] |
        | ["entities"]                            | [{"severity": "error", "code": "bad-shape", "message": "The shape file must be a mapping with entities, machines and operations."}] |
        | {"extra": 1, "entity": {}, "types": {}, "jobs": {}} | [{"severity": "error", "code": "unknown-key", "message": "The shape file has unknown keys: extra, entity."}] |
        | {"externals": {"payments": {}}}         | [{"severity": "error", "code": "externals-unsupported", "message": "External systems declared by contract arrive in version 2; remove \"externals\" for now."}] |

    Scenario Outline: a shape file that declares nothing
      When this shape file is read:
        """
        <value>
        """
      Then the shape is:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

      Examples:
        | value                                                                          |
        | {}                                                                             |
        | {"externals": {}}                                                              |
        | {"externals": ["payments"]}                                                    |
        | {"machines": ["A"], "entities": "x", "operations": 3, "functions": null}       |
        | {"types": null, "public": null}                                                |
        | {"jobs": {}}                                                                   |
        | {"jobs": null}                                                                 |
        | {"command": {"name": "notes"}}                                                 |
        | {"roles": [], "allow": {}}                                                     |
        | {"roles": null, "allow": null}                                                 |
        | {"tables": {}}                                                                 |
        | {"tables": null}                                                               |

  @id:shape-entities
  Rule: The shape file's entities map each entity's name to its fields, read in order, and entities that are not a mapping are none; an entity's name must be a name in PascalCase that is neither reserved nor a keyword, checked as "Entity " and the name; an entity with the name of a machine is a name-clash problem with the message '"', the name, '" is both an entity and a machine.'; CheckField, CheckReply, CheckType, ClientFetch, ClientOptions, ClientPage, ClientReply, Promise, ReturnType and ServiceClient are names the typed client uses itself, and an entity with one of them is a name-clash problem with the message '"', the name, '" is a name the typed client uses itself; choose another name.'; an entity whose name in kebab case is codec, jobs, operations or routes is a file-clash problem with the message "Entity ", the name, ' would have a routes file named like one pickle writes for the whole service; choose another name.'; its fields are read at "entities." and its name, with the machines and the names of all its entities; an entity with no fields is an empty-entity problem with the message "Entity ", the name, and " needs at least one field."; its problems come in that order

    Scenario Outline: checking a shape file's entities
      When this shape file is read:
        """
        <value>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"entities": {"Cart": {"total": "money"}, "Line": {"qty": "int"}}} | [] |
        | {"machines": {"Cart": {"states": ["open"]}}, "entities": {"Cart": {"total": "money"}}} | [{"severity": "error", "code": "name-clash", "message": "\"Cart\" is both an entity and a machine."}] |
        | {"entities": {"Jobs": {"total": "money"}, "Routes": {"n": "int"}, "Codec": {"n": "int"}, "Operations": {"n": "int"}}} | [{"severity": "error", "code": "file-clash", "message": "Entity Jobs would have a routes file named like one pickle writes for the whole service; choose another name."}, {"severity": "error", "code": "file-clash", "message": "Entity Routes would have a routes file named like one pickle writes for the whole service; choose another name."}, {"severity": "error", "code": "file-clash", "message": "Entity Codec would have a routes file named like one pickle writes for the whole service; choose another name."}, {"severity": "error", "code": "file-clash", "message": "Entity Operations would have a routes file named like one pickle writes for the whole service; choose another name."}] |
        | {"entities": {"Job": {"n": "int"}, "JobRoutes": {"n": "int"}, "CodecFile": {"n": "int"}}} | [] |
        | {"entities": {"ClientPage": {"n": "int"}, "Client": {"n": "int"}, "Page": {"n": "int"}, "Reply": {"n": "int"}, "Promise": {"n": "int"}}} | [{"severity": "error", "code": "name-clash", "message": "\"ClientPage\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"Promise\" is a name the typed client uses itself; choose another name."}] |
        | {"entities": {"ClientFetch": {"n": "int"}, "ClientOptions": {"n": "int"}, "ClientReply": {"n": "int"}, "ReturnType": {"n": "int"}, "ServiceClient": {"n": "int"}}} | [{"severity": "error", "code": "name-clash", "message": "\"ClientFetch\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"ClientOptions\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"ClientReply\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"ReturnType\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"ServiceClient\" is a name the typed client uses itself; choose another name."}] |
        | {"entities": {"CheckField": {"n": "int"}, "CheckReply": {"n": "int"}, "CheckType": {"n": "int"}, "Check": {"n": "int"}}} | [{"severity": "error", "code": "name-clash", "message": "\"CheckField\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"CheckReply\" is a name the typed client uses itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"CheckType\" is a name the typed client uses itself; choose another name."}] |
        | {"machines": {"Promise": {"states": ["kept"]}}, "entities": {"Promise": {"n": "int"}}} | [{"severity": "error", "code": "name-clash", "message": "\"Promise\" is both an entity and a machine."}, {"severity": "error", "code": "name-clash", "message": "\"Promise\" is a name the typed client uses itself; choose another name."}] |
        | {"entities": {"Task": {"project": "Project", "parent": "Task"}, "Project": {"name": "text"}}} | [] |
        | {"entities": {"line": {}, "Order": "total"}} | [{"severity": "error", "code": "bad-name", "message": "Entity line \"line\" must be written in PascalCase."}, {"severity": "error", "code": "empty-entity", "message": "Entity line needs at least one field."}, {"severity": "error", "code": "bad-fields", "message": "entities.Order must map field names to types."}, {"severity": "error", "code": "empty-entity", "message": "Entity Order needs at least one field."}] |
        | {"entities": {"Cart": {"total": "Money"}}} | [{"severity": "error", "code": "unknown-type", "message": "entities.Cart.total has type \"Money\", which is neither money, int, text, bool, a declared machine nor an entity."}, {"severity": "error", "code": "empty-entity", "message": "Entity Cart needs at least one field."}] |

  @id:shape-names
  Rule: Every name under machines is a machine for the rest of the shape file, whether or not its machine could be read, and every name under types is a declared type; entities, operations, types, ports and functions are read with those names; operations are read with every entity, functions with the operations that could be read, and a function with the name of an operation is a name-clash problem with the message '"', the name, '" is both an operation and a function.', after the function's own problems; then how the functions use each other is checked; then the ports of the functions are checked against the ports that were read, where ports left out or null are none; then the jobs are read with the entities, the machines and the operations that could be read, and a job with the name of an operation is a name-clash problem with the message '"', the name, '" is both an operation and a job.', after the job's own problems; jobs left out or null are none, and jobs that are not a mapping are a bad-jobs problem with the message '"jobs" must map job names to jobs.'

    Scenario Outline: checking the names a shape file uses
      When this shape file is read:
        """
        <value>
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"machines": {"Jammed": "open"}, "entities": {"Lamp": {"state": "Jammed"}}} | [{"severity": "error", "code": "bad-machine", "message": "machines.Jammed must have states and transitions."}] |
        | {"machines": {"Jammed": "open"}, "functions": {"f": {"input": {"b": "Jammed", "r": "Report"}, "output": "int"}}, "types": {"Report": {"b": "Jammed"}}} | [{"severity": "error", "code": "bad-machine", "message": "machines.Jammed must have states and transitions."}] |
        | {"entities": {"Cart": {"total": "money"}}, "operations": {"pay": {"on": "Cart", "changes": ["total"]}, "refund": {"on": "Order", "changes": ["total"]}}} | [{"severity": "error", "code": "unknown-entity", "message": "operations.refund.on names \"Order\", which is not a declared entity."}] |
        | {"operations": {"ping": {"output": {"ok": "bool"}}}, "functions": {"ping": {"output": "int"}}} | [{"severity": "error", "code": "name-clash", "message": "\"ping\" is both an operation and a function."}] |
        | {"operations": {"ping": {"output": {"ok": "bool"}}}, "functions": {"ping": {"input": 3}}} | [{"severity": "error", "code": "bad-fields", "message": "functions.ping.input must map parameter names to types, in order."}, {"severity": "error", "code": "no-output", "message": "functions.ping must declare its output type."}, {"severity": "error", "code": "name-clash", "message": "\"ping\" is both an operation and a function."}] |
        | {"operations": {"ping": "x"}, "functions": {"ping": {"output": "int"}}} | [{"severity": "error", "code": "bad-operation", "message": "operations.ping must describe its input, changes or output."}] |
        | {"functions": {"f": {"output": "int", "uses": ["g", "h"]}, "g": {"output": "int"}}} | [{"severity": "error", "code": "unknown-function", "message": "functions.f.uses names \"h\", which is not a declared function."}] |
        | {"entities": {"Todo": {"title": "text"}}, "operations": {"tidy": {"on": "Todo", "changes": ["title"]}}, "jobs": {"tidy": {"each": "Todo", "schedule": "0 * * * *", "run": "tidy"}}} | [{"severity": "error", "code": "name-clash", "message": "\"tidy\" is both an operation and a job."}] |
        | {"entities": {"Todo": {"title": "text"}}, "operations": {"tidy": {"on": "Todo", "changes": ["title"]}}, "jobs": {"Tidy": {"each": "Todo", "schedule": "0 * * * *", "run": "tidy"}}} | [{"severity": "error", "code": "bad-name", "message": "Job Tidy \"Tidy\" must be written in camelCase, starting with a lowercase letter."}] |
        | {"entities": {"Todo": {"title": "text"}}, "operations": {"tidy": {"on": "Todo", "changes": ["title"]}, "bad": 1}, "jobs": {"sweep": {"each": "Todo", "schedule": "0 * * * *", "run": "bad"}}} | [{"severity": "error", "code": "bad-operation", "message": "operations.bad must describe its input, changes or output."}, {"severity": "error", "code": "unknown-operation", "message": "jobs.sweep.run names \"bad\", which is not a declared operation."}] |
        | {"machines": {"Phase": {"states": ["a", "b"], "transitions": ["a -> b"]}}, "entities": {"Todo": {"phase": "Phase"}}, "operations": {"tidy": {"on": "Todo", "changes": ["phase"]}}, "jobs": {"sweep": {"each": "Todo", "enters": {"phase": "c"}, "run": "tidy"}}} | [{"severity": "error", "code": "unknown-state", "message": "jobs.sweep.enters names \"c\", which is not a state of Phase."}] |
        | {"jobs": ["sweep"]} | [{"severity": "error", "code": "bad-jobs", "message": "\"jobs\" must map job names to jobs."}] |
        | {"jobs": "sweep"} | [{"severity": "error", "code": "bad-jobs", "message": "\"jobs\" must map job names to jobs."}] |
        | {"ports": ["files"], "functions": {"f": {"output": "int"}}} | [{"severity": "error", "code": "bad-ports", "message": "\"ports\" must map port names to their methods."}] |
        | {"ports": {"files": {"read": {"output": "Note"}}}, "types": {"Note": {"t": "text"}}, "functions": {"f": {"output": "int", "uses": ["g"]}, "g": {"output": "Note", "ports": ["files", "disk"]}}} | [{"severity": "error", "code": "uses-workflow", "message": "functions.f.uses names \"g\", a workflow, but only a workflow may use one: give f the ports it needs."}, {"severity": "error", "code": "unknown-port", "message": "functions.g.ports names \"disk\", which is not a declared port."}] |

  @id:shape-public
  Rule: The shape file's public lists, as text, the entities and operations that need no sign-in, and public left out or null lists none; public that is not a list of text is a bad-public problem with the message '"public" must list entities and operations that need no sign-in.'; a name that is neither an entity nor an operation that could be read is an unknown-public problem with the message '"public" names "', the name, '", which is not a declared entity or operation.'; the entities and operations public names have the access public, and all others the access authenticated

    Scenario Outline: checking what is public
      When this shape file is read:
        """
        {"entities": {"Cart": {"total": "money"}}, "operations": {"ping": {"output": {"ok": "bool"}}, "bad": 1}, "public": <public>}
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | public               | problems |
        | ["Cart", "Nope", "bad"] | [{"severity": "error", "code": "bad-operation", "message": "operations.bad must describe its input, changes or output."}, {"severity": "error", "code": "unknown-public", "message": "\"public\" names \"Nope\", which is not a declared entity or operation."}, {"severity": "error", "code": "unknown-public", "message": "\"public\" names \"bad\", which is not a declared entity or operation."}] |
        | "Cart"               | [{"severity": "error", "code": "bad-operation", "message": "operations.bad must describe its input, changes or output."}, {"severity": "error", "code": "bad-public", "message": "\"public\" must list entities and operations that need no sign-in."}] |
        | ["Cart", 1]          | [{"severity": "error", "code": "bad-operation", "message": "operations.bad must describe its input, changes or output."}, {"severity": "error", "code": "bad-public", "message": "\"public\" must list entities and operations that need no sign-in."}] |

    Scenario Outline: giving entities and operations their access
      When this shape file is read:
        """
        {"entities": {"Cart": {"total": "money"}, "Line": {"qty": "int"}}, "operations": {"ping": {"output": {"ok": "bool"}}, "pay": {"on": "Cart", "changes": ["total"]}}, "public": <public>}
        """
      Then the access of each entity and operation is:
        """
        <access>
        """

      Examples:
        | public                     | access                                                                                       |
        | ["ping", "Line", "ping"]   | {"Cart": "authenticated", "Line": "public", "ping": "public", "pay": "authenticated"}         |
        | []                         | {"Cart": "authenticated", "Line": "authenticated", "ping": "authenticated", "pay": "authenticated"} |
        | null                       | {"Cart": "authenticated", "Line": "authenticated", "ping": "authenticated", "pay": "authenticated"} |

  @id:shape-owned
  Rule: The shape file's owned is read with the entities and the operations that could be read, each with the access public gives it, and with the jobs that could be read, and owned left out is read as null; in the shape, each entity owned names is owned, and every other entity leaves owned out

    Scenario: reading a shape file with owned entities
      When this shape file is read:
        """
        {"entities": {"Todo": {"title": "text"}, "Tag": {"label": "text"}}, "operations": {"rename": {"on": "Todo", "input": {"title": "text"}, "changes": ["title"]}}, "owned": ["Todo"]}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Todo", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "owned": true}, {"name": "Tag", "fields": [{"name": "label", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}], "machines": [], "operations": [{"kind": "operation", "name": "rename", "on": "Todo", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["title"], "output": [], "access": "authenticated"}], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario Outline: checking owned against the rest of the shape file
      When this shape file is read:
        """
        <value>
        """
      Then no shape is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"entities": {"Todo": {"title": "text"}}, "public": ["Todo", "Nope"], "owned": ["Todo", "Gone"]} | [{"severity": "error", "code": "unknown-public", "message": "\"public\" names \"Nope\", which is not a declared entity or operation."}, {"severity": "error", "code": "unknown-owned", "message": "\"owned\" names \"Gone\", which is not a declared entity."}, {"severity": "error", "code": "owned-public", "message": "Entity Todo is owned and needs no sign-in; a caller who has not signed in owns no records."}] |
        | {"entities": {"Todo": {"title": "text"}}, "operations": {"peek": {"on": "Todo", "output": {"title": "text"}}}, "public": ["peek"], "owned": ["Todo"]} | [{"severity": "error", "code": "owned-public", "message": "Operation peek needs no sign-in but acts on Todo, which is owned; a caller who has not signed in owns no records."}] |
        | {"entities": {"Todo": {"title": "text"}, "Digest": {"open": "int"}}, "operations": {"tally": {"on": "Digest", "changes": ["open"]}}, "jobs": {"summarize": {"each": "Todo", "schedule": "0 * * * *", "into": "Digest", "run": "tally"}}, "owned": ["Todo"]} | [{"severity": "error", "code": "job-ownership", "message": "jobs.summarize reads Todo and stores Digest; both must be owned, or neither."}] |

  @id:shape-roles
  Rule: The shape file's roles and allow are read, each read as null when left out, with the entities as owned marks them and the operations, each with the access public gives it; in the shape, the entities and the operations are those reading roles gives back

    Scenario: reading a shape file with roles
      When this shape file is read:
        """
        {"machines": {"TaskStatus": {"states": ["todo", "done"], "transitions": ["todo -> done"]}}, "entities": {"Project": {"name": "text"}, "Task": {"title": "text", "status": "TaskStatus"}}, "operations": {"close": {"on": "Task", "changes": ["status"]}, "rename": {"on": "Task", "input": {"title": "text"}, "changes": ["title"]}}, "owned": ["Project"], "roles": ["lead", "member"], "allow": {"Project": ["lead"], "Task.status": ["lead", "member"], "close": ["lead"]}}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Project", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "owned": true, "createRoles": ["lead"]}, {"name": "Task", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "status", "type": {"kind": "machine", "machine": "TaskStatus"}}], "access": "authenticated", "moveRoles": [{"field": "status", "roles": ["lead", "member"]}]}], "machines": [{"name": "TaskStatus", "states": ["todo", "done"], "initial": "todo", "transitions": [{"from": "todo", "to": "done"}], "requires": []}], "operations": [{"kind": "operation", "name": "close", "on": "Task", "input": [], "changes": ["status"], "output": [], "access": "authenticated", "roles": ["lead"]}, {"kind": "operation", "name": "rename", "on": "Task", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["title"], "output": [], "access": "authenticated"}], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario Outline: checking roles against the rest of the shape file
      When this shape file is read:
        """
        <value>
        """
      Then no shape is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"entities": {"Page": {"title": "text"}}, "public": ["Page"], "roles": ["lead"], "allow": {"Page": ["lead"], "Gone": ["lead"]}} | [{"severity": "error", "code": "allow-public", "message": "\"allow\" names \"Page\", which needs no sign-in; a caller who has not signed in holds no roles."}, {"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"Gone\", which is neither an entity, an operation nor a machine field such as Task.status."}] |
        | {"entities": {"Note": {"text": "text"}, "Pin": {"note": "Note"}}, "owned": ["Note"], "roles": ["Lead"]} | [{"severity": "error", "code": "link-to-owned", "message": "Entity Pin links to Note in its field note, but Note is owned and Pin is not: anyone could see which record it names."}, {"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Lead\"; a role is lowercase letters, digits and underscores, starting with a letter."}] |
        | {"entities": {"Todo": {"title": "text"}}, "allow": {"Todo": ["lead"]}} | [{"severity": "error", "code": "unknown-role", "message": "\"allow.Todo\" names the role \"lead\", which \"roles\" does not list."}] |

  @id:shape-tables
  Rule: The shape file's tables is read, as null when left out, with the entities as reading roles gives them back; in the shape, the entities are those reading tables gives back

    Scenario: reading a shape file with tables
      When this shape file is read:
        """
        {"entities": {"Member": {"name": "text", "age": "int"}, "Task": {"title": "text", "assignee": "Member"}}, "roles": ["lead"], "allow": {"Member": ["lead"]}, "tables": {"Member": {"table": "staff", "columns": {"name": "full_name"}}}}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "age", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated", "createRoles": ["lead"], "adopts": {"table": "staff", "columns": [{"field": "name", "column": "full_name"}]}}, {"name": "Task", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "assignee", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated"}], "machines": [], "operations": [], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario Outline: checking tables against the rest of the shape file
      When this shape file is read:
        """
        <value>
        """
      Then no shape is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"entities": {"Note": {"text": "text"}}, "owned": ["Note"], "tables": {"Note": {"table": "notes"}}} | [{"severity": "error", "code": "owned-adopted", "message": "\"tables\" names Note, whose records are owned; pickle cannot add an owner to a table it adopts."}] |
        | {"entities": {"Todo": {"title": "text"}}, "roles": ["Lead"], "tables": {"Todo": {"table": "todos"}, "Gone": {"table": "gone"}}} | [{"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Lead\"; a role is lowercase letters, digits and underscores, starting with a letter."}, {"severity": "error", "code": "unknown-tables", "message": "\"tables\" names \"Gone\", which is not an entity."}] |
        | {"entities": {"Todo": {"title": "text"}}, "tables": "todos"} | [{"severity": "error", "code": "bad-tables", "message": "\"tables\" must map entities to the tables they adopt, such as Member: {table: staff}."}] |

  @id:shape-limits
  Rule: The shape file's limits is read, as null when left out, with the entities as reading tables gives them back, its machines, the operations as reading roles gives them back, and its jobs

    Scenario: reading a shape file with limits
      When this shape file is read:
        """
        {"machines": {"LoanStatus": {"states": ["requested", "out", "returned"], "transitions": ["requested -> out", "out -> returned"]}}, "entities": {"Member": {"name": "text"}, "Loan": {"member": "Member", "status": "LoanStatus"}}, "tables": {"Member": {"table": "staff"}}, "limits": {"Loan.member": {"atMost": 3, "while": {"status": ["requested", "out"]}}}}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "adopts": {"table": "staff", "columns": []}}, {"name": "Loan", "fields": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "status", "type": {"kind": "machine", "machine": "LoanStatus"}}], "access": "authenticated", "limits": [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["requested", "out"]}}]}], "machines": [{"name": "LoanStatus", "states": ["requested", "out", "returned"], "initial": "requested", "transitions": [{"from": "requested", "to": "out"}, {"from": "out", "to": "returned"}], "requires": []}], "operations": [], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario Outline: checking limits against the rest of the shape file
      When this shape file is read:
        """
        <value>
        """
      Then no shape is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"entities": {"Member": {"name": "text"}, "Note": {"author": "Member"}}, "owned": ["Note"], "limits": {"Note.author": {"atMost": 2}}} | [{"severity": "error", "code": "owned-limit", "message": "\"limits\" names Note.author, but Note is owned: each caller sees only their own records, so the service could not count the others."}] |
        | {"machines": {"LoanStatus": {"states": ["out", "back"], "transitions": ["out -> back"]}}, "entities": {"Member": {"name": "text"}, "Loan": {"member": "Member", "status": "LoanStatus"}}, "operations": {"giveBack": {"on": "Loan", "changes": ["status"]}}, "jobs": {"giveBackAll": {"each": "Loan", "enters": {"status": "out"}, "run": "giveBack"}}, "roles": ["Lead"], "limits": {"Loan.member": {"atMost": 1, "while": {"status": ["back"]}}}} | [{"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Lead\"; a role is lowercase letters, digits and underscores, starting with a letter."}, {"severity": "error", "code": "limit-in-job", "message": "jobs.giveBackAll runs giveBack, which changes status, and limits.Loan.member counts records by their status; a job cannot check a limit yet."}] |
        | {"entities": {"Todo": {"title": "text"}}, "limits": ["Todo"]} | [{"severity": "error", "code": "bad-limits", "message": "\"limits\" must map links to the most records that may name one record, such as Loan.member: {atMost: 3}."}] |

  @id:shape-fields
  Rule: The shape file's fields is read, as null when left out, with the entities as reading limits gives them back, the operations as reading roles gives them back, and the declared types; in the shape, the entities and the declared types are those reading fields gives back

    Scenario: reading a shape file with fields
      When this shape file is read:
        """
        {"machines": {"LoanStatus": {"states": ["out", "back"], "transitions": ["out -> back"]}}, "entities": {"Member": {"name": "text"}, "Loan": {"member": "Member", "days": "int", "fee": "money", "status": "LoanStatus"}}, "operations": {"giveBack": {"on": "Loan", "changes": ["status", "fee"]}}, "allow": {"Loan.fee": []}, "limits": {"Loan.member": {"atMost": 3}}, "fields": {"Loan.days": {"default": 7, "atLeast": 1, "atMost": 28}, "Member.name": {"blank": false}}}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "settings": [{"field": "name", "notBlank": true}]}, {"name": "Loan", "fields": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "days", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "fee", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "LoanStatus"}}], "access": "authenticated", "closed": ["fee"], "limits": [{"link": "member", "atMost": 3}], "settings": [{"field": "days", "start": 7, "atLeast": 1, "atMost": 28}]}], "machines": [{"name": "LoanStatus", "states": ["out", "back"], "initial": "out", "transitions": [{"from": "out", "to": "back"}], "requires": []}], "operations": [{"kind": "operation", "name": "giveBack", "on": "Loan", "input": [], "changes": ["status", "fee"], "output": [], "access": "authenticated"}], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario: reading a library's shape file whose fields give a declared record's field a limit
      When this shape file is read:
        """
        {"types": {"Reading": {"at": "int", "cost?": "money", "label": "text"}}, "functions": {"bill": {"input": {"reading": "Reading"}, "output": "money"}}, "fields": {"Reading.at": {"limit": 9007199254740991}, "Reading.cost": {"limit": 999999999999999}}}
        """
      Then the shape is:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "bill", "params": [{"name": "reading", "type": {"kind": "named", "name": "Reading"}}], "output": {"kind": "scalar", "scalar": "money"}, "uses": [], "internal": false}], "types": [{"kind": "record", "name": "Reading", "fields": [{"name": "at", "type": {"kind": "scalar", "scalar": "int"}, "optional": false, "limit": 9007199254740991}, {"name": "cost", "type": {"kind": "scalar", "scalar": "money"}, "optional": true, "limit": 999999999999999}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}]}
        """
      And the problems are:
        """
        []
        """

    Scenario Outline: checking fields against the rest of the shape file
      When this shape file is read:
        """
        <value>
        """
      Then no shape is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value | problems |
        | {"entities": {"Tool": {"name": "text"}}, "fields": ["Tool.name"]} | [{"severity": "error", "code": "bad-field-map", "message": "\"fields\" must map fields to what a new record may be given, such as Tool.deposit: {default: 0, atLeast: 0}."}] |
        | {"entities": {"Loan": {"fee": "money", "days": "int"}}, "operations": {"charge": {"on": "Loan", "changes": ["fee"]}}, "allow": {"Loan.fee": []}, "fields": {"Loan.fee": {"default": 0}}} | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Loan.fee, which allow closes; a new Loan starts with its zero, and only operations change it, so it may give only limit."}] |
        | {"entities": {"Loan": {"days": "int"}}, "operations": {"extend": {"on": "Loan", "changes": ["days"]}}, "roles": ["Lead"], "fields": {"Loan.days": {"atMost": 28}}} | [{"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Lead\"; a role is lowercase letters, digits and underscores, starting with a letter."}, {"severity": "error", "code": "check-on-changed", "message": "\"fields.Loan.days\" checks what a new Loan is given, but the operation extend changes days, and the result of an operation is not checked yet."}] |
        | {"types": {"Reading": {"at": "int"}}, "fields": {"Reading.at": {"limit": 9007199254740991, "default": 0}}} | [{"severity": "error", "code": "unsettable-field", "message": "\"fields\" names Reading.at, a field of the type Reading, which may give only limit."}] |

  @id:shape-read
  Rule: The shape file's problems come in this order: its keys', its externals', its machines', its entities', its operations', its types', its ports', its functions', how they use each other, how they use ports, its jobs', its public's, its owned's, its links', checked on its entities as its owned marks them, its operations and its jobs, its roles', its tables', its limits', and its fields'; when there are none, the shape's calls are checked, and a call with the group and the name of an earlier call is a call-clash problem with the message 'The typed client would have two calls named ', its group, '.', its name, '; choose another name for the operation.'; a shape file with any problem declares no shape; otherwise the shape has its entities, machines, operations, functions and declared types, its jobs when it declares at least one, and its ports when it declares at least one, each in the order the shape file writes them

    Scenario: reading a service's shape file
      When this shape file is read:
        """
        {"machines": {"CartStatus": {"states": ["open", "paid"], "transitions": ["open -> paid"]}}, "entities": {"Cart": {"total": "money", "status": "CartStatus"}}, "operations": {"pay": {"on": "Cart", "changes": ["status"]}, "ping": {"output": {"ok": "bool"}}}, "public": ["ping"]}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}], "access": "authenticated"}], "machines": [{"name": "CartStatus", "states": ["open", "paid"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}], "requires": []}], "operations": [{"kind": "operation", "name": "pay", "on": "Cart", "input": [], "changes": ["status"], "output": [], "access": "authenticated"}, {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario: reading a library's shape file
      When this shape file is read:
        """
        {"functions": {"count": {"input": {"steps": "Step[]"}, "output": "int", "uses": ["size"]}, "size": {"input": {"step": "Step"}, "output": "int", "internal": true}}, "types": {"Step": {"line": "int"}}}
        """
      Then the shape is:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "count", "params": [{"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["size"], "internal": false}, {"kind": "function", "name": "size", "params": [{"name": "step", "type": {"kind": "named", "name": "Step"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": true}], "types": [{"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]}
        """
      And the problems are:
        """
        []
        """

    Scenario: a shape file with something wrong in every part
      When this shape file is read:
        """
        {"owned": "E", "public": ["Nope"], "jobs": {"j": {"each": "E", "schedule": "x", "run": "op"}}, "functions": {"f": {"output": "int", "uses": ["f"]}}, "types": {"T": []}, "operations": {"op": {}}, "entities": {"E": {}}, "machines": {"M": {"states": []}}, "externals": {"x": 1}, "extra": 1}
        """
      Then no shape is declared
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-key", "message": "The shape file has unknown keys: extra."}, {"severity": "error", "code": "externals-unsupported", "message": "External systems declared by contract arrive in version 2; remove \"externals\" for now."}, {"severity": "error", "code": "bad-states", "message": "machines.M.states must list at least one state."}, {"severity": "error", "code": "empty-entity", "message": "Entity E needs at least one field."}, {"severity": "error", "code": "no-output", "message": "operations.op must change an entity field or declare an output."}, {"severity": "error", "code": "bad-enum", "message": "types.T must list at least one value, each a non-empty piece of text."}, {"severity": "error", "code": "uses-itself", "message": "functions.f.uses names the function itself; it may call itself without that."}, {"severity": "error", "code": "bad-schedule", "message": "jobs.j.schedule \"x\": must have five fields (minute hour day month weekday) or six (second minute hour day month weekday)."}, {"severity": "error", "code": "unknown-public", "message": "\"public\" names \"Nope\", which is not a declared entity or operation."}, {"severity": "error", "code": "bad-owned", "message": "\"owned\" must list the entities whose records belong to the user who created them."}]
        """

    Scenario: reading a library's shape file with ports
      When this shape file is read:
        """
        {"ports": {"files": {"read": {"input": {"path": "text"}, "output?": "Note"}, "write": {"input": {"path": "text", "note": "Note"}}}}, "functions": {"index": {"input": {"dir": "text"}, "output": "int", "uses": ["title"], "ports": ["files"]}, "title": {"input": {"note": "Note"}, "output": "text"}}, "types": {"Note": {"title": "text"}}}
        """
      Then the shape is:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["title"], "internal": false, "ports": ["files"]}, {"kind": "function", "name": "title", "params": [{"name": "note", "type": {"kind": "named", "name": "Note"}}], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": false}], "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}], "ports": [{"name": "files", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true}, {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "named", "name": "Note"}}], "optional": false}]}]}
        """
      And the problems are:
        """
        []
        """

    Scenario: a library's shape file with something wrong in every part
      When this shape file is read:
        """
        {"ports": {"Files": {"read": {"output": "Nope"}}}, "functions": {"f": {"output": "int", "uses": ["f", "g"], "ports": ["disk"]}, "g": {"output": "int", "ports": ["Files"]}}, "types": {"T": []}}
        """
      Then no shape is declared
      And the problems are:
        """
        [{"severity": "error", "code": "bad-enum", "message": "types.T must list at least one value, each a non-empty piece of text."}, {"severity": "error", "code": "bad-name", "message": "Port Files \"Files\" must be written in camelCase, starting with a lowercase letter."}, {"severity": "error", "code": "unknown-type", "message": "ports.Files.read.output has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}, {"severity": "error", "code": "uses-itself", "message": "functions.f.uses names the function itself; it may call itself without that."}, {"severity": "error", "code": "unknown-port", "message": "functions.f.ports names \"disk\", which is not a declared port."}, {"severity": "error", "code": "missing-port", "message": "functions.f.uses names \"g\", which needs the port \"Files\"; list it under ports."}]
        """

    Scenario: reading a service's shape file with jobs
      When this shape file is read:
        """
        {"machines": {"TodoStatus": {"states": ["open", "done"], "transitions": ["open -> done"]}}, "entities": {"Todo": {"title": "text", "status": "TodoStatus"}, "Notice": {"message": "text"}}, "operations": {"finish": {"on": "Todo", "changes": ["status"]}, "announce": {"on": "Notice", "input": {"title": "text"}, "changes": ["message"]}}, "jobs": {"finishAll": {"each": "Todo", "schedule": "0 0 * * *", "run": "finish"}, "announceDone": {"each": "Todo", "enters": {"status": "done"}, "into": "Notice", "run": "announce"}}}
        """
      Then the shape's jobs are:
        """
        [{"name": "finishAll", "each": "Todo", "trigger": {"kind": "schedule", "schedule": {"text": "0 0 * * *", "seconds": [0], "minutes": [0], "hours": [0], "days": [], "months": [], "weekdays": []}}, "run": "finish"}, {"name": "announceDone", "each": "Todo", "trigger": {"kind": "enters", "field": "status", "state": "done"}, "into": "Notice", "run": "announce"}]
        """
      And the problems are:
        """
        []
        """

    Scenario: reading a service's shape file with links
      When this shape file is read:
        """
        {"entities": {"Project": {"name": "text"}, "Task": {"project": "Project", "title": "text"}}, "operations": {"move": {"on": "Task", "input": {"to": "Project"}, "changes": ["project"]}}}
        """
      Then the shape is:
        """
        {"entities": [{"name": "Project", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}, {"name": "Task", "fields": [{"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}, {"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}], "machines": [], "operations": [{"kind": "operation", "name": "move", "on": "Task", "input": [{"name": "to", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}], "changes": ["project"], "output": [], "access": "authenticated"}], "functions": [], "types": []}
        """
      And the problems are:
        """
        []
        """

    Scenario: a link the shape may not have declares no shape
      When this shape file is read:
        """
        {"entities": {"Note": {"text": "text"}, "Pin": {"note": "Note"}}, "owned": ["Note"]}
        """
      Then no shape is declared
      And the problems are:
        """
        [{"severity": "error", "code": "link-to-owned", "message": "Entity Pin links to Note in its field note, but Note is owned and Pin is not: anyone could see which record it names."}]
        """

    Scenario: a types section that is not a mapping
      When this shape file is read:
        """
        {"types": ["Step"]}
        """
      Then no shape is declared
      And the problems are:
        """
        [{"severity": "error", "code": "bad-types", "message": "\"types\" must map type names to records or enums."}]
        """

    Scenario: operations the typed client would call by the name of another call declare no shape
      When this shape file is read:
        """
        {"machines": {"CartStatus": {"states": ["open", "paid"], "transitions": ["open -> paid"]}}, "entities": {"Cart": {"total": "money", "status": "CartStatus"}, "Operation": {"n": "int"}}, "operations": {"create": {"on": "Cart", "changes": ["total"]}, "moveStatus": {"on": "Cart", "changes": ["total"]}, "list": {"output": {"ok": "bool"}}, "get": {"on": "Operation", "changes": ["n"]}, "moveTotal": {"on": "Cart", "changes": ["total"]}}}
        """
      Then no shape is declared
      And the problems are:
        """
        [{"severity": "error", "code": "call-clash", "message": "The typed client would have two calls named carts.create; choose another name for the operation."}, {"severity": "error", "code": "call-clash", "message": "The typed client would have two calls named carts.moveStatus; choose another name for the operation."}, {"severity": "error", "code": "call-clash", "message": "The typed client would have two calls named operations.list; choose another name for the operation."}, {"severity": "error", "code": "call-clash", "message": "The typed client would have two calls named operations.get; choose another name for the operation."}]
        """

    Scenario: a machine field that only operations move has no call, so an operation may take its move name
      When this shape file is read:
        """
        {"machines": {"CartStatus": {"states": ["open", "paid"], "transitions": ["open -> paid"]}}, "entities": {"Cart": {"total": "money", "status": "CartStatus"}}, "operations": {"moveStatus": {"on": "Cart", "changes": ["status"]}}, "allow": {"Cart.status": []}}
        """
      Then a shape is declared
      And the problems are:
        """
        []
        """

    Scenario: calls are checked only when the shape file has no other problem
      When this shape file is read:
        """
        {"machines": {"CartStatus": {"states": ["open", "paid"], "transitions": ["open -> paid"]}}, "entities": {"Cart": {"total": "money", "status": "CartStatus"}, "Operation": {"n": "int"}}, "operations": {"create": {"on": "Cart", "changes": ["total"]}, "moveStatus": {"on": "Cart", "changes": ["total"]}, "list": {"output": {"ok": "bool"}}, "get": {"on": "Operation", "changes": ["n"]}, "moveTotal": {"on": "Cart", "changes": ["total"]}}, "public": ["Nope"]}
        """
      Then no shape is declared
      And the problems are:
        """
        [{"severity": "error", "code": "unknown-public", "message": "\"public\" names \"Nope\", which is not a declared entity or operation."}]
        """

  @id:shape-units
  Rule: A shape's units are one per entity, then machine, then operation, then function, then declared type, then port, each in the order of the shape; an entity's id is "entity:" and its name, and its unit has its access and its fields; a machine's id is "machine:" and its name, and its unit has its states, its transitions each written as its from state, -> and its to state, and what its states require, each as the state and the states after which it comes; an operation's id is "operation:" and its name, and its unit has the entity it acts on or null, its access, its input, its changes and its output; a function's id is "function:" and its name, and its unit has its parameters, its output, its uses and whether it is internal, and then, for a workflow, the ports it lists; a declared type's id is "type:" and its name, and its unit has an enum's values, a record's fields and then its tag when it has one, or a union's variants, each with its name, its fields and the record it names when it names one; a field or parameter in a unit has its name and its type printed as the shape file writes it, and a declared type's field also says whether it is optional; a port's id is "port:" and its name, and its unit has its methods, each with its name, its parameters, its output printed as the shape file writes it or null when it has none, and whether it is optional

    Scenario: the units of a service's shape
      When the units of this shape are listed:
        """
        {"entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}], "access": "authenticated"}], "machines": [{"name": "CartStatus", "states": ["open", "paid", "done"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}, {"from": "paid", "to": "done"}], "requires": [{"state": "done", "after": ["paid", "open"]}]}], "operations": [{"kind": "operation", "name": "pay", "on": "Cart", "input": [{"name": "code", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["status"], "output": [], "access": "authenticated"}, {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"}]}
        """
      Then the units are:
        """
        [{"id": "entity:Cart", "unit": {"access": "authenticated", "fields": [{"name": "total", "type": "money"}, {"name": "status", "type": "CartStatus"}]}}, {"id": "machine:CartStatus", "unit": {"states": ["open", "paid", "done"], "transitions": ["open->paid", "paid->done"], "requires": [{"state": "done", "after": ["paid", "open"]}]}}, {"id": "operation:pay", "unit": {"on": "Cart", "access": "authenticated", "input": [{"name": "code", "type": "text"}], "changes": ["status"], "output": []}}, {"id": "operation:ping", "unit": {"on": null, "access": "public", "input": [], "changes": [], "output": [{"name": "ok", "type": "bool"}]}}]
        """

    Scenario: the units of a library's shape
      When the units of this shape are listed:
        """
        {"functions": [{"kind": "function", "name": "count", "params": [{"name": "steps", "type": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}, {"name": "r", "type": {"kind": "result", "value": {"kind": "json"}, "error": {"kind": "scalar", "scalar": "text"}}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": ["size"], "internal": true}], "types": [{"kind": "enum", "name": "Color", "values": ["red", "green"]}, {"kind": "record", "name": "Step", "fields": [{"name": "line", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}]}, {"kind": "record", "name": "Add", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "tag": "add"}, {"kind": "union", "name": "Expr", "variants": [{"name": "add", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "record": "Add"}, {"name": "zero", "fields": []}]}]}
        """
      Then the units are:
        """
        [{"id": "function:count", "unit": {"params": [{"name": "steps", "type": "Step[]"}, {"name": "r", "type": "result<json, text>"}], "output": "int", "uses": ["size"], "internal": true}}, {"id": "type:Color", "unit": {"values": ["red", "green"]}}, {"id": "type:Step", "unit": {"fields": [{"name": "line", "type": "int", "optional": false}, {"name": "note", "type": "text", "optional": true}]}}, {"id": "type:Add", "unit": {"fields": [{"name": "n", "type": "int", "optional": false}], "tag": "add"}}, {"id": "type:Expr", "unit": {"variants": [{"name": "add", "fields": [{"name": "n", "type": "int", "optional": false}], "record": "Add"}, {"name": "zero", "fields": []}]}}]
        """

    Scenario: the units of a library's shape with ports
      When the units of this shape are listed:
        """
        {"entities": [], "machines": [], "operations": [], "functions": [{"kind": "function", "name": "index", "params": [{"name": "dir", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "int"}, "uses": [], "internal": false, "ports": ["files", "clock"]}, {"kind": "function", "name": "title", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "uses": [], "internal": true}], "types": [{"kind": "record", "name": "Note", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]}], "ports": [{"name": "files", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "list", "of": {"kind": "named", "name": "Note"}}, "optional": true}, {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "note", "type": {"kind": "result", "value": {"kind": "named", "name": "Note"}, "error": {"kind": "json"}}}], "optional": false}]}, {"name": "clock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]}
        """
      Then the units are:
        """
        [{"id": "function:index", "unit": {"params": [{"name": "dir", "type": "text"}], "output": "int", "uses": [], "internal": false, "ports": ["files", "clock"]}}, {"id": "function:title", "unit": {"params": [], "output": "text", "uses": [], "internal": true}}, {"id": "type:Note", "unit": {"fields": [{"name": "title", "type": "text", "optional": false}]}}, {"id": "port:files", "unit": {"methods": [{"name": "read", "params": [{"name": "path", "type": "text"}], "output": "Note[]", "optional": true}, {"name": "write", "params": [{"name": "path", "type": "text"}, {"name": "note", "type": "result<Note, json>"}], "output": null, "optional": false}]}}, {"id": "port:clock", "unit": {"methods": [{"name": "now", "params": [], "output": "int", "optional": false}]}}]
        """

    Scenario: an empty shape has no units
      When the units of this shape are listed:
        """
        {}
        """
      Then the units are:
        """
        []
        """
