Feature: Running the gates
  A build writes the app into its folder and runs every gate over it: the type check, the lints,
  the property checks and the scenarios. A file the gates send back to the model is kept, with its
  failures, so a person can read why.

  These workflows reach files only through the fs port, check code through the code port, run
  checks through the tests port, and get the runtime library and built-in profiles through the
  library port. A path is a folder and a path in it, joined as paths are joined.

  In these scenarios the project's folder is "/p" and the app's folder "/p/.pickle/build/app". A
  path holds a file only when a step gives it one, a folder lists no files unless a step lists
  them, and every lint finds nothing unless a step says what it finds.

  @id:library-files
  Rule: A build's library files are the files the library port gives for the runtime library, asked first, the profile's files, and the UI library's files, which are none for a library, which asks for none, and for a service the files the library port gives for the UI library, asked last, once the profile's files are got; the profile's files are none for a library, which has no profile and asks for none; for a service with a built-in profile, the files the library port gives for the profile's name, or, when it gives nothing, the reason 'There is no built-in profile named "', the name and '".'; for a service whose profile is a folder in the project, the files the fs port lists in the project's folder joined with the profile's path for the pattern "**/*.ts", in the order listed, leaving out each whose path ends in ".test.ts", each with its path as listed and the text reading the folder joined with that path answers, or empty text when it answers nothing; or, when the folder lists no files at all, the reason "The profile folder ", the profile's path, " has no TypeScript files."

    Background:
      Given the library port gives these runtime files:
        """
        [{"path": "json.ts", "content": "export type Json = unknown;\n"}, {"path": "testing.ts", "content": "export interface World {}\n"}]
        """

    Scenario: a library carries the runtime alone
      Given pickle.json, decoded, is a library's:
        """
        {"schemaVersion": 1, "name": "notes", "kind": "library", "features": ["features/**/*.feature"], "shape": "shape.yaml",
         "profile": {"kind": "builtin", "name": "bun-service"}, "adapters": [], "settings": [], "subjectWords": [],
         "build": {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]}}
        """
      When the library files are got
      Then the library files are:
        """
        {"runtime": [{"path": "json.ts", "content": "export type Json = unknown;\n"}, {"path": "testing.ts", "content": "export interface World {}\n"}], "profile": [], "ui": []}
        """
      And the library port was asked for no profile
      And the library port was asked for no UI library

    Scenario: a service with a built-in profile
      Given pickle.json, decoded, is a service's with the built-in profile "bun-service"
      And the library port gives these files for the profile "bun-service":
        """
        [{"path": "main.ts", "content": "start();\n"}]
        """
      And the library port gives these UI library files:
        """
        [{"path": "index.ts", "content": "export {};\n"}, {"path": "plain.ts", "content": "draw();\n"}]
        """
      When the library files are got
      Then the library files are:
        """
        {"runtime": [{"path": "json.ts", "content": "export type Json = unknown;\n"}, {"path": "testing.ts", "content": "export interface World {}\n"}], "profile": [{"path": "main.ts", "content": "start();\n"}], "ui": [{"path": "index.ts", "content": "export {};\n"}, {"path": "plain.ts", "content": "draw();\n"}]}
        """

    Scenario: a built-in profile pickle does not have
      Given pickle.json, decoded, is a service's with the built-in profile "deno-service"
      When the library files are got
      Then the library files are refused with:
        """
        There is no built-in profile named "deno-service".
        """
      And the library port was asked for no UI library

    Scenario: a profile in a folder of the project
      Given pickle.json, decoded, is a service's with its profile in the folder "profile"
      And the folder "/p/profile" lists these files for "**/*.ts":
        """
        ["main.ts", "main.test.ts", "lib/store.ts", "lib/gone.ts"]
        """
      And the file "/p/profile/main.ts" holds "start();"
      And the file "/p/profile/lib/store.ts" holds "export const store = 1;"
      When the library files are got
      Then the library files' profile is:
        """
        [{"path": "main.ts", "content": "start();"}, {"path": "lib/store.ts", "content": "export const store = 1;"}, {"path": "lib/gone.ts", "content": ""}]
        """
      And the files read are:
        """
        ["/p/profile/main.ts", "/p/profile/lib/store.ts", "/p/profile/lib/gone.ts"]
        """

    Scenario: a profile folder with no TypeScript files
      Given pickle.json, decoded, is a service's with its profile in the folder "profile"
      When the library files are got
      Then the library files are refused with:
        """
        The profile folder profile has no TypeScript files.
        """

  @id:write-app
  Rule: Writing an app into its folder first removes the folder, then writes each generated file at the folder joined with its path, then each of the project's own adapter files at the folder joined with "src/adapters" and its path, then each runtime file at the folder joined with "lib/runtime" and its path, then each profile file at the folder joined with "lib/profile" and its path, then each UI library file at the folder joined with "lib/ui" and its path, each with its content, all in order; it answers how many files it wrote

    Scenario: writing an app with its library and adapters
      When the app is written with these generated files, the adapter file "logger.ts" holding "log();", the runtime file "json.ts" holding "json();", the profile file "main.ts" holding "start();" and the UI library file "plain.ts" holding "draw();":
        """
        [{"path": "src/types/index.ts", "content": "types();", "origin": "template"}, {"path": "src/logic/double.ts", "content": "double();", "origin": "model"}]
        """
      Then 6 files were written
      And the folder "/p/.pickle/build/app" was removed first
      And these files were written, in order:
        """
        [["/p/.pickle/build/app/src/types/index.ts", "types();"],
         ["/p/.pickle/build/app/src/logic/double.ts", "double();"],
         ["/p/.pickle/build/app/src/adapters/logger.ts", "log();"],
         ["/p/.pickle/build/app/lib/runtime/json.ts", "json();"],
         ["/p/.pickle/build/app/lib/profile/main.ts", "start();"],
         ["/p/.pickle/build/app/lib/ui/plain.ts", "draw();"]]
        """

  @id:run-gates
  Rule: Running the gates over an app's folder, for its generated files, its steps units, the shape and the app's kind, gives its diagnostics: those of the type check of the folder, then, for each generated file in order, the workflow lint's when its path is the logic file of one of the shape's functions whose ports are given, even as an empty list, otherwise the logic lint's when its path starts with "src/logic/", the steps lint's when it starts with "test/steps/", and none otherwise, each lint given the file's path and content; its property results: when any generated file's path starts with "test/checks/", those the test runner gives for the folder and those paths, in order, and otherwise none, with nothing run; its scenario results: when any steps unit has a source, those the test runner gives for the folder, for each such unit, in order, the feature file's path for its feature's file and the steps file's path for its feature's file, never its name, and for the kind, and otherwise none, with nothing run; and its harness failures: "Property checks: " and the test runner's reason when the property checks give one, then "Scenarios: " and its reason when the scenarios give one; checks that give a reason give no results

    Background:
      Given the shape's functions are double; noteCount, whose ports are files; and tidy, whose ports are given as an empty list
      And the steps unit of the feature "features/double.feature", named "Doubling", has a source, and that of the feature "features/notes.feature", named "Notes", has none

    Scenario: every gate, in order
      Given these generated files:
        """
        [{"path": "src/types/index.ts", "content": "types", "origin": "template"},
         {"path": "src/logic/double.ts", "content": "double", "origin": "model"},
         {"path": "src/logic/note-count.ts", "content": "count", "origin": "model"},
         {"path": "src/logic/tidy.ts", "content": "tidy", "origin": "model"},
         {"path": "test/steps/double.steps.ts", "content": "steps", "origin": "model"},
         {"path": "test/checks/double-it.check.ts", "content": "check", "origin": "template"}]
        """
      And the type check finds:
        """
        [{"file": "src/main.ts", "line": 3, "message": "Cannot find name 'x'."}]
        """
      And the logic lint finds this in "src/logic/double.ts":
        """
        [{"file": "src/logic/double.ts", "line": 1, "message": "no await in logic"}]
        """
      And the workflow lint finds this in "src/logic/note-count.ts":
        """
        [{"file": "src/logic/note-count.ts", "line": 2, "message": "no fetch"}]
        """
      And the workflow lint finds this in "src/logic/tidy.ts":
        """
        [{"file": "src/logic/tidy.ts", "line": 5, "message": "no process"}]
        """
      And the steps lint finds this in "test/steps/double.steps.ts":
        """
        [{"file": "test/steps/double.steps.ts", "line": 4, "message": "no node:fs"}]
        """
      And the test runner's property checks give:
        """
        [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 200}]
        """
      And the test runner's scenarios give:
        """
        [{"feature": "features/double.feature", "scenario": "doubling two", "line": 6, "status": "passed"}]
        """
      When the gates are run for a library
      Then the gate run is:
        """
        {"diagnostics": [{"file": "src/main.ts", "line": 3, "message": "Cannot find name 'x'."},
                         {"file": "src/logic/double.ts", "line": 1, "message": "no await in logic"},
                         {"file": "src/logic/note-count.ts", "line": 2, "message": "no fetch"},
                         {"file": "src/logic/tidy.ts", "line": 5, "message": "no process"},
                         {"file": "test/steps/double.steps.ts", "line": 4, "message": "no node:fs"}],
         "properties": [{"rule": "double-it", "operation": "double", "status": "passed", "runs": 200}],
         "scenarios": [{"feature": "features/double.feature", "scenario": "doubling two", "line": 6, "status": "passed"}],
         "harness": []}
        """
      And the type check was of "/p/.pickle/build/app"
      And the property checks were run in "/p/.pickle/build/app" for ["test/checks/double-it.check.ts"]
      And the scenarios were run in "/p/.pickle/build/app" for a library and these features:
        """
        [{"feature": "features/double.feature", "steps": "test/steps/double.steps.ts"}]
        """

    Scenario: the steps file of a feature kept in a folder named features
      Given these generated files:
        """
        [{"path": "test/steps/features-notes.steps.ts", "content": "steps", "origin": "model"}]
        """
      And the steps unit of the feature "features/features/notes.feature", named "Notes", has a source, and no other steps unit has one
      And the test runner's scenarios give:
        """
        []
        """
      When the gates are run for a library
      Then the scenarios were run in "/p/.pickle/build/app" for a library and these features:
        """
        [{"feature": "features/features/notes.feature", "steps": "test/steps/features-notes.steps.ts"}]
        """

    Scenario: no checks and no step definitions
      Given these generated files:
        """
        [{"path": "src/logic/double.ts", "content": "double", "origin": "model"}]
        """
      And no steps unit has a source
      When the gates are run for a library
      Then the gate run is:
        """
        {"diagnostics": [], "properties": [], "scenarios": [], "harness": []}
        """
      And the test runner was asked nothing

    Scenario: a test runner that cannot run
      Given these generated files:
        """
        [{"path": "test/checks/double-it.check.ts", "content": "check", "origin": "template"}]
        """
      And the test runner's property checks give the reason "bun test exited with 1"
      And the test runner's scenarios give the reason "the app did not start"
      When the gates are run for a service
      Then the gate run is:
        """
        {"diagnostics": [], "properties": [], "scenarios": [], "harness": ["Property checks: bun test exited with 1", "Scenarios: the app did not start"]}
        """

  @id:keep-rejected
  Rule: Keeping a rejected file, for the rejected folder, a round counted from 0, the generated files, a path and failures, writes into the rejected folder joined with "round-" and the round plus 1: first the generated file with that path, at its path with its content, when there is one; then, at that path followed by ".failures.txt", the failures joined by two line breaks and followed by one; it answers whether there was a generated file with that path

    Scenario: keeping a body the gates rejected
      When the file "src/logic/double.ts" is kept for round 0 with the failures ["doubling two: expected 4, got 5", "Cannot find name 'x'."], among these generated files:
        """
        [{"path": "src/logic/double.ts", "content": "return n + 1;", "origin": "model"}]
        """
      Then it answers that the file was there
      And these files were written, in order:
        """
        [["/p/.pickle/build/rejected/round-1/src/logic/double.ts", "return n + 1;"],
         ["/p/.pickle/build/rejected/round-1/src/logic/double.ts.failures.txt", "doubling two: expected 4, got 5\n\nCannot find name 'x'.\n"]]
        """

    Scenario: keeping step definitions that were never written
      When the file "test/steps/double.steps.ts" is kept for round 2 with the failures ["no step definitions"], among no generated files
      Then it answers that the file was not there
      And these files were written, in order:
        """
        [["/p/.pickle/build/rejected/round-3/test/steps/double.steps.ts.failures.txt", "no step definitions\n"]]
        """
