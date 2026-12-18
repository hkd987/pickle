Feature: A service's client contract
  A service's contract says its routes in words, for people and for the test generator. A typed
  client is made from its client contract instead: each entity's record, and one call for each
  route, with the group and name a client calls it by, the fields of its query and of its input,
  the status it answers with, what it gives back, and the reasons it may refuse for. Each call is
  made from its route, and keeps the route's method, path, access, summary and roles, so the two
  never disagree. These rules say how the records and the calls come from the shape.

  Types and shapes are written as JSON. Unless a scenario says otherwise, the shape has the
  machines CartStatus, Light and a second Light, which no field reaches because the first has the
  name; the entities Cart, with a total that starts at 0 and is checked to be from 0 to 5000000,
  then a second setting for the total that is never used, a note that may hold null with a limit
  of its own, a link to a Member, and roles to create one; Member, whose credit is closed; LineItem, with three machine
  fields, whose mood only operations move, whose glowLevel needs a role to move, and whose power
  names a machine the shape does not have; and Box, which has no fields; and the operations
  applyCoupon on Cart, which refuses, reset on an entity the shape does not have, and splitBill and
  ping on their own.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name": "CartStatus", "states": ["open", "paid", "void"], "initial": "open", "transitions": [{"from": "open", "to": "paid"}, {"from": "open", "to": "void"}], "requires": []},
        {"name": "Light", "states": ["off", "on"], "initial": "off", "transitions": [{"from": "off", "to": "on"}, {"from": "on", "to": "off"}], "requires": []},
        {"name": "Light", "states": ["dim"], "initial": "dim", "transitions": [], "requires": []}
       ],
       "entities": [
        {"name": "Cart", "fields": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "status", "type": {"kind": "machine", "machine": "CartStatus"}}, {"name": "note", "type": {"kind": "scalar", "scalar": "text"}, "optional": true, "limit": 20000}, {"name": "owner", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated", "createRoles": ["clerk"], "settings": [{"field": "total", "start": 0, "atLeast": 0, "atMost": 5000000}, {"field": "total", "notBlank": true}]},
        {"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "credit", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "vip", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "public", "closed": ["credit"], "settings": [{"field": "name", "notBlank": true}]},
        {"name": "LineItem", "fields": [{"name": "glowLevel", "type": {"kind": "machine", "machine": "Light"}}, {"name": "mood", "type": {"kind": "machine", "machine": "Light"}}, {"name": "power", "type": {"kind": "machine", "machine": "Ghost"}}], "access": "public", "moveRoles": [{"field": "glowLevel", "roles": ["keeper"]}, {"field": "mood", "roles": []}]},
        {"name": "Box", "fields": [], "access": "authenticated"}
       ],
       "operations": [
        {"kind": "operation", "name": "applyCoupon", "on": "Cart", "input": [{"name": "code", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "by", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "changes": ["total", "note"], "output": [{"name": "discount", "type": {"kind": "scalar", "scalar": "money"}}], "refuses": ["expired", "used"], "access": "authenticated", "roles": ["clerk"]},
        {"kind": "operation", "name": "reset", "on": "HTTPServer", "input": [], "changes": [], "output": [{"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}, {"name": "mode", "type": {"kind": "machine", "machine": "Light"}}], "access": "public"},
        {"kind": "operation", "name": "splitBill", "input": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}, {"name": "ways", "type": {"kind": "scalar", "scalar": "int"}}], "changes": [], "output": [{"name": "share", "type": {"kind": "scalar", "scalar": "money"}}], "access": "public"},
        {"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [], "access": "authenticated", "refuses": ["asleep"]}
       ],
       "functions": [], "types": []}
      """

  @id:contract-type
  Rule: A field's type as the contract says it is, for a machine field, a state with the states of the first of the shape's machines with the field's machine name, and no states when no machine has that name; for a field that is a link, a link to the entity it links to; and otherwise a scalar with the field's scalar

    Scenario Outline: a field's type as the contract says it
      When the field type <type> is said as the contract says it
      Then the contract type is <contract>

      Examples:
        | type                                                 | contract                                               |
        | {"kind": "scalar", "scalar": "money"}                | {"kind": "scalar", "scalar": "money"}                  |
        | {"kind": "scalar", "scalar": "int"}                  | {"kind": "scalar", "scalar": "int"}                    |
        | {"kind": "scalar", "scalar": "text"}                 | {"kind": "scalar", "scalar": "text"}                   |
        | {"kind": "scalar", "scalar": "bool"}                 | {"kind": "scalar", "scalar": "bool"}                   |
        | {"kind": "scalar", "scalar": "int", "link": "Cart"}  | {"kind": "link", "entity": "Cart"}                     |
        | {"kind": "scalar", "scalar": "int", "link": "Ghost"} | {"kind": "link", "entity": "Ghost"}                    |
        | {"kind": "machine", "machine": "CartStatus"}         | {"kind": "state", "states": ["open", "paid", "void"]}  |
        | {"kind": "machine", "machine": "Light"}              | {"kind": "state", "states": ["off", "on"]}             |
        | {"kind": "machine", "machine": "Ghost"}              | {"kind": "state", "states": []}                        |

  @id:contract-record
  Rule: An entity's record as the contract says it has the entity's name and its fields: first one named id, a scalar int, and then each of the entity's fields, in order, with its name, its type as the contract says it, and nullable true when the field may hold null, nullable being left out otherwise

    Scenario Outline: an entity's record
      When the record of the entity "<entity>" is said as the contract says it
      Then the contract record is:
        """
        <record>
        """

      Examples:
        | entity   | record |
        | Cart     | {"name":"Cart","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"state","states":["open","paid","void"]}},{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true},{"name":"owner","type":{"kind":"link","entity":"Member"}}]} |
        | Member   | {"name":"Member","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"credit","type":{"kind":"scalar","scalar":"money"}},{"name":"vip","type":{"kind":"scalar","scalar":"bool"}}]} |
        | LineItem | {"name":"LineItem","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"glowLevel","type":{"kind":"state","states":["off","on"]}},{"name":"mood","type":{"kind":"state","states":["off","on"]}},{"name":"power","type":{"kind":"state","states":[]}}]} |
        | Box      | {"name":"Box","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}}]} |

  @id:entity-calls
  Rule: An entity's calls are one for each of its three routes, in order, each with the group, the entity's collection path in camel case, and the route's method, path, access and summary, and its roles when it has any: create, with no query, an input of each field that is neither a machine field nor closed, in order, with its name, its type as the contract says it, nullable true when the field may hold null, optional true when the field may hold null or the entity's setting for the field gives a start, the field's limit when it has one, and, from the entity's setting for the field, its start, atLeast and atMost when it gives them, and notBlank, true, when it is notBlank, in that order, each left out otherwise, status 201, a reply of a record of the entity, and no reasons; list, with a query of limit and after, each an optional scalar int, and then each of the entity's fields that is a link, in order, an optional link with the field's name, no input, status 200, a reply of a page of the entity's records, and no reasons; and get, with no query, no input, status 200, a reply of a record of the entity, and no reasons; a field is closed when it is not a machine field and the entity's closed list names it; the entity's setting for a field is the first of its settings whose field is the field's name, and an entity with no settings has none

    Scenario: the calls of an entity with roles, a link, a field that may hold null and one with a start
      When the calls of the entity "Cart" are listed
      Then the calls are:
        """
        [
         {"group":"carts","name":"create","method":"POST","path":"/carts","access":"authenticated","summary":"Create a Cart.","roles":["clerk"],"query":[],"input":[{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":true,"start":0,"atLeast":0,"atMost":5000000},{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true,"optional":true,"limit":20000},{"name":"owner","type":{"kind":"link","entity":"Member"}}],"status":201,"reply":{"kind":"record","entity":"Cart"},"reasons":[]},
         {"group":"carts","name":"list","method":"GET","path":"/carts","access":"authenticated","summary":"List Cart records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before; owner, the id of a Member, for only those that link to it.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"owner","type":{"kind":"link","entity":"Member"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Cart"},"reasons":[]},
         {"group":"carts","name":"get","method":"GET","path":"/carts/:id","access":"authenticated","summary":"Read one Cart.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"Cart"},"reasons":[]}
        ]
        """

    Scenario: a closed field is not in the input
      When the calls of the entity "Member" are listed
      Then the calls are:
        """
        [
         {"group":"members","name":"create","method":"POST","path":"/members","access":"public","summary":"Create a Member. credit starts as 0, and only operations change it.","query":[],"input":[{"name":"name","type":{"kind":"scalar","scalar":"text"},"notBlank":true},{"name":"vip","type":{"kind":"scalar","scalar":"bool"}}],"status":201,"reply":{"kind":"record","entity":"Member"},"reasons":[]},
         {"group":"members","name":"list","method":"GET","path":"/members","access":"public","summary":"List Member records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Member"},"reasons":[]},
         {"group":"members","name":"get","method":"GET","path":"/members/:id","access":"public","summary":"Read one Member.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"Member"},"reasons":[]}
        ]
        """

    Scenario: an entity with no fields
      When the calls of the entity "Box" are listed
      Then the calls are:
        """
        [
         {"group":"boxes","name":"create","method":"POST","path":"/boxes","access":"authenticated","summary":"Create a Box.","query":[],"input":[],"status":201,"reply":{"kind":"record","entity":"Box"},"reasons":[]},
         {"group":"boxes","name":"list","method":"GET","path":"/boxes","access":"authenticated","summary":"List Box records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Box"},"reasons":[]},
         {"group":"boxes","name":"get","method":"GET","path":"/boxes/:id","access":"authenticated","summary":"Read one Box.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"Box"},"reasons":[]}
        ]
        """

    Scenario: an entity whose collection path has two words
      When the calls of the entity "LineItem" are listed
      Then the calls are:
        """
        [
         {"group":"lineItems","name":"create","method":"POST","path":"/line-items","access":"public","summary":"Create a LineItem.","query":[],"input":[],"status":201,"reply":{"kind":"record","entity":"LineItem"},"reasons":[]},
         {"group":"lineItems","name":"list","method":"GET","path":"/line-items","access":"public","summary":"List LineItem records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"LineItem"},"reasons":[]},
         {"group":"lineItems","name":"get","method":"GET","path":"/line-items/:id","access":"public","summary":"Read one LineItem.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"LineItem"},"reasons":[]}
        ]
        """

  @id:transition-calls
  Rule: An entity's transition calls are one for each of its transition routes, in order, each made from that route and the machine field it moves, the n-th route moving the n-th of the entity's machine fields that is not closed, a machine field being closed when the first of the entity's move roles whose field is its name lists no roles; each has the group, the entity's collection path in camel case, and the route's method, path, access and summary, and its roles when it has any, the name "move" followed by the field's name in Pascal case, no query, an input of one field named "to" whose type is the field's type as the contract says it, status 200, a reply of a record of the entity, no reasons, and moves: each transition of the first of the shape's machines with the field's machine name, in order, with its from and to, and none when no machine has that name

    Scenario: a machine field's call
      When the transition calls of the entity "Cart" are listed
      Then the calls are:
        """
        [
         {"group":"carts","name":"moveStatus","method":"POST","path":"/carts/:id/status","access":"authenticated","summary":"Move status to another state. Allowed: open -> paid, open -> void. New records start as open.","query":[],"input":[{"name":"to","type":{"kind":"state","states":["open","paid","void"]}}],"status":200,"reply":{"kind":"record","entity":"Cart"},"reasons":[],"moves":[{"from":"open","to":"paid"},{"from":"open","to":"void"}]}
        ]
        """

    Scenario: a field only operations move has no call, a field with roles keeps them, and a machine the shape does not have has no states
      When the transition calls of the entity "LineItem" are listed
      Then the calls are:
        """
        [
         {"group":"lineItems","name":"moveGlowLevel","method":"POST","path":"/line-items/:id/glow-level","access":"public","summary":"Move glowLevel to another state. Allowed: off -> on, on -> off. New records start as off.","roles":["keeper"],"query":[],"input":[{"name":"to","type":{"kind":"state","states":["off","on"]}}],"status":200,"reply":{"kind":"record","entity":"LineItem"},"reasons":[],"moves":[{"from":"off","to":"on"},{"from":"on","to":"off"}]},
         {"group":"lineItems","name":"movePower","method":"POST","path":"/line-items/:id/power","access":"public","summary":"Move power to another state. Allowed: . New records start as ?.","query":[],"input":[{"name":"to","type":{"kind":"state","states":[]}}],"status":200,"reply":{"kind":"record","entity":"LineItem"},"reasons":[],"moves":[]}
        ]
        """

    Scenario: an entity with no machine fields
      When the transition calls of the entity "Member" are listed
      Then the calls are:
        """
        []
        """

  @id:operation-call
  Rule: An operation's call is made from its route, with the route's method, path, access and summary, and its roles when it has any, the operation's name, no query, an input of each of its input fields, in order, with its name and its type as the contract says it, status 200, and the reasons it refuses for, none when it refuses none; for an operation on an entity, the group is the entity's collection path in camel case, and the reply is fields: first one named the entity's parameter name, a record of the entity, then each output field, in order, with its name and its type as the contract says it; for an operation on its own, the group is "operations", and the reply is fields: each of its output fields, in order, with its name and its type as the contract says it

    Scenario Outline: an operation's call
      When the call of the operation "<operation>" is made
      Then the call is:
        """
        <call>
        """

      Examples:
        | operation   | call |
        | applyCoupon | {"group":"carts","name":"applyCoupon","method":"POST","path":"/carts/:id/apply-coupon","access":"authenticated","summary":"Operation applyCoupon on one Cart; it changes total, note.","roles":["clerk"],"query":[],"input":[{"name":"code","type":{"kind":"scalar","scalar":"text"}},{"name":"by","type":{"kind":"link","entity":"Member"}}],"status":200,"reply":{"kind":"fields","fields":[{"name":"cart","type":{"kind":"record","entity":"Cart"}},{"name":"discount","type":{"kind":"scalar","scalar":"money"}}]},"reasons":["expired","used"]} |
        | reset       | {"group":"httpServers","name":"reset","method":"POST","path":"/http-servers/:id/reset","access":"public","summary":"Operation reset on one HTTPServer.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[{"name":"httpServer","type":{"kind":"record","entity":"HTTPServer"}},{"name":"ok","type":{"kind":"scalar","scalar":"bool"}},{"name":"mode","type":{"kind":"state","states":["off","on"]}}]},"reasons":[]} |
        | splitBill   | {"group":"operations","name":"splitBill","method":"POST","path":"/operations/split-bill","access":"public","summary":"Operation splitBill.","query":[],"input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"status":200,"reply":{"kind":"fields","fields":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}]},"reasons":[]} |
        | ping        | {"group":"operations","name":"ping","method":"POST","path":"/operations/ping","access":"authenticated","summary":"Operation ping.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[]},"reasons":["asleep"]} |

  @id:shape-calls
  Rule: A shape's calls are, for each of its entities in order, the entity's calls and then its transition calls, and then the call of each of its operations, in order

    Scenario: the calls of the shape, by group, name, method and path
      When the shape's calls are listed
      Then each call's group, name, method and path are:
        | group       | name          | method | path                        |
        | carts       | create        | POST   | /carts                      |
        | carts       | list          | GET    | /carts                      |
        | carts       | get           | GET    | /carts/:id                  |
        | carts       | moveStatus    | POST   | /carts/:id/status           |
        | members     | create        | POST   | /members                    |
        | members     | list          | GET    | /members                    |
        | members     | get           | GET    | /members/:id                |
        | lineItems   | create        | POST   | /line-items                 |
        | lineItems   | list          | GET    | /line-items                 |
        | lineItems   | get           | GET    | /line-items/:id             |
        | lineItems   | moveGlowLevel | POST   | /line-items/:id/glow-level  |
        | lineItems   | movePower     | POST   | /line-items/:id/power       |
        | boxes       | create        | POST   | /boxes                      |
        | boxes       | list          | GET    | /boxes                      |
        | boxes       | get           | GET    | /boxes/:id                  |
        | carts       | applyCoupon   | POST   | /carts/:id/apply-coupon     |
        | httpServers | reset         | POST   | /http-servers/:id/reset     |
        | operations  | splitBill     | POST   | /operations/split-bill      |
        | operations  | ping          | POST   | /operations/ping            |

  @id:client-contract
  Rule: A service's client contract has the service's name, the record of each of the shape's entities, in order, and the shape's calls

    Scenario: a service's client contract
      Given this shape:
        """
        {"machines": [], "entities": [{"name": "Tool", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "public"}],
         "operations": [{"kind": "operation", "name": "ping", "input": [], "changes": [], "output": [], "access": "public"}], "functions": [], "types": []}
        """
      When the client contract of the service "tools" is made
      Then the client contract is:
        """
        {"service": "tools",
         "records": [{"name":"Tool","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"name","type":{"kind":"scalar","scalar":"text"}}]}],
         "calls": [
          {"group":"tools","name":"create","method":"POST","path":"/tools","access":"public","summary":"Create a Tool.","query":[],"input":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"status":201,"reply":{"kind":"record","entity":"Tool"},"reasons":[]},
          {"group":"tools","name":"list","method":"GET","path":"/tools","access":"public","summary":"List Tool records, oldest first. Query: limit, 1 to 100 (default 100); after, the next of the page before.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Tool"},"reasons":[]},
          {"group":"tools","name":"get","method":"GET","path":"/tools/:id","access":"public","summary":"Read one Tool.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"Tool"},"reasons":[]},
          {"group":"operations","name":"ping","method":"POST","path":"/operations/ping","access":"public","summary":"Operation ping.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[]},"reasons":[]}
         ]}
        """
