Feature: A database's schema, kept in a snapshot
  pickle schema reads the schema of a live database and keeps it in the project's
  schema.lock.json, so that what pickle does with it later reads only a committed file
  (docs/adr/0014-brownfield-from-a-running-service.md). The database port answers the schema as
  JSON: an object whose tables are a list. Each table has a name, its columns in their order, the
  columns of its primary key, and its foreign keys. Each column has a name, its type as the
  database names it, whether it may hold null, whether the database fills it in when an insert
  leaves it out, the value it fills in when that is a constant number, text, true or false, and,
  when a check or an enum lists them, the only values it may hold. Each foreign
  key has its columns, and the table and the columns they refer to. A snapshot is read from that
  JSON both when it is pulled and whenever it is read back, since a person may change the file.

  Values, snapshots and paths are written as JSON. Where a rule names a path, the path of the
  first table is tables[0], of that table's second column tables[0].columns[1], and so on,
  counting from 0. Keys a rule does not name are left out of what is read.

  @id:snapshot-tables
  Rule: A snapshot is read from an object whose tables is a list, with each item of the list read as a table at the path "tables[" and its position "]"; the snapshot has the tables in that order; a value that is not such an object fails with "the snapshot must be an object with a list of tables", and the first table that fails, in order, fails the snapshot with its error

    Scenario Outline: reading the tables
      When a snapshot is read from <value>
      Then reading gives <result>

      Examples:
        | value | result |
        | {"tables": []} | {"ok": true, "value": {"tables": []}} |
        | {"tables": [], "version": 2} | {"ok": true, "value": {"tables": []}} |
        | {"tables": [{"name": "tools", "columns": [], "key": [], "links": []}, {"name": "loans", "columns": [], "key": [], "links": []}]} | {"ok": true, "value": {"tables": [{"name": "tools", "columns": [], "key": [], "links": []}, {"name": "loans", "columns": [], "key": [], "links": []}]}} |
        | [] | {"ok": false, "error": "the snapshot must be an object with a list of tables"} |
        | {} | {"ok": false, "error": "the snapshot must be an object with a list of tables"} |
        | {"tables": {"tools": {}}} | {"ok": false, "error": "the snapshot must be an object with a list of tables"} |
        | null | {"ok": false, "error": "the snapshot must be an object with a list of tables"} |
        | {"tables": [{"name": "tools", "columns": [], "key": [], "links": []}, 3, {"name": 4}]} | {"ok": false, "error": "tables[1] must be an object"} |

  @id:snapshot-table
  Rule: A table at a path P is read from an object with a name that is text, columns that are a list, each item read as a column at P, ".columns[", its position and "]", a key that is a list of texts, and links that are a list, each item read as a link at P, ".links[", its position and "]"; they are read in that order, and the first that is wrong fails the table: P and " must be an object" when it is not an object, P and ".name must be text", P and ".columns must be a list", the first column's error, P and ".key must be a list of texts", P and ".links must be a list", or the first link's error

    Scenario Outline: reading a table
      When a snapshot is read from {"tables": [<table>]}
      Then reading gives <result>

      Examples:
        | table | result |
        | {"name": "tools", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}], "key": ["id"], "links": [], "comment": "kept"} | {"ok": true, "value": {"tables": [{"name": "tools", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}], "key": ["id"], "links": []}]}} |
        | {"name": "pairs", "columns": [], "key": ["left_id", "right_id"], "links": []} | {"ok": true, "value": {"tables": [{"name": "pairs", "columns": [], "key": ["left_id", "right_id"], "links": []}]}} |
        | "tools" | {"ok": false, "error": "tables[0] must be an object"} |
        | {"columns": [], "key": [], "links": []} | {"ok": false, "error": "tables[0].name must be text"} |
        | {"name": 7, "columns": [], "key": [], "links": []} | {"ok": false, "error": "tables[0].name must be text"} |
        | {"name": "tools", "columns": {}, "key": [], "links": []} | {"ok": false, "error": "tables[0].columns must be a list"} |
        | {"name": "tools", "columns": [{"name": "id"}], "key": 1, "links": []} | {"ok": false, "error": "tables[0].columns[0].type must be text"} |
        | {"name": "tools", "columns": [], "key": "id", "links": []} | {"ok": false, "error": "tables[0].key must be a list of texts"} |
        | {"name": "tools", "columns": [], "key": ["id", 2], "links": []} | {"ok": false, "error": "tables[0].key must be a list of texts"} |
        | {"name": "tools", "columns": [], "key": []} | {"ok": false, "error": "tables[0].links must be a list"} |
        | {"name": "tools", "columns": [], "key": [], "links": [{"columns": ["a"], "table": "t", "references": ["id"]}, {}]} | {"ok": false, "error": "tables[0].links[1].columns must be a list of texts"} |

  @id:snapshot-column
  Rule: A column at a path P is read from an object with a name that is text, a type that is text, nullable that is true or false, defaulted that is true or false, initial that is left out, null, a number, a text, true or false, and values that is left out, null, or a list of texts, in that order; the column has initial only when initial is a number, a text, true or false, holding it as it is, and values only when values is a list, with its texts in their order; the first that is wrong fails the column: P and " must be an object", P and ".name must be text", P and ".type must be text", P and ".nullable must be true or false", P and ".defaulted must be true or false", P and ".initial must be a number, a text, true or false", or P and ".values must be a list of texts"

    Scenario Outline: reading a column
      When a snapshot is read from {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, <column>], "key": ["id"], "links": []}]}
      Then reading gives <result>

      Examples:
        | column | result |
        | {"name": "email", "type": "text", "nullable": true, "defaulted": false} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "email", "type": "text", "nullable": true, "defaulted": false}], "key": ["id"], "links": []}]}} |
        | {"name": "status", "type": "text", "nullable": false, "defaulted": true, "values": ["out", "returned"]} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "status", "type": "text", "nullable": false, "defaulted": true, "values": ["out", "returned"]}], "key": ["id"], "links": []}]}} |
        | {"name": "mood", "type": "mood", "nullable": false, "defaulted": false, "values": []} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "mood", "type": "mood", "nullable": false, "defaulted": false, "values": []}], "key": ["id"], "links": []}]}} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": false, "values": null} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "days", "type": "integer", "nullable": false, "defaulted": false}], "key": ["id"], "links": []}]}} |
        | {"name": "deposit_cents", "type": "bigint", "nullable": false, "defaulted": true, "initial": 0} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "deposit_cents", "type": "bigint", "nullable": false, "defaulted": true, "initial": 0}], "key": ["id"], "links": []}]}} |
        | {"name": "fee", "type": "integer", "nullable": true, "defaulted": true, "initial": -5} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "fee", "type": "integer", "nullable": true, "defaulted": true, "initial": -5}], "key": ["id"], "links": []}]}} |
        | {"name": "rate", "type": "numeric", "nullable": false, "defaulted": true, "initial": 1.5} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "rate", "type": "numeric", "nullable": false, "defaulted": true, "initial": 1.5}], "key": ["id"], "links": []}]}} |
        | {"name": "status", "type": "text", "nullable": false, "defaulted": true, "initial": "out", "values": ["out", "returned"]} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "status", "type": "text", "nullable": false, "defaulted": true, "initial": "out", "values": ["out", "returned"]}], "key": ["id"], "links": []}]}} |
        | {"name": "note", "type": "text", "nullable": false, "defaulted": true, "initial": ""} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "note", "type": "text", "nullable": false, "defaulted": true, "initial": ""}], "key": ["id"], "links": []}]}} |
        | {"name": "paid", "type": "boolean", "nullable": false, "defaulted": true, "initial": false} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "paid", "type": "boolean", "nullable": false, "defaulted": true, "initial": false}], "key": ["id"], "links": []}]}} |
        | {"name": "joined_at", "type": "timestamp with time zone", "nullable": false, "defaulted": true, "initial": null} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "joined_at", "type": "timestamp with time zone", "nullable": false, "defaulted": true}], "key": ["id"], "links": []}]}} |
        | ["days"] | {"ok": false, "error": "tables[0].columns[1] must be an object"} |
        | {"type": "integer", "nullable": false, "defaulted": false} | {"ok": false, "error": "tables[0].columns[1].name must be text"} |
        | {"name": "days", "nullable": false, "defaulted": false} | {"ok": false, "error": "tables[0].columns[1].type must be text"} |
        | {"name": "days", "type": "integer", "nullable": "no", "defaulted": false} | {"ok": false, "error": "tables[0].columns[1].nullable must be true or false"} |
        | {"name": "days", "type": "integer", "nullable": false} | {"ok": false, "error": "tables[0].columns[1].defaulted must be true or false"} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": [0]} | {"ok": false, "error": "tables[0].columns[1].initial must be a number, a text, true or false"} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": {"value": 0}} | {"ok": false, "error": "tables[0].columns[1].initial must be a number, a text, true or false"} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": [], "values": "out"} | {"ok": false, "error": "tables[0].columns[1].initial must be a number, a text, true or false"} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": false, "values": "out"} | {"ok": false, "error": "tables[0].columns[1].values must be a list of texts"} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": false, "values": [1, 2]} | {"ok": false, "error": "tables[0].columns[1].values must be a list of texts"} |

  @id:snapshot-link
  Rule: A foreign key at a path P is read from an object with columns that are a list of texts, a table that is text, and references that are a list of texts with one text for each of its columns, in that order; the first that is wrong fails it: P and " must be an object", P and ".columns must be a list of texts", P and ".table must be text", or P and ".references must be a list of texts, one for each column"

    Scenario Outline: reading a foreign key
      When a snapshot is read from {"tables": [{"name": "loans", "columns": [], "key": ["id"], "links": [<link>]}]}
      Then reading gives <result>

      Examples:
        | link | result |
        | {"columns": ["member_id"], "table": "members", "references": ["id"]} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [], "key": ["id"], "links": [{"columns": ["member_id"], "table": "members", "references": ["id"]}]}]}} |
        | {"columns": ["shelf", "slot"], "table": "places", "references": ["shelf", "slot"], "name": "loans_place_fkey"} | {"ok": true, "value": {"tables": [{"name": "loans", "columns": [], "key": ["id"], "links": [{"columns": ["shelf", "slot"], "table": "places", "references": ["shelf", "slot"]}]}]}} |
        | "member_id" | {"ok": false, "error": "tables[0].links[0] must be an object"} |
        | {"columns": "member_id", "table": "members", "references": ["id"]} | {"ok": false, "error": "tables[0].links[0].columns must be a list of texts"} |
        | {"columns": ["member_id"], "references": ["id"]} | {"ok": false, "error": "tables[0].links[0].table must be text"} |
        | {"columns": ["member_id"], "table": "members", "references": []} | {"ok": false, "error": "tables[0].links[0].references must be a list of texts, one for each column"} |
        | {"columns": ["member_id"], "table": "members", "references": [1]} | {"ok": false, "error": "tables[0].links[0].references must be a list of texts, one for each column"} |

  @id:schema-command
  Rule: Running the schema command for a folder asks the database port for its schema; when the port answers an error, it writes through the shell port the line "pickle: cannot read the database's schema: " and the error, and exits with 1; when reading a snapshot from its answer fails, it writes the line "pickle: the database's schema is not one pickle can read: " and the error, and exits with 1; otherwise it writes the pretty JSON of the answer to the file schema.lock.json in the absolute path the shell port gives for the folder, or for "." when the folder is empty text, then writes the line "wrote ", that file's path, ": ", the number of tables and " table", or " tables" when the number is not 1, and exits with 0; it writes no file when it exits with 1

    Scenario: pulling one table
      Given the shell gives "/p" as the absolute path of "lending"
      And the database port gives this schema:
        """
        {"tables": [{"name": "tools", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}], "key": ["id"], "links": []}]}
        """
      When the command line is run with "schema --dir lending"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/schema.lock.json", "{\n  \"tables\": [\n    {\n      \"columns\": [\n        {\n          \"defaulted\": true,\n          \"name\": \"id\",\n          \"nullable\": false,\n          \"type\": \"bigint\"\n        }\n      ],\n      \"key\": [\n        \"id\"\n      ],\n      \"links\": [],\n      \"name\": \"tools\"\n    }\n  ]\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        wrote /p/schema.lock.json: 1 table
        """

    Scenario: pulling no tables, in the folder the command runs in
      Given the shell gives "/here" as the absolute path of "."
      And the database port gives this schema:
        """
        {"tables": []}
        """
      When the command line is run with "schema"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/here/schema.lock.json", "{\n  \"tables\": []\n}\n"]]
        """
      And the shell was given these lines to write, each followed by a line feed:
        """
        wrote /here/schema.lock.json: 0 tables
        """

    Scenario: a database that cannot be reached
      Given the shell gives "/p" as the absolute path of "lending"
      And the database port answers the error "connection refused"
      When the command line is run with "schema --dir lending"
      Then it exits with 1
      And no file was written
      And the shell was given these lines to write, each followed by a line feed:
        """
        pickle: cannot read the database's schema: connection refused
        """

    Scenario: a schema pickle cannot read
      Given the shell gives "/p" as the absolute path of "lending"
      And the database port gives this schema:
        """
        {"tables": [{"name": "tools", "columns": [{"name": "id", "type": "bigint", "nullable": "no", "defaulted": true}], "key": ["id"], "links": []}]}
        """
      When the command line is run with "schema --dir lending"
      Then it exits with 1
      And no file was written
      And the shell was given these lines to write, each followed by a line feed:
        """
        pickle: the database's schema is not one pickle can read: tables[0].columns[0].nullable must be true or false
        """
