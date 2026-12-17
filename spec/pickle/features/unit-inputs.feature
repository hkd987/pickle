Feature: What each unit is written from
  The model writes a function's body from its signature and rules, and from the functions it may
  call, each with the rules that say what it does. It writes a feature's step definitions only
  for features with scenarios, against the testing surface of the runtime the build ships: the JSON
  types and the testing module, without their imports.

  Shapes, rules, trees and lists are written as JSON. A rule given by its id is a rule of
  features/reading.feature. Unless a scenario says otherwise, the shape has the operation rename
  and these functions: readShape uses readEntity, readJob and readOwned; readEntity uses nothing;
  readJob uses readEntity; and the rules are entity-names, entity-fields, job-each and shape-keys,
  whose trees name readEntity, readEntity, readJob and readShape.

  Background:
    Given this shape:
      """
      {
        "entities": [{"name": "Todo", "fields": [{"name": "title", "type": {"kind": "scalar", "scalar": "text"}}], "access": "authenticated"}],
        "machines": [],
        "operations": [{"kind": "operation", "name": "rename", "on": "Todo", "input": [], "changes": ["title"], "output": [], "access": "authenticated"}],
        "functions": [
          {"kind": "function", "name": "readShape", "params": [{"name": "value", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": ["readEntity", "readJob", "readOwned"], "internal": false},
          {"kind": "function", "name": "readEntity", "params": [{"name": "value", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": [], "internal": true},
          {"kind": "function", "name": "readJob", "params": [{"name": "value", "type": {"kind": "json"}}], "output": {"kind": "json"}, "uses": ["readEntity"], "internal": true}
        ],
        "types": []
      }
      """
    And the rules entity-names, entity-fields, job-each and shape-keys, with these trees:
      """
      [
        {"rule": "entity-names", "operation": "readEntity", "assumes": []},
        {"rule": "entity-fields", "operation": "readEntity", "assumes": []},
        {"rule": "job-each", "operation": "readJob", "assumes": []},
        {"rule": "shape-keys", "operation": "readShape", "assumes": []}
      ]
      """

  @id:helpers
  Rule: An operation has no helpers; a function's helpers are the shape's functions it uses, in the order it lists them, each the first function with that name and the rules whose trees name it, in order, and a name the shape has no function for is left out

    Scenario: a function that uses two functions and one the shape lacks
      When the helpers of the function readShape are found
      Then the helpers are readEntity with the rules ["entity-names", "entity-fields"] and readJob with the rules ["job-each"]

    Scenario: a function that uses nothing
      When the helpers of the function readEntity are found
      Then there are no helpers

    Scenario: an operation
      When the helpers of the operation rename are found
      Then there are no helpers

    Scenario: a helper no rule is about
      When the helpers of the function readJob are found, with no rule trees
      Then the helpers are readEntity with the rules []

  @id:tested-features
  Rule: The features that need step definitions are those with a scenario, outside a rule or in one, in order

    Scenario: features with and without scenarios
      When these features are sorted for step definitions:
        """
        [
          {"file": "features/a.feature", "name": "A", "source": "", "background": [], "rules": [], "scenarios": [{"name": "s", "line": 3, "steps": [], "examples": []}]},
          {"file": "features/b.feature", "name": "B", "source": "", "background": [], "scenarios": [], "rules": [{"id": "r", "text": "r", "assumes": [], "level": "standard", "feature": "features/b.feature", "location": {"file": "features/b.feature", "line": 2}, "scenarios": []}]},
          {"file": "features/c.feature", "name": "C", "source": "", "background": [], "scenarios": [], "rules": [
            {"id": "s", "text": "s", "assumes": [], "level": "standard", "feature": "features/c.feature", "location": {"file": "features/c.feature", "line": 2}, "scenarios": []},
            {"id": "t", "text": "t", "assumes": [], "level": "standard", "feature": "features/c.feature", "location": {"file": "features/c.feature", "line": 5}, "scenarios": [{"name": "u", "line": 6, "steps": [], "examples": []}]}
          ]},
          {"file": "features/d.feature", "name": "D", "source": "", "background": [], "scenarios": [], "rules": []}
        ]
        """
      Then the features that need step definitions are ["features/a.feature", "features/c.feature"]

  @id:testing-api
  Rule: The testing surface is the JSON module's text without its lines that begin with "import", with the white space at its start and end left off, then a blank line, then the testing module's text without its lines that begin with "import", with the white space at its start and end left off

    Scenario: two modules with imports
      When the testing surface is made from this JSON module:
        """
        // JSON values.
        export type Json = null | boolean | number | string;
        """
      And this testing module:
        """
        import type { Json } from './json.ts';
        import { ok } from './result.ts';

        /** What a step is given. */
        export interface World {
          readonly last?: Json;
        }

        """
      Then the testing surface is:
        """
        // JSON values.
        export type Json = null | boolean | number | string;

        /** What a step is given. */
        export interface World {
          readonly last?: Json;
        }
        """

    Scenario: a line that holds an import further in is kept
      When the testing surface is made from this JSON module:
        """
        import x from 'y';
        export const a = 'import b';
          import c from 'd';
        """
      And this testing module:
        """
        export const e = 1;
        """
      Then the testing surface is:
        """
        export const a = 'import b';
          import c from 'd';

        export const e = 1;
        """
