Feature: Archiving finished todos
  Every night the service archives the todos that are done, so the list shows what is left to do.
  The job "archiveFinished" in the shape file says when that happens and which todos it reads;
  these rules say what archiving one todo does.

  @id:archive-done-todo
  Rule: Archiving a done todo makes it archived, and keeps its title

    Scenario: a done todo
      Given a done todo titled "File taxes"
      When it is archived
      Then its status is archived
      And its title is "File taxes"

  @id:archive-leaves-unfinished
  Rule: Archiving an open todo or an archived todo leaves it as it was

    Scenario: an open todo
      Given an open todo titled "Water plants"
      When it is archived
      Then its status is open
      And its title is "Water plants"

    Scenario: an archived todo
      Given an archived todo titled "Old plan"
      When it is archived
      Then its status is archived
      And its title is "Old plan"
