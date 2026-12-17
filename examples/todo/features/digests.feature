Feature: A digest of the todos
  Every minute the service makes a digest that says how many todos are open, done and archived. The
  job "countTodos" in the shape file starts each digest with every count at 0 and tallies every todo
  into it, one at a time; this rule says what tallying one todo does.

  @id:tally-by-status
  Rule: A digest tallies a todo by adding one to its count for the todo's status, and leaves its other two counts as they were
    Assumes: the digest's open count is from 0 to 999,999,999,999,998
    Assumes: the digest's done count is from 0 to 999,999,999,999,998
    Assumes: the digest's archived count is from 0 to 999,999,999,999,998

    Scenario: an open todo
      Given a digest with 0 open, 0 done and 0 archived
      When it tallies an open todo
      Then it has 1 open, 0 done and 0 archived

    Scenario: a done todo
      Given a digest with 2 open, 3 done and 4 archived
      When it tallies a done todo
      Then it has 2 open, 4 done and 4 archived

    Scenario: an archived todo
      Given a digest with 2 open, 3 done and 4 archived
      When it tallies an archived todo
      Then it has 2 open, 3 done and 5 archived
