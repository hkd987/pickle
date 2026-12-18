Feature: Tables a service adopts
  A service's shape file maps under tables an entity to a table that already exists, kept by
  another system, and maps under that entity's columns each field whose column there is named
  otherwise. A field columns does not map is held in the column of its own name. Pickle never
  makes, changes or secures an adopted table: the service checks at start that the table can hold
  the entity's records. Pickle reads tables against the shape's entities, gives each entity the
  table it adopts and the columns of the fields it maps, and reports in plain words what cannot
  work: a table or column that is not named as a table can be, a name that is not an entity or one
  of its fields, two fields in one column, two entities in one table, and an owned entity, whose
  table would need a column for the owner.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Entities, problems and other values are written as JSON. A table name is one to
  sixty-three characters, each an ASCII letter, a digit or an underscore, the first of them not a
  digit; a column is named by the same rule. Two tables, or two columns, are the same when their
  names are equal but for the case of ASCII letters, since some stores ignore it. Unless a scenario says otherwise, the shape declares
  the entities Member, with a name (text), an age (int) and a status (MemberStatus); Project, with
  a title (text) and a lead (int), a link to Member; Badge, with a code (text); and Note, with a
  text (text), which is owned.

  Background:
    Given the shape declares these entities:
      """
      [
        {"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "age", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "status", "type": {"kind": "machine", "machine": "MemberStatus"}}], "access": "authenticated"},
        {"name": "Project", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "lead", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated"},
        {"name": "Badge", "fields": [{"name": "code", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
        {"name": "Note", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "owned": true}
      ]
      """

  @id:tables-map
  Rule: tables maps the names of entities to the tables they adopt, and tables left out or null adopts none; tables that is not a mapping is a bad-tables problem with the message '"tables" must map entities to the tables they adopt, such as Member: {table: staff}.', and adopts none; a name tables maps that is not an entity's name is an unknown-tables problem with the message '"tables" names "', the name, '", which is not an entity.', and adopts nothing

    Scenario Outline: reading what tables maps
      When tables are read from <tables>
      Then the problems are:
        """
        <problems>
        """
      And the entity Member adopts <adopts>

      Examples:
        | tables                                  | adopts                                 | problems |
        | null                                    | null                                   | []       |
        | {}                                      | null                                   | []       |
        | {"Member": {"table": "staff"}}          | {"table": "staff", "columns": []}      | []       |
        | ["Member"]                              | null                                   | [{"severity": "error", "code": "bad-tables", "message": "\"tables\" must map entities to the tables they adopt, such as Member: {table: staff}."}] |
        | "staff"                                 | null                                   | [{"severity": "error", "code": "bad-tables", "message": "\"tables\" must map entities to the tables they adopt, such as Member: {table: staff}."}] |
        | {"Ghost": {"table": "ghosts"}}          | null                                   | [{"severity": "error", "code": "unknown-tables", "message": "\"tables\" names \"Ghost\", which is not an entity."}] |
        | {"member": {"table": "staff"}}          | null                                   | [{"severity": "error", "code": "unknown-tables", "message": "\"tables\" names \"member\", which is not an entity."}] |

  @id:table-entry
  Rule: What tables maps an entity to is a mapping with the key table, whose value is a table name, and the key columns, whose value is a mapping or null, which may be left out; anything else, such as a value that is not a mapping, table left out or not a table name, columns that is neither a mapping nor null, or a key other than table and columns, is a bad-table problem with the message '"tables.', the entity's name, '" must name the table it adopts, such as {table: staff, columns: {name: full_name}}.', and the entity adopts nothing

    Scenario Outline: naming the table an entity adopts
      When tables are read from {"Member": <entry>}
      Then the problems are:
        """
        <problems>
        """
      And the entity Member adopts <adopts>

      Examples:
        | entry                                         | adopts                              | problems |
        | {"table": "staff"}                            | {"table": "staff", "columns": []}   | []       |
        | {"table": "Staff_2", "columns": null}         | {"table": "Staff_2", "columns": []} | []       |
        | {"table": "_people", "columns": {}}           | {"table": "_people", "columns": []} | []       |
        | {"table": "a23456789012345678901234567890123456789012345678901234567890123"} | {"table": "a23456789012345678901234567890123456789012345678901234567890123", "columns": []} | [] |
        | {"table": "a234567890123456789012345678901234567890123456789012345678901234"} | null | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | "staff"                                       | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | null                                          | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {}                                            | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"columns": {"name": "full_name"}}            | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": ""}                                 | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": "2staff"}                           | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": "hr.staff"}                         | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": "staff list"}                       | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": "stäff"}                            | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": 7}                                  | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": "staff", "columns": ["name"]}       | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |
        | {"table": "staff", "column": {}}              | null                                | [{"severity": "error", "code": "bad-table", "message": "\"tables.Member\" must name the table it adopts, such as {table: staff, columns: {name: full_name}}."}] |

  @id:table-columns
  Rule: columns maps fields of the entity to the columns that hold them in the table it adopts; a name columns maps that is not the name of one of the entity's fields is an unknown-column problem with the message '"tables.', the entity's name, '.columns" names "', the name, '", which is not a field of ', the entity's name, '.'; a value that is not text naming a column by the rule for table names is a bad-column problem with the message '"tables.', the entity's name, '.columns.', the name, '" must name a column: letters, digits and underscores, not starting with a digit.'; these come in the order columns maps the names, and a name with either problem maps no column

    Scenario Outline: mapping fields to columns
      When tables are read from {"Member": {"table": "staff", "columns": <columns>}}
      Then the problems are:
        """
        <problems>
        """
      And the entity Member adopts <adopts>

      Examples:
        | columns                                             | adopts | problems |
        | {"name": "full_name"}                               | {"table": "staff", "columns": [{"field": "name", "column": "full_name"}]} | [] |
        | {"status": "state", "name": "full_name"}            | {"table": "staff", "columns": [{"field": "name", "column": "full_name"}, {"field": "status", "column": "state"}]} | [] |
        | {"name": "name", "age": "years"}                    | {"table": "staff", "columns": [{"field": "age", "column": "years"}]} | [] |
        | {"title": "full_name"}                              | null   | [{"severity": "error", "code": "unknown-column", "message": "\"tables.Member.columns\" names \"title\", which is not a field of Member."}] |
        | {"id": "staff_id"}                                  | null   | [{"severity": "error", "code": "unknown-column", "message": "\"tables.Member.columns\" names \"id\", which is not a field of Member."}] |
        | {"name": "full name", "Age": "years", "age": 3}     | null   | [{"severity": "error", "code": "bad-column", "message": "\"tables.Member.columns.name\" must name a column: letters, digits and underscores, not starting with a digit."}, {"severity": "error", "code": "unknown-column", "message": "\"tables.Member.columns\" names \"Age\", which is not a field of Member."}, {"severity": "error", "code": "bad-column", "message": "\"tables.Member.columns.age\" must name a column: letters, digits and underscores, not starting with a digit."}] |
        | {"name": ""}                                        | null   | [{"severity": "error", "code": "bad-column", "message": "\"tables.Member.columns.name\" must name a column: letters, digits and underscores, not starting with a digit."}] |
        | {"name": null}                                      | null   | [{"severity": "error", "code": "bad-column", "message": "\"tables.Member.columns.name\" must name a column: letters, digits and underscores, not starting with a digit."}] |

  @id:column-clash
  Rule: Each field of an adopted entity is held in one column, the one columns maps it to or else the one of its own name; two or more fields held in the same column are a column-clash problem with the message '"tables.', the entity's name, '" puts the fields "', the first field's name, '" and "', the second's, '" in the column "', the second's column, '".', for the first two such fields in the order the entity declares its fields; a field held in the same column as id is a column-clash problem with the message '"tables.', the entity's name, '" puts the field "', the field's name, '" in the column "', its column, '", which holds the id of each record.'; these come after the entity's other problems, each clash of fields in the order the entity declares the first of the two, then each field held in id, in the order the entity declares them; an entity with a clash adopts nothing

    Scenario Outline: two fields in one column
      When tables are read from {"Member": {"table": "staff", "columns": <columns>}}
      Then the problems are:
        """
        <problems>
        """
      And the entity Member adopts <adopts>

      Examples:
        | columns                                         | adopts | problems |
        | {"name": "status", "status": "name"}            | {"table": "staff", "columns": [{"field": "name", "column": "status"}, {"field": "status", "column": "name"}]} | [] |
        | {"name": "age"}                                 | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"name\" and \"age\" in the column \"age\"."}] |
        | {"age": "x", "status": "x", "name": "x"}        | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"name\" and \"age\" in the column \"x\"."}] |
        | {"age": "name", "status": "age"}                | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"name\" and \"age\" in the column \"name\"."}] |
        | {"status": "id", "age": "id"}                   | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"age\" and \"status\" in the column \"id\"."}, {"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the field \"age\" in the column \"id\", which holds the id of each record."}, {"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the field \"status\" in the column \"id\", which holds the id of each record."}] |
        | {"name": "ID", "age": "Title"}                  | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the field \"name\" in the column \"ID\", which holds the id of each record."}] |
        | {"name": "Age"}                                 | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"name\" and \"age\" in the column \"age\"."}] |
        | {"age": "Name"}                                 | null   | [{"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"name\" and \"age\" in the column \"Name\"."}] |

  @id:table-clash
  Rule: A table holds the records of one entity; each entity's table is the one it adopts, when tables maps it with no problem of its own, and otherwise its table name; two entities with the same table, at least one of which adopts it, are a table-clash problem with the message '"tables" puts both ', the first entity's name, ' and ', the second's, ' in the table "', the second's table, '".', where the first is the one the shape declares first; there is one for each such pair, in the order the shape declares the second of the two, and for the same second, the first; these come after every entity's own problems, and an entity with a clash adopts nothing

    Scenario Outline: two entities in one table
      When tables are read from <tables>
      Then the problems are:
        """
        <problems>
        """
      And the entity Member adopts <adopts>

      Examples:
        | tables                                                                     | adopts | problems |
        | {"Member": {"table": "member"}}                                            | {"table": "member", "columns": []} | [] |
        | {"Member": {"table": "staff"}, "Badge": {"table": "member"}}               | {"table": "staff", "columns": []}  | [] |
        | {"Member": {"table": "badge"}}                                             | null   | [{"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Badge in the table \"badge\"."}] |
        | {"Badge": {"table": "staff"}, "Member": {"table": "staff"}}                | null   | [{"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Badge in the table \"staff\"."}] |
        | {"Member": {"table": "project"}, "Badge": {"table": "project"}}            | null   | [{"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Project in the table \"project\"."}, {"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Badge in the table \"project\"."}, {"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Project and Badge in the table \"project\"."}] |
        | {"Member": {"table": "Badge"}}                                             | null   | [{"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Badge in the table \"badge\"."}] |
        | {"Badge": {"table": "MEMBER"}, "Member": {"table": "staff", "columns": {"title": "x"}}} | null | [{"severity": "error", "code": "unknown-column", "message": "\"tables.Member.columns\" names \"title\", which is not a field of Member."}, {"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Badge in the table \"MEMBER\"."}] |
        | {"Badge": {"table": "Badge"}}                                              | null   | [] |

  @id:owned-adopted
  Rule: An owned entity that tables maps is an owned-adopted problem with the message '"tables" names ', the entity's name, ', whose records are owned; pickle cannot add an owner to a table it adopts.', in place of any other problem with what tables maps it to, and adopts nothing

    Scenario Outline: adopting a table for owned records
      When tables are read from <tables>
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | tables                                                    | problems |
        | {"Note": {"table": "notes"}}                              | [{"severity": "error", "code": "owned-adopted", "message": "\"tables\" names Note, whose records are owned; pickle cannot add an owner to a table it adopts."}] |
        | {"Note": "notes"}                                         | [{"severity": "error", "code": "owned-adopted", "message": "\"tables\" names Note, whose records are owned; pickle cannot add an owner to a table it adopts."}] |
        | {"Note": {"table": "badge", "columns": {"title": "x"}}}   | [{"severity": "error", "code": "owned-adopted", "message": "\"tables\" names Note, whose records are owned; pickle cannot add an owner to a table it adopts."}] |

  @id:tables-given
  Rule: The entities come back in the order they were given, each as it was given, with adopts when tables maps it with no problem: the table it adopts, and columns, one for each of its fields that columns maps to a column of another name, in the order the entity declares its fields, with the field's name and the column; problems come in the order tables maps the entities, each entity's own problems together, and then the table-clash problems

    Scenario: giving each entity the table it adopts
      When tables are read from {"Project": {"table": "jobs", "columns": {"lead": "owner_id", "title": "title"}}, "Member": {"table": "staff", "columns": {"status": "state", "name": "full_name"}}}
      Then the problems are:
        """
        []
        """
      And the entities are:
        """
        [
          {"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "age", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "status", "type": {"kind": "machine", "machine": "MemberStatus"}}], "access": "authenticated", "adopts": {"table": "staff", "columns": [{"field": "name", "column": "full_name"}, {"field": "status", "column": "state"}]}},
          {"name": "Project", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "lead", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated", "adopts": {"table": "jobs", "columns": [{"field": "lead", "column": "owner_id"}]}},
          {"name": "Badge", "fields": [{"name": "code", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
          {"name": "Note", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "owned": true}
        ]
        """

    Scenario: problems in the order tables maps the entities
      When tables are read from {"Badge": {"table": "member"}, "Ghost": {"table": "x"}, "Member": {"table": "staff", "columns": {"title": "x", "age": "name"}}, "Note": {"table": "notes"}}
      Then the problems are:
        """
        [{"severity": "error", "code": "unknown-tables", "message": "\"tables\" names \"Ghost\", which is not an entity."}, {"severity": "error", "code": "unknown-column", "message": "\"tables.Member.columns\" names \"title\", which is not a field of Member."}, {"severity": "error", "code": "column-clash", "message": "\"tables.Member\" puts the fields \"name\" and \"age\" in the column \"name\"."}, {"severity": "error", "code": "owned-adopted", "message": "\"tables\" names Note, whose records are owned; pickle cannot add an owner to a table it adopts."}, {"severity": "error", "code": "table-clash", "message": "\"tables\" puts both Member and Badge in the table \"member\"."}]
        """
