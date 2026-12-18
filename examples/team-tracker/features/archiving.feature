Feature: Archiving projects
  A project is active while the team works on it and archived once it is finished. Only archiving
  and reopening change a project's status: the shape file closes Project.status, so the service
  has no route that sets it directly, and these rules hold for every project that changes.

  @id:archive-active-project
  Rule: Archiving an active project makes it archived

    Scenario: an active project
      Given an active project
      When the project is archived
      Then its status is archived

  @id:archived-project-refused
  Rule: Archiving a project that is already archived is refused as already archived, and the project stays archived

    Scenario: a project archived before
      Given an archived project
      When the project is archived
      Then archiving is refused because the project is already archived
      And its status is archived

  @id:reopen-archived-project
  Rule: Reopening an archived project makes it active again

    Scenario: an archived project
      Given an archived project
      When the project is reopened
      Then its status is active

  @id:active-project-refused
  Rule: Reopening a project that is active is refused as not archived, and the project stays active

    Scenario: a project still active
      Given an active project
      When the project is reopened
      Then reopening is refused because the project is not archived
      And its status is active
