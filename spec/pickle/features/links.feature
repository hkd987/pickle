Feature: Links between entities
  A field whose type is an entity's name links to a record of that entity. It holds the record's
  id, an int, and before the service stores a link it checks, in the same transaction, that the id
  names a record the caller can see (docs/adr/0012-links-paging-roles-adopted-tables.md). These
  rules refuse the links whose promise the service could not keep, or that would show what they
  should not, and say why in plain words.

  A problem is an object with a severity, a code and a message; every problem here has the
  severity "error". Entities, operations, jobs and problems are written as JSON. A field type that
  links to the entity Project is written {"kind": "scalar", "scalar": "int", "link": "Project"}.
  An entity is owned when its owned is true.

  @id:link-to-owned
  Rule: For each entity that is not owned, in order, each of its fields that links to an owned entity, in order, is a link-to-owned problem with the message "Entity ", the entity's name, " links to ", the linked entity's name, " in its field ", the field's name, ", but ", the linked entity's name, " is owned and ", the entity's name, " is not: anyone could see which record it names."

    Scenario: links from entities that are not owned, to entities that are not owned, are fine
      When the links of these entities, operations and jobs are checked:
        """
        {"entities": [
          {"name": "Project", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
          {"name": "Task", "fields": [{"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}, {"name": "parent", "type": {"kind": "scalar", "scalar": "int", "link": "Task"}}], "access": "authenticated"}
         ],
         "operations": [], "jobs": []}
        """
      Then the problems are:
        """
        []
        """

    Scenario: only an entity that is owned may link to one that is owned
      When the links of these entities, operations and jobs are checked:
        """
        {"entities": [
          {"name": "Note", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "owned": true},
          {"name": "Pin", "fields": [{"name": "note", "type": {"kind": "scalar", "scalar": "int", "link": "Note"}}, {"name": "size", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated"},
          {"name": "Mark", "fields": [{"name": "note", "type": {"kind": "scalar", "scalar": "int", "link": "Note"}}], "access": "authenticated", "owned": true},
          {"name": "Board", "fields": [{"name": "first", "type": {"kind": "scalar", "scalar": "int", "link": "Note"}}, {"name": "pin", "type": {"kind": "scalar", "scalar": "int", "link": "Pin"}}, {"name": "last", "type": {"kind": "scalar", "scalar": "int", "link": "Mark"}}], "access": "public", "owned": false}
         ],
         "operations": [], "jobs": []}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "link-to-owned", "message": "Entity Pin links to Note in its field note, but Note is owned and Pin is not: anyone could see which record it names."}, {"severity": "error", "code": "link-to-owned", "message": "Entity Board links to Note in its field first, but Note is owned and Board is not: anyone could see which record it names."}, {"severity": "error", "code": "link-to-owned", "message": "Entity Board links to Mark in its field last, but Mark is owned and Board is not: anyone could see which record it names."}]
        """

  @id:link-filter-names
  Rule: For each entity, in order, each of its fields, in order, that is a link and is named limit or after is a filter-clash problem with the message "entities.", the entity's name, ".", the field's name, " is a link, so it would filter the list of ", the entity's name, ' records by name, but "', the field's name, '" is taken by paging; choose another name.'

    Scenario: a link may not be named for paging, but another field may
      When the links of these entities, operations and jobs are checked:
        """
        {"entities": [
          {"name": "Project", "fields": [{"name": "limit", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "after", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}], "access": "authenticated"},
          {"name": "Task", "fields": [{"name": "next", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}, {"name": "limit", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}], "access": "authenticated"}
         ],
         "operations": [], "jobs": []}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "filter-clash", "message": "entities.Project.after is a link, so it would filter the list of Project records by name, but \"after\" is taken by paging; choose another name."}, {"severity": "error", "code": "filter-clash", "message": "entities.Task.limit is a link, so it would filter the list of Task records by name, but \"limit\" is taken by paging; choose another name."}]
        """

  @id:link-off-record
  Rule: For each operation that acts on no entity, in order, each of its input fields that is a link, in order, is a link-off-record problem with the message "operations.", the operation's name, ".input.", the field's name, ' is a link, but the operation acts on no record, so nothing would check the link; add "on".'; a link in an operation's output, or in the input of an operation on an entity, is fine

    Scenario: only an operation on a record may take a link
      When the links of these entities, operations and jobs are checked:
        """
        {"entities": [
          {"name": "Member", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
          {"name": "Task", "fields": [{"name": "assignee", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "authenticated"}
         ],
         "operations": [
          {"kind": "operation", "name": "quote", "input": [{"name": "n", "type": {"kind": "scalar", "scalar": "int"}}, {"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}, {"name": "task", "type": {"kind": "scalar", "scalar": "int", "link": "Task"}}], "changes": [], "output": [{"name": "total", "type": {"kind": "scalar", "scalar": "money"}}], "access": "authenticated"},
          {"kind": "operation", "name": "assign", "on": "Task", "input": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "changes": ["assignee"], "output": [], "access": "authenticated"},
          {"kind": "operation", "name": "pick", "input": [], "changes": [], "output": [{"name": "member", "type": {"kind": "scalar", "scalar": "int", "link": "Member"}}], "access": "public"}
         ],
         "jobs": []}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "link-off-record", "message": "operations.quote.input.member is a link, but the operation acts on no record, so nothing would check the link; add \"on\"."}, {"severity": "error", "code": "link-off-record", "message": "operations.quote.input.task is a link, but the operation acts on no record, so nothing would check the link; add \"on\"."}]
        """

  @id:link-in-job
  Rule: For each job, in order: when the first entity named as its into has a field that is a link, a link-in-job problem with the message "jobs.", the job's name, " makes ", that entity's name, " records, which have links; a job cannot fill in a link."; then, when the first operation named as its run acts on an entity, each of its changes, in order, that names a field of that entity, the first field of that name, which is a link, is a link-in-job problem with the message "jobs.", the job's name, " runs ", the operation's name, , which changes the link ", the change, "; a job cannot check a link."; then, when the first operation named as its run has any reads, whether it acts on an entity or not and whatever its reads name, a link-in-job problem with the message "jobs.", the job's name, " runs ", the operation's name, ", which reads ", its reads separated by ", ", "; a job cannot read a linked record yet."; a job whose into or run names nothing declared has no link problems for it

    Scenario: a job may read records with links, but may neither make records with links, change a link, nor read a linked record
      When the links of these entities, operations and jobs are checked:
        """
        {"entities": [
          {"name": "Project", "fields": [{"name": "name", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"},
          {"name": "Task", "fields": [{"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}, {"name": "done", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "authenticated"},
          {"name": "Digest", "fields": [{"name": "count", "type": {"kind": "scalar", "scalar": "int"}}], "access": "authenticated"},
          {"name": "Notice", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "task", "type": {"kind": "scalar", "scalar": "int", "link": "Task"}}], "access": "authenticated"}
         ],
         "operations": [
          {"kind": "operation", "name": "tally", "on": "Digest", "input": [{"name": "done", "type": {"kind": "scalar", "scalar": "bool"}}], "changes": ["count"], "output": [], "access": "authenticated"},
          {"kind": "operation", "name": "finish", "on": "Task", "input": [], "changes": ["done"], "output": [], "access": "authenticated"},
          {"kind": "operation", "name": "announce", "on": "Notice", "input": [{"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}], "changes": ["text", "task"], "output": [], "access": "authenticated"},
          {"kind": "operation", "name": "shuffle", "on": "Task", "input": [], "changes": ["done", "project", "gone"], "output": [], "access": "authenticated"},
          {"kind": "operation", "name": "review", "on": "Task", "input": [], "changes": ["done"], "output": [], "reads": ["project"], "access": "authenticated"},
          {"kind": "operation", "name": "recheck", "on": "Notice", "input": [], "changes": ["text"], "output": [], "reads": ["task"], "access": "authenticated"},
          {"kind": "operation", "name": "relay", "on": "Digest", "input": [{"name": "project", "type": {"kind": "scalar", "scalar": "int", "link": "Project"}}], "changes": ["count"], "output": [], "reads": ["project"], "access": "authenticated"}
         ],
         "jobs": [
          {"name": "countDone", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "into": "Digest", "run": "tally"},
          {"name": "finishAll", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "run": "finish"},
          {"name": "announceDone", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "into": "Notice", "run": "announce"},
          {"name": "shuffleAll", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "run": "shuffle"},
          {"name": "lost", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "into": "Ghost", "run": "vanish"},
          {"name": "reviewAll", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "run": "review"},
          {"name": "recheckAll", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "into": "Notice", "run": "recheck"},
          {"name": "relayAll", "each": "Task", "trigger": {"kind": "enters", "field": "done", "state": "yes"}, "into": "Digest", "run": "relay"}
         ]}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "link-in-job", "message": "jobs.announceDone makes Notice records, which have links; a job cannot fill in a link."}, {"severity": "error", "code": "link-in-job", "message": "jobs.announceDone runs announce, which changes the link task; a job cannot check a link."}, {"severity": "error", "code": "link-in-job", "message": "jobs.shuffleAll runs shuffle, which changes the link project; a job cannot check a link."}, {"severity": "error", "code": "link-in-job", "message": "jobs.reviewAll runs review, which reads project; a job cannot read a linked record yet."}, {"severity": "error", "code": "link-in-job", "message": "jobs.recheckAll makes Notice records, which have links; a job cannot fill in a link."}, {"severity": "error", "code": "link-in-job", "message": "jobs.recheckAll runs recheck, which reads task; a job cannot read a linked record yet."}, {"severity": "error", "code": "link-in-job", "message": "jobs.relayAll runs relay, which reads project; a job cannot read a linked record yet."}]
        """

  @id:link-problems
  Rule: The link problems of a shape's entities, operations and jobs are its links to owned entities', its links named for paging, its operations' links off a record, and its jobs' links, in that order

    Scenario: every kind of link problem, in order
      When the links of these entities, operations and jobs are checked:
        """
        {"entities": [
          {"name": "Note", "fields": [{"name": "text", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated", "owned": true},
          {"name": "Notice", "fields": [{"name": "after", "type": {"kind": "scalar", "scalar": "int", "link": "Note"}}], "access": "authenticated"}
         ],
         "operations": [
          {"kind": "operation", "name": "post", "on": "Notice", "input": [], "changes": ["after"], "output": [], "access": "authenticated"},
          {"kind": "operation", "name": "peek", "input": [{"name": "note", "type": {"kind": "scalar", "scalar": "int", "link": "Note"}}], "changes": [], "output": [{"name": "seen", "type": {"kind": "scalar", "scalar": "bool"}}], "access": "authenticated"}
         ],
         "jobs": [
          {"name": "postAll", "each": "Note", "trigger": {"kind": "enters", "field": "text", "state": "x"}, "into": "Notice", "run": "post"}
         ]}
        """
      Then the problems are:
        """
        [{"severity": "error", "code": "link-to-owned", "message": "Entity Notice links to Note in its field after, but Note is owned and Notice is not: anyone could see which record it names."}, {"severity": "error", "code": "filter-clash", "message": "entities.Notice.after is a link, so it would filter the list of Notice records by name, but \"after\" is taken by paging; choose another name."}, {"severity": "error", "code": "link-off-record", "message": "operations.peek.input.note is a link, but the operation acts on no record, so nothing would check the link; add \"on\"."}, {"severity": "error", "code": "link-in-job", "message": "jobs.postAll makes Notice records, which have links; a job cannot fill in a link."}, {"severity": "error", "code": "link-in-job", "message": "jobs.postAll runs post, which changes the link after; a job cannot check a link."}]
        """
