Feature: Reading a client contract back
  pickle client writes a service's typed client from its contract.json alone, for a caller who has
  the contract but not the project (docs/adr/0015-a-typed-client-from-the-contract.md). The client
  is code, so the contract is read back before any of it is written: whatever reaches the code or a
  comment unquoted must be a name, a route path or a text that cannot end the comment, and a
  contract that is not one pickle wrote fails with the first thing that is wrong.

  Values and contracts are written as JSON. Where a rule names a path, the path of the first record
  is records[0], of its second field records[0].fields[1], and so on, counting from 0. Keys a rule
  does not name are left out of what is read. A name in Pascal case is an uppercase letter and then
  letters and digits; a name in camel case is a lowercase letter and then letters and digits; a
  state, like a role, is a lowercase letter and then lowercase letters, digits and underscores. A
  line break is a line feed, a carriage return, or the character U+2028 or U+2029, at which
  JavaScript also ends a line.


  @id:contract-read
  Rule: Reading a contract gives a client contract from an object, in this order: its service, which must be text with no line break and no "*/"; then, when it has neither records nor calls, it fails with "the contract has no records or calls; build the service again with this pickle, which writes them"; its records, which must be a list, each item read in order as a contract record at the path "records[", its position and "]", with the names of the contract's records, which are the names that are text of its items that are objects, and a record with the name of an earlier record fails with its path and " has the name of an earlier record"; and its calls, which must be a list, each item read in order as a contract call at the path "calls[", its position and "]", with the same names, and a call with the group and the name of an earlier call fails with its path and " has the group and the name of an earlier call"; the first that is wrong fails the contract: "the contract must be an object", "service must be text with no line break and no */", that the contract has no records or calls, "records must be a list", the first record's error, "calls must be a list", or the first call's error; the contract has its service, records and calls

    Scenario Outline: reading a contract
      When a contract is read from <value>
      Then reading gives <result>

      Examples:
        | value | result |
        | {"service": "tools", "records": [], "calls": [{"group": "operations", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}], "money": "whole cents", "routes": []} | {"ok": true, "value": {"service": "tools", "records": [], "calls": [{"group": "operations", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}]}} |
        | {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "owner", "type": {"kind": "record", "entity": "Member"}}]}, {"name": "Member", "fields": []}], "calls": []} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "owner", "type": {"kind": "record", "entity": "Member"}}]}, {"name": "Member", "fields": []}], "calls": []}} |
        | {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "list", "method": "GET", "path": "/tools", "access": "public", "summary": "List Tool records.", "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "owner", "type": {"kind": "link", "entity": "Tool"}, "optional": true, "nullable": false}], "input": [], "status": 200, "reply": {"kind": "page", "entity": "Tool"}, "reasons": []}, {"group": "tools", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}, {"group": "operations", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}]} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "list", "method": "GET", "path": "/tools", "access": "public", "summary": "List Tool records.", "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "owner", "type": {"kind": "link", "entity": "Tool"}, "nullable": false, "optional": true}], "input": [], "status": 200, "reply": {"kind": "page", "entity": "Tool"}, "reasons": []}, {"group": "tools", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}, {"group": "operations", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}]}} |
        | [] | {"ok": false, "error": "the contract must be an object"} |
        | null | {"ok": false, "error": "the contract must be an object"} |
        | {"service": 7, "records": [], "calls": []} | {"ok": false, "error": "service must be text with no line break and no */"} |
        | {"service": "tools */ evil()", "records": [], "calls": []} | {"ok": false, "error": "service must be text with no line break and no */"} |
        | {"service": "tools\\nevil()", "records": [], "calls": []} | {"ok": false, "error": "service must be text with no line break and no */"} |
        | {"service": "tools\\u2028evil()", "records": [], "calls": []} | {"ok": false, "error": "service must be text with no line break and no */"} |
        | {"service": "tools", "money": "whole cents", "routes": []} | {"ok": false, "error": "the contract has no records or calls; build the service again with this pickle, which writes them"} |
        | {"service": "tools", "calls": []} | {"ok": false, "error": "records must be a list"} |
        | {"service": "tools", "records": {}, "calls": []} | {"ok": false, "error": "records must be a list"} |
        | {"service": "tools", "records": [{"name": "Tool", "fields": []}, 3, {"name": "Tool", "fields": []}], "calls": []} | {"ok": false, "error": "records[1] must be an object"} |
        | {"service": "tools", "records": [{"name": "Tool", "fields": []}, {"name": "Member", "fields": []}, {"name": "Tool", "fields": []}], "calls": []} | {"ok": false, "error": "records[2] has the name of an earlier record"} |
        | {"service": "tools", "records": []} | {"ok": false, "error": "calls must be a list"} |
        | {"service": "tools", "records": [], "calls": "none"} | {"ok": false, "error": "calls must be a list"} |
        | {"service": "tools", "records": [], "calls": [{"group": "operations", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}, {"group": "operations", "name": "ping", "method": "POST", "path": "/operations/ping", "access": "public", "summary": "Operation ping.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}]} | {"ok": false, "error": "calls[1] has the group and the name of an earlier call"} |

  @id:contract-read-record
  Rule: A contract record at a path P, with the names of the contract's records, is read from an object whose name is a name in Pascal case other than CheckField, CheckReply, CheckType, ClientFetch, ClientOptions, ClientPage, ClientReply, Promise, Record, ReturnType and ServiceClient, which the client uses itself, and whose fields are read as contract fields at P and ".fields", with those names, in that order; the first that is wrong fails it: P and " must be an object", P and ".name must be a name in Pascal case that the client does not use itself", or the error of its fields; the record has its name and its fields

    Scenario Outline: reading a record
      When a contract is read from {"service": "tools", "records": [<record>], "calls": []}
      Then reading gives <result>

      Examples:
        | record | result |
        | {"name": "Tool", "fields": [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}}], "table": "tools"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}}]}], "calls": []}} |
        | {"name": "HTTPServer", "fields": []} | {"ok": true, "value": {"service": "tools", "records": [{"name": "HTTPServer", "fields": []}], "calls": []}} |
        | "Tool" | {"ok": false, "error": "records[0] must be an object"} |
        | {"fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "tool", "fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "Line_Item", "fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "ClientPage", "fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "Promise", "fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "Record", "fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "CheckType", "fields": []} | {"ok": false, "error": "records[0].name must be a name in Pascal case that the client does not use itself"} |
        | {"name": "Tool"} | {"ok": false, "error": "records[0].fields must be a list"} |
        | {"name": "Tool", "fields": {"id": "int"}} | {"ok": false, "error": "records[0].fields must be a list"} |

  @id:contract-read-fields
  Rule: Contract fields at a path P, with the names of the contract's records, are read from a list, each item read in order, with those names, as a contract field at P, "[", its position and "]"; the first item that fails fails them with its error, and a field with the name of an earlier field fails them with its path and " has the name of an earlier field"; a value that is not a list fails with P and " must be a list"; the fields are the fields read, in order

    Scenario Outline: reading fields
      When a contract is read from {"service": "tools", "records": [{"name": "Tool", "fields": <fields>}], "calls": []}
      Then reading gives <result>

      Examples:
        | fields | result |
        | [] | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": []}} |
        | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "count", "type": {"kind": "scalar", "scalar": "int"}}] | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "count", "type": {"kind": "scalar", "scalar": "int"}}]}], "calls": []}} |
        | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "label", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "id", "type": {"kind": "scalar", "scalar": "text"}}] | {"ok": false, "error": "records[0].fields[2] has the name of an earlier field"} |
        | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, 3, {"name": "id", "type": {"kind": "scalar", "scalar": "int"}}] | {"ok": false, "error": "records[0].fields[1] must be an object"} |
        | [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, 3] | {"ok": false, "error": "records[0].fields[1] has the name of an earlier field"} |
        | "id" | {"ok": false, "error": "records[0].fields must be a list"} |
        | null | {"ok": false, "error": "records[0].fields must be a list"} |

  @id:contract-read-field
  Rule: A contract field at a path P, with the names of the contract's records, is read from an object whose name is a name in camel case, whose type is read as a contract type at P and ".type", with those names, and whose nullable and optional, each only when it is there, are true or false, in that order; the first that is wrong fails it: P and " must be an object", P and ".name must be a name in camel case", the error of its type, P and ".nullable must be true or false", or P and ".optional must be true or false"; the field has its name and type, and nullable and optional only when they are there, as they are

    Scenario Outline: reading a field
      When a contract is read from {"service": "tools", "records": [{"name": "Tool", "fields": [<field>]}], "calls": []}
      Then reading gives <result>

      Examples:
        | field | result |
        | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "email", "type": {"kind": "scalar", "scalar": "text"}}]}], "calls": []}} |
        | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": true} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": true}]}], "calls": []}} |
        | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": false, "optional": false, "default": "none"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": false, "optional": false}]}], "calls": []}} |
        | {"name": "dueDate", "type": {"kind": "scalar", "scalar": "int"}, "optional": true} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "dueDate", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}]}], "calls": []}} |
        | ["email"] | {"ok": false, "error": "records[0].fields[0] must be an object"} |
        | {"type": {"kind": "scalar", "scalar": "text"}} | {"ok": false, "error": "records[0].fields[0].name must be a name in camel case"} |
        | {"name": "Email", "type": {"kind": "scalar", "scalar": "text"}} | {"ok": false, "error": "records[0].fields[0].name must be a name in camel case"} |
        | {"name": "e_mail", "type": {"kind": "scalar", "scalar": "text"}} | {"ok": false, "error": "records[0].fields[0].name must be a name in camel case"} |
        | {"name": "email"} | {"ok": false, "error": "records[0].fields[0].type must be an object"} |
        | {"name": "email", "type": {"kind": "enum"}, "nullable": "yes"} | {"ok": false, "error": "records[0].fields[0].type.kind must be scalar, link, state or record"} |
        | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": "yes"} | {"ok": false, "error": "records[0].fields[0].nullable must be true or false"} |
        | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": null} | {"ok": false, "error": "records[0].fields[0].nullable must be true or false"} |
        | {"name": "email", "type": {"kind": "scalar", "scalar": "text"}, "nullable": true, "optional": 1} | {"ok": false, "error": "records[0].fields[0].optional must be true or false"} |

  @id:contract-read-type
  Rule: A contract type at a path P, with the names of the contract's records, is read from an object by its kind: "scalar", with a scalar that is "money", "int", "text" or "bool"; "link" or "record", with an entity that names one of the contract's records; and "state", with states that are a list of at least one state; the type has its kind and that scalar, entity or states only; the first that is wrong fails it: P and " must be an object", P and ".scalar must be money, int, text or bool", P and ".entity must name one of the contract's records", P and ".states must be a list of at least one state: lowercase letters, digits and underscores, starting with a letter", or, for any other kind, P and ".kind must be scalar, link, state or record"

    Scenario Outline: reading a type
      When a contract is read from {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "thing", "type": <type>}]}, {"name": "Member", "fields": []}], "calls": []}
      Then reading gives <result>

      Examples:
        | type | result |
        | {"kind": "scalar", "scalar": "money"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "thing", "type": {"kind": "scalar", "scalar": "money"}}]}, {"name": "Member", "fields": []}], "calls": []}} |
        | {"kind": "scalar", "scalar": "bool", "entity": "Member"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "thing", "type": {"kind": "scalar", "scalar": "bool"}}]}, {"name": "Member", "fields": []}], "calls": []}} |
        | {"kind": "link", "entity": "Member"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "thing", "type": {"kind": "link", "entity": "Member"}}]}, {"name": "Member", "fields": []}], "calls": []}} |
        | {"kind": "record", "entity": "Tool"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "thing", "type": {"kind": "record", "entity": "Tool"}}]}, {"name": "Member", "fields": []}], "calls": []}} |
        | {"kind": "state", "states": ["idle", "lent", "out_for_repair2"]} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": [{"name": "thing", "type": {"kind": "state", "states": ["idle", "lent", "out_for_repair2"]}}]}, {"name": "Member", "fields": []}], "calls": []}} |
        | "int" | {"ok": false, "error": "records[0].fields[0].type must be an object"} |
        | {"scalar": "int"} | {"ok": false, "error": "records[0].fields[0].type.kind must be scalar, link, state or record"} |
        | {"kind": "enum", "states": ["idle"]} | {"ok": false, "error": "records[0].fields[0].type.kind must be scalar, link, state or record"} |
        | {"kind": "scalar", "scalar": "float"} | {"ok": false, "error": "records[0].fields[0].type.scalar must be money, int, text or bool"} |
        | {"kind": "scalar"} | {"ok": false, "error": "records[0].fields[0].type.scalar must be money, int, text or bool"} |
        | {"kind": "link", "entity": "Ghost"} | {"ok": false, "error": "records[0].fields[0].type.entity must name one of the contract's records"} |
        | {"kind": "record", "entity": "member"} | {"ok": false, "error": "records[0].fields[0].type.entity must name one of the contract's records"} |
        | {"kind": "record"} | {"ok": false, "error": "records[0].fields[0].type.entity must name one of the contract's records"} |
        | {"kind": "state", "states": []} | {"ok": false, "error": "records[0].fields[0].type.states must be a list of at least one state: lowercase letters, digits and underscores, starting with a letter"} |
        | {"kind": "state", "states": "idle"} | {"ok": false, "error": "records[0].fields[0].type.states must be a list of at least one state: lowercase letters, digits and underscores, starting with a letter"} |
        | {"kind": "state", "states": ["idle", "Lent"]} | {"ok": false, "error": "records[0].fields[0].type.states must be a list of at least one state: lowercase letters, digits and underscores, starting with a letter"} |
        | {"kind": "state", "states": ["idle", "lentOut"]} | {"ok": false, "error": "records[0].fields[0].type.states must be a list of at least one state: lowercase letters, digits and underscores, starting with a letter"} |
        | {"kind": "state", "states": ["idle", "lent'); evil('"]} | {"ok": false, "error": "records[0].fields[0].type.states must be a list of at least one state: lowercase letters, digits and underscores, starting with a letter"} |

  @id:contract-read-call
  Rule: A contract call at a path P, with the names of the contract's records, is read from an object with, in this order: a group and a name, each a name in camel case; a method, "GET" or "POST"; a path of one or more parts, each a slash and then ":id" or one or more lowercase letters, digits and hyphens; an access, "authenticated" or "public"; a summary, text with no line break and no "*/"; roles, only when they are there, a list of roles, each like a state; a query, read as contract fields at P and ".query", with those names, each of which must be optional, may not be nullable, and must be a link or the scalar int; an input, read as contract fields at P and ".input", with those names; a status, a whole number from 100 to 599; a reply, read as a contract reply at P and ".reply", with those names; and reasons, a list of names in camel case; the first that is wrong fails it, with P and " must be an object", ".group must be a name in camel case", ".name must be a name in camel case", ".method must be GET or POST", ".path must be one or more parts, each a slash and then :id or lowercase letters, digits and hyphens", ".access must be authenticated or public", ".summary must be text with no line break and no */", or ".roles must be a list of role names: lowercase letters, digits and underscores, starting with a letter"; the error of its query, then, for the first of its query's fields that is not as it must be, P, ".query[", its position and "] must be optional and a whole number or a link, which never holds null"; the error of its input; P and ".status must be a whole number from 100 to 599"; the error of its reply; or P and ".reasons must be a list of names in camel case"; the call has each of these, and roles only when they are there

    Scenario Outline: reading a call
      When a contract is read from {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [<call>]}
      Then reading gives <result>

      Examples:
        | call | result |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]}]}} |
        | {"group": "tools", "name": "list", "method": "GET", "path": "/tools", "access": "public", "summary": "List Tool records.", "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "owner", "type": {"kind": "link", "entity": "Tool"}, "optional": true, "nullable": false}], "input": [], "status": 200, "reply": {"kind": "page", "entity": "Tool"}, "reasons": []} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "list", "method": "GET", "path": "/tools", "access": "public", "summary": "List Tool records.", "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "owner", "type": {"kind": "link", "entity": "Tool"}, "nullable": false, "optional": true}], "input": [], "status": 200, "reply": {"kind": "page", "entity": "Tool"}, "reasons": []}]}} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": [], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": [], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]}]}} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/give-back/2nd", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"], "note": "kept out"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/give-back/2nd", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]}]}} |
        | [] | {"ok": false, "error": "calls[0] must be an object"} |
        | {"group": "Tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].group must be a name in camel case"} |
        | {"group": "tools", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].name must be a name in camel case"} |
        | {"group": "tools", "name": "give-back", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].name must be a name in camel case"} |
        | {"group": "tools", "name": "lend", "method": "DELETE", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].method must be GET or POST"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "tools", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].path must be one or more parts, each a slash and then :id or lowercase letters, digits and hyphens"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].path must be one or more parts, each a slash and then :id or lowercase letters, digits and hyphens"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/Tools", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].path must be one or more parts, each a slash and then :id or lowercase letters, digits and hyphens"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/`${x}`", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].path must be one or more parts, each a slash and then :id or lowercase letters, digits and hyphens"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "private", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].access must be authenticated or public"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Lend a tool\\tfor days, as C:\\\\tools says: \\u0085é\\u007f.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Lend a tool\\tfor days, as C:\\\\tools says: \\u0085é\\u007f.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]}]}} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Lend. */ evil(); /*", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].summary must be text with no line break and no */"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Lend.\\revil()", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].summary must be text with no line break and no */"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": 7, "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].summary must be text with no line break and no */"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": "lead", "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].roles must be a list of role names: lowercase letters, digits and underscores, starting with a letter"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["Lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].roles must be a list of role names: lowercase letters, digits and underscores, starting with a letter"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead", "teamLead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].roles must be a list of role names: lowercase letters, digits and underscores, starting with a letter"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": {}, "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].query must be a list"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].query[1] has the name of an earlier field"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}, {"name": "q", "type": {"kind": "scalar", "scalar": "text"}, "optional": true}], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].query[1] must be optional and a whole number or a link, which never holds null"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].query[0] must be optional and a whole number or a link, which never holds null"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true, "nullable": true}], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].query[0] must be optional and a whole number or a link, which never holds null"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}], "input": "days", "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].input must be a list"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].input must be a list"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200.5, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].status must be a whole number from 100 to 599"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 99, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].status must be a whole number from 100 to 599"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": "200", "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].status must be a whole number from 100 to 599"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reasons": ["lent"]} | {"ok": false, "error": "calls[0].reply must be an object"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": "lent"} | {"ok": false, "error": "calls[0].reasons must be a list of names in camel case"} |
        | {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["Lent"]} | {"ok": false, "error": "calls[0].reasons must be a list of names in camel case"} |

  @id:contract-read-reply
  Rule: A contract reply at a path P, with the names of the contract's records, is read from an object by its kind: "record" or "page", with an entity that names one of the contract's records; and "fields", with fields read as contract fields at P and ".fields", with those names; the reply has its kind and that entity or those fields only; the first that is wrong fails it: P and " must be an object", P and ".entity must name one of the contract's records", the error of its fields, or, for any other kind, P and ".kind must be record, page or fields"

    Scenario Outline: reading a reply
      When a contract is read from {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "peek", "method": "GET", "path": "/tools/:id/peek", "access": "public", "summary": "Peek.", "query": [], "input": [], "status": 200, "reply": <reply>, "reasons": []}]}
      Then reading gives <result>

      Examples:
        | reply | result |
        | {"kind": "record", "entity": "Tool", "fields": []} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "peek", "method": "GET", "path": "/tools/:id/peek", "access": "public", "summary": "Peek.", "query": [], "input": [], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": []}]}} |
        | {"kind": "page", "entity": "Tool"} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "peek", "method": "GET", "path": "/tools/:id/peek", "access": "public", "summary": "Peek.", "query": [], "input": [], "status": 200, "reply": {"kind": "page", "entity": "Tool"}, "reasons": []}]}} |
        | {"kind": "fields", "fields": [{"name": "tool", "type": {"kind": "record", "entity": "Tool"}}, {"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}]} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "peek", "method": "GET", "path": "/tools/:id/peek", "access": "public", "summary": "Peek.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": [{"name": "tool", "type": {"kind": "record", "entity": "Tool"}}, {"name": "ok", "type": {"kind": "scalar", "scalar": "bool"}}]}, "reasons": []}]}} |
        | {"kind": "fields", "fields": []} | {"ok": true, "value": {"service": "tools", "records": [{"name": "Tool", "fields": []}], "calls": [{"group": "tools", "name": "peek", "method": "GET", "path": "/tools/:id/peek", "access": "public", "summary": "Peek.", "query": [], "input": [], "status": 200, "reply": {"kind": "fields", "fields": []}, "reasons": []}]}} |
        | "Tool" | {"ok": false, "error": "calls[0].reply must be an object"} |
        | {"kind": "page", "entity": "Ghost"} | {"ok": false, "error": "calls[0].reply.entity must name one of the contract's records"} |
        | {"kind": "record"} | {"ok": false, "error": "calls[0].reply.entity must name one of the contract's records"} |
        | {"kind": "list", "entity": "Tool"} | {"ok": false, "error": "calls[0].reply.kind must be record, page or fields"} |
        | {"kind": "fields"} | {"ok": false, "error": "calls[0].reply.fields must be a list"} |
        | {"kind": "fields", "fields": [{"name": "ok", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "ok", "type": {"kind": "scalar", "scalar": "int"}}]} | {"ok": false, "error": "calls[0].reply.fields[1] has the name of an earlier field"} |

  @id:client-command
  Rule: Running the client command with a contract file and a client file, when either is empty text, writes through the shell port the line "pickle: pickle client needs --from, a service's contract.json, and --to, the file to write the client to" and exits with 1; otherwise it reads the file at the absolute path the shell port gives for the contract file; when there is no such file, it writes the line "pickle: there is no file " and that path, and exits with 1; when the data port refuses the file's text as JSON, the line "pickle: ", that path, " is not JSON: " and the error, and exits with 1; when the JSON is an object with the key "library", the line "pickle: ", that path, " is a library's contract; a library is imported, not called, so it has no client", and exits with 1; when reading a client contract from its JSON fails, the line "pickle: ", that path, " is not a contract pickle can read: " and the error, and exits with 1; when the contract has no calls, the line "pickle: ", that path, " has no calls, so there is nothing for a client to call", and exits with 1; otherwise it writes the client file of the contract to the absolute path the shell port gives for the client file, then the line "wrote ", that path, ": ", the number of calls and " call", or " calls" when the number is not 1, and exits with 0; it writes no other file, and none when it exits with 1

    Scenario: writing a client
      Given the shell gives "/p/contract.json" as the absolute path of "contract.json"
      And the shell gives "/w/src/client.ts" as the absolute path of "../web/src/client.ts"
      And the file "/p/contract.json" holds:
        """
        {"service": "tools", "money": "whole cents", "routes": [],
         "records": [{"name": "Tool", "fields": [{"name": "id", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "status", "type": {"kind": "state", "states": ["idle", "lent"]}}]}],
         "calls": [{"group": "tools", "name": "list", "method": "GET", "path": "/tools", "access": "public", "summary": "List Tool records.", "query": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}, "optional": true}], "input": [], "status": 200, "reply": {"kind": "page", "entity": "Tool"}, "reasons": []},
                   {"group": "tools", "name": "lend", "method": "POST", "path": "/tools/:id/lend", "access": "authenticated", "summary": "Operation lend on one Tool.", "roles": ["lead"], "query": [], "input": [{"name": "days", "type": {"kind": "scalar", "scalar": "int"}}], "status": 200, "reply": {"kind": "record", "entity": "Tool"}, "reasons": ["lent"]}]}
        """
      When the command line is run with "client --from contract.json --to ../web/src/client.ts"
      Then it exits with 0
      And only the file "/w/src/client.ts" was written, holding the client file of the client contract read from the file "/p/contract.json"
      And the shell was given these texts to write, in order:
        """
        ["wrote /w/src/client.ts: 2 calls\n"]
        """

    Scenario: a client of one call
      Given the shell gives "/p/contract.json" as the absolute path of "contract.json"
      And the shell gives "/p/client.ts" as the absolute path of "client.ts"
      And the file "/p/contract.json" holds:
        """
        {"service": "hello", "records": [], "calls": [{"group": "operations", "name": "greet", "method": "POST", "path": "/operations/greet", "access": "public", "summary": "Operation greet.", "query": [], "input": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "status": 200, "reply": {"kind": "fields", "fields": [{"name": "message", "type": {"kind": "scalar", "scalar": "text"}}]}, "reasons": []}]}
        """
      When the command line is run with "client --from contract.json --to client.ts"
      Then it exits with 0
      And only the file "/p/client.ts" was written, holding the client file of the client contract read from the file "/p/contract.json"
      And the shell was given these texts to write, in order:
        """
        ["wrote /p/client.ts: 1 call\n"]
        """

    Scenario Outline: a command line without both files
      When the command line is run with "<line>"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["pickle: pickle client needs --from, a service's contract.json, and --to, the file to write the client to\n"]
        """

      Examples:
        | line                          |
        | client                        |
        | client --from contract.json   |
        | client --to client.ts         |

    Scenario: no contract file
      Given the shell gives "/p/contract.json" as the absolute path of "contract.json"
      And the shell gives "/p/client.ts" as the absolute path of "client.ts"
      And there is no file "/p/contract.json"
      When the command line is run with "client --from contract.json --to client.ts"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["pickle: there is no file /p/contract.json\n"]
        """

    Scenario: a contract file that is not JSON
      Given the shell gives "/p/contract.json" as the absolute path of "contract.json"
      And the shell gives "/p/client.ts" as the absolute path of "client.ts"
      And the file "/p/contract.json" holds this text, which the data port refuses as JSON with "Unexpected end of JSON input":
        """
        {"service": "tools",
        """
      When the command line is run with "client --from contract.json --to client.ts"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["pickle: /p/contract.json is not JSON: Unexpected end of JSON input\n"]
        """

    Scenario Outline: a file that is not a contract pickle can read, has no calls, or is a library's
      Given the shell gives "/p/contract.json" as the absolute path of "contract.json"
      And the shell gives "/p/client.ts" as the absolute path of "client.ts"
      And the file "/p/contract.json" holds:
        """
        <contract>
        """
      When the command line is run with "client --from contract.json --to client.ts"
      Then it exits with 1
      And no file was written
      And the shell was given these texts to write, in order:
        """
        ["<line>\n"]
        """

      Examples:
        | contract | line |
        | {"service": "tools", "money": "whole cents", "routes": []} | pickle: /p/contract.json is not a contract pickle can read: the contract has no records or calls; build the service again with this pickle, which writes them |
        | {"service": "tools", "records": [], "calls": [{"group": "Tools"}]} | pickle: /p/contract.json is not a contract pickle can read: calls[0].group must be a name in camel case |
        | {"service": "tick", "records": [], "calls": []} | pickle: /p/contract.json has no calls, so there is nothing for a client to call |
        | {"library": "notes", "money": "whole cents", "functions": [], "types": [], "ports": []} | pickle: /p/contract.json is a library's contract; a library is imported, not called, so it has no client |
