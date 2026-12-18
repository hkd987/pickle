Feature: Assigning tasks
  A task is always assigned to one member of the team, and is handed to another as work moves
  around. The member is a link: the service refuses a member that does not exist before any of
  these rules run, so they only decide whether the task changes hands.

  @id:assign-unfinished-task
  Rule: Assigning a task that is not done gives it to the member named

    Scenario: a task still to do
      Given a task to do, assigned to "Ada"
      When it is assigned to "Bo"
      Then its assignee is "Bo"

    Scenario: a task in progress
      Given a task in progress, assigned to "Ada"
      When it is assigned to "Bo"
      Then its assignee is "Bo"

    Scenario: assigning a task to the member who has it
      Given a task to do, assigned to "Ada"
      When it is assigned to "Ada"
      Then its assignee is "Ada"

  @id:done-task-refused
  Rule: Assigning a task that is done is refused as task done, and the task stays with the member who did it

    Scenario: a done task
      Given a done task, assigned to "Ada"
      When it is assigned to "Bo"
      Then the assignment is refused because the task is done
      And its assignee is "Ada"
