Feature: A service's public surface
  The test generator never reads a service's code. It reads the service's public surface instead:
  each route with its method, path, access, summary, body and reply, written once as data and once
  in words. These rules say how the routes come from the shape and how they are written.

  Types and shapes are written as JSON. Unless a scenario says otherwise, the shape has these
  machines: CartStatus; Light; a second Light, which no field reaches because the first has the
  name; and Bell. It has the entities Cart, LineItem, Lamp, whose power field names a machine the
  shape does not have, and Box, which has no fields; and the operations applyCoupon on Cart, reset
  on an entity the shape does not have, and splitBill and ping on their own. A scenario may add
  entities or operations to it.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name": "CartStatus", "states": ["open", "paid", "void"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}, {"from": "open", "to": "void"}], "requires": []},
        {"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [{"from": "off", "to": "on"}, {"from": "on", "to": "off"}], "requires": []},
        {"name": "Light", "states": ["dim"], "initial": "dim", "transitions": [], "requires": []},
        {"name": "Bell", "states": ["quiet"], "initial": "quiet", "transitions": [], "requires": []}
       ],
       "entities": [
        {"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
        {"name": "LineItem", "fields": [{"name": "qty", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "gift", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public"},
        {"name": "Lamp", "fields": [{"name": "glowLevel", "type": {"kind": "machine", "machine": "Light"}}, {"name": "chime", "type": {"kind": "machine", "machine": "Bell"}}, {"name": "power", "type": {"kind": "machine", "machine": "Ghost"}}], "access": "public"},
        {"name": "Box", "fields": [], "access": "authenticated"}
       ],
       "operations": [
        {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "code", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["total", "note"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
        {"kind": "operation", "name": "reset", "on": "HTTPServer", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}, {"name": "mode", "type": {"kind": "machine", "machine": "Light"}}], "access": "public"},
        {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "ways", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "remainder", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"},
        {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [], "access": "authenticated"}
       ],
       "functions": [], "types": []}
      """

  @id:type-words
  Rule: A type in words is, for a machine, "one of " and the states of the first of the shape's machines with its name, separated by " | ", with no states when no machine has that name; for a list, "list of " and its item's type in words; for json, "json"; for a declared type, its name; for a result, "result<", its value's type in words, ", ", its error's type in words and ">"; for a link, "id of a " and the entity it links to; and otherwise for money, int, text and bool, the scalar's name

    Scenario Outline: writing a type in words
      When this type is written in words:
        """
        <type>
        """
      Then the words are "<words>"

      Examples:
        | type                                                                                                                      | words                            |
        | {"kind":"scalar","scalar":"money"}                                                                                        | money                            |
        | {"kind":"scalar","scalar":"int"}                                                                                          | int                              |
        | {"kind":"scalar","scalar":"text"}                                                                                         | text                             |
        | {"kind":"scalar","scalar":"bool"}                                                                                         | bool                             |
        | {"kind":"scalar","scalar":"int","link":"Project"}                                                                       | id of a Project                  |
        | {"kind":"machine","machine":"CartStatus"}                                                                                 | one of open \| paid \| void      |
        | {"kind":"machine","machine":"Light"}                                                                                      | one of off \| on                 |
        | {"kind":"machine","machine":"Bell"}                                                                                       | one of quiet                     |
        | {"kind":"json"}                                                                                                           | json                             |
        | {"kind":"named","name":"Report"}                                                                                          | Report                           |
        | {"kind":"list","of":{"kind":"scalar","scalar":"int"}}                                                                     | list of int                      |
        | {"kind":"list","of":{"kind":"list","of":{"kind":"machine","machine":"Light"}}}                                            | list of list of one of off \| on |
        | {"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}} | result<Report, list of text>     |

    Scenario: a machine the shape does not have has no states
      When this type is written in words:
        """
        {"kind": "machine", "machine": "Ghost"}
        """
      Then the words are "one of "

    Scenario: a machine's name is matched exactly
      When this type is written in words:
        """
        {"kind": "list", "of": {"kind": "machine", "machine": "light"}}
        """
      Then the words are "list of one of "

  @id:limit-reply
  Rule: An entity's limit reply for some fields is empty when none of its limits changes with the fields, and otherwise '422 {"error": "limit-reached", "limit", "id", "atMost"} when it would break a limit: ', then, for each of its limits that changes with the fields, in order, "at most ", its atMost, " of the ", the entity's name, " records may name one ", the entity linked to by the first of the entity's fields whose name is the link, " as their ", the link, then, when it has counting, " while their ", the counting's field, " is " and its states separated by " or ", separated by ", and "

    Scenario Outline: the reply to a write that would break a limit
      When the limit reply of this entity for <fields> is written:
        """
        {"name": "Loan", "fields": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "chime", "type": {"kind": "machine", "machine": "Bell"}}], "access": "authenticated", "limits": [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["open", "paid"]}}, {"link": "tool", "atMost": 1}]}
        """
      Then the reply is "<reply>"

      Examples:
        | fields                   | reply |
        | ["chime"]                |       |
        | []                       |       |
        | ["status"]               | 422 {"error": "limit-reached", "limit", "id", "atMost"} when it would break a limit: at most 3 of the Loan records may name one Member as their member while their status is open or paid |
        | ["tool", "member"]       | 422 {"error": "limit-reached", "limit", "id", "atMost"} when it would break a limit: at most 3 of the Loan records may name one Member as their member while their status is open or paid, and at most 1 of the Loan records may name one Tool as their tool |

  @id:entity-routes
  Rule: An entity's routes are three, each with the entity's access: to create one, POST to "/" and the entity's collection path, with the summary "Create a ", the entity's name and ".", then, for each of its fields that is closed, in order, " ", the field's name, " starts as ", its starting value and ", and only operations change it.", a field being closed when it is not a machine field and the entity's closed list names it, and its starting value being 0 for money and int, two double quotes for text, and false for bool; a body of each field that is neither a machine field nor closed, in order, with its name, and its type in words, then " or null" when the field may hold null, then its setting words, and the reply "201 with " and the entity's record, then "; " and the link reply when any of its fields is a link, then "; " and the entity's limit reply for the names of its fields when that is not empty; to list them, GET to the same path, with the summary "List ", the name, " records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before", then, for each of its fields that is a link, "; ", the field's name, ", the id of a ", the entity it links to, ", for only those that link to it", and then ".", an empty body and the reply '200 with {"items": [', the name and ', ...], "next": int or null}'; and to read one, GET to the same path and "/:id", with the summary "Read one ", the name and ".", an empty body and the reply "200 with ", the record and "; 404 when there is none"; the entity's record is "the ", its name, " {", then '"id": int' and each field as a quote, its name, a quote, ": ", its type in words and, when the field may hold null, " or null", separated by ", ", and "}"; the link reply is '422 {"error": "link-not-found", "field", "entity", "id"} when a link names no record'; the route to create one has roles, the entity's create roles, when it has any, and the others have none

    Scenario: the routes of an entity
      When the routes of the entity "Cart" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/carts","access":"authenticated","summary":"Create a Cart.","body":[{"name":"total","type":"money"},{"name":"note","type":"text"}],"reply":"201 with the Cart {\"id\": int, \"total\": money, \"status\": one of open | paid | void, \"note\": text}"},
         {"method":"GET","path":"/carts","access":"authenticated","summary":"List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [Cart, ...], \"next\": int or null}"},
         {"method":"GET","path":"/carts/:id","access":"authenticated","summary":"Read one Cart.","body":[],"reply":"200 with the Cart {\"id\": int, \"total\": money, \"status\": one of open | paid | void, \"note\": text}; 404 when there is none"}
        ]
        """

    Scenario: a public entity has public routes
      When the routes of the entity "LineItem" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/line-items","access":"public","summary":"Create a LineItem.","body":[{"name":"qty","type":"int"},{"name":"gift","type":"bool"}],"reply":"201 with the LineItem {\"id\": int, \"qty\": int, \"gift\": bool}"},
         {"method":"GET","path":"/line-items","access":"public","summary":"List LineItem records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [LineItem, ...], \"next\": int or null}"},
         {"method":"GET","path":"/line-items/:id","access":"public","summary":"Read one LineItem.","body":[],"reply":"200 with the LineItem {\"id\": int, \"qty\": int, \"gift\": bool}; 404 when there is none"}
        ]
        """

    Scenario: an entity's machine fields are left out of its body
      When the routes of the entity "Lamp" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/lamps","access":"public","summary":"Create a Lamp.","body":[],"reply":"201 with the Lamp {\"id\": int, \"glowLevel\": one of off | on, \"chime\": one of quiet, \"power\": one of }"},
         {"method":"GET","path":"/lamps","access":"public","summary":"List Lamp records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [Lamp, ...], \"next\": int or null}"},
         {"method":"GET","path":"/lamps/:id","access":"public","summary":"Read one Lamp.","body":[],"reply":"200 with the Lamp {\"id\": int, \"glowLevel\": one of off | on, \"chime\": one of quiet, \"power\": one of }; 404 when there is none"}
        ]
        """

    Scenario: an entity with no fields
      When the routes of the entity "Box" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/boxes","access":"authenticated","summary":"Create a Box.","body":[],"reply":"201 with the Box {\"id\": int}"},
         {"method":"GET","path":"/boxes","access":"authenticated","summary":"List Box records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [Box, ...], \"next\": int or null}"},
         {"method":"GET","path":"/boxes/:id","access":"authenticated","summary":"Read one Box.","body":[],"reply":"200 with the Box {\"id\": int}; 404 when there is none"}
        ]
        """

    Scenario: the routes of an entity with links
      When the routes of this entity are listed:
        """
        {"name": "Task", "fields": [{"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}, {"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "assignee", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated"}
        """
      Then the routes are:
        """
        [
         {"method":"POST","path":"/tasks","access":"authenticated","summary":"Create a Task.","body":[{"name":"project","type":"id of a Project"},{"name":"title","type":"text"},{"name":"assignee","type":"id of a Member"}],"reply":"201 with the Task {\"id\": int, \"project\": id of a Project, \"title\": text, \"assignee\": id of a Member}; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record"},
         {"method":"GET","path":"/tasks","access":"authenticated","summary":"List Task records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before; project, the id of a Project, for only those that link to it; assignee, the id of a Member, for only those that link to it.","body":[],"reply":"200 with {\"items\": [Task, ...], \"next\": int or null}"},
         {"method":"GET","path":"/tasks/:id","access":"authenticated","summary":"Read one Task.","body":[],"reply":"200 with the Task {\"id\": int, \"project\": id of a Project, \"title\": text, \"assignee\": id of a Member}; 404 when there is none"}
        ]
        """

    Scenario: the routes of an entity with limits
      When the routes of this entity are listed:
        """
        {"name": "Loan", "fields": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "chime", "type": {"kind": "machine", "machine": "Bell"}}], "access": "authenticated", "limits": [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["open", "paid"]}}, {"link": "tool", "atMost": 1}]}
        """
      Then the routes are:
        """
        [
         {"method":"POST","path":"/loans","access":"authenticated","summary":"Create a Loan.","body":[{"name":"member","type":"id of a Member"},{"name":"tool","type":"id of a Tool"}],"reply":"201 with the Loan {\"id\": int, \"member\": id of a Member, \"tool\": id of a Tool, \"status\": one of open | paid | void, \"chime\": one of quiet}; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record; 422 {\"error\": \"limit-reached\", \"limit\", \"id\", \"atMost\"} when it would break a limit: at most 3 of the Loan records may name one Member as their member while their status is open or paid, and at most 1 of the Loan records may name one Tool as their tool"},
         {"method":"GET","path":"/loans","access":"authenticated","summary":"List Loan records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before; member, the id of a Member, for only those that link to it; tool, the id of a Tool, for only those that link to it.","body":[],"reply":"200 with {\"items\": [Loan, ...], \"next\": int or null}"},
         {"method":"GET","path":"/loans/:id","access":"authenticated","summary":"Read one Loan.","body":[],"reply":"200 with the Loan {\"id\": int, \"member\": id of a Member, \"tool\": id of a Tool, \"status\": one of open | paid | void, \"chime\": one of quiet}; 404 when there is none"}
        ]
        """

    Scenario: an entity's closed fields are left out of its body
      When the routes of this entity are listed:
        """
        {"name": "Loan", "fields": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "fee", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "late", "type": {"kind": "scalar", "scalar": "bool"}}, {"name": "count", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated", "closed": ["late", "note", "fee", "count"]}
        """
      Then the routes are:
        """
        [
         {"method":"POST","path":"/loans","access":"authenticated","summary":"Create a Loan. fee starts as 0, and only operations change it. note starts as \"\", and only operations change it. late starts as false, and only operations change it. count starts as 0, and only operations change it.","body":[{"name":"days","type":"int"}],"reply":"201 with the Loan {\"id\": int, \"days\": int, \"fee\": money, \"note\": text, \"status\": one of open | paid | void, \"late\": bool, \"count\": int}"},
         {"method":"GET","path":"/loans","access":"authenticated","summary":"List Loan records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [Loan, ...], \"next\": int or null}"},
         {"method":"GET","path":"/loans/:id","access":"authenticated","summary":"Read one Loan.","body":[],"reply":"200 with the Loan {\"id\": int, \"days\": int, \"fee\": money, \"note\": text, \"status\": one of open | paid | void, \"late\": bool, \"count\": int}; 404 when there is none"}
        ]
        """

    Scenario: an entity's settings are written in words in its body
      When the routes of this entity are listed:
        """
        {"name": "Tool", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "deposit", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "copies", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "owner", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}], "access": "authenticated", "settings": [{"field": "name", "notBlank": true}, {"field": "deposit", "start": 0, "atLeast": 0}, {"field": "copies", "atLeast": 1, "atMost": 9}]}
        """
      Then the routes are:
        """
        [
         {"method":"POST","path":"/tools","access":"authenticated","summary":"Create a Tool.","body":[{"name":"name","type":"text, not blank"},{"name":"deposit","type":"money, 0 or more, 0 when left out"},{"name":"copies","type":"int, from 1 to 9"},{"name":"owner","type":"id of a Member"}],"reply":"201 with the Tool {\"id\": int, \"name\": text, \"deposit\": money, \"copies\": int, \"owner\": id of a Member, \"status\": one of open | paid | void}; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record"},
         {"method":"GET","path":"/tools","access":"authenticated","summary":"List Tool records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before; owner, the id of a Member, for only those that link to it.","body":[],"reply":"200 with {\"items\": [Tool, ...], \"next\": int or null}"},
         {"method":"GET","path":"/tools/:id","access":"authenticated","summary":"Read one Tool.","body":[],"reply":"200 with the Tool {\"id\": int, \"name\": text, \"deposit\": money, \"copies\": int, \"owner\": id of a Member, \"status\": one of open | paid | void}; 404 when there is none"}
        ]
        """

    Scenario: a field that may hold null says so in its body and its record
      When the routes of this entity are listed:
        """
        {"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "age", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "vip", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}], "access": "public", "settings": [{"field": "email", "notBlank": true}, {"field": "age", "start": 18, "atLeast": 0}]}
        """
      Then the routes are:
        """
        [
         {"method":"POST","path":"/members","access":"public","summary":"Create a Member.","body":[{"name":"name","type":"text"},{"name":"email","type":"text or null, not blank, null when left out"},{"name":"age","type":"int or null, 0 or more, 18 when left out"},{"name":"vip","type":"bool or null, null when left out"}],"reply":"201 with the Member {\"id\": int, \"name\": text, \"email\": text or null, \"age\": int or null, \"vip\": bool or null}"},
         {"method":"GET","path":"/members","access":"public","summary":"List Member records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [Member, ...], \"next\": int or null}"},
         {"method":"GET","path":"/members/:id","access":"public","summary":"Read one Member.","body":[],"reply":"200 with the Member {\"id\": int, \"name\": text, \"email\": text or null, \"age\": int or null, \"vip\": bool or null}; 404 when there is none"}
        ]
        """

  @id:transition-routes
  Rule: An entity's transition routes are one for each of its machine fields that is not closed, in order, a field being closed when the first of the entity's move roles whose field is the field's name lists no roles, each with the entity's access: POST to "/", the entity's collection path, "/:id/" and the field's name in kebab case, with the summary "Move ", the field's name, " to another state. Allowed: ", each transition of the first of the shape's machines with the field's machine name, as its from state, " -> " and its to state, separated by ", ", then ". New records start as ", that machine's initial state, or "?" when no machine has that name, and "."; a body of one field, named "to", whose type is the field's type in words; and the reply "200 with the updated ", the entity's name, '; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed', then "; " and the entity's limit reply for the field's name alone when that is not empty; each has roles, the roles of the first of the entity's move roles whose field is the field's name, when there is one

    Scenario: the routes of an entity only some roles may create
      When the routes of this entity are listed:
        """
        {"name": "Project", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "createRoles": ["lead", "owner"], "moveRoles": [{"field": "name", "roles": ["member"]}]}
        """
      Then the routes are:
        """
        [
         {"method":"POST","path":"/projects","access":"authenticated","summary":"Create a Project.","body":[{"name":"name","type":"text"}],"reply":"201 with the Project {\"id\": int, \"name\": text}","roles":["lead","owner"]},
         {"method":"GET","path":"/projects","access":"authenticated","summary":"List Project records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":[],"reply":"200 with {\"items\": [Project, ...], \"next\": int or null}"},
         {"method":"GET","path":"/projects/:id","access":"authenticated","summary":"Read one Project.","body":[],"reply":"200 with the Project {\"id\": int, \"name\": text}; 404 when there is none"}
        ]
        """

    Scenario: an entity's transition route
      When the transition routes of the entity "Cart" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/carts/:id/status","access":"authenticated","summary":"Move status to another state. Allowed: open -> paid, open -> void. New records start as open.","body":[{"name":"to","type":"one of open | paid | void"}],"reply":"200 with the updated Cart; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"}
        ]
        """

    Scenario: transition routes only some roles may use
      Given the shape also has this entity:
        """
        {"name": "Order", "fields": [{"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "chime", "type": {"kind": "machine", "machine": "Bell"}}, {"name": "glow", "type": {"kind": "machine", "machine": "Light"}}], "access": "authenticated", "createRoles": ["admin"], "moveRoles": [{"field": "glow", "roles": ["member"]}, {"field": "status", "roles": ["lead", "member"]}, {"field": "glow", "roles": ["admin"]}]}
        """
      When the transition routes of the entity "Order" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/orders/:id/status","access":"authenticated","summary":"Move status to another state. Allowed: open -> paid, open -> void. New records start as open.","body":[{"name":"to","type":"one of open | paid | void"}],"reply":"200 with the updated Order; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed","roles":["lead","member"]},
         {"method":"POST","path":"/orders/:id/chime","access":"authenticated","summary":"Move chime to another state. Allowed: . New records start as quiet.","body":[{"name":"to","type":"one of quiet"}],"reply":"200 with the updated Order; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"},
         {"method":"POST","path":"/orders/:id/glow","access":"authenticated","summary":"Move glow to another state. Allowed: off -> on, on -> off. New records start as off.","body":[{"name":"to","type":"one of off | on"}],"reply":"200 with the updated Order; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed","roles":["member"]}
        ]
        """

    Scenario: a transition route that may break a limit says so
      Given the shape also has this entity:
        """
        {"name": "Loan", "fields": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "chime", "type": {"kind": "machine", "machine": "Bell"}}], "access": "authenticated", "limits": [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["open", "paid"]}}, {"link": "tool", "atMost": 1}]}
        """
      When the transition routes of the entity "Loan" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/loans/:id/status","access":"authenticated","summary":"Move status to another state. Allowed: open -> paid, open -> void. New records start as open.","body":[{"name":"to","type":"one of open | paid | void"}],"reply":"200 with the updated Loan; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed; 422 {\"error\": \"limit-reached\", \"limit\", \"id\", \"atMost\"} when it would break a limit: at most 3 of the Loan records may name one Member as their member while their status is open or paid"},
         {"method":"POST","path":"/loans/:id/chime","access":"authenticated","summary":"Move chime to another state. Allowed: . New records start as quiet.","body":[{"name":"to","type":"one of quiet"}],"reply":"200 with the updated Loan; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"}
        ]
        """

    Scenario: a closed field has no transition route
      Given the shape also has this entity:
        """
        {"name": "Order", "fields": [{"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "glow", "type": {"kind": "machine", "machine": "Light"}}], "access": "authenticated", "moveRoles": [{"field": "status", "roles": []}, {"field": "glow", "roles": ["member"]}, {"field": "status", "roles": ["lead"]}]}
        """
      When the transition routes of the entity "Order" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/orders/:id/glow","access":"authenticated","summary":"Move glow to another state. Allowed: off -> on, on -> off. New records start as off.","body":[{"name":"to","type":"one of off | on"}],"reply":"200 with the updated Order; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed","roles":["member"]}
        ]
        """

    Scenario: a machine with no transitions, and a machine the shape does not have
      When the transition routes of the entity "Lamp" are listed
      Then the routes are:
        """
        [
         {"method":"POST","path":"/lamps/:id/glow-level","access":"public","summary":"Move glowLevel to another state. Allowed: off -> on, on -> off. New records start as off.","body":[{"name":"to","type":"one of off | on"}],"reply":"200 with the updated Lamp; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"},
         {"method":"POST","path":"/lamps/:id/chime","access":"public","summary":"Move chime to another state. Allowed: . New records start as quiet.","body":[{"name":"to","type":"one of quiet"}],"reply":"200 with the updated Lamp; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"},
         {"method":"POST","path":"/lamps/:id/power","access":"public","summary":"Move power to another state. Allowed: . New records start as ?.","body":[{"name":"to","type":"one of "}],"reply":"200 with the updated Lamp; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"}
        ]
        """

    Scenario Outline: an entity with no machine fields has no transition routes
      When the transition routes of the entity "<entity>" are listed
      Then there are no routes

      Examples:
        | entity   |
        | LineItem |
        | Box      |

  @id:operation-route
  Rule: An operation's route is a POST with the operation's access and a body of each of its input fields, in order, with its name and its type in words; for an operation on an entity, it goes to "/", the entity's collection path, "/:id/" and the operation's name in kebab case, with the summary "Operation ", the operation's name, " on one ", the entity's name, then "; it reads " and its reads separated by ", " when it reads any, then "; it changes " and its changes separated by ", " when it changes any, and "."; and the reply '200 with {"', the entity's parameter name, '": the updated ', the entity's name, then for each output field ', "', its name, '": ' and its type in words, then "}; 404 when there is none; " and the unmet reply, then "; " and the link reply when any of its input fields is a link, any of its changes names a field of the entity that is a link, or it reads any, then "; " and the refused reply when it refuses, then "; " and the limit reply of the first of the shape's entities with the name it is on, for the names of its changes, when the shape has that entity and the reply is not empty; it has roles, the operation's roles, when it has any; for an operation on its own, it goes to "/operations/" and the operation's name in kebab case, with the summary "Operation ", its name and ".", and the reply "200 with {", each output field as a quote, its name, a quote, ": " and its type in words, separated by ", ", then "}; " and the unmet reply, then "; " and the refused reply when it refuses; the refused reply is '422 {"error": "refused", "reason": one of ', its reasons separated by " | ", and "} when its rules refuse the request"; the unmet reply is '422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold'; the link reply is '422 {"error": "link-not-found", "field", "entity", "id"} when a link names no record'

    Scenario: an operation on an entity
      When the route of the operation "applyCoupon" is found
      Then the route is:
        """
        {"method":"POST","path":"/carts/:id/apply-coupon","access":"authenticated","summary":"Operation applyCoupon on one Cart; it changes total, note.","body":[{"name":"code","type":"text"}],"reply":"200 with {\"cart\": the updated Cart, \"discount\": money}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold"}
        """

    Scenario: an operation that takes or changes a link may find no record it links to
      Given the shape also has this entity:
        """
        {"name": "Task", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "assignee", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated"}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "assign", "on": "Task", "input": [{"name": "note", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["assignee"], "output": [], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/tasks/:id/assign","access":"authenticated","summary":"Operation assign on one Task; it changes assignee.","body":[{"name":"note","type":"text"}],"reply":"200 with {\"task\": the updated Task}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record"}
        """

    Scenario: an operation whose input is a link may find no record it links to
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "move", "on": "Cart", "input": [{"name": "to", "type": {"kind": "scalar", "scalar": "int", "link": "Box"}}], "changes": [], "output": [], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/carts/:id/move","access":"authenticated","summary":"Operation move on one Cart.","body":[{"name":"to","type":"id of a Box"}],"reply":"200 with {\"cart\": the updated Cart}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record"}
        """

    Scenario: an operation that reads a linked record may find no record it links to
      Given the shape also has this entity:
        """
        {"name": "Task", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Box"}}], "access": "authenticated"}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "rename", "on": "Task", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["title"], "output": [], "reads": ["project"], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/tasks/:id/rename","access":"authenticated","summary":"Operation rename on one Task; it reads project; it changes title.","body":[{"name":"title","type":"text"}],"reply":"200 with {\"task\": the updated Task}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record"}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "weigh", "on": "Task", "input": [{"name": "box", "type": {"kind": "scalar", "scalar": "int", "link": "Box"}}], "changes": [], "output": [{"name": "heavy", "type": {"kind": "scalar", "scalar": "bool"}}], "reads": ["box", "project"], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/tasks/:id/weigh","access":"authenticated","summary":"Operation weigh on one Task; it reads box, project.","body":[{"name":"box","type":"id of a Box"}],"reply":"200 with {\"task\": the updated Task, \"heavy\": bool}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record"}
        """

    Scenario: an operation that may break a limit says so
      Given the shape also has this entity:
        """
        {"name": "Loan", "fields": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "tool", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "chime", "type": {"kind": "machine", "machine": "Bell"}}], "access": "authenticated", "limits": [{"link": "member", "atMost": 3, "counting": {"field": "status", "states": ["open", "paid"]}}, {"link": "tool", "atMost": 1}]}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "lend", "on": "Loan", "input": [{"name": "to", "type": {"kind": "scalar", "scalar": "int", "link": "Tool"}}], "changes": ["tool", "chime"], "output": [], "refuses": ["toolLost"], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/loans/:id/lend","access":"authenticated","summary":"Operation lend on one Loan; it changes tool, chime.","body":[{"name":"to","type":"id of a Tool"}],"reply":"200 with {\"loan\": the updated Loan}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record; 422 {\"error\": \"refused\", \"reason\": one of toolLost} when its rules refuse the request; 422 {\"error\": \"limit-reached\", \"limit\", \"id\", \"atMost\"} when it would break a limit: at most 1 of the Loan records may name one Tool as their tool"}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "ring", "on": "Loan", "input": [], "changes": ["chime"], "output": [], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/loans/:id/ring","access":"authenticated","summary":"Operation ring on one Loan; it changes chime.","body":[],"reply":"200 with {\"loan\": the updated Loan}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold"}
        """

    Scenario: operations only some roles may call
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "annotate", "on": "Cart", "input": [], "changes": ["note"], "output": [], "access": "authenticated", "roles": ["lead"]}
        """
      Then the route is:
        """
        {"method":"POST","path":"/carts/:id/annotate","access":"authenticated","summary":"Operation annotate on one Cart; it changes note.","body":[],"reply":"200 with {\"cart\": the updated Cart}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold","roles":["lead"]}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "audit", "input": [], "changes": [], "output": [], "access": "authenticated", "roles": ["lead", "member"]}
        """
      Then the route is:
        """
        {"method":"POST","path":"/operations/audit","access":"authenticated","summary":"Operation audit.","body":[],"reply":"200 with {}; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold","roles":["lead","member"]}
        """

    Scenario: an operation names its entity's record by the entity's parameter name
      When the route of the operation "reset" is found
      Then the route is:
        """
        {"method":"POST","path":"/http-servers/:id/reset","access":"public","summary":"Operation reset on one HTTPServer.","body":[],"reply":"200 with {\"httpServer\": the updated HTTPServer, \"ok\": bool, \"mode\": one of off | on}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold"}
        """

    Scenario: an operation on its own
      When the route of the operation "splitBill" is found
      Then the route is:
        """
        {"method":"POST","path":"/operations/split-bill","access":"public","summary":"Operation splitBill.","body":[{"name":"total","type":"money"},{"name":"ways","type":"int"}],"reply":"200 with {\"share\": money, \"remainder\": money}; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold"}
        """

    Scenario: an operation with no input and no output
      When the route of the operation "ping" is found
      Then the route is:
        """
        {"method":"POST","path":"/operations/ping","access":"authenticated","summary":"Operation ping.","body":[],"reply":"200 with {}; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold"}
        """

    Scenario: operations that may refuse
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "redeem", "on": "Cart", "input": [{"name": "to", "type": {"kind": "scalar", "scalar": "int", "link": "Box"}}], "changes": ["total"], "output": [], "refuses": ["notEnoughPoints", "closed"], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/carts/:id/redeem","access":"authenticated","summary":"Operation redeem on one Cart; it changes total.","body":[{"name":"to","type":"id of a Box"}],"reply":"200 with {\"cart\": the updated Cart}; 404 when there is none; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"link-not-found\", \"field\", \"entity\", \"id\"} when a link names no record; 422 {\"error\": \"refused\", \"reason\": one of notEnoughPoints | closed} when its rules refuse the request"}
        """
      When the route of this operation is found:
        """
        {"kind": "operation", "name": "quote", "input": [], "changes": [], "output": [{"name": "points", "type": {"kind": "scalar", "scalar": "int"}}], "refuses": ["tooSmall"], "access": "authenticated"}
        """
      Then the route is:
        """
        {"method":"POST","path":"/operations/quote","access":"authenticated","summary":"Operation quote.","body":[],"reply":"200 with {\"points\": int}; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold; 422 {\"error\": \"refused\", \"reason\": one of tooSmall} when its rules refuse the request"}
        """

  @id:contract-routes
  Rule: A shape's routes are, for each of its entities in order, the entity's routes and then its transition routes, and then the route of each of its operations, in order

    Scenario: the routes of a shape
      When the routes of the shape are listed
      Then the routes' methods and paths are:
        | method | path                    |
        | POST   | /carts                  |
        | GET    | /carts                  |
        | GET    | /carts/:id              |
        | POST   | /carts/:id/status       |
        | POST   | /line-items             |
        | GET    | /line-items             |
        | GET    | /line-items/:id         |
        | POST   | /lamps                  |
        | GET    | /lamps                  |
        | GET    | /lamps/:id              |
        | POST   | /lamps/:id/glow-level   |
        | POST   | /lamps/:id/chime        |
        | POST   | /lamps/:id/power        |
        | POST   | /boxes                  |
        | GET    | /boxes                  |
        | GET    | /boxes/:id              |
        | POST   | /carts/:id/apply-coupon |
        | POST   | /http-servers/:id/reset |
        | POST   | /operations/split-bill  |
        | POST   | /operations/ping        |

    Scenario: a shape with no entities and no operations has no routes
      Given this shape:
        """
        {"machines": [], "entities": [], "operations": [], "functions": [], "types": []}
        """
      When the routes of the shape are listed
      Then there are no routes

  @id:contract-data
  Rule: A service's contract as data is an object with "service", the service's name, "money", "whole cents", "routes", the shape's routes in order, each an object with its "method", "path", "access", "summary", "body" and "reply", and then its "roles" when it has roles, where a GET route's body is null and any other route's body is a list of objects, each with a field's "name" and "type"; and then "records" and "calls", the records and the calls of the service's client contract, in order, each object with its keys in the order its type lists its fields, and a field its type may leave out written only when it is given

    Scenario: a service's contract as data, with what a new record may be given and the moves of a machine
      Given this shape:
        """
        {"machines": [{"name": "CartStatus", "states": ["open", "paid"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}], "requires": []}],
         "entities": [{"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}, "optional": true, "limit": 20000}], "access": "public",
                       "settings": [{"field": "total", "start": 0, "atLeast": 0, "atMost": 100}, {"field": "note", "notBlank": true}]}],
         "operations": [
          {"kind": "operation", "name": "splitBill", "input": [{"name": "ways", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated", "roles": ["lead"]},
          {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [], "access": "public"}
         ],
         "functions": [], "types": []}
        """
      When the contract of the service "shop" is written as data
      Then the contract is, with the keys of every object in this order:
        """
        {"service": "shop", "money": "whole cents", "routes": [
         {"method":"POST","path":"/carts","access":"public","summary":"Create a Cart.","body":[{"name":"total","type":"money, from 0 to 100, 0 when left out"},{"name":"note","type":"text or null, at most 20000 characters, not blank, null when left out"}],"reply":"201 with the Cart {\"id\": int, \"total\": money, \"status\": one of open | paid, \"note\": text or null}"},
         {"method":"GET","path":"/carts","access":"public","summary":"List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","body":null,"reply":"200 with {\"items\": [Cart, ...], \"next\": int or null}"},
         {"method":"GET","path":"/carts/:id","access":"public","summary":"Read one Cart.","body":null,"reply":"200 with the Cart {\"id\": int, \"total\": money, \"status\": one of open | paid, \"note\": text or null}; 404 when there is none"},
         {"method":"POST","path":"/carts/:id/status","access":"public","summary":"Move status to another state. Allowed: open -> paid. New records start as open.","body":[{"name":"to","type":"one of open | paid"}],"reply":"200 with the updated Cart; 409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"} when the move is not allowed"},
         {"method":"POST","path":"/operations/split-bill","access":"authenticated","summary":"Operation splitBill.","body":[{"name":"ways","type":"int"}],"reply":"200 with {\"share\": money}; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold","roles":["lead"]},
         {"method":"POST","path":"/operations/ping","access":"public","summary":"Operation ping.","body":[],"reply":"200 with {}; 422 {\"error\": \"precondition-failed\", \"unmet\": [...]} when a rule's precondition does not hold"}
        ],
        "records": [
         {"name":"Cart","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"state","states":["open","paid"]}},{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true}]}
        ],
        "calls": [
         {"group":"carts","name":"create","method":"POST","path":"/carts","access":"public","summary":"Create a Cart.","query":[],"input":[{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":true,"start":0,"atLeast":0,"atMost":100},{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true,"optional":true,"limit":20000,"notBlank":true}],"status":201,"reply":{"kind":"record","entity":"Cart"},"reasons":[]},
         {"group":"carts","name":"list","method":"GET","path":"/carts","access":"public","summary":"List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Cart"},"reasons":[]},
         {"group":"carts","name":"get","method":"GET","path":"/carts/:id","access":"public","summary":"Read one Cart.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"Cart"},"reasons":[]},
         {"group":"carts","name":"moveStatus","method":"POST","path":"/carts/:id/status","access":"public","summary":"Move status to another state. Allowed: open -> paid. New records start as open.","query":[],"input":[{"name":"to","type":{"kind":"state","states":["open","paid"]}}],"status":200,"reply":{"kind":"record","entity":"Cart"},"reasons":[],"moves":[{"from":"open","to":"paid"}]},
         {"group":"operations","name":"splitBill","method":"POST","path":"/operations/split-bill","access":"authenticated","summary":"Operation splitBill.","roles":["lead"],"query":[],"input":[{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"status":200,"reply":{"kind":"fields","fields":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}]},"reasons":[]},
         {"group":"operations","name":"ping","method":"POST","path":"/operations/ping","access":"public","summary":"Operation ping.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[]},"reasons":[]}
        ]}
        """

  @id:contract-words
  Rule: A service's contract in words is "# ", the service's name and ": public surface", an empty line, the five lines of the preamble shown below, an empty line, "## Routes", an empty line, and then a line for each of the shape's routes, in order, each line followed by a line break; a route's line is "- ", a backtick, its method, a space, its path and a backtick, then " (public)" when its access is public, ": " and its summary, then, when it has roles, " Roles: ", its roles separated by ", ", and '; 403 {"error": "forbidden"} for a caller who holds none of them.', then, when it is not a GET route, " Body: {", each field of its body as a quote, its name, a quote, ": " and its type, separated by ", ", and "}.", and then " Reply: ", its reply and "."

    Scenario: a service's contract in words
      When the contract of the service "shop" is written in words
      Then the text is these lines, each followed by a line break:
        """
        # shop: public surface

        Every request and reply body is a JSON object. Money is always a whole number of cents: 10 dollars is 1000.
        Every route needs a signed-in caller unless it is marked public.
        Errors: 400 {"error": "invalid-request", "problems": [...]}, 401 {"error": "unauthenticated"}, 404 {"error": "not-found"},
        409 {"error": "transition-not-allowed", "field", "from", "to"}, 422 {"error": "precondition-failed", "unmet": [...]}.
        Record ids are positive whole numbers assigned by the service; read them from the reply that created the record.

        ## Routes

        - `POST /carts`: Create a Cart. Body: {"total": money, "note": text}. Reply: 201 with the Cart {"id": int, "total": money, "status": one of open | paid | void, "note": text}.
        - `GET /carts`: List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [Cart, ...], "next": int or null}.
        - `GET /carts/:id`: Read one Cart. Reply: 200 with the Cart {"id": int, "total": money, "status": one of open | paid | void, "note": text}; 404 when there is none.
        - `POST /carts/:id/status`: Move status to another state. Allowed: open -> paid, open -> void. New records start as open. Body: {"to": one of open | paid | void}. Reply: 200 with the updated Cart; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /line-items` (public): Create a LineItem. Body: {"qty": int, "gift": bool}. Reply: 201 with the LineItem {"id": int, "qty": int, "gift": bool}.
        - `GET /line-items` (public): List LineItem records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [LineItem, ...], "next": int or null}.
        - `GET /line-items/:id` (public): Read one LineItem. Reply: 200 with the LineItem {"id": int, "qty": int, "gift": bool}; 404 when there is none.
        - `POST /lamps` (public): Create a Lamp. Body: {}. Reply: 201 with the Lamp {"id": int, "glowLevel": one of off | on, "chime": one of quiet, "power": one of }.
        - `GET /lamps` (public): List Lamp records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [Lamp, ...], "next": int or null}.
        - `GET /lamps/:id` (public): Read one Lamp. Reply: 200 with the Lamp {"id": int, "glowLevel": one of off | on, "chime": one of quiet, "power": one of }; 404 when there is none.
        - `POST /lamps/:id/glow-level` (public): Move glowLevel to another state. Allowed: off -> on, on -> off. New records start as off. Body: {"to": one of off | on}. Reply: 200 with the updated Lamp; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /lamps/:id/chime` (public): Move chime to another state. Allowed: . New records start as quiet. Body: {"to": one of quiet}. Reply: 200 with the updated Lamp; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /lamps/:id/power` (public): Move power to another state. Allowed: . New records start as ?. Body: {"to": one of }. Reply: 200 with the updated Lamp; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /boxes`: Create a Box. Body: {}. Reply: 201 with the Box {"id": int}.
        - `GET /boxes`: List Box records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [Box, ...], "next": int or null}.
        - `GET /boxes/:id`: Read one Box. Reply: 200 with the Box {"id": int}; 404 when there is none.
        - `POST /carts/:id/apply-coupon`: Operation applyCoupon on one Cart; it changes total, note. Body: {"code": text}. Reply: 200 with {"cart": the updated Cart, "discount": money}; 404 when there is none; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        - `POST /http-servers/:id/reset` (public): Operation reset on one HTTPServer. Body: {}. Reply: 200 with {"httpServer": the updated HTTPServer, "ok": bool, "mode": one of off | on}; 404 when there is none; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        - `POST /operations/split-bill` (public): Operation splitBill. Body: {"total": money, "ways": int}. Reply: 200 with {"share": money, "remainder": money}; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        - `POST /operations/ping`: Operation ping. Body: {}. Reply: 200 with {}; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        """

    Scenario: a service whose routes need roles
      Given this shape:
        """
        {"machines": [{"name": "TaskStatus", "states": ["todo", "done"], "initial": "todo", "transitions": [{"from": "todo", "to": "done"}], "requires": []}],
         "entities": [{"name": "Task", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "status", "type": {"kind": "machine", "machine": "TaskStatus"}}], "access": "authenticated", "createRoles": ["lead"], "moveRoles": [{"field": "status", "roles": ["lead", "member"]}]}],
         "operations": [{"kind": "operation", "name": "rename", "on": "Task", "input": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "changes": ["title"], "output": [], "access": "authenticated", "roles": ["member"]}],
         "functions": [], "types": []}
        """
      When the contract of the service "tracker" is written in words
      Then the text is these lines, each followed by a line break:
        """
        # tracker: public surface

        Every request and reply body is a JSON object. Money is always a whole number of cents: 10 dollars is 1000.
        Every route needs a signed-in caller unless it is marked public.
        Errors: 400 {"error": "invalid-request", "problems": [...]}, 401 {"error": "unauthenticated"}, 404 {"error": "not-found"},
        409 {"error": "transition-not-allowed", "field", "from", "to"}, 422 {"error": "precondition-failed", "unmet": [...]}.
        Record ids are positive whole numbers assigned by the service; read them from the reply that created the record.

        ## Routes

        - `POST /tasks`: Create a Task. Roles: lead; 403 {"error": "forbidden"} for a caller who holds none of them. Body: {"title": text}. Reply: 201 with the Task {"id": int, "title": text, "status": one of todo | done}.
        - `GET /tasks`: List Task records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before. Reply: 200 with {"items": [Task, ...], "next": int or null}.
        - `GET /tasks/:id`: Read one Task. Reply: 200 with the Task {"id": int, "title": text, "status": one of todo | done}; 404 when there is none.
        - `POST /tasks/:id/status`: Move status to another state. Allowed: todo -> done. New records start as todo. Roles: lead, member; 403 {"error": "forbidden"} for a caller who holds none of them. Body: {"to": one of todo | done}. Reply: 200 with the updated Task; 409 {"error": "transition-not-allowed", "field", "from", "to"} when the move is not allowed.
        - `POST /tasks/:id/rename`: Operation rename on one Task; it changes title. Roles: member; 403 {"error": "forbidden"} for a caller who holds none of them. Body: {"title": text}. Reply: 200 with {"task": the updated Task}; 404 when there is none; 422 {"error": "precondition-failed", "unmet": [...]} when a rule's precondition does not hold.
        """

    Scenario: a service with no routes
      Given this shape:
        """
        {"machines": [], "entities": [], "operations": [], "functions": [], "types": []}
        """
      When the contract of the service "empty" is written in words
      Then the text, written as a JSON string, is:
        """
        "# empty: public surface\n\nEvery request and reply body is a JSON object. Money is always a whole number of cents: 10 dollars is 1000.\nEvery route needs a signed-in caller unless it is marked public.\nErrors: 400 {\"error\": \"invalid-request\", \"problems\": [...]}, 401 {\"error\": \"unauthenticated\"}, 404 {\"error\": \"not-found\"},\n409 {\"error\": \"transition-not-allowed\", \"field\", \"from\", \"to\"}, 422 {\"error\": \"precondition-failed\", \"unmet\": [...]}.\nRecord ids are positive whole numbers assigned by the service; read them from the reply that created the record.\n\n## Routes\n\n"
        """
