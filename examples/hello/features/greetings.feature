Feature: Greetings
  A visitor asks the service to greet them by name.

  @id:greeting-names-the-visitor
  Rule: A greeting is "Hello, ", the visitor's name and "!"

    Scenario: greeting a visitor
      When a visitor named "Ada" asks for a greeting
      Then the message is "Hello, Ada!"

    Scenario: a name of two words
      When a visitor named "Grace Hopper" asks for a greeting
      Then the message is "Hello, Grace Hopper!"
