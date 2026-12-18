Feature: Assigning tasks
  A task is always assigned to one member of the team, and is handed to another as work moves
  around. The member is a link: the service refuses a member that does not exist before any of
  these rules run, so they only decide whether the task changes hands. assign reads the task's
  project (reads: [project] in the shape file), so these rules can look at its status: work in an
  archived project stays where it is.

  @id:assign-unfinished-task
  Rule: Assigning a task that is not done, in an active project, gives it to the member named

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
  Rule: Assigning a task that is done is refused as task done, whatever its project, and the task stays with the member who did it

    Scenario: a done task
      Given a done task, assigned to "Ada"
      When it is assigned to "Bo"
      Then the assignment is refused because the task is done
      And its assignee is "Ada"

    Scenario: a done task in an archived project
      Given a done task in an archived project, assigned to "Ada"
      When it is assigned to "Bo"
      Then the assignment is refused because the task is done
      And its assignee is "Ada"

  @id:archived-project-assign-refused
  Rule: Assigning a task that is not done, in an archived project, is refused as project archived, and the task stays with its member

    Scenario: a task to do in an archived project
      Given a task to do in an archived project, assigned to "Ada"
      When it is assigned to "Bo"
      Then the assignment is refused because the project is archived
      And its assignee is "Ada"

    Scenario: a task in progress in an archived project
      Given a task in progress in an archived project, assigned to "Ada"
      When it is assigned to "Bo"
      Then the assignment is refused because the project is archived
      And its assignee is "Ada"
