Feature: Moving tasks between projects
  A task belongs to one project, and moves to another while nobody has started it. The project is
  a link: the service refuses a project that does not exist before any of these rules run. move
  reads that project (reads: [to] in the shape file), so these rules see its status, and the task
  never moves into an archived project. Only a lead moves tasks: the shape file's allow says so,
  and the service refuses anyone else before it looks at the task.

  @id:move-task-to-do
  Rule: Moving a task that is still to do into an active project puts it in that project

    Scenario: a task still to do
      Given a task to do in the project "Launch"
      When it is moved to the project "Website"
      Then it is in the project "Website"

  @id:started-task-refused
  Rule: Moving a task that is in progress or done is refused as task started, whatever project it is moved to, and the task stays in its project

    Scenario: a task in progress
      Given a task in progress in the project "Launch"
      When it is moved to the project "Website"
      Then the move is refused because the task has started
      And it is in the project "Launch"

    Scenario: a done task
      Given a done task in the project "Launch"
      When it is moved to the project "Website"
      Then the move is refused because the task has started
      And it is in the project "Launch"

    Scenario: a task in progress, moved to an archived project
      Given a task in progress in the project "Launch"
      And an archived project "Old site"
      When it is moved to the project "Old site"
      Then the move is refused because the task has started
      And it is in the project "Launch"

  @id:archived-project-move-refused
  Rule: Moving a task that is still to do into an archived project is refused as project archived, and the task stays in its project

    Scenario: an archived project
      Given a task to do in the project "Launch"
      And an archived project "Old site"
      When it is moved to the project "Old site"
      Then the move is refused because the project is archived
      And it is in the project "Launch"

  @id:only-a-lead-moves
  Rule: Moving a task needs the role lead: the service refuses a caller who is not a lead before the move is considered, and the task stays in its project

    Scenario: a member who is not a lead
      Given a task to do in the project "Launch"
      When a member who is not a lead moves it to the project "Website"
      Then the move is refused because it needs the role lead
      And it is in the project "Launch"
