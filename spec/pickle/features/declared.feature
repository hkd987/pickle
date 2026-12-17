Feature: Declared types
  A library's shape file declares types under types. An enum is a list of text values. A record is a
  mapping of field names to types, where a name ending in ? marks a field that may be left out. A
  union is a mapping whose one key is union, from each variant's name to its fields, or to the name
  of a declared record. Pickle reads each declaration, checks that every type has a finite value,
  and answers questions about how the types refer to each other.

  A problem is an object with a severity, a code and a message; every problem here has the severity
  "error". Types, declarations, problems and other values are written as JSON. When a scenario
  reads a whole types section, or reads declarations one at a time, its scope lists the machines
  the scenario names, or none, and lists as its types the names the declarations are given, in
  order.

  @id:enum-values
  Rule: An enum's values are a non-empty list of non-empty text, kept as listed; anything else is refused as bad-enum, with the message where the enum is, then " must list at least one value, each a non-empty piece of text.", and has no values; each later repeat of a value is a duplicate-value problem with the message 'Value "', the value, '" is listed twice in ', where the enum is, and "."

    Scenario Outline: reading an enum's values
      When the values of the enum at "types.Color" are read from:
        """
        <value>
        """
      Then the values are:
        """
        <values>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                | values               | problems                                                                                                                                                                                                  |
        | ["red", "green"]     | ["red", "green"]     | []                                                                                                                                                                                                        |
        | [" "]                | [" "]                | []                                                                                                                                                                                                        |
        | ["Red", "red"]       | ["Red", "red"]       | []                                                                                                                                                                                                        |
        | ["a", "b", "a", "a"] | ["a", "b", "a", "a"] | [{"severity": "error", "code": "duplicate-value", "message": "Value \"a\" is listed twice in types.Color."}, {"severity": "error", "code": "duplicate-value", "message": "Value \"a\" is listed twice in types.Color."}] |
        | []                   | []                   | [{"severity": "error", "code": "bad-enum", "message": "types.Color must list at least one value, each a non-empty piece of text."}]                                                                        |
        | ["red", ""]          | []                   | [{"severity": "error", "code": "bad-enum", "message": "types.Color must list at least one value, each a non-empty piece of text."}]                                                                        |
        | ["red", 1]           | []                   | [{"severity": "error", "code": "bad-enum", "message": "types.Color must list at least one value, each a non-empty piece of text."}]                                                                        |
        | "red"                | []                   | [{"severity": "error", "code": "bad-enum", "message": "types.Color must list at least one value, each a non-empty piece of text."}]                                                                        |

  @id:record-fields
  Rule: A record's fields are read in order from a mapping of names to types; a name ending in ? is the field without the ?, and that field may be left out; a mapping with no names is refused as empty-type, with the message where the record is, then " needs at least one field.", coming before any other problem, but a union's variant may have no fields; each field's problems come in this order: its name must be in camelCase, checked as "Field ", where the record is, a dot and the name; in a union's variant, a field called kind is a kind-field problem with the message where the variant is, then ' has a field called "kind"; in a union, kind names the variant.'; a name already given to a field kept earlier is a duplicate-field problem with the message where the record is, ' has the field "', the name, '" twice.', and both fields are kept; then its type is read at where the record is, a dot and the name, and a field whose type is refused has the type's problems and is left out; a value that is not a mapping has no fields, and is refused as empty-type unless it is a variant's

    Scenario Outline: reading a record's fields
      Given this scope:
        """
        {"machines": ["Light"], "types": ["Step"]}
        """
      When the fields at "types.Report" are read from this mapping, <as> variant:
        """
        <value>
        """
      Then the fields are:
        """
        <fields>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | as     | value                                                 | fields                                                                                                                                                                                                                                                                    | problems                                                                                                                                                                                                                                       |
        | not a  | {"rule": "text", "step?": "Step", "light": "Light"}   | [{"name": "rule", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "step", "type": {"kind": "named", "name": "Step"}, "optional": true}, {"name": "light", "type": {"kind": "machine", "machine": "Light"}, "optional": false}] | []                                                                                                                                                                                                                                             |
        | not a  | {}                                                    | []                                                                                                                                                                                                                                                                        | [{"severity": "error", "code": "empty-type", "message": "types.Report needs at least one field."}]                                                                                                                                              |
        | a      | {}                                                    | []                                                                                                                                                                                                                                                                        | []                                                                                                                                                                                                                                             |
        | not a  | "text"                                                | []                                                                                                                                                                                                                                                                        | [{"severity": "error", "code": "empty-type", "message": "types.Report needs at least one field."}]                                                                                                                                              |
        | a      | "text"                                                | []                                                                                                                                                                                                                                                                        | []                                                                                                                                                                                                                                             |
        | not a  | {"x": "text", "x?": "int"}                            | [{"name": "x", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "x", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}]                                                                                                            | [{"severity": "error", "code": "duplicate-field", "message": "types.Report has the field \"x\" twice."}]                                                                                                                                       |
        | a      | {"kind": "text"}                                      | [{"name": "kind", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]                                                                                                                                                                                       | [{"severity": "error", "code": "kind-field", "message": "types.Report has a field called \"kind\"; in a union, kind names the variant."}]                                                                                                       |
        | not a  | {"kind": "text"}                                      | [{"name": "kind", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}]                                                                                                                                                                                       | []                                                                                                                                                                                                                                             |
        | a      | {"Kind": "int", "tags?": "text[]"}                    | [{"name": "Kind", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "tags", "type": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "optional": true}]                                                                               | [{"severity": "error", "code": "bad-name", "message": "Field types.Report.Kind \"Kind\" must be written in camelCase, starting with a lowercase letter."}]                                                                                      |
        | not a  | {"a": "Missing", "b": "int"}                          | [{"name": "b", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]                                                                                                                                                                                           | [{"severity": "error", "code": "unknown-type", "message": "types.Report.a has type \"Missing\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                    |
        | not a  | {"a?": "result<text>"}                                | []                                                                                                                                                                                                                                                                        | [{"severity": "error", "code": "bad-result", "message": "types.Report.a must read result<value, error>, naming two types."}]                                                                                                                   |
        | not a  | {"x": "Missing", "x?": "int"}                         | [{"name": "x", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}]                                                                                                                                                                                            | [{"severity": "error", "code": "unknown-type", "message": "types.Report.x has type \"Missing\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                    |
        | a      | {"kind?": "text", "kind": "int"}                      | [{"name": "kind", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "kind", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]                                                                                                     | [{"severity": "error", "code": "kind-field", "message": "types.Report has a field called \"kind\"; in a union, kind names the variant."}, {"severity": "error", "code": "kind-field", "message": "types.Report has a field called \"kind\"; in a union, kind names the variant."}, {"severity": "error", "code": "duplicate-field", "message": "types.Report has the field \"kind\" twice."}] |
        | not a  | {"?": "text"}                                         | [{"name": "", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}]                                                                                                                                                                                            | [{"severity": "error", "code": "bad-name", "message": "Field types.Report. \"\" must be written in camelCase, starting with a lowercase letter."}]                                                                                              |

  @id:variants
  Rule: A union's variants are read in order from a mapping of variant names; a variant's name is lowercase letters and digits in words joined by single hyphens, starting with a letter, or it is a bad-name problem with the message "Variant ", where the union is, a dot, the name, and " must be lowercase words joined by hyphens."; a variant written as text names a declared record, and has no fields of its own yet; otherwise its fields are read as a variant's, at where the union is, a dot and the variant's name; a variant that is neither text nor a mapping is a bad-union problem with the message "Variant ", where the union is, a dot, the name, and " must map its field names to types ({} for none), or name a declared record.", and has no fields; a variant's problems come in that order; no variants, or a value that is not a mapping, is refused as bad-union with the message where the union is, then ".union must map each variant's name to its fields ({} for none), with at least one variant."

    Scenario Outline: reading a union's variants
      Given this scope:
        """
        {"machines": [], "types": ["Circle"]}
        """
      When the variants at "types.Shape" are read from:
        """
        <value>
        """
      Then the variants are:
        """
        <variants>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                   | variants                                                                                                                                                                              | problems                                                                                                                                                                                                                                                       |
        | {"circle": "Circle", "square": {"side": "int"}, "none": {}} | [{"name": "circle", "fields": [], "record": "Circle"}, {"name": "square", "fields": [{"name": "side", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}, {"name": "none", "fields": []}] | []                                                                                                                                                                                                                                   |
        | {"round-trip": {}, "a-1": {}, "x2": {}}                 | [{"name": "round-trip", "fields": []}, {"name": "a-1", "fields": []}, {"name": "x2", "fields": []}]                                                                                    | []                                                                                                                                                                                                                                                             |
        | {}                                                      | []                                                                                                                                                                                    | [{"severity": "error", "code": "bad-union", "message": "types.Shape.union must map each variant's name to its fields ({} for none), with at least one variant."}]                                                                                              |
        | ["circle"]                                              | []                                                                                                                                                                                    | [{"severity": "error", "code": "bad-union", "message": "types.Shape.union must map each variant's name to its fields ({} for none), with at least one variant."}]                                                                                              |
        | {"Big": {}}                                             | [{"name": "Big", "fields": []}]                                                                                                                                                       | [{"severity": "error", "code": "bad-name", "message": "Variant types.Shape.Big must be lowercase words joined by hyphens."}]                                                                                                                                    |
        | {"a--b": {}, "-a": {}, "1a": {}, "a_b": {}}             | [{"name": "a--b", "fields": []}, {"name": "-a", "fields": []}, {"name": "1a", "fields": []}, {"name": "a_b", "fields": []}]                                                         | [{"severity": "error", "code": "bad-name", "message": "Variant types.Shape.a--b must be lowercase words joined by hyphens."}, {"severity": "error", "code": "bad-name", "message": "Variant types.Shape.-a must be lowercase words joined by hyphens."}, {"severity": "error", "code": "bad-name", "message": "Variant types.Shape.1a must be lowercase words joined by hyphens."}, {"severity": "error", "code": "bad-name", "message": "Variant types.Shape.a_b must be lowercase words joined by hyphens."}] |
        | {"Big": "Circle"}                                       | [{"name": "Big", "fields": [], "record": "Circle"}]                                                                                                                                   | [{"severity": "error", "code": "bad-name", "message": "Variant types.Shape.Big must be lowercase words joined by hyphens."}]                                                                                                                                    |
        | {"x": 3}                                                | [{"name": "x", "fields": []}]                                                                                                                                                         | [{"severity": "error", "code": "bad-union", "message": "Variant types.Shape.x must map its field names to types ({} for none), or name a declared record."}]                                                                                                   |
        | {"x": null}                                             | [{"name": "x", "fields": []}]                                                                                                                                                         | [{"severity": "error", "code": "bad-union", "message": "Variant types.Shape.x must map its field names to types ({} for none), or name a declared record."}]                                                                                                   |
        | {"x": {"kind": "int"}}                                  | [{"name": "x", "fields": [{"name": "kind", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]                                                                         | [{"severity": "error", "code": "kind-field", "message": "types.Shape.x has a field called \"kind\"; in a union, kind names the variant."}]                                                                                                                      |
        | {"x": {"y": "Nope"}}                                    | [{"name": "x", "fields": []}]                                                                                                                                                         | [{"severity": "error", "code": "unknown-type", "message": "types.Shape.x.y has type \"Nope\", which is not money, int, text, bool, json, a machine or a declared type."}]                                                                                      |

  @id:tagged-records
  Rule: A variant that names a declared record takes that record's fields, and the record takes the variant's name as its tag; a variant that names anything else is a bad-union problem with the message "Variant types.", the union, a dot, the variant, " names ", the name, and ", which must be a record declared under types."; a record that variants of different names name keeps the first as its tag, and each later one is a kind-clash problem with the message: the record, ' is variant "', the first variant, '" of ', the first union, a dot, the first variant, ' and variant "', the variant, '" of ', the union, a dot, the variant, and "; a record has one kind."; a record with a field called kind that a union names is a kind-field problem with the message: the record, ' has a field called "kind"; as a variant of ', the union, ', its kind is "', the variant, and '".'; a record that a variant names without a clash is a kind-field problem each time; unions are checked in the order they are declared, and their variants in order; the problems are only the tagging's

    Scenario: records named as variants take their kind, and the variants their fields
      When these declarations are read one at a time, and their records tagged:
        """
        {"Callable": {"union": {"operation": "Operation", "function": "Fn"}}, "Operation": {"name": "text"}, "Fn": {"name": "text", "internal?": "bool"}}
        """
      Then the types are:
        """
        [{"kind": "union", "name": "Callable", "variants": [{"name": "operation", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}], "record": "Operation"}, {"name": "function", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "internal", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}], "record": "Fn"}]}, {"kind": "record", "name": "Operation", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}], "tag": "operation"}, {"kind": "record", "name": "Fn", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}, {"name": "internal", "type": {"kind": "scalar", "scalar": "bool"}, "optional": true}], "tag": "function"}]
        """
      And the problems are:
        """
        []
        """

    Scenario: types with no union stay as they are
      When these declarations are read one at a time, and their records tagged:
        """
        {"R": {"n": "int"}, "E": ["a"]}
        """
      Then the types are:
        """
        [{"kind": "record", "name": "R", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}, {"kind": "enum", "name": "E", "values": ["a"]}]
        """
      And the problems are:
        """
        []
        """

    Scenario: a variant that names something other than a declared record
      When these declarations are read one at a time, and their records tagged:
        """
        {"A": {"union": {"x": "Color", "y": "Missing", "z": "A"}}, "Color": ["red"]}
        """
      Then the types are:
        """
        [{"kind": "union", "name": "A", "variants": [{"name": "x", "fields": [], "record": "Color"}, {"name": "y", "fields": [], "record": "Missing"}, {"name": "z", "fields": [], "record": "A"}]}, {"kind": "enum", "name": "Color", "values": ["red"]}]
        """
      And the problems are:
        """
        [{"severity": "error", "code": "bad-union", "message": "Variant types.A.x names Color, which must be a record declared under types."}, {"severity": "error", "code": "bad-union", "message": "Variant types.A.y names Missing, which must be a record declared under types."}, {"severity": "error", "code": "bad-union", "message": "Variant types.A.z names A, which must be a record declared under types."}]
        """

    Scenario: a record named under two variant names keeps the first
      When these declarations are read one at a time, and their records tagged:
        """
        {"A": {"union": {"x": "R"}}, "B": {"union": {"y": "R"}}, "R": {"n": "int"}}
        """
      Then the types are:
        """
        [{"kind": "union", "name": "A", "variants": [{"name": "x", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "record": "R"}]}, {"kind": "union", "name": "B", "variants": [{"name": "y", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "record": "R"}]}, {"kind": "record", "name": "R", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "tag": "x"}]
        """
      And the problems are:
        """
        [{"severity": "error", "code": "kind-clash", "message": "R is variant \"x\" of A.x and variant \"y\" of B.y; a record has one kind."}]
        """

    Scenario: one union names a record twice
      When these declarations are read one at a time, and their records tagged:
        """
        {"A": {"union": {"x": "R", "y": "R"}}, "R": {"n": "int"}}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "kind-clash", "message": "R is variant \"x\" of A.x and variant \"y\" of A.y; a record has one kind."}]
        """

    Scenario: two unions name a record under the same variant name
      When these declarations are read one at a time, and their records tagged:
        """
        {"A": {"union": {"x": "R"}}, "B": {"union": {"x": "R", "y": {}}}, "R": {"n": "int"}}
        """
      Then the types are:
        """
        [{"kind": "union", "name": "A", "variants": [{"name": "x", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "record": "R"}]}, {"kind": "union", "name": "B", "variants": [{"name": "x", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "record": "R"}, {"name": "y", "fields": []}]}, {"kind": "record", "name": "R", "fields": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}], "tag": "x"}]
        """
      And the problems are:
        """
        []
        """

    Scenario: a record with a field called kind, named by two unions
      When these declarations are read one at a time, and their records tagged:
        """
        {"A": {"union": {"x": "R"}}, "B": {"union": {"x": "R", "y": "R"}}, "R": {"kind": "text"}}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "kind-field", "message": "R has a field called \"kind\"; as a variant of A, its kind is \"x\"."}, {"severity": "error", "code": "kind-field", "message": "R has a field called \"kind\"; as a variant of B, its kind is \"x\"."}, {"severity": "error", "code": "kind-clash", "message": "R is variant \"x\" of A.x and variant \"y\" of B.y; a record has one kind."}]
        """

    Scenario: a record named as a variant has a field called kind
      When these declarations are read one at a time, and their records tagged:
        """
        {"A": {"union": {"x": "R"}}, "R": {"kind": "text"}}
        """
      Then the types are:
        """
        [{"kind": "union", "name": "A", "variants": [{"name": "x", "fields": [{"name": "kind", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}], "record": "R"}]}, {"kind": "record", "name": "R", "fields": [{"name": "kind", "type": {"kind": "scalar", "scalar": "text"}, "optional": false}], "tag": "x"}]
        """
      And the problems are:
        """
        [{"severity": "error", "code": "kind-field", "message": "R has a field called \"kind\"; as a variant of A, its kind is \"x\"."}]
        """

  @id:declarations
  Rule: A declaration under types is read at "types." and the type's name: a list is an enum; a mapping whose one key is union is a union; any other mapping is a record; anything else is refused as bad-type-decl, with the message where it is, then " must be a list of values (an enum), a mapping of field names to types (a record), or { union: ... }."; a refused declaration, or an enum whose values are refused, declares nothing; a record or union is declared with the fields or variants that could be read, whatever their problems

    Scenario Outline: reading a declaration
      Given this scope:
        """
        {"machines": [], "types": ["A", "Step"]}
        """
      When the declaration of "<name>" is read from:
        """
        <value>
        """
      Then the declaration is:
        """
        <decl>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | name  | value                                | decl                                                                                                                                                                  | problems                                                                                                                                                                                       |
        | Color | ["red", "green"]                     | {"kind": "enum", "name": "Color", "values": ["red", "green"]}                                                                                                         | []                                                                                                                                                                                             |
        | Color | ["a", "a"]                           | {"kind": "enum", "name": "Color", "values": ["a", "a"]}                                                                                                               | [{"severity": "error", "code": "duplicate-value", "message": "Value \"a\" is listed twice in types.Color."}]                                                                                   |
        | A     | {"x": "int", "s?": "Step"}           | {"kind": "record", "name": "A", "fields": [{"name": "x", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "s", "type": {"kind": "named", "name": "Step"}, "optional": true}]} | []                                                                                                                                                   |
        | A     | {"union": {"a": {}, "b": "Step"}}    | {"kind": "union", "name": "A", "variants": [{"name": "a", "fields": []}, {"name": "b", "fields": [], "record": "Step"}]}                                                 | []                                                                                                                                                                                             |
        | A     | {"union": {"a": {}}, "b": "int"}     | {"kind": "record", "name": "A", "fields": [{"name": "b", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]}                                            | [{"severity": "error", "code": "bad-type", "message": "types.A.union must name a type: one of money, int, text, bool, json, a machine or a declared type."}]                                    |
        | A     | {}                                   | {"kind": "record", "name": "A", "fields": []}                                                                                                                         | [{"severity": "error", "code": "empty-type", "message": "types.A needs at least one field."}]                                                                                                  |
        | A     | {"union": []}                        | {"kind": "union", "name": "A", "variants": []}                                                                                                                        | [{"severity": "error", "code": "bad-union", "message": "types.A.union must map each variant's name to its fields ({} for none), with at least one variant."}]                                   |
        | A     | {"union": null}                      | {"kind": "union", "name": "A", "variants": []}                                                                                                                        | [{"severity": "error", "code": "bad-union", "message": "types.A.union must map each variant's name to its fields ({} for none), with at least one variant."}]                                   |

    Scenario Outline: refusing a declaration
      Given this scope:
        """
        {"machines": [], "types": ["A"]}
        """
      When the declaration of "A" is read from:
        """
        <value>
        """
      Then nothing is declared
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value  | problems                                                                                                                                                                       |
        | "text" | [{"severity": "error", "code": "bad-type-decl", "message": "types.A must be a list of values (an enum), a mapping of field names to types (a record), or { union: ... }."}]    |
        | null   | [{"severity": "error", "code": "bad-type-decl", "message": "types.A must be a list of values (an enum), a mapping of field names to types (a record), or { union: ... }."}]    |
        | 3      | [{"severity": "error", "code": "bad-type-decl", "message": "types.A must be a list of values (an enum), a mapping of field names to types (a record), or { union: ... }."}]    |
        | []     | [{"severity": "error", "code": "bad-enum", "message": "types.A must list at least one value, each a non-empty piece of text."}]                                                |

  @id:types-section
  Rule: The types section maps type names to declarations, read in order; each name must be in PascalCase, checked as "Type " and the name; a name that is also a machine's is a name-clash problem with the message '"', the name, '" is both a type and a machine.'; Json, JsonObject, Money and Result are taken, and declaring one is a name-clash problem with the message '"', the name, '" is a type pickle defines itself; choose another name.'; each declaration's own problems follow its name's; then the records that unions name are tagged, and those problems follow; then each type with no finite value is a problem; a section that is not a mapping is refused as bad-types, with the message '"types" must map type names to records or enums.', and declares nothing

    Scenario Outline: reading a types section
      Given the machines are "Light"
      When this types section is read:
        """
        <value>
        """
      Then the declared types are named:
        """
        <names>
        """
      And the problems are:
        """
        <problems>
        """

      Examples:
        | value                                                                      | names                 | problems |
        | {}                                                                         | []                    | []       |
        | {"Report": {"rule": "text", "light": "Light", "step?": "Step"}, "Step": {"line": "int"}} | ["Report", "Step"] | [] |
        | {"report": {"x": "int"}}                                                   | ["report"]            | [{"severity": "error", "code": "bad-name", "message": "Type report \"report\" must be written in PascalCase."}] |
        | {"Light": ["on"]}                                                          | ["Light"]             | [{"severity": "error", "code": "name-clash", "message": "\"Light\" is both a type and a machine."}] |
        | {"Json": {"x": "int"}}                                                     | ["Json"]              | [{"severity": "error", "code": "name-clash", "message": "\"Json\" is a type pickle defines itself; choose another name."}] |
        | {"Money": ["a"], "Result": {"x": "int"}, "JsonObject": ["b"]}              | ["Money", "Result", "JsonObject"] | [{"severity": "error", "code": "name-clash", "message": "\"Money\" is a type pickle defines itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"Result\" is a type pickle defines itself; choose another name."}, {"severity": "error", "code": "name-clash", "message": "\"JsonObject\" is a type pickle defines itself; choose another name."}] |
        | []                                                                         | []                    | [{"severity": "error", "code": "bad-types", "message": "\"types\" must map type names to records or enums."}] |
        | null                                                                       | []                    | [{"severity": "error", "code": "bad-types", "message": "\"types\" must map type names to records or enums."}] |
        | {"a": "text", "B": {"union": {"x": "Missing"}}, "C": {"c": "C"}}           | ["B", "C"]            | [{"severity": "error", "code": "bad-name", "message": "Type a \"a\" must be written in PascalCase."}, {"severity": "error", "code": "bad-type-decl", "message": "types.a must be a list of values (an enum), a mapping of field names to types (a record), or { union: ... }."}, {"severity": "error", "code": "bad-union", "message": "Variant types.B.x names Missing, which must be a record declared under types."}, {"severity": "error", "code": "no-finite-value", "message": "Type C has no finite value: it always contains another (C → C). Make one of those fields optional or a list, or give a union a variant without it."}] |

  @id:named-in
  Rule: The declared types a type names are: a named type's own name; a list's item's; a result's value's and then its error's; and none for a scalar, a machine or json; a name is listed each time it appears

    Scenario Outline: listing the declared types a type names
      When the declared types this type names are listed:
        """
        <type>
        """
      Then the names are:
        """
        <names>
        """

      Examples:
        | type                                                                                                                                                  | names                 |
        | {"kind": "named", "name": "Report"}                                                                                                                   | ["Report"]            |
        | {"kind": "scalar", "scalar": "text"}                                                                                                                  | []                    |
        | {"kind": "machine", "machine": "Light"}                                                                                                               | []                    |
        | {"kind": "json"}                                                                                                                                      | []                    |
        | {"kind": "list", "of": {"kind": "list", "of": {"kind": "named", "name": "Step"}}}                                                                     | ["Step"]              |
        | {"kind": "result", "value": {"kind": "named", "name": "B"}, "error": {"kind": "named", "name": "A"}}                                                   | ["B", "A"]            |
        | {"kind": "result", "value": {"kind": "list", "of": {"kind": "named", "name": "A"}}, "error": {"kind": "result", "value": {"kind": "named", "name": "A"}, "error": {"kind": "machine", "machine": "M"}}} | ["A", "A"] |

  @id:machines-in
  Rule: The machines a type names are: a machine type's own machine; a list's item's; a result's value's and then its error's; and none for a scalar, a declared type or json; a machine is listed each time it appears

    Scenario Outline: listing the machines a type names
      When the machines this type names are listed:
        """
        <type>
        """
      Then the names are:
        """
        <names>
        """

      Examples:
        | type                                                                                                                                         | names                |
        | {"kind": "machine", "machine": "Light"}                                                                                                      | ["Light"]            |
        | {"kind": "named", "name": "Light"}                                                                                                           | []                   |
        | {"kind": "scalar", "scalar": "money"}                                                                                                        | []                   |
        | {"kind": "json"}                                                                                                                             | []                   |
        | {"kind": "list", "of": {"kind": "machine", "machine": "Door"}}                                                                               | ["Door"]             |
        | {"kind": "result", "value": {"kind": "machine", "machine": "Door"}, "error": {"kind": "list", "of": {"kind": "machine", "machine": "Door"}}} | ["Door", "Door"]     |

  @id:decl-fields
  Rule: A declaration's fields are a record's fields, or the fields of every variant of a union, variant by variant, a variant that names a record having that record's fields; an enum has none

    Scenario Outline: listing a declaration's fields
      When this types section is read:
        """
        {"Shape": {"union": {"circle": "Circle", "square": {"side": "int"}, "dot": {}}}, "Circle": {"radius": "int", "label?": "text"}, "Color": ["red"]}
        """
      And the fields of "<type>" are listed
      Then the fields are:
        """
        <fields>
        """

      Examples:
        | type   | fields                                                                                                                                                                                                                                                                                                                  |
        | Circle | [{"name": "radius", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}]                                                                                                                                                 |
        | Shape  | [{"name": "radius", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}, {"name": "side", "type": {"kind": "scalar", "scalar": "int"}, "optional": false}]                                                               |
        | Color  | []                                                                                                                                                                                                                                                                                                                      |

  @id:type-uses
  Rule: The types a declaration refers to are, for a union, the records its variants name, in order, followed by the declared types its fields name, field by field; a record refers to the declared types its fields name; an enum refers to none; a name is listed each time it appears, whether or not it is declared

    Scenario Outline: listing the types a declaration refers to
      When this types section is read:
        """
        <section>
        """
      And the types "<type>" refers to are listed
      Then the names are:
        """
        <names>
        """

      Examples:
        | section                                                                                                   | type | names                |
        | {"A": {"b": "B", "c": "result<B, C[]>", "d?": "text"}, "B": ["x"], "C": {"a": "A"}}                        | A    | ["B", "B", "C"]      |
        | {"U": {"union": {"r": "R", "s": {"x": "S[]"}}}, "R": {"t": "T"}, "S": ["a"], "T": ["b"]}                   | U    | ["R", "T", "S"]      |
        | {"U": {"union": {"r": "R", "s": {"x": "S[]"}}}, "R": {"t": "T"}, "S": ["a"], "T": ["b"]}                   | R    | ["T"]                |
        | {"U": {"union": {"r": "R", "s": {"x": "S[]"}}}, "R": {"t": "T"}, "S": ["a"], "T": ["b"]}                   | S    | []                   |
        | {"A": {"m": "json", "n": "int"}}                                                                          | A    | []                   |

  @id:cycles
  Rule: A type contains itself when following the types it refers to, depth first, in order, and never visiting a type twice, leads back to it; the chain is the type, each type passed through, and the type again; when it does not contain itself, or is not declared, there is no chain

    Scenario Outline: finding how a type contains itself
      When this types section is read:
        """
        <section>
        """
      And the chain by which "<type>" contains itself is found
      Then the chain is:
        """
        <chain>
        """

      Examples:
        | section                                                                  | type | chain               |
        | {"A": {"a": "A"}}                                                        | A    | ["A", "A"]          |
        | {"A": {"b": "B"}, "B": {"a": "A"}}                                       | A    | ["A", "B", "A"]     |
        | {"A": {"b": "B"}, "B": {"a": "A"}}                                       | B    | ["B", "A", "B"]     |
        | {"A": {"b": "B", "c": "C"}, "B": {"x": "int"}, "C": {"a": "A[]"}}        | A    | ["A", "C", "A"]     |
        | {"A": {"b": "B"}, "B": {"x": "int"}}                                     | A    | []                  |
        | {"A": {"b": "B"}, "B": {"c": "C"}, "C": {"b": "B"}}                      | A    | []                  |
        | {"A": {"b": "B"}, "B": {"c": "C"}, "C": {"b": "B"}}                      | B    | ["B", "C", "B"]     |
        | {"U": {"union": {"r": "R"}}, "R": {"u?": "U"}}                           | U    | ["U", "R", "U"]     |
        | {"A": {"a": "A"}}                                                        | Nope | []                  |

  @id:finite-types
  Rule: A type has a finite value when it is an enum, a record whose required fields all have one, or a union with no variants or with one variant whose required fields all have one; a variant is judged by the fields it holds, never by the type it names, so a variant that names something other than a declared record, which holds no fields, has one; a field has one when its type is a scalar, a machine, json, a list, a name that is not declared, a declared type with a finite value, or a result whose value or error has one; optional fields do not count; the finite types are listed in the order they are declared

    Scenario Outline: finding the types with a finite value
      When this types section is read:
        """
        <section>
        """
      And the types with a finite value are listed
      Then the names are:
        """
        <names>
        """

      Examples:
        | section                                                                      | names           |
        | {"A": {"a": "A"}}                                                            | []              |
        | {"A": {"a?": "A"}}                                                           | ["A"]           |
        | {"A": {"a": "A[]"}}                                                          | ["A"]           |
        | {"A": {"b": "B"}, "B": {"a": "A"}, "C": ["x"]}                               | ["C"]           |
        | {"A": {"union": {"x": {"a": "A"}, "y": {}}}}                                 | ["A"]           |
        | {"A": {"union": {"x": {"a": "A"}, "y": {"b": "result<A, A>"}}}}               | []              |
        | {"A": {"r": "result<A, text>"}}                                              | ["A"]           |
        | {"A": {"m": "B"}, "B": "not a declaration"}                                  | ["A"]           |
        | {"A": {"union": {}}}                                                         | ["A"]           |
        | {"U": {"union": {"x": "U"}}}                                                 | ["U"]           |
        | {"U": {"union": {"x": "V"}}, "V": {"union": {"y": "U"}}}                     | ["U", "V"]      |
        | {"U": {"union": {"x": "R"}}, "R": {"u": "U"}}                                | []              |
        | {"T": {"union": {"s": "S"}}, "S": {"t": "T"}}                                | []              |
        | {"B": {"a": "A"}, "A": {"x": "int"}}                                         | ["B", "A"]      |
        | {"A": {"b": "B"}, "B": {"c": "C"}, "C": {"d": "D"}, "D": ["d"]}              | ["A", "B", "C", "D"] |

    Scenario: a variant is judged by the fields it holds, even before the record it names is tagged
      When these declarations are read one at a time:
        """
        {"A": {"union": {"x": "R"}}, "R": {"r": "R"}}
        """
      And the types with a finite value are listed
      Then the names are:
        """
        ["A"]
        """

  @id:finite-check
  Rule: Each type with no finite value, in the order the types are declared, is a no-finite-value problem with the message "Type ", the type, " has no finite value: it always contains another (", the chain by which it contains itself with its types joined by " → ", or the type alone when there is no chain, and "). Make one of those fields optional or a list, or give a union a variant without it."

    Scenario Outline: reporting the types with no finite value
      When this types section is read:
        """
        <section>
        """
      And the types are checked for a finite value
      Then the problems are:
        """
        <problems>
        """

      Examples:
        | section                                                  | problems |
        | {"A": {"x": "int"}}                                      | []       |
        | {"U": {"union": {"x": "U"}}}                             | []       |
        | {"A": {"a": "A"}}                                        | [{"severity": "error", "code": "no-finite-value", "message": "Type A has no finite value: it always contains another (A → A). Make one of those fields optional or a list, or give a union a variant without it."}] |
        | {"A": {"b": "B"}, "B": {"c": "C"}, "C": {"b": "B"}}      | [{"severity": "error", "code": "no-finite-value", "message": "Type A has no finite value: it always contains another (A). Make one of those fields optional or a list, or give a union a variant without it."}, {"severity": "error", "code": "no-finite-value", "message": "Type B has no finite value: it always contains another (B → C → B). Make one of those fields optional or a list, or give a union a variant without it."}, {"severity": "error", "code": "no-finite-value", "message": "Type C has no finite value: it always contains another (C → B → C). Make one of those fields optional or a list, or give a union a variant without it."}] |

  @id:reachable-types
  Rule: The types reached from some types are the declared types they name, then the declared types those refer to, and so on; each is listed once, in the order the types are declared; a name that is not declared reaches nothing

    Scenario Outline: finding the types some types reach
      When this types section is read:
        """
        {"A": {"b": "B"}, "B": ["x"], "C": {"d": "D", "e?": "E[]"}, "D": ["y"], "E": {"c": "result<C, D>"}, "U": {"union": {"r": "R"}}, "R": {"x": "int"}, "F": ["z"]}
        """
      And the types reached from these types are found:
        """
        <from>
        """
      Then the reached types are named:
        """
        <names>
        """

      Examples:
        | from                                                                                                                          | names                     |
        | [{"kind": "named", "name": "A"}]                                                                                              | ["A", "B"]                |
        | [{"kind": "named", "name": "C"}]                                                                                              | ["C", "D", "E"]           |
        | [{"kind": "list", "of": {"kind": "named", "name": "F"}}, {"kind": "named", "name": "A"}]                                      | ["A", "B", "F"]           |
        | [{"kind": "result", "value": {"kind": "named", "name": "D"}, "error": {"kind": "named", "name": "B"}}]                        | ["B", "D"]                |
        | [{"kind": "named", "name": "U"}]                                                                                              | ["U", "R"]                |
        | [{"kind": "scalar", "scalar": "text"}, {"kind": "named", "name": "Nope"}]                                                     | []                        |
        | []                                                                                                                            | []                        |
