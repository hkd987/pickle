Feature: The routes of an existing service
  pickle routes reads the routes an existing service's source file or folder declares, keeps them
  in the project's routes.lock.json, and compares them with the routes the project's shape gives
  (docs/adr/0014-brownfield-from-a-running-service.md). The codebase port reads the file's syntax
  tree and runs nothing in it. It answers JSON: an object whose routes are a list. Each route has
  its method, its path, the line it is declared on, the fields its handler reads from the body and
  from the query, and the functions of the file the handler calls, each with its name and the line
  it starts on. A route the source declares with one function for every method has the method ANY.
  A route read from a folder also has the file it is declared in, relative to that folder.

  Values, routes and paths are written as JSON. Where a rule names a path, the path of the first
  route is routes[0], of that route's second function reached routes[0].reaches[1], and so on,
  counting from 0. Keys a rule does not name are left out of what is read.

  @id:read-routes
  Rule: Routes are read from an object whose routes is a list, with each item of the list read as a route at the path "routes[" and its position "]"; they are the routes in that order; a value that is not such an object fails with "the routes must be an object with a list of routes", and the first route that fails, in order, fails them with its error

    Scenario Outline: reading the routes
      When routes are read from <value>
      Then reading gives <result>

      Examples:
        | value | result |
        | {"routes": []} | {"ok": true, "value": []} |
        | {"routes": [], "file": "main.ts"} | {"ok": true, "value": []} |
        | {"routes": [{"method": "POST", "path": "/tools", "line": 12, "body": ["name"], "query": [], "reaches": []}, {"method": "GET", "path": "/tools/:id", "line": 13, "body": [], "query": [], "reaches": []}]} | {"ok": true, "value": [{"method": "POST", "path": "/tools", "line": 12, "body": ["name"], "query": [], "reaches": []}, {"method": "GET", "path": "/tools/:id", "line": 13, "body": [], "query": [], "reaches": []}]} |
        | [] | {"ok": false, "error": "the routes must be an object with a list of routes"} |
        | {} | {"ok": false, "error": "the routes must be an object with a list of routes"} |
        | {"routes": {"/tools": {}}} | {"ok": false, "error": "the routes must be an object with a list of routes"} |
        | null | {"ok": false, "error": "the routes must be an object with a list of routes"} |
        | {"routes": [{"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": []}, 3, {"method": 4}]} | {"ok": false, "error": "routes[1] must be an object"} |

  @id:read-route
  Rule: A route at a path P is read from an object with a method that is one of the texts GET, POST, PUT, PATCH, DELETE and ANY, a path that is text that starts with "/", a line that is a whole number from 1, a body that is a list of texts, a query that is a list of texts, reaches that is a list, each item read as a function reached at P, ".reaches[", its position and "]", and, when the object has the key file, a file that is text, which the route keeps; a route read from an object without that key has no file; they are read in that order, and the first that is wrong fails the route: P and " must be an object" when it is not an object, P and ".method must be GET, POST, PUT, PATCH, DELETE or ANY", P and ".path must be text that starts with /", P and ".line must be a whole number from 1", P and ".body must be a list of texts", P and ".query must be a list of texts", P and ".reaches must be a list", the first function's error, or P and ".file must be text"

    Scenario Outline: reading a route
      When routes are read from {"routes": [<route>]}
      Then reading gives <result>

      Examples:
        | route | result |
        | {"method": "POST", "path": "/loans/:id/return", "line": 182, "params": ["id"], "body": ["days_kept"], "query": [], "reaches": [{"name": "giveBack", "line": 148}]} | {"ok": true, "value": [{"method": "POST", "path": "/loans/:id/return", "line": 182, "body": ["days_kept"], "query": [], "reaches": [{"name": "giveBack", "line": 148}]}]} |
        | {"method": "ANY", "path": "/", "line": 1, "body": [], "query": ["q", "page"], "reaches": []} | {"ok": true, "value": [{"method": "ANY", "path": "/", "line": 1, "body": [], "query": ["q", "page"], "reaches": []}]} |
        | "GET /" | {"ok": false, "error": "routes[0] must be an object"} |
        | {"path": "/", "line": 1, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].method must be GET, POST, PUT, PATCH, DELETE or ANY"} |
        | {"method": "get", "path": "/", "line": 1, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].method must be GET, POST, PUT, PATCH, DELETE or ANY"} |
        | {"method": "HEAD", "path": "/", "line": 1, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].method must be GET, POST, PUT, PATCH, DELETE or ANY"} |
        | {"method": "GET", "path": "tools", "line": 1, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].path must be text that starts with /"} |
        | {"method": "GET", "path": 7, "line": 1, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].path must be text that starts with /"} |
        | {"method": "GET", "path": "", "line": 1, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].path must be text that starts with /"} |
        | {"method": "GET", "path": "/", "line": 0, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].line must be a whole number from 1"} |
        | {"method": "GET", "path": "/", "line": 2.5, "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].line must be a whole number from 1"} |
        | {"method": "GET", "path": "/", "line": "3", "body": [], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].line must be a whole number from 1"} |
        | {"method": "GET", "path": "/", "line": 1, "body": "name", "query": [], "reaches": []} | {"ok": false, "error": "routes[0].body must be a list of texts"} |
        | {"method": "GET", "path": "/", "line": 1, "body": ["name", 2], "query": [], "reaches": []} | {"ok": false, "error": "routes[0].body must be a list of texts"} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "reaches": []} | {"ok": false, "error": "routes[0].query must be a list of texts"} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": [null], "reaches": []} | {"ok": false, "error": "routes[0].query must be a list of texts"} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": []} | {"ok": false, "error": "routes[0].reaches must be a list"} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [{"name": "one", "line": 4}, {"line": 9}]} | {"ok": false, "error": "routes[0].reaches[1].name must be text"} |
        | {"method": "PUT", "path": "/items/:id", "line": 8, "body": ["name"], "query": [], "reaches": [], "file": "src/items.ts"} | {"ok": true, "value": [{"method": "PUT", "path": "/items/:id", "line": 8, "body": ["name"], "query": [], "reaches": [], "file": "src/items.ts"}]} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [], "file": 3} | {"ok": false, "error": "routes[0].file must be text"} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [], "file": null} | {"ok": false, "error": "routes[0].file must be text"} |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [{"line": 2}], "file": 3} | {"ok": false, "error": "routes[0].reaches[0].name must be text"} |

  @id:read-function
  Rule: A function reached at a path P is read from an object with a name that is text and a line that is a whole number from 1, in that order; the first that is wrong fails it: P and " must be an object", P and ".name must be text", or P and ".line must be a whole number from 1"

    Scenario Outline: reading a function a route reaches
      When routes are read from {"routes": [{"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [<function>]}]}
      Then reading gives <result>

      Examples:
        | function | result |
        | {"name": "send", "line": 25, "async": false} | {"ok": true, "value": [{"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [{"name": "send", "line": 25}]}]} |
        | "send" | {"ok": false, "error": "routes[0].reaches[0] must be an object"} |
        | {"line": 25} | {"ok": false, "error": "routes[0].reaches[0].name must be text"} |
        | {"name": "send"} | {"ok": false, "error": "routes[0].reaches[0].line must be a whole number from 1"} |
        | {"name": "send", "line": -2} | {"ok": false, "error": "routes[0].reaches[0].line must be a whole number from 1"} |

  @id:route-line
  Rule: The line of a route is its method, a space, its path, then, when it has a file, " (", its file, ":", its line and ")", and otherwise " (line ", its line and ")", then, when its body has fields, ", body: " and its fields separated by a comma and a space, then, when its query has fields, ", query: " and its fields separated by a comma and a space

    Scenario Outline: a route in a line
      When the line of the route <route> is made
      Then the line is "<line>"

      Examples:
        | route | line |
        | {"method": "GET", "path": "/tools/:id", "line": 13, "body": [], "query": [], "reaches": []} | GET /tools/:id (line 13) |
        | {"method": "POST", "path": "/loans", "line": 180, "body": ["member_id", "tool_id", "days"], "query": [], "reaches": [{"name": "lend", "line": 119}]} | POST /loans (line 180), body: member_id, tool_id, days |
        | {"method": "GET", "path": "/loans", "line": 9, "body": [], "query": ["member_id"], "reaches": []} | GET /loans (line 9), query: member_id |
        | {"method": "ANY", "path": "/search", "line": 2, "body": ["q"], "query": ["page", "size"], "reaches": []} | ANY /search (line 2), body: q, query: page, size |
        | {"method": "POST", "path": "/items", "line": 4, "body": ["name"], "query": [], "reaches": [], "file": "src/items.js"} | POST /items (src/items.js:4), body: name |
        | {"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [], "file": "main.ts"} | GET / (main.ts:1) |

  @id:same-path
  Rule: Two paths name the same route when, split at each "/", they have the same number of parts, and each part of one is the same text as the part of the other at that position, or both parts start with ":"

    Scenario Outline: comparing two paths
      When the paths "<a>" and "<b>" are compared
      Then they name the same route: <same>

      Examples:
        | a                 | b                    | same  |
        | /members          | /members             | true  |
        | /members/:id      | /members/:memberId   | true  |
        | /members/:id      | /members             | false |
        | /members          | /members/            | false |
        | /loans/:id/return | /loans/:id/give-back | false |
        | /tools/:id        | /tools/new           | false |
        | /tools/new        | /tools/:id           | false |
        | /                 | /                    | true  |
        | /Members          | /members             | false |
        | /a/:x/b/:y        | /a/:id/b/:loan       | true  |

  @id:compare-routes
  Rule: Comparing the routes found in a source with the routes of a shape gives, for each found route in order, the line of the route, and then the line "  the shape: " and the summary of the first route of the shape that answers it, or "  the shape has no route for it" when none does; then, for each route of the shape that answers no found route, in order, the line "only the shape has: ", its method, a space and its path; a route of the shape answers a found route when its method is the found route's method, or the found route's method is ANY, and their paths name the same route, which they do when, split at each "/", they have the same number of parts, and each part of one is the same text as the part of the other at that position, or both parts start with ":"

    Scenario: a service whose loans the shape has, but not their return
      Given these routes were found:
        """
        [{"method": "POST", "path": "/loans", "line": 180, "body": ["member_id", "tool_id", "days"], "query": [], "reaches": []},
         {"method": "GET", "path": "/loans", "line": 180, "body": [], "query": ["member_id"], "reaches": []},
         {"method": "GET", "path": "/loans/:loanId", "line": 181, "body": [], "query": [], "reaches": []},
         {"method": "POST", "path": "/loans/:id/return", "line": 182, "body": ["days_kept"], "query": [], "reaches": []}]
        """
      And the shape has these routes:
        """
        [{"method": "POST", "path": "/loans", "summary": "Create a Loan."},
         {"method": "GET", "path": "/loans", "summary": "List Loan records."},
         {"method": "GET", "path": "/loans/:id", "summary": "Read one Loan."},
         {"method": "POST", "path": "/loans/:id/status", "summary": "Move status to another state."},
         {"method": "POST", "path": "/loans/:id/give-back", "summary": "Operation giveBack on one Loan."}]
        """
      When the routes are compared
      Then the lines are:
        """
        ["POST /loans (line 180), body: member_id, tool_id, days",
         "  the shape: Create a Loan.",
         "GET /loans (line 180), query: member_id",
         "  the shape: List Loan records.",
         "GET /loans/:loanId (line 181)",
         "  the shape: Read one Loan.",
         "POST /loans/:id/return (line 182), body: days_kept",
         "  the shape has no route for it",
         "only the shape has: POST /loans/:id/status",
         "only the shape has: POST /loans/:id/give-back"]
        """

    Scenario: a route for every method is answered by the first route of its path, and answers them all
      Given these routes were found:
        """
        [{"method": "ANY", "path": "/members/:id", "line": 4, "body": [], "query": [], "reaches": []},
         {"method": "DELETE", "path": "/members", "line": 5, "body": [], "query": [], "reaches": []}]
        """
      And the shape has these routes:
        """
        [{"method": "POST", "path": "/members", "summary": "Create a Member."},
         {"method": "GET", "path": "/members/:id", "summary": "Read one Member."},
         {"method": "POST", "path": "/members/:id/rename", "summary": "Operation rename on one Member."},
         {"method": "POST", "path": "/members/:id", "summary": "Not a route pickle writes, but one a shape could have."}]
        """
      When the routes are compared
      Then the lines are:
        """
        ["ANY /members/:id (line 4)",
         "  the shape: Read one Member.",
         "DELETE /members (line 5)",
         "  the shape has no route for it",
         "only the shape has: POST /members",
         "only the shape has: POST /members/:id/rename"]
        """

    Scenario: no routes found
      Given these routes were found:
        """
        []
        """
      And the shape has these routes:
        """
        [{"method": "GET", "path": "/notes", "summary": "List Note records."}]
        """
      When the routes are compared
      Then the lines are:
        """
        ["only the shape has: GET /notes"]
        """

    Scenario: a shape with no routes
      Given these routes were found:
        """
        [{"method": "GET", "path": "/health", "line": 3, "body": [], "query": [], "reaches": []}]
        """
      And the shape has these routes:
        """
        []
        """
      When the routes are compared
      Then the lines are:
        """
        ["GET /health (line 3)",
         "  the shape has no route for it"]
        """

  @id:routes-command
  Rule: Running the routes command for a folder and a source, when the source is empty text, writes through the shell port the line "pickle: pickle routes needs --from and the source file or folder to read" and exits with 1; otherwise it asks the codebase port for the routes of the absolute path the shell port gives for the source; when the port answers an error, it writes the line "pickle: cannot read the routes of ", that path, ": " and the error, and exits with 1; when reading routes from its answer fails, the line "pickle: the routes of ", that path, " are not ones pickle can read: " and the error, and exits with 1; otherwise, in the absolute path the shell port gives for the folder, or for "." when the folder is empty text: when there is no file shape.yaml there, it writes the line of each route, in order; when the data port reads that file's text as YAML, and reading a shape from what it reads gives a shape and no problem whose severity is error, it writes the lines of comparing the routes with the contract routes of that shape; and otherwise it writes the line of each route, in order, and then the line "pickle: ", the shape file's path, " has problems, so the routes were not compared with it; run pickle check"; then it writes the pretty JSON of the codebase port's answer to the file routes.lock.json in that path, writes the line "wrote ", that file's path, ": ", the number of routes and " route", or " routes" when the number is not 1, and exits with 0; it writes no file when it exits with 1

    Scenario: listing the routes of a project with no shape file
      Given the shell gives "/p" as the absolute path of "lending"
      And the shell gives "/old/src/main.ts" as the absolute path of "../old/src/main.ts"
      And the codebase port gives these routes for "/old/src/main.ts":
        """
        {"routes": [{"method": "POST", "path": "/tools", "line": 12, "body": ["name", "deposit_cents"], "query": [], "reaches": [{"name": "createTool", "line": 40}]},
                    {"method": "GET", "path": "/tools/:id", "line": 13, "body": [], "query": [], "reaches": []}]}
        """
      And there is no file "/p/shape.yaml"
      When the command line is run with "routes --dir lending --from ../old/src/main.ts"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/routes.lock.json", "{\n  \"routes\": [\n    {\n      \"body\": [\n        \"name\",\n        \"deposit_cents\"\n      ],\n      \"line\": 12,\n      \"method\": \"POST\",\n      \"path\": \"/tools\",\n      \"query\": [],\n      \"reaches\": [\n        {\n          \"line\": 40,\n          \"name\": \"createTool\"\n        }\n      ]\n    },\n    {\n      \"body\": [],\n      \"line\": 13,\n      \"method\": \"GET\",\n      \"path\": \"/tools/:id\",\n      \"query\": [],\n      \"reaches\": []\n    }\n  ]\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        POST /tools (line 12), body: name, deposit_cents
        GET /tools/:id (line 13)
        wrote /p/routes.lock.json: 2 routes
        """

    Scenario: listing the routes of a folder
      Given the shell gives "/p" as the absolute path of "."
      And the shell gives "/old/src" as the absolute path of "../old/src"
      And the codebase port gives these routes for "/old/src":
        """
        {"files": 2, "routes": [{"method": "GET", "path": "/items", "line": 3, "body": [], "query": [], "reaches": [], "file": "items.ts"}]}
        """
      And there is no file "/p/shape.yaml"
      When the command line is run with "routes --from ../old/src"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/routes.lock.json", "{\n  \"files\": 2,\n  \"routes\": [\n    {\n      \"body\": [],\n      \"file\": \"items.ts\",\n      \"line\": 3,\n      \"method\": \"GET\",\n      \"path\": \"/items\",\n      \"query\": [],\n      \"reaches\": []\n    }\n  ]\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        GET /items (items.ts:3)
        wrote /p/routes.lock.json: 1 route
        """

    Scenario: comparing the routes with the project's shape, in the folder the command runs in
      Given the shell gives "/here" as the absolute path of "."
      And the shell gives "/here/main.ts" as the absolute path of "main.ts"
      And the codebase port gives these routes for "/here/main.ts":
        """
        {"routes": [{"method": "POST", "path": "/members", "line": 7, "body": ["name"], "query": [], "reaches": []},
                    {"method": "GET", "path": "/members/:id", "line": 8, "body": [], "query": [], "reaches": []},
                    {"method": "POST", "path": "/members/:id/ban", "line": 9, "body": [], "query": [], "reaches": []}]}
        """
      And the file "/here/shape.yaml" holds YAML the data port reads as:
        """
        {"entities": {"Member": {"name": "text"}}}
        """
      When the command line is run with "routes --from main.ts"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/here/routes.lock.json", "{\n  \"routes\": [\n    {\n      \"body\": [\n        \"name\"\n      ],\n      \"line\": 7,\n      \"method\": \"POST\",\n      \"path\": \"/members\",\n      \"query\": [],\n      \"reaches\": []\n    },\n    {\n      \"body\": [],\n      \"line\": 8,\n      \"method\": \"GET\",\n      \"path\": \"/members/:id\",\n      \"query\": [],\n      \"reaches\": []\n    },\n    {\n      \"body\": [],\n      \"line\": 9,\n      \"method\": \"POST\",\n      \"path\": \"/members/:id/ban\",\n      \"query\": [],\n      \"reaches\": []\n    }\n  ]\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        POST /members (line 7), body: name
          the shape: Create a Member.
        GET /members/:id (line 8)
          the shape: Read one Member.
        POST /members/:id/ban (line 9)
          the shape has no route for it
        only the shape has: GET /members
        wrote /here/routes.lock.json: 3 routes
        """

    Scenario: a shape file with an error is not compared
      Given the shell gives "/p" as the absolute path of "shop"
      And the shell gives "/p/app.ts" as the absolute path of "shop/app.ts"
      And the codebase port gives these routes for "/p/app.ts":
        """
        {"routes": [{"method": "GET", "path": "/orders/:id", "line": 30, "body": [], "query": [], "reaches": []}]}
        """
      And the file "/p/shape.yaml" holds YAML the data port reads as:
        """
        {"entities": {"Order": {"total": 7}}}
        """
      When the command line is run with "routes --dir shop --from shop/app.ts"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/routes.lock.json", "{\n  \"routes\": [\n    {\n      \"body\": [],\n      \"line\": 30,\n      \"method\": \"GET\",\n      \"path\": \"/orders/:id\",\n      \"query\": [],\n      \"reaches\": []\n    }\n  ]\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        GET /orders/:id (line 30)
        pickle: /p/shape.yaml has problems, so the routes were not compared with it; run pickle check
        wrote /p/routes.lock.json: 1 route
        """

    Scenario: a shape file that is not YAML is not compared
      Given the shell gives "/p" as the absolute path of "shop"
      And the shell gives "/p/app.ts" as the absolute path of "shop/app.ts"
      And the codebase port gives these routes for "/p/app.ts":
        """
        {"routes": []}
        """
      And the file "/p/shape.yaml" holds text the data port refuses as YAML with "bad indentation"
      When the command line is run with "routes --dir shop --from shop/app.ts"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/routes.lock.json", "{\n  \"routes\": []\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        pickle: /p/shape.yaml has problems, so the routes were not compared with it; run pickle check
        wrote /p/routes.lock.json: 0 routes
        """

    Scenario: no file to read
      When the command line is run with "routes --dir lending"
      Then it exits with 1
      And no file was written
      And the shell was given these lines to write, each followed by a line feed:
        """
        pickle: pickle routes needs --from and the source file or folder to read
        """

    Scenario: a file the codebase port cannot read
      Given the shell gives "/p" as the absolute path of "lending"
      And the shell gives "/old/main.ts" as the absolute path of "/old/main.ts"
      And the codebase port answers the error "there is no file /old/main.ts" for "/old/main.ts"
      When the command line is run with "routes --dir lending --from /old/main.ts"
      Then it exits with 1
      And no file was written
      And the shell was given these lines to write, each followed by a line feed:
        """
        pickle: cannot read the routes of /old/main.ts: there is no file /old/main.ts
        """

    Scenario: routes pickle cannot read
      Given the shell gives "/p" as the absolute path of "lending"
      And the shell gives "/old/main.ts" as the absolute path of "/old/main.ts"
      And the codebase port gives these routes for "/old/main.ts":
        """
        {"routes": [{"method": "GET", "path": "/", "line": 1, "body": [], "query": [], "reaches": [7]}]}
        """
      When the command line is run with "routes --dir lending --from /old/main.ts"
      Then it exits with 1
      And no file was written
      And the shell was given these lines to write, each followed by a line feed:
        """
        pickle: the routes of /old/main.ts are not ones pickle can read: routes[0].reaches[0] must be an object
        """
