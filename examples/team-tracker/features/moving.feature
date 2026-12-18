Feature: Moving tasks between projects
  A task belongs to one project, and moves to another while nobody has started it. The project is
  a link: the service refuses a project that does not exist before any of these rules run.

  @id:move-task-to-do
  Rule: Moving a task that is still to do puts it in the project named

    Scenario: a task still to do
      Given a task to do in the project "Launch"
      When it is moved to the project "Website"
      Then it is in the project "Website"

  @id:started-task-stays
  Rule: A task that is in progress or done stays in its project when it is moved

    Scenario: a task in progress
      Given a task in progress in the project "Launch"
      When it is moved to the project "Website"
      Then it is in the project "Launch"

    Scenario: a done task
      Given a done task in the project "Launch"
      When it is moved to the project "Website"
      Then it is in the project "Launch"
