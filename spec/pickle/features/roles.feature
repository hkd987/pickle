Feature: Roles a signed-in caller holds
  A service's shape file lists under roles the roles its callers may hold, and maps under allow
  what needs one of them: creating an entity's record, calling an operation, or moving an entity's
  machine field. Whatever allow does not name stays open to every signed-in caller. Pickle reads
  roles and allow against the shape's entities and operations, gives each the roles it needs, and
  reports in plain words what cannot work: a name that is not a role, something allow names that
  the shape does not have, a role roles does not list, and a role on what needs no sign-in, since
  a caller who has not signed in holds no roles. A field allow gives no roles is closed: only the
  operations that change it do, so their rules hold for every change. No route moves a closed
  machine field, and a record is created without a closed field of any other kind, which starts
  at its type's zero. A link cannot be closed, since a record is given its links when it is made.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Entities, operations, problems and other values are written as JSON. Unless a scenario
  says otherwise, the shape declares the entities Project, with a name (text) and a status
  (ProjectStatus); Task, with a title (text), points (int), a project (a link to a Project), a
  status (TaskStatus) and a review (Review); and Page, with a body (text) and shown (Light), which
  needs no sign-in; and the operations archive, on Project, which changes its status; assign, on
  Task, which changes its title and its points; peek, on Task, which needs no sign-in and gives its
  title; ping, on no entity, which needs no sign-in; and tally, on no entity.

  Background:
    Given the shape declares these entities and operations:
      """
      {"entities": [
        {"name": "Project", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "status", "type": {"kind": "machine", "machine": "ProjectStatus"}}], "access": "authenticated"},
        {"name": "Task", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "points", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}, {"name": "status", "type": {"kind": "machine", "machine": "TaskStatus"}}, {"name": "review", "type": {"kind": "machine", "machine": "Review"}}], "access": "authenticated"},
        {"name": "Page", "fields": [{"name": "body", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "shown", "type": {"kind": "machine", "machine": "Light"}}], "access": "public"}
       ],
       "operations": [
        {"kind": "operation", "name": "archive", "on": "Project", "input": [], "changes": ["status"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "assign", "on": "Task", "input": [{"name": "to", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["title", "points"], "output": [], "access": "authenticated"},
        {"kind": "operation", "name": "peek", "on": "Task", "input": [], "changes": [], "output": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "access": "public"},
        {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"},
        {"kind": "operation", "name": "tally", "input": [], "changes": [], "output": [{"name": "count", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated"}
       ]}
      """

  @id:roles-list
  Rule: roles lists, as text, the roles a signed-in caller may hold, and roles left out or null lists none; roles that is not a list of text is a bad-roles problem with the message '"roles" must list role names, such as [lead, member].', and lists none; a role that is not a state name is a bad-role problem with the message '"roles" names "', the role, '"; a role is lowercase letters, digits and underscores, starting with a letter.', and is not listed; a role listed again is a duplicate-role problem with the message '"roles" lists "', the role, '" twice.', and is listed once; the roles are listed in the order roles first names them

    Scenario Outline: reading roles
      When roles and allow are read from:
        """
        {"roles": <roles>, "allow": null}
        """
      Then the roles are:
        """
        <listed>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | roles                                    | listed              | problems |
        | null                                     | []                  | []       |
        | []                                       | []                  | []       |
        | ["lead", "member"]                       | ["lead", "member"]  | []       |
        | ["lead", "Lead", "on call", "lead_2"]    | ["lead", "lead_2"]  | [{"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Lead\"; a role is lowercase letters, digits and underscores, starting with a letter."}, {"severity": "error", "code": "bad-role", "message": "\"roles\" names \"on call\"; a role is lowercase letters, digits and underscores, starting with a letter."}] |
        | ["member", "lead", "member", "member"]   | ["member", "lead"]  | [{"severity": "error", "code": "duplicate-role", "message": "\"roles\" lists \"member\" twice."}, {"severity": "error", "code": "duplicate-role", "message": "\"roles\" lists \"member\" twice."}] |
        | "lead"                                   | []                  | [{"severity": "error", "code": "bad-roles", "message": "\"roles\" must list role names, such as [lead, member]."}] |
        | ["lead", 1]                              | []                  | [{"severity": "error", "code": "bad-roles", "message": "\"roles\" must list role names, such as [lead, member]."}] |
        | {"lead": true}                           | []                  | [{"severity": "error", "code": "bad-roles", "message": "\"roles\" must list role names, such as [lead, member]."}] |

    Scenario: roles left out of the shape file
      When roles and allow are read from:
        """
        {"allow": null}
        """
      Then the roles are:
        """
        []
        """
      And the problems are:
        """
        []
        """

  @id:allow-map
  Rule: allow maps names to the roles that may do what each names, and allow left out or null maps none; allow that is not a mapping is a bad-allow problem with the message '"allow" must map what needs a role to the roles that may do it, such as Project: [lead].', and maps none; a name whose value is not a list of text is a bad-allow problem with the message '"allow.', the name, '" must list at least one role.', and needs no role, and so is a name whose value is an empty list, unless the name is one of an entity's fields

    Scenario Outline: reading what allow maps
      When roles and allow are read from:
        """
        {"roles": ["lead", "member"], "allow": <allow>}
        """
      Then the problems are:
        """
        <problems>
        """
      And the entity Project needs these roles to create one:
        """
        <create>
        """

      Examples:
        | allow                            | create     | problems |
        | null                             | null       | []       |
        | {}                               | null       | []       |
        | {"Project": ["lead"]}            | ["lead"]   | []       |
        | ["Project"]                      | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow\" must map what needs a role to the roles that may do it, such as Project: [lead]."}] |
        | "Project"                        | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow\" must map what needs a role to the roles that may do it, such as Project: [lead]."}] |
        | {"Project": []}                  | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Project\" must list at least one role."}] |
        | {"Project.status": []}           | null       | []       |
        | {"Task.title": []}               | null       | []       |
        | {"archive": []}                  | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow.archive\" must list at least one role."}] |
        | {"Project": "lead"}              | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Project\" must list at least one role."}] |
        | {"Project": ["lead", 2]}         | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Project\" must list at least one role."}] |
        | {"Project": null}                | null       | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Project\" must list at least one role."}] |

  @id:allow-names
  Rule: A name allow maps is an entity's name, for creating one; an operation's name, for calling it; or an entity's name, "." and the name of one of that entity's fields, for moving or closing that field; any other name is an unknown-allow problem with the message '"allow" names "', the name, '", which is neither an entity, an operation nor a machine field such as Task.status.', and needs no role

    Scenario Outline: naming what needs a role
      When roles and allow are read from:
        """
        {"roles": ["lead", "member"], "allow": {"<name>": ["lead"]}}
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | name            | problems |
        | Project         | []       |
        | archive         | []       |
        | tally           | []       |
        | Task.status     | []       |
        | Task.review     | []       |
        | Ghost           | [{"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"Ghost\", which is neither an entity, an operation nor a machine field such as Task.status."}] |
        | project         | [{"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"project\", which is neither an entity, an operation nor a machine field such as Task.status."}] |
        | Task.ghost      | [{"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"Task.ghost\", which is neither an entity, an operation nor a machine field such as Task.status."}] |
        | Ghost.status    | [{"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"Ghost.status\", which is neither an entity, an operation nor a machine field such as Task.status."}] |
        | Task.status.to  | [{"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"Task.status.to\", which is neither an entity, an operation nor a machine field such as Task.status."}] |
        | archive.status  | [{"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"archive.status\", which is neither an entity, an operation nor a machine field such as Task.status."}] |

  @id:allow-roles
  Rule: A role a name's list names that roles does not list is an unknown-role problem with the message '"allow.', the name, '" names the role "', the role, '", which "roles" does not list.', once for each such role, in the order the list first names them; a name with an unknown role needs no role

    Scenario Outline: naming roles that are not listed
      When roles and allow are read from:
        """
        {"roles": <roles>, "allow": {"archive": <allowed>}}
        """
      Then the problems are:
        """
        <problems>
        """
      And the operation archive needs these roles to call it:
        """
        <needs>
        """

      Examples:
        | roles               | allowed                           | needs              | problems |
        | ["lead", "member"]  | ["member", "lead"]                | ["member", "lead"] | []       |
        | ["lead", "member"]  | ["lead", "boss", "chief", "boss"] | null               | [{"severity": "error", "code": "unknown-role", "message": "\"allow.archive\" names the role \"boss\", which \"roles\" does not list."}, {"severity": "error", "code": "unknown-role", "message": "\"allow.archive\" names the role \"chief\", which \"roles\" does not list."}] |
        | null                | ["lead"]                          | null               | [{"severity": "error", "code": "unknown-role", "message": "\"allow.archive\" names the role \"lead\", which \"roles\" does not list."}] |
        | ["lead", "Boss"]    | ["Boss"]                          | null               | [{"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Boss\"; a role is lowercase letters, digits and underscores, starting with a letter."}, {"severity": "error", "code": "unknown-role", "message": "\"allow.archive\" names the role \"Boss\", which \"roles\" does not list."}] |

  @id:allow-public
  Rule: A name allow maps to one or more roles that needs no sign-in is an allow-public problem with the message '"allow" names "', the name, '", which needs no sign-in; a caller who has not signed in holds no roles.', and needs no role; an entity needs no sign-in when its access is public, and so does each of its machine fields; an operation needs no sign-in when its access is public, whatever the entity it is on

    Scenario Outline: a role on what needs no sign-in
      When roles and allow are read from:
        """
        {"roles": ["lead", "member"], "allow": {"<name>": ["lead"]}}
        """
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | name        | problems |
        | Page        | [{"severity": "error", "code": "allow-public", "message": "\"allow\" names \"Page\", which needs no sign-in; a caller who has not signed in holds no roles."}] |
        | Page.shown  | [{"severity": "error", "code": "allow-public", "message": "\"allow\" names \"Page.shown\", which needs no sign-in; a caller who has not signed in holds no roles."}] |
        | peek        | [{"severity": "error", "code": "allow-public", "message": "\"allow\" names \"peek\", which needs no sign-in; a caller who has not signed in holds no roles."}] |
        | ping        | [{"severity": "error", "code": "allow-public", "message": "\"allow\" names \"ping\", which needs no sign-in; a caller who has not signed in holds no roles."}] |
        | assign      | []       |

  @id:allow-fields
  Rule: Only a machine field is given roles, and a link is never named: a list that names one or more roles for one of an entity's fields that is neither a machine field nor a link is a bad-allow problem with the message '"allow.', the name, '" names roles, but ', the field's name, ' is not a machine field; an empty list closes it, so that only operations change it.'; a list of text, empty or not, for one of an entity's fields that is a link is a bad-allow problem with the message '"allow.', the name, '" names a link; a ', the entity's name, ' is given its ', the field's name, ' when it is made, so a link cannot be closed or given roles.'; either needs no role and closes nothing

    Scenario Outline: naming a field that is not a machine field
      When roles and allow are read from:
        """
        {"roles": ["lead"], "allow": {"<name>": <allowed>}}
        """
      Then the problems are:
        """
        <problems>
        """
      And the entity Task needs these roles to move its fields:
        """
        null
        """
      And the entity Task closes these fields:
        """
        null
        """

      Examples:
        | name         | allowed           | problems |
        | Task.title   | ["lead"]          | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Task.title\" names roles, but title is not a machine field; an empty list closes it, so that only operations change it."}] |
        | Task.points  | ["lead", "lead"]  | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Task.points\" names roles, but points is not a machine field; an empty list closes it, so that only operations change it."}] |
        | Task.project | []                | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Task.project\" names a link; a Task is given its project when it is made, so a link cannot be closed or given roles."}] |
        | Task.project | ["lead"]          | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Task.project\" names a link; a Task is given its project when it is made, so a link cannot be closed or given roles."}] |
        | Task.project | "lead"            | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Task.project\" must list at least one role."}] |
        | Task.title   | [1]               | [{"severity": "error", "code": "bad-allow", "message": "\"allow.Task.title\" must list at least one role."}] |

  @id:allow-closed
  Rule: An empty list for one of an entity's fields that is not a link closes the field, so that only the operations on the entity that change it change it; a closed field that no operation on its entity changes is a never-moves problem with the message '"allow.', the name, '" lists no roles, so only operations on ', the entity's name, ' may change ', the field's name, ', and none of them changes it.', and is closed all the same; closing a field gives no role to anyone, so it needs no roles listed and may close a field of an entity that needs no sign-in

    Scenario Outline: closing a machine field
      When roles and allow are read from:
        """
        {"roles": ["lead"], "allow": {"<name>": []}}
        """
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> needs these roles to move its fields:
        """
        [{"field": "<field>", "roles": []}]
        """
      And the entity <entity> closes these fields:
        """
        null
        """

      Examples:
        | name           | entity  | field  | problems |
        | Project.status | Project | status | []       |
        | Task.status    | Task    | status | [{"severity": "error", "code": "never-moves", "message": "\"allow.Task.status\" lists no roles, so only operations on Task may change status, and none of them changes it."}] |
        | Task.review    | Task    | review | [{"severity": "error", "code": "never-moves", "message": "\"allow.Task.review\" lists no roles, so only operations on Task may change review, and none of them changes it."}] |
        | Page.shown     | Page    | shown  | [{"severity": "error", "code": "never-moves", "message": "\"allow.Page.shown\" lists no roles, so only operations on Page may change shown, and none of them changes it."}] |

    Scenario: closing a field with no roles listed, beside a field that needs one
      When roles and allow are read from:
        """
        {"allow": {"Project.status": []}}
        """
      Then the problems are:
        """
        []
        """
      And the entity Project needs these roles to move its fields:
        """
        [{"field": "status", "roles": []}]
        """
      And the entity Project needs these roles to create one:
        """
        null
        """

    Scenario Outline: closing a field that is not a machine field
      When roles and allow are read from:
        """
        {"roles": ["lead"], "allow": {"<name>": []}}
        """
      Then the problems are:
        """
        <problems>
        """
      And the entity <entity> closes these fields:
        """
        ["<field>"]
        """
      And the entity <entity> needs these roles to move its fields:
        """
        null
        """

      Examples:
        | name         | entity  | field  | problems |
        | Task.title   | Task    | title  | []       |
        | Task.points  | Task    | points | []       |
        | Project.name | Project | name   | [{"severity": "error", "code": "never-moves", "message": "\"allow.Project.name\" lists no roles, so only operations on Project may change name, and none of them changes it."}] |
        | Page.body    | Page    | body   | [{"severity": "error", "code": "never-moves", "message": "\"allow.Page.body\" lists no roles, so only operations on Page may change body, and none of them changes it."}] |

  @id:roles-given
  Rule: The entities and operations come back in the order they were given, each as it was given with the roles it needs: an entity whose name allow maps has createRoles, the roles its name needs; an entity with a machine field allow maps has moveRoles, one for each such field in the order the entity declares its fields, with the field's name and the roles it needs; an entity with a field allow closes that is not a machine field has closed, the names of those fields in the order the entity declares its fields; an operation whose name allow maps has roles, the roles its name needs; the roles a name needs are those its list names, each once, in the order the list first names them, and a closed field's are none; an entity or operation that needs no role leaves those out, except that an entity keeps each machine field it closes in moveRoles; an entity that closes no field but machine fields leaves out closed

    Scenario: giving each entity and operation the roles it needs
      When roles and allow are read from:
        """
        {"roles": ["lead", "member"], "allow": {"Task.review": ["member"], "Task.points": [], "Project": ["member", "lead", "member"], "Task.status": ["lead"], "Project.status": [], "archive": ["lead"], "Task.title": [], "tally": ["member", "lead"]}}
        """
      Then the problems are:
        """
        []
        """
      And the entity Project needs these roles to create one:
        """
        ["member", "lead"]
        """
      And the entity Project needs these roles to move its fields:
        """
        [{"field": "status", "roles": []}]
        """
      And the entity Project closes these fields:
        """
        null
        """
      And the entity Task needs these roles to create one:
        """
        null
        """
      And the entity Task needs these roles to move its fields:
        """
        [{"field": "status", "roles": ["lead"]}, {"field": "review", "roles": ["member"]}]
        """
      And the entity Task closes these fields:
        """
        ["title", "points"]
        """
      And the operation archive needs these roles to call it:
        """
        ["lead"]
        """
      And the operation tally needs these roles to call it:
        """
        ["member", "lead"]
        """
      And the operation assign needs these roles to call it:
        """
        null
        """
      And the entities and operations are named, in order:
        """
        ["Project", "Task", "Page", "archive", "assign", "peek", "ping", "tally"]
        """

  @id:roles-problems
  Rule: roles and allow's problems come in this order: those of roles, in the order it lists them; then allow's bad-allow problem when it is not a mapping; then, for each name in the order allow maps them, its bad-allow problem, or its unknown-allow problem, or its unknown-role problems and then its allow-public problem, or its never-moves problem; a name has at most one bad-allow problem

    Scenario: problems in order
      When roles and allow are read from:
        """
        {"roles": ["lead", "Lead", "lead"], "allow": {"peek": ["boss"], "Ghost": ["boss"], "Task.status": [], "Task.project": ["boss"], "Project": [], "Page.body": ["boss"], "Page": ["lead"]}}
        """
      Then the problems are:
        """
        [
         {"severity": "error", "code": "bad-role", "message": "\"roles\" names \"Lead\"; a role is lowercase letters, digits and underscores, starting with a letter."},
         {"severity": "error", "code": "duplicate-role", "message": "\"roles\" lists \"lead\" twice."},
         {"severity": "error", "code": "unknown-role", "message": "\"allow.peek\" names the role \"boss\", which \"roles\" does not list."},
         {"severity": "error", "code": "allow-public", "message": "\"allow\" names \"peek\", which needs no sign-in; a caller who has not signed in holds no roles."},
         {"severity": "error", "code": "unknown-allow", "message": "\"allow\" names \"Ghost\", which is neither an entity, an operation nor a machine field such as Task.status."},
         {"severity": "error", "code": "never-moves", "message": "\"allow.Task.status\" lists no roles, so only operations on Task may change status, and none of them changes it."},
         {"severity": "error", "code": "bad-allow", "message": "\"allow.Task.project\" names a link; a Task is given its project when it is made, so a link cannot be closed or given roles."},
         {"severity": "error", "code": "bad-allow", "message": "\"allow.Project\" must list at least one role."},
         {"severity": "error", "code": "bad-allow", "message": "\"allow.Page.body\" names roles, but body is not a machine field; an empty list closes it, so that only operations change it."},
         {"severity": "error", "code": "allow-public", "message": "\"allow\" names \"Page\", which needs no sign-in; a caller who has not signed in holds no roles."}
        ]
        """
