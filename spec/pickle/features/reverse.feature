Feature: A draft shape from a database's schema
  pickle reverse turns a project's schema.lock.json into a draft shape file, with no database and no
  model (docs/adr/0014-brownfield-from-a-running-service.md). Each table it keeps becomes an entity
  that adopts the table, so a service pickle builds from the draft reads and writes the rows the old
  service keeps. What it cannot keep is reported, so the person knows what stands between their
  schema and pickle. A table the new service could not add a record to is left out, so the draft
  builds and the service starts.

  Snapshots, drafts, tables and problems are written as JSON. A whole-number type is smallint,
  integer or bigint, exactly. A text type is text, character or character varying, alone or followed
  by a whole number in brackets, such as character varying(40). Each field a draft makes holds what
  its column holds: its limit is the column's, so the new service refuses a value the database
  would, and reads one the old service wrote (but for -32768 in a smallint, as a limit holds a field
  as far below zero as above it). A plain name is ASCII letters, digits and underscores, not starting with a
  digit, and not true, false or null in any letter case: a name the shape file can hold as it is.
  A foreign key links when it has one column, the table it refers to is kept, and it refers to
  exactly the column id.

  @id:singular-word
  Rule: The singular of a word that ends in ies after a character other than a, e, i, o or u replaces that ies with y; otherwise a word that ends in sses, shes, ches, xes or zzes drops its last two characters; otherwise a word that ends in s after a character other than s, u or i drops that s; any other word is kept as it is

    Scenario Outline: making a word singular
      When the singular of "<word>" is taken
      Then the singular is "<singular>"

      Examples:
        | word       | singular  |
        | loans      | loan      |
        | members    | member    |
        | categories | category  |
        | keys       | key       |
        | boxes      | box       |
        | classes    | class     |
        | wishes     | wish      |
        | matches    | match     |
        | buzzes     | buzz      |
        | status     | status    |
        | bus        | bus       |
        | analysis   | analysis  |
        | address    | address   |
        | staff      | staff     |
        | loan_items | loan_item |
        | Loans      | Loan      |
        | ies        | ie        |
        | s          | s         |
        |            |           |

  @id:draft-tables
  Rule: A draft keeps or leaves out each table of a snapshot, in order; a table is left out with the first of these warnings that applies, each with the message 'The table "', its name, '" is left out: ' and its reason: reverse-key when its key is not exactly the one column id, with the reason "its key is not one column named id."; reverse-id when the first of its columns named id is not of a whole-number type, which is smallint, integer or bigint, exactly, or it has none, with "its id column does not hold whole numbers."; reverse-id-default when the database does not fill in that column, with "the database does not fill in its id, so a new record would have none."; reverse-table-name when its name is not a plain name, which is ASCII letters, digits and underscores, not starting with a digit, and not true, false or null in any letter case, with "its name is not letters, digits and underscores, not starting with a digit."; reverse-entity-name when its entity name, the Pascal case of the singular of its name, is not a Pascal name or is reserved or a keyword, with 'it would be the entity "', that name, '", which is not a name pickle can use.'; and reverse-entity-clash when a table kept before it has the same entity name, with 'it would be the entity "', that name, '", as the table "', that table's name, '" is.'; every other table is kept, with its entity name

    Scenario Outline: keeping a table or leaving it out
      When a draft is made from the tables [<table>]
      Then the draft is <draft>

      Examples:
        | table | draft |
        | {"name": "tools", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "name", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [{"name": "Tool", "table": "tools", "fields": [{"name": "name", "type": "text", "column": "name", "limit": 1000000000}]}], "machines": [], "problems": []} |
        | {"name": "categories", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "character varying(40)", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [{"name": "Category", "table": "categories", "fields": [{"name": "label", "type": "text", "column": "label", "limit": 40}]}], "machines": [], "problems": []} |
        | {"name": "loan_items", "columns": [{"name": "id", "type": "smallint", "nullable": false, "defaulted": true}, {"name": "count", "type": "smallint", "nullable": true, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [{"name": "LoanItem", "table": "loan_items", "fields": [{"name": "count", "type": "int", "column": "count", "optional": true, "limit": 32767}]}], "machines": [], "problems": []} |
        | {"name": "tools", "columns": [{"name": "code", "type": "text", "nullable": false, "defaulted": false}], "key": ["code"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-key", "message": "The table \"tools\" is left out: its key is not one column named id."}]} |
        | {"name": "pairs", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "other", "type": "bigint", "nullable": false, "defaulted": false}], "key": ["id", "other"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-key", "message": "The table \"pairs\" is left out: its key is not one column named id."}]} |
        | {"name": "logs", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}], "key": [], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-key", "message": "The table \"logs\" is left out: its key is not one column named id."}]} |
        | {"name": "tags", "columns": [{"name": "id", "type": "text", "nullable": false, "defaulted": true}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-id", "message": "The table \"tags\" is left out: its id column does not hold whole numbers."}]} |
        | {"name": "tags", "columns": [{"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-id", "message": "The table \"tags\" is left out: its id column does not hold whole numbers."}]} |
        | {"name": "tags", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-id-default", "message": "The table \"tags\" is left out: the database does not fill in its id, so a new record would have none."}]} |
        | {"name": "tool box", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-table-name", "message": "The table \"tool box\" is left out: its name is not letters, digits and underscores, not starting with a digit."}]} |
        | {"name": "2fa", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-table-name", "message": "The table \"2fa\" is left out: its name is not letters, digits and underscores, not starting with a digit."}]} |
        | {"name": "Null", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-table-name", "message": "The table \"Null\" is left out: its name is not letters, digits and underscores, not starting with a digit."}]} |
        | {"name": "classes", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-entity-name", "message": "The table \"classes\" is left out: it would be the entity \"Class\", which is not a name pickle can use."}]} |
        | {"name": "_", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-entity-name", "message": "The table \"_\" is left out: it would be the entity \"\", which is not a name pickle can use."}]} |

    Scenario: two tables that would be the same entity
      When a draft is made from these tables:
        """
        [{"name": "tool", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "name", "type": "character varying(80)", "nullable": false, "defaulted": false}], "key": ["id"], "links": []},
         {"name": "tools", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "name", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []}]
        """
      Then the draft is:
        """
        {"entities": [{"name": "Tool", "table": "tool", "fields": [{"name": "name", "type": "text", "column": "name", "limit": 80}]}],
         "machines": [],
         "problems": [{"severity": "warning", "code": "reverse-entity-clash", "message": "The table \"tools\" is left out: it would be the entity \"Tool\", as the table \"tool\" is."}]}
        """

  @id:draft-shape
  Rule: A draft's kept tables are the tables it keeps, with their entity names, less those that make no field and those the new service could not add a record to: the draft of each kept table is made with its entity name and every kept table with its entity name, in order, and while any of those drafts gives no field or a problem whose severity is error, every table whose draft gives no field is left out, with the warning reverse-empty and the message 'The table "', its name, '" is left out: no column but its id makes a field, and an entity needs one.', every other table whose draft gives a problem whose severity is error is left out, with the problems its draft gave, each made a warning, and then the warning reverse-cannot-add with the message 'The table "', its name, '" is left out: the new service could not add a record to it.', and the drafts of the tables still kept are made again; a draft's entities are then its kept tables, in order, each named its entity name, with the table as the table it adopts and with the fields its draft gives; the draft's machines are those the drafts of its kept tables give, in order; and its problems are, for each table in order, its warnings when it is left out, and otherwise the problems its draft gives, so none of them is an error

    Scenario: drafting the lending service's tables
      When a draft is made from these tables:
        """
        [{"name": "loans",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                      {"name": "member_id", "type": "bigint", "nullable": false, "defaulted": false},
                      {"name": "tool_id", "type": "bigint", "nullable": false, "defaulted": false},
                      {"name": "days", "type": "integer", "nullable": false, "defaulted": false},
                      {"name": "status", "type": "text", "nullable": false, "defaulted": true, "initial": "out", "values": ["out", "returned"]},
                      {"name": "late_fee_cents", "type": "bigint", "nullable": false, "defaulted": true, "initial": 0}],
          "key": ["id"],
          "links": [{"columns": ["member_id"], "table": "members", "references": ["id"]}, {"columns": ["tool_id"], "table": "tools", "references": ["id"]}]},
         {"name": "members",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                      {"name": "name", "type": "text", "nullable": false, "defaulted": false},
                      {"name": "email", "type": "text", "nullable": true, "defaulted": false},
                      {"name": "joined_at", "type": "timestamp with time zone", "nullable": false, "defaulted": true}],
          "key": ["id"],
          "links": []},
         {"name": "schema_migrations", "columns": [{"name": "version", "type": "text", "nullable": false, "defaulted": false}], "key": ["version"], "links": []},
         {"name": "tools",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                      {"name": "name", "type": "text", "nullable": false, "defaulted": false},
                      {"name": "deposit_cents", "type": "bigint", "nullable": false, "defaulted": true, "initial": 0}],
          "key": ["id"],
          "links": []}]
        """
      Then the draft is:
        """
        {"entities": [{"name": "Loan", "table": "loans", "fields": [{"name": "member", "type": "Member", "column": "member_id"},
                                                                   {"name": "tool", "type": "Tool", "column": "tool_id"},
                                                                   {"name": "days", "type": "int", "column": "days", "limit": 2147483647},
                                                                   {"name": "status", "type": "LoanStatus", "column": "status"},
                                                                   {"name": "lateFee", "type": "money", "column": "late_fee_cents", "start": 0, "limit": 9007199254740991}]},
                      {"name": "Member", "table": "members", "fields": [{"name": "name", "type": "text", "column": "name", "limit": 1000000000}, {"name": "email", "type": "text", "column": "email", "optional": true, "limit": 1000000000}]},
                      {"name": "Tool", "table": "tools", "fields": [{"name": "name", "type": "text", "column": "name", "limit": 1000000000}, {"name": "deposit", "type": "money", "column": "deposit_cents", "start": 0, "limit": 9007199254740991}]}],
         "machines": [{"name": "LoanStatus", "states": ["out", "returned"]}],
         "problems": [{"severity": "warning", "code": "reverse-type", "message": "The column \"members.joined_at\" is left out: pickle has no field for its type, \"timestamp with time zone\". The database fills it in for new records."},
                      {"severity": "warning", "code": "reverse-key", "message": "The table \"schema_migrations\" is left out: its key is not one column named id."}]}
        """

    Scenario: a link to a table that is left out is a plain column
      When a draft is made from these tables:
        """
        [{"name": "loans",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "tool_id", "type": "bigint", "nullable": false, "defaulted": false}],
          "key": ["id"],
          "links": [{"columns": ["tool_id"], "table": "tools", "references": ["id"]}]},
         {"name": "tools", "columns": [{"name": "id", "type": "uuid", "nullable": false, "defaulted": true}], "key": ["id"], "links": []}]
        """
      Then the draft is:
        """
        {"entities": [{"name": "Loan", "table": "loans", "fields": [{"name": "toolId", "type": "int", "column": "tool_id", "limit": 9007199254740991}]}],
         "machines": [],
         "problems": [{"severity": "warning", "code": "reverse-link", "message": "The foreign key of \"loans\" on tool_id is not a link: pickle links one column to the id of a table it keeps."},
                      {"severity": "warning", "code": "reverse-id", "message": "The table \"tools\" is left out: its id column does not hold whole numbers."}]}
        """

    Scenario Outline: a table with no column but its id that makes a field
      When a draft is made from the tables [<table>]
      Then the draft is <draft>

      Examples:
        | table | draft |
        | {"name": "categories", "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-empty", "message": "The table \"categories\" is left out: no column but its id makes a field, and an entity needs one."}]} |
        | {"name": "flags", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "on", "type": "boolean", "nullable": false, "defaulted": false}, {"name": "made_at", "type": "timestamp with time zone", "nullable": false, "defaulted": true}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-empty", "message": "The table \"flags\" is left out: no column but its id makes a field, and an entity needs one."}]} |
        | {"name": "notices", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "type", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-empty", "message": "The table \"notices\" is left out: no column but its id makes a field, and an entity needs one."}]} |
        | {"name": "notices", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "type", "type": "text", "nullable": false, "defaulted": false}, {"name": "seen", "type": "boolean", "nullable": false, "defaulted": true}, {"name": "message", "type": "text", "nullable": true, "defaulted": false}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-field-name", "message": "The column \"notices.type\" is left out: it would be the field \"type\", which is not a name pickle can use. The new service could not add a record without it."}, {"severity": "warning", "code": "reverse-type", "message": "The column \"notices.seen\" is left out: pickle has no field for its type, \"boolean\". The database fills it in for new records."}, {"severity": "warning", "code": "reverse-cannot-add", "message": "The table \"notices\" is left out: the new service could not add a record to it."}]} |
        | {"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "status", "type": "text", "nullable": true, "defaulted": false, "values": ["out", "returned"]}], "key": ["id"], "links": []} | {"entities": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-empty", "message": "The table \"loans\" is left out: no column but its id makes a field, and an entity needs one."}]} |

    Scenario: a table left out for making no field is not linked to
      When a draft is made from these tables:
        """
        [{"name": "loans",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "kind_id", "type": "bigint", "nullable": false, "defaulted": false}],
          "key": ["id"],
          "links": [{"columns": ["kind_id"], "table": "kinds", "references": ["id"]}]},
         {"name": "kinds", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "type", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []}]
        """
      Then the draft is:
        """
        {"entities": [{"name": "Loan", "table": "loans", "fields": [{"name": "kindId", "type": "int", "column": "kind_id", "limit": 9007199254740991}]}],
         "machines": [],
         "problems": [{"severity": "warning", "code": "reverse-link", "message": "The foreign key of \"loans\" on kind_id is not a link: pickle links one column to the id of a table it keeps."},
                      {"severity": "warning", "code": "reverse-empty", "message": "The table \"kinds\" is left out: no column but its id makes a field, and an entity needs one."}]}
        """

    Scenario: a table the new service could not add a record to is left out, and is not linked to
      When a draft is made from these tables:
        """
        [{"name": "loans",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "kit_id", "type": "bigint", "nullable": false, "defaulted": false}],
          "key": ["id"],
          "links": [{"columns": ["kit_id"], "table": "kits", "references": ["id"]}]},
         {"name": "kits",
          "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                      {"name": "name", "type": "text", "nullable": false, "defaulted": false},
                      {"name": "bought_on", "type": "date", "nullable": false, "defaulted": false},
                      {"name": "rack_id", "type": "bigint", "nullable": false, "defaulted": false}],
          "key": ["id"],
          "links": [{"columns": ["rack_id"], "table": "racks", "references": ["id"]}]},
         {"name": "racks", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "label", "type": "text", "nullable": false, "defaulted": false}], "key": ["id"], "links": []}]
        """
      Then the draft is:
        """
        {"entities": [{"name": "Loan", "table": "loans", "fields": [{"name": "kitId", "type": "int", "column": "kit_id", "limit": 9007199254740991}]},
                      {"name": "Rack", "table": "racks", "fields": [{"name": "label", "type": "text", "column": "label", "limit": 1000000000}]}],
         "machines": [],
         "problems": [{"severity": "warning", "code": "reverse-link", "message": "The foreign key of \"loans\" on kit_id is not a link: pickle links one column to the id of a table it keeps."},
                      {"severity": "warning", "code": "reverse-type", "message": "The column \"kits.bought_on\" is left out: pickle has no field for its type, \"date\". The new service could not add a record without it."},
                      {"severity": "warning", "code": "reverse-cannot-add", "message": "The table \"kits\" is left out: the new service could not add a record to it."}]}
        """

  @id:draft-fields
  Rule: The draft of a kept table, made with its entity name E and the kept tables, makes a field from each of its columns but those named id, in order, or leaves the column out, where a whole-number type is smallint, integer or bigint, exactly, a text type is text, character or character varying, alone or followed by a whole number in brackets, such as character varying(40), a plain name is ASCII letters, digits and underscores, not starting with a digit, and not true, false or null in any letter case, and a foreign key links when it has one column, the kept tables list the table it refers to, and it refers to exactly the column id: a column whose name is not a plain name is left out as reverse-column-name with the reason "its name is not letters, digits and underscores, not starting with a digit."; otherwise the first of these that applies makes its field: the only column of one of the table's foreign keys that links, the first such, makes a field whose type is the entity name the kept tables give the table the key refers to, named the camel case of the column's name without its last three characters when that name ends in _id after at least one character, without its last two characters when it ends in Id after a lowercase ASCII letter or a digit, and of its whole name otherwise; a column of a whole-number type whose name ends in _cents after at least one character makes a field of type money named the camel case of its name without _cents; one of a whole-number type, a field of type int named the camel case of its name; one of a text type with at least one value, each a state name other than true, false and null, and none listed twice, a field named the camel case of its name whose type is a machine named E followed by the Pascal case of the field's name, whose states are the values in their order, except that when the column's initial is one of the values, that value comes first and the others follow in their order; one of a text type, a field of type text named the camel case of its name; and any other column is left out as reverse-type with the reason 'pickle has no field for its type, "', its type, '".'; a column that may hold null and would make a field whose type is an entity is then left out as reverse-null with the reason "it may hold null, and a link never does.", and one that would make a field whose type is a machine, as reverse-null with "it may hold null, and a machine field never does."; a field whose name is not a camel name, or is reserved or a keyword, leaves its column out as reverse-field-name with the reason 'it would be the field "', the name, '", which is not a name pickle can use.', and one whose name a field made before it has, as reverse-field-clash with the reason 'it would be the field "', the name, '", as the column "', that field's column, '" is.'; every field holds the column it was made from; a field is optional, true, when its column may hold null, and has no optional otherwise; a field of type int or money has a limit, from its column's type: 32767 for smallint, 2147483647 for integer and 9007199254740991 for bigint; a field of type text has as its limit the whole number in brackets at the end of its column's type when there is one from 1 to 1000000000, and 1000000000 otherwise; any other field, a link or a machine field included, has no limit; a field has a start, the column's initial, when the column has an initial that the field can start with: for an int or money, a whole number at most its limit either way from zero, and for a text, a text of at most its limit characters; any other field has no start; and the draft of the table's machines are those of its fields, in the order of its fields

    Scenario Outline: drafting a column
      When the table {"name": "loans", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, <column>], "key": ["id"], "links": [{"columns": ["member_id"], "table": "members", "references": ["id"]}]} is drafted as Loan, with the kept tables [{"table": "loans", "entity": "Loan"}, {"table": "members", "entity": "Member"}]
      Then the draft of the table is <draft>

      Examples:
        | column | draft |
        | {"name": "member_id", "type": "bigint", "nullable": false, "defaulted": false} | {"fields": [{"name": "member", "type": "Member", "column": "member_id"}], "machines": [], "problems": []} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": false} | {"fields": [{"name": "days", "type": "int", "column": "days", "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "Days", "type": "smallint", "nullable": false, "defaulted": false} | {"fields": [{"name": "days", "type": "int", "column": "Days", "limit": 32767}], "machines": [], "problems": []} |
        | {"name": "late_fee_cents", "type": "bigint", "nullable": false, "defaulted": true} | {"fields": [{"name": "lateFee", "type": "money", "column": "late_fee_cents", "limit": 9007199254740991}], "machines": [], "problems": []} |
        | {"name": "_cents", "type": "integer", "nullable": false, "defaulted": false} | {"fields": [{"name": "cents", "type": "int", "column": "_cents", "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "fee_cents", "type": "text", "nullable": false, "defaulted": false} | {"fields": [{"name": "feeCents", "type": "text", "column": "fee_cents", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "status", "type": "text", "nullable": false, "defaulted": true, "values": ["out", "returned"]} | {"fields": [{"name": "status", "type": "LoanStatus", "column": "status"}], "machines": [{"name": "LoanStatus", "states": ["out", "returned"]}], "problems": []} |
        | {"name": "shelf_label", "type": "character varying(40)", "nullable": false, "defaulted": false, "values": ["top", "bottom_2"]} | {"fields": [{"name": "shelfLabel", "type": "LoanShelfLabel", "column": "shelf_label"}], "machines": [{"name": "LoanShelfLabel", "states": ["top", "bottom_2"]}], "problems": []} |
        | {"name": "kind", "type": "text", "nullable": false, "defaulted": false, "values": ["Big", "small"]} | {"fields": [{"name": "kind", "type": "text", "column": "kind", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "kind", "type": "text", "nullable": false, "defaulted": false, "values": ["yes", "null"]} | {"fields": [{"name": "kind", "type": "text", "column": "kind", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "kind", "type": "text", "nullable": false, "defaulted": false, "values": ["a", "b", "a"]} | {"fields": [{"name": "kind", "type": "text", "column": "kind", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "kind", "type": "text", "nullable": false, "defaulted": false, "values": []} | {"fields": [{"name": "kind", "type": "text", "column": "kind", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "code", "type": "character(3)", "nullable": false, "defaulted": false} | {"fields": [{"name": "code", "type": "text", "column": "code", "limit": 3}], "machines": [], "problems": []} |
        | {"name": "mood", "type": "mood", "nullable": false, "defaulted": false, "values": ["calm", "busy"]} | {"fields": [], "machines": [], "problems": [{"severity": "error", "code": "reverse-type", "message": "The column \"loans.mood\" is left out: pickle has no field for its type, \"mood\". The new service could not add a record without it."}]} |
        | {"name": "paid", "type": "boolean", "nullable": false, "defaulted": true, "initial": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-type", "message": "The column \"loans.paid\" is left out: pickle has no field for its type, \"boolean\". The database fills it in for new records."}]} |
        | {"name": "paid", "type": "boolean", "nullable": true, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-type", "message": "The column \"loans.paid\" is left out: pickle has no field for its type, \"boolean\". The database fills it in for new records."}]} |
        | {"name": "paid", "type": "boolean", "nullable": false, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "error", "code": "reverse-type", "message": "The column \"loans.paid\" is left out: pickle has no field for its type, \"boolean\". The new service could not add a record without it."}]} |
        | {"name": "email", "type": "text", "nullable": true, "defaulted": false} | {"fields": [{"name": "email", "type": "text", "column": "email", "optional": true, "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "nickname", "type": "character varying(20)", "nullable": true, "defaulted": true, "initial": "it's \"pal\""} | {"fields": [{"name": "nickname", "type": "text", "column": "nickname", "optional": true, "start": "it's \"pal\"", "limit": 20}], "machines": [], "problems": []} |
        | {"name": "note", "type": "text", "nullable": false, "defaulted": true, "initial": ""} | {"fields": [{"name": "note", "type": "text", "column": "note", "start": "", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "note", "type": "text", "nullable": false, "defaulted": true, "initial": 5} | {"fields": [{"name": "note", "type": "text", "column": "note", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": 7} | {"fields": [{"name": "days", "type": "int", "column": "days", "start": 7, "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "days", "type": "integer", "nullable": true, "defaulted": true, "initial": -2147483647} | {"fields": [{"name": "days", "type": "int", "column": "days", "optional": true, "start": -2147483647, "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "days", "type": "bigint", "nullable": false, "defaulted": true, "initial": 9007199254740992} | {"fields": [{"name": "days", "type": "int", "column": "days", "limit": 9007199254740991}], "machines": [], "problems": []} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": 2147483648} | {"fields": [{"name": "days", "type": "int", "column": "days", "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "days", "type": "bigint", "nullable": false, "defaulted": true, "initial": 9007199254740991} | {"fields": [{"name": "days", "type": "int", "column": "days", "start": 9007199254740991, "limit": 9007199254740991}], "machines": [], "problems": []} |
        | {"name": "rank", "type": "smallint", "nullable": false, "defaulted": true, "initial": -32768} | {"fields": [{"name": "rank", "type": "int", "column": "rank", "limit": 32767}], "machines": [], "problems": []} |
        | {"name": "label", "type": "character varying", "nullable": false, "defaulted": false} | {"fields": [{"name": "label", "type": "text", "column": "label", "limit": 1000000000}], "machines": [], "problems": []} |
        | {"name": "code", "type": "character varying(3)", "nullable": false, "defaulted": true, "initial": "long"} | {"fields": [{"name": "code", "type": "text", "column": "code", "limit": 3}], "machines": [], "problems": []} |
        | {"name": "code", "type": "character varying(4)", "nullable": false, "defaulted": true, "initial": "long"} | {"fields": [{"name": "code", "type": "text", "column": "code", "start": "long", "limit": 4}], "machines": [], "problems": []} |
        | {"name": "tags", "type": "character varying(40)[]", "nullable": true, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-type", "message": "The column \"loans.tags\" is left out: pickle has no field for its type, \"character varying(40)[]\". The database fills it in for new records."}]} |
        | {"name": "kind", "type": "characters", "nullable": false, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "error", "code": "reverse-type", "message": "The column \"loans.kind\" is left out: pickle has no field for its type, \"characters\". The new service could not add a record without it."}]} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": 2.5} | {"fields": [{"name": "days", "type": "int", "column": "days", "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": "7"} | {"fields": [{"name": "days", "type": "int", "column": "days", "limit": 2147483647}], "machines": [], "problems": []} |
        | {"name": "fee_cents", "type": "bigint", "nullable": false, "defaulted": true, "initial": 9999999999999} | {"fields": [{"name": "fee", "type": "money", "column": "fee_cents", "start": 9999999999999, "limit": 9007199254740991}], "machines": [], "problems": []} |
        | {"name": "fee_cents", "type": "bigint", "nullable": false, "defaulted": true, "initial": -9007199254740992} | {"fields": [{"name": "fee", "type": "money", "column": "fee_cents", "limit": 9007199254740991}], "machines": [], "problems": []} |
        | {"name": "status", "type": "text", "nullable": false, "defaulted": true, "initial": "returned", "values": ["out", "returned", "lost"]} | {"fields": [{"name": "status", "type": "LoanStatus", "column": "status"}], "machines": [{"name": "LoanStatus", "states": ["returned", "out", "lost"]}], "problems": []} |
        | {"name": "status", "type": "text", "nullable": false, "defaulted": true, "initial": "gone", "values": ["out", "returned"]} | {"fields": [{"name": "status", "type": "LoanStatus", "column": "status"}], "machines": [{"name": "LoanStatus", "states": ["out", "returned"]}], "problems": []} |
        | {"name": "status", "type": "text", "nullable": true, "defaulted": false, "values": ["out", "returned"]} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-null", "message": "The column \"loans.status\" is left out: it may hold null, and a machine field never does. The database fills it in for new records."}]} |
        | {"name": "member_id", "type": "bigint", "nullable": true, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-null", "message": "The column \"loans.member_id\" is left out: it may hold null, and a link never does. The database fills it in for new records."}]} |
        | {"name": "member_id", "type": "bigint", "nullable": false, "defaulted": true, "initial": 1} | {"fields": [{"name": "member", "type": "Member", "column": "member_id"}], "machines": [], "problems": []} |
        | {"name": "total", "type": "numeric(10,2)", "nullable": true, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-type", "message": "The column \"loans.total\" is left out: pickle has no field for its type, \"numeric(10,2)\". The database fills it in for new records."}]} |
        | {"name": "due-on", "type": "text", "nullable": true, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-column-name", "message": "The column \"loans.due-on\" is left out: its name is not letters, digits and underscores, not starting with a digit. The database fills it in for new records."}]} |
        | {"name": "Type", "type": "bigint", "nullable": true, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-field-name", "message": "The column \"loans.Type\" is left out: it would be the field \"type\", which is not a name pickle can use. The database fills it in for new records."}]} |
        | {"name": "due-on", "type": "date", "nullable": false, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "error", "code": "reverse-column-name", "message": "The column \"loans.due-on\" is left out: its name is not letters, digits and underscores, not starting with a digit. The new service could not add a record without it."}]} |
        | {"name": "type", "type": "text", "nullable": false, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "error", "code": "reverse-field-name", "message": "The column \"loans.type\" is left out: it would be the field \"type\", which is not a name pickle can use. The new service could not add a record without it."}]} |
        | {"name": "_id", "type": "bigint", "nullable": false, "defaulted": true} | {"fields": [], "machines": [], "problems": [{"severity": "warning", "code": "reverse-field-name", "message": "The column \"loans._id\" is left out: it would be the field \"id\", which is not a name pickle can use. The database fills it in for new records."}]} |
        | {"name": "total", "type": "numeric(10,2)", "nullable": false, "defaulted": false} | {"fields": [], "machines": [], "problems": [{"severity": "error", "code": "reverse-type", "message": "The column \"loans.total\" is left out: pickle has no field for its type, \"numeric(10,2)\". The new service could not add a record without it."}]} |

    Scenario: foreign keys that do not link, and two columns that would be one field
      When the table is drafted as Loan, with the kept tables [{"table": "loans", "entity": "Loan"}, {"table": "members", "entity": "Member"}, {"table": "tools", "entity": "Tool"}]:
        """
        {"name": "loans",
         "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                     {"name": "member_id", "type": "bigint", "nullable": false, "defaulted": false},
                     {"name": "member", "type": "text", "nullable": false, "defaulted": false},
                     {"name": "tool_code", "type": "text", "nullable": false, "defaulted": false},
                     {"name": "shelf", "type": "integer", "nullable": false, "defaulted": false},
                     {"name": "slot", "type": "integer", "nullable": false, "defaulted": true},
                     {"name": "kind", "type": "text", "nullable": false, "defaulted": false, "values": ["short", "long"]}],
         "key": ["id"],
         "links": [{"columns": ["tool_code"], "table": "tools", "references": ["code"]},
                   {"columns": ["member_id"], "table": "members", "references": ["id"]},
                   {"columns": ["shelf", "slot"], "table": "shelves", "references": ["aisle", "slot"]}]}
        """
      Then the draft of the table is:
        """
        {"fields": [{"name": "member", "type": "Member", "column": "member_id"},
                    {"name": "toolCode", "type": "text", "column": "tool_code", "limit": 1000000000},
                    {"name": "shelf", "type": "int", "column": "shelf", "limit": 2147483647},
                    {"name": "slot", "type": "int", "column": "slot", "limit": 2147483647},
                    {"name": "kind", "type": "LoanKind", "column": "kind"}],
         "machines": [{"name": "LoanKind", "states": ["short", "long"]}],
         "problems": [{"severity": "warning", "code": "reverse-link", "message": "The foreign key of \"loans\" on tool_code is not a link: pickle links one column to the id of a table it keeps."},
                      {"severity": "warning", "code": "reverse-link", "message": "The foreign key of \"loans\" on shelf, slot is not a link: pickle links one column to the id of a table it keeps."},
                      {"severity": "error", "code": "reverse-field-clash", "message": "The column \"loans.member\" is left out: it would be the field \"member\", as the column \"member_id\" is. The new service could not add a record without it."}]}
        """

    Scenario: link columns named in camel case
      When the table is drafted as Booking, with the kept tables [{"table": "Booking", "entity": "Booking"}, {"table": "users", "entity": "User"}, {"table": "Team", "entity": "Team"}]:
        """
        {"name": "Booking",
         "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true},
                     {"name": "userId", "type": "integer", "nullable": false, "defaulted": false},
                     {"name": "team2Id", "type": "integer", "nullable": false, "defaulted": false},
                     {"name": "hostXId", "type": "integer", "nullable": false, "defaulted": false},
                     {"name": "roomId", "type": "integer", "nullable": false, "defaulted": false}],
         "key": ["id"],
         "links": [{"columns": ["userId"], "table": "users", "references": ["id"]},
                   {"columns": ["team2Id"], "table": "Team", "references": ["id"]},
                   {"columns": ["hostXId"], "table": "users", "references": ["id"]}]}
        """
      Then the draft of the table is:
        """
        {"fields": [{"name": "user", "type": "User", "column": "userId"},
                    {"name": "team2", "type": "Team", "column": "team2Id"},
                    {"name": "hostXId", "type": "User", "column": "hostXId"},
                    {"name": "roomId", "type": "int", "column": "roomId", "limit": 2147483647}],
         "machines": [],
         "problems": []}
        """

  @id:draft-problems
  Rule: The problems of the draft of a kept table are, first, for each of its foreign keys that does not link, in order, a foreign key linking when it has one column, the kept tables list the table it refers to, and it refers to exactly the column id, the warning reverse-link with the message 'The foreign key of "', the table's name, '" on ', its columns separated by a comma and a space, ' is not a link: pickle links one column to the id of a table it keeps.'; then, for each column it leaves out, in order, a problem with the code and reason it was left out for, and the message 'The column "', the table's name, '.', the column's name, '" is left out: ', the reason, and then, when the column may hold null or the database fills it in, " The database fills it in for new records.", as a warning, and otherwise " The new service could not add a record without it.", as an error

    Scenario: a column the database fills in, and one it does not
      When the table is drafted as Tool, with the kept tables [{"table": "tools", "entity": "Tool"}]:
        """
        {"name": "tools",
         "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                     {"name": "added", "type": "date", "nullable": false, "defaulted": true},
                     {"name": "serial", "type": "uuid", "nullable": false, "defaulted": false},
                     {"name": "notes", "type": "jsonb", "nullable": true, "defaulted": false}],
         "key": ["id"],
         "links": []}
        """
      Then the draft of the table is:
        """
        {"fields": [],
         "machines": [],
         "problems": [{"severity": "warning", "code": "reverse-type", "message": "The column \"tools.added\" is left out: pickle has no field for its type, \"date\". The database fills it in for new records."},
                      {"severity": "error", "code": "reverse-type", "message": "The column \"tools.serial\" is left out: pickle has no field for its type, \"uuid\". The new service could not add a record without it."},
                      {"severity": "warning", "code": "reverse-type", "message": "The column \"tools.notes\" is left out: pickle has no field for its type, \"jsonb\". The database fills it in for new records."}]}
        """

  @id:draft-text
  Rule: A draft's text is these lines, each followed by a line feed: the three comment lines shown below; "entities:", and then, for each entity in order, "  ", its name and ":" followed by, for each of its fields, "    ", the field's name, "?" when it is optional, ": " and its type, or, when it has no fields, the one line "  ", its name and ": {}"; or, when the draft has no entities, the one line "entities: {}" in place of all these; then, when it has machines, an empty line, "machines:", and for each machine in order "  ", its name and ":", "    states: [", its states separated by a comma and a space, and "]", and "    transitions: []"; then, when it has entities, an empty line, "tables:", and for each entity in order "  ", its name and ":", "    table: " and its table, and, when any of its fields holds a column other than its own name, "    columns:" and, for each such field in order, "      ", its name, ": " and its column; then, when any field of its entities has a start or a limit, an empty line, "fields:", and for each entity in order, for each of its fields that has a start or a limit, in order, "  ", the entity's name, ".", the field's name, ": {", then "default: " and the start written as JSON when it has a start, ", " when it has both, "limit: " and the limit when it has a limit, and "}"

    Scenario: the text of the lending service's draft
      When the text of this draft is written:
        """
        {"entities": [{"name": "Loan", "table": "loans", "fields": [{"name": "member", "type": "Member", "column": "member_id"},
                                                                   {"name": "days", "type": "int", "column": "days", "start": 7, "limit": 2147483647},
                                                                   {"name": "status", "type": "LoanStatus", "column": "status"},
                                                                   {"name": "lateFee", "type": "money", "column": "late_fee_cents", "optional": true, "start": 0}]},
                      {"name": "Member", "table": "members", "fields": [{"name": "name", "type": "text", "column": "name", "limit": 40},
                                                                       {"name": "email", "type": "text", "column": "email", "optional": true},
                                                                       {"name": "nickname", "type": "text", "column": "nickname", "start": "it's \"pal\""},
                                                                       {"name": "age", "type": "int", "column": "age", "optional": true, "limit": 32767}]},
                      {"name": "Tag", "table": "tags", "fields": []}],
         "machines": [{"name": "LoanStatus", "states": ["out", "returned"]}, {"name": "LoanKind", "states": ["short"]}],
         "problems": [{"severity": "error", "code": "reverse-type", "message": "left out"}]}
        """
      Then the text is these lines, each followed by a line feed:
        """
        # A draft that pickle reverse made from schema.lock.json. Each entity adopts the table it was
        # read from. Add what only you know: who may call what, the operations and their rules, and how
        # each machine's states may change.
        entities:
          Loan:
            member: Member
            days: int
            status: LoanStatus
            lateFee?: money
          Member:
            name: text
            email?: text
            nickname: text
            age?: int
          Tag: {}

        machines:
          LoanStatus:
            states: [out, returned]
            transitions: []
          LoanKind:
            states: [short]
            transitions: []

        tables:
          Loan:
            table: loans
            columns:
              member: member_id
              lateFee: late_fee_cents
          Member:
            table: members
          Tag:
            table: tags

        fields:
          Loan.days: {default: 7, limit: 2147483647}
          Loan.lateFee: {default: 0}
          Member.name: {limit: 40}
          Member.nickname: {default: "it's \"pal\""}
          Member.age: {limit: 32767}
        """

    Scenario: the text of a draft with no entities
      When the text of this draft is written:
        """
        {"entities": [], "machines": [], "problems": []}
        """
      Then the text is these lines, each followed by a line feed:
        """
        # A draft that pickle reverse made from schema.lock.json. Each entity adopts the table it was
        # read from. Add what only you know: who may call what, the operations and their rules, and how
        # each machine's states may change.
        entities: {}
        """

  @id:reverse-command
  Rule: Running the reverse command for a folder reads the file schema.lock.json in the absolute path the shell port gives for the folder, or for "." when the folder is empty text; when there is no such file, it writes through the shell port the line "pickle: there is no schema.lock.json in ", that path, "; run pickle schema first" and exits with 1; when the data port refuses the file's text as JSON, the line "pickle: ", the file's path, " is not JSON: " and the error, and exits with 1; when reading a snapshot from its JSON fails, the line "pickle: ", the file's path, " is not a schema pickle can read: " and the error, and exits with 1; otherwise it makes a draft from the snapshot's tables and writes the problem line of each of its problems, in order, each as a line; then, when the file shape.yaml in that path exists, it writes the draft's text and then the line "pickle: ", the shape file's path, " is already there, so the draft above was not written"; otherwise it writes the draft's text to that file and then the line "wrote ", the file's path, ": ", the number of entities and " entity", or " entities" when the number is not 1, ", ", the number of machines and " machine", or " machines" when the number is not 1; it then exits with 0; it writes no file but that shape file

    Scenario: writing the draft
      Given the shell gives "/p" as the absolute path of "lending"
      And the file "/p/schema.lock.json" holds:
        """
        {"tables": [{"name": "loans",
                     "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true},
                                 {"name": "member_id", "type": "bigint", "nullable": false, "defaulted": false},
                                 {"name": "status", "type": "text", "nullable": false, "defaulted": true, "initial": "out", "values": ["out", "returned"]},
                                 {"name": "days", "type": "integer", "nullable": false, "defaulted": true, "initial": 7},
                                 {"name": "returned_at", "type": "timestamp with time zone", "nullable": true, "defaulted": false}],
                     "key": ["id"],
                     "links": [{"columns": ["member_id"], "table": "members", "references": ["id"]}]},
                    {"name": "members",
                     "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "name", "type": "text", "nullable": false, "defaulted": false}, {"name": "email", "type": "text", "nullable": true, "defaulted": false}],
                     "key": ["id"],
                     "links": []}]}
        """
      And there is no file "/p/shape.yaml"
      When the command line is run with "reverse --dir lending"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/shape.yaml", "# A draft that pickle reverse made from schema.lock.json. Each entity adopts the table it was\n# read from. Add what only you know: who may call what, the operations and their rules, and how\n# each machine's states may change.\nentities:\n  Loan:\n    member: Member\n    status: LoanStatus\n    days: int\n  Member:\n    name: text\n    email?: text\n\nmachines:\n  LoanStatus:\n    states: [out, returned]\n    transitions: []\n\ntables:\n  Loan:\n    table: loans\n    columns:\n      member: member_id\n  Member:\n    table: members\n\nfields:\n  Loan.days: {default: 7, limit: 2147483647}\n  Member.name: {limit: 1000000000}\n  Member.email: {limit: 1000000000}\n"]]
        """
      And the shell was given these texts to write, in order:
        """
        ["warning: The column \"loans.returned_at\" is left out: pickle has no field for its type, \"timestamp with time zone\". The database fills it in for new records.\n",
         "wrote /p/shape.yaml: 2 entities, 1 machine\n"]
        """

    Scenario: a project that has a shape file is shown the draft, and a table the new service could not add to is left out
      Given the shell gives "/here" as the absolute path of "."
      And the file "/here/schema.lock.json" holds:
        """
        {"tables": [{"name": "tools",
                     "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "name", "type": "character varying(60)", "nullable": false, "defaulted": false}, {"name": "serial", "type": "uuid", "nullable": false, "defaulted": false}],
                     "key": ["id"],
                     "links": []},
                    {"name": "kinds",
                     "columns": [{"name": "id", "type": "integer", "nullable": false, "defaulted": true}, {"name": "label", "type": "character varying(60)", "nullable": false, "defaulted": false}],
                     "key": ["id"],
                     "links": []}]}
        """
      And the file "/here/shape.yaml" exists
      When the command line is run with "reverse"
      Then it exits with 0
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["warning: The column \"tools.serial\" is left out: pickle has no field for its type, \"uuid\". The new service could not add a record without it.\n",
         "warning: The table \"tools\" is left out: the new service could not add a record to it.\n",
         "# A draft that pickle reverse made from schema.lock.json. Each entity adopts the table it was\n# read from. Add what only you know: who may call what, the operations and their rules, and how\n# each machine's states may change.\nentities:\n  Kind:\n    label: text\n\ntables:\n  Kind:\n    table: kinds\n\nfields:\n  Kind.label: {limit: 60}\n",
         "pickle: /here/shape.yaml is already there, so the draft above was not written\n"]
        """

    Scenario: drafting one entity and no machines
      Given the shell gives "/p" as the absolute path of "shop"
      And the file "/p/schema.lock.json" holds:
        """
        {"tables": [{"name": "orders", "columns": [{"name": "id", "type": "bigint", "nullable": false, "defaulted": true}, {"name": "total_cents", "type": "bigint", "nullable": false, "defaulted": false}], "key": ["id"], "links": []}]}
        """
      And there is no file "/p/shape.yaml"
      When the command line is run with "reverse --dir shop"
      Then it exits with 0
      And these files were written, in order:
        """
        [["/p/shape.yaml", "# A draft that pickle reverse made from schema.lock.json. Each entity adopts the table it was\n# read from. Add what only you know: who may call what, the operations and their rules, and how\n# each machine's states may change.\nentities:\n  Order:\n    total: money\n\ntables:\n  Order:\n    table: orders\n    columns:\n      total: total_cents\n\nfields:\n  Order.total: {limit: 9007199254740991}\n"]]
        """
      And the shell was given these texts to write, in order:
        """
        ["wrote /p/shape.yaml: 1 entity, 0 machines\n"]
        """

    Scenario: no schema.lock.json
      Given the shell gives "/p" as the absolute path of "lending"
      And there is no file "/p/schema.lock.json"
      When the command line is run with "reverse --dir lending"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["pickle: there is no schema.lock.json in /p; run pickle schema first\n"]
        """

    Scenario: a schema.lock.json that is not JSON
      Given the shell gives "/p" as the absolute path of "lending"
      And the file "/p/schema.lock.json" holds this text, which the data port refuses as JSON with "Unexpected end of JSON input":
        """
        {"tables": [
        """
      When the command line is run with "reverse --dir lending"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["pickle: /p/schema.lock.json is not JSON: Unexpected end of JSON input\n"]
        """

    Scenario: a schema.lock.json that is not a schema
      Given the shell gives "/p" as the absolute path of "lending"
      And the file "/p/schema.lock.json" holds:
        """
        {"tables": [{"name": "tools"}]}
        """
      When the command line is run with "reverse --dir lending"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["pickle: /p/schema.lock.json is not a schema pickle can read: tables[0].columns must be a list\n"]
        """
