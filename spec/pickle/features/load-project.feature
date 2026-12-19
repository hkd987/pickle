Feature: Loading a project
  Pickle loads a project before it checks or builds it. It reads pickle.json, the modules of the
  ports the project binds itself, the shape file and the feature files, and finds everything that
  is wrong with them on the way.

  Loading is a workflow. It reaches the project's folder only through the fs port, reads JSON and
  YAML through the data port, parses feature files through the gherkin port, and asks Leadline how
  to word each text of a feature file through the identity port. pickle's check command loads a project
  too: it asks the shell port for the folder's absolute path, checks the project's cache
  (features/sealed-cache.feature), and writes what it found through it. A path is the project's
  folder and the file's path in it, joined as paths are joined.

  In these scenarios the project's folder is "/p". A path holds a file only when a step gives it
  one, nothing exists unless a step says so, and a folder lists no files unless a step lists them.
  The data port reads a file's text as the JSON value it holds, unless a step says it refuses it;
  a shape file is written in JSON, which is also YAML. A problem located nowhere has no location.
  The cache holds no files unless a step gives it entries, and then the cache port lists them in
  order of their paths; the hash port gives the hash a step names for any text.

  Background:
    Given the project's folder is "/p"

  @id:project-config
  Rule: Loading a project reads pickle.json first, at the project's folder joined with "pickle.json"; when reading it answers nothing, loading stops with the one problem no-config, "There is no pickle.json here. Run pickle in the project's folder."; when the data port refuses its text as JSON, loading stops with the one problem bad-config, "pickle.json is not valid JSON: " and the data port's reason; when the JSON value is not a valid pickle.json, decoded with pickle's technology words, loading stops with a bad-config problem for each of the decoder's reasons, in order, "pickle.json: " and the reason; each of these problems is an error at line 1 of "pickle.json", and when loading stops it gives no project and has read nothing else

    Scenario: a folder with no pickle.json
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "no-config", "message": "There is no pickle.json here. Run pickle in the project's folder.", "location": {"file": "pickle.json", "line": 1}}]
        """
      And there is no project
      And the files read are:
        """
        ["/p/pickle.json"]
        """

    Scenario: pickle.json that is not JSON
      Given the file "/p/pickle.json" holds this text, which the data port refuses as JSON with "Unexpected token }":
        """
        {"name": }
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "bad-config", "message": "pickle.json is not valid JSON: Unexpected token }", "location": {"file": "pickle.json", "line": 1}}]
        """
      And there is no project
      And the files read are:
        """
        ["/p/pickle.json"]
        """

    Scenario: pickle.json with settings pickle refuses
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "Shop", "extra": true}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "bad-config", "message": "pickle.json: extra: unknown key", "location": {"file": "pickle.json", "line": 1}},
         {"severity": "error", "code": "bad-config", "message": "pickle.json: name: must be lowercase letters, digits and hyphens, starting with a letter", "location": {"file": "pickle.json", "line": 1}}]
        """
      And there is no project
      And the files read are:
        """
        ["/p/pickle.json"]
        """

  @id:project-adapters
  Rule: A project's own adapters are read from its pickle.json, decoded; when it names no port the project binds itself there are no files and no problems, and the file system is asked nothing; otherwise each port it names, in order, whose module does not exist, the project's folder joined with "adapters" and the port's name followed by ".ts", is a no-adapter problem, an error at line 1 of "pickle.json" with the message "pickle.json says the project binds ", the port, " itself, but adapters/", the port, ".ts is missing."; then the files are those the fs port lists in the project's folder joined with "adapters" for the pattern "**/*", in the order listed, each with its path as listed and the text that reading the project's folder joined with "adapters" and that path answers, leaving out a file whose reading answers nothing

    Background:
      Given pickle.json, decoded, is:
        """
        {"schemaVersion": 1, "name": "shop", "kind": "service", "features": ["features/**/*.feature"], "shape": "shape.yaml",
         "profile": {"kind": "builtin", "name": "bun-service"}, "adapters": ["logger", "auth"], "settings": [], "subjectWords": [],
         "build": {"repairRetries": 3, "model": "sonnet", "testModel": "sonnet", "propertyRuns": 200, "targets": ["bun-linux-x64"]}}
        """

    Scenario: a project that binds no port itself
      Given pickle.json names no port the project binds itself
      When the project's adapters are read
      Then the adapter files are:
        """
        []
        """
      And the problems are:
        """
        []
        """
      And the paths asked about are:
        """
        []
        """
      And no folder was listed

    Scenario: the adapters' modules and the files beside them
      Given the file "/p/adapters/logger.ts" exists
      And the file "/p/adapters/auth.ts" exists
      And the folder "/p/adapters" lists these files for "**/*":
        """
        ["auth.ts", "gone.ts", "lib/sign.ts", "logger.ts"]
        """
      And the file "/p/adapters/auth.ts" holds:
        """
        export const auth = 1;
        """
      And the file "/p/adapters/lib/sign.ts" holds:
        """
        export const sign = 2;
        """
      And the file "/p/adapters/logger.ts" holds:
        """
        export const logger = 3;
        """
      When the project's adapters are read
      Then the adapter files are:
        """
        [{"path": "auth.ts", "content": "export const auth = 1;"},
         {"path": "lib/sign.ts", "content": "export const sign = 2;"},
         {"path": "logger.ts", "content": "export const logger = 3;"}]
        """
      And the problems are:
        """
        []
        """
      And the paths asked about are:
        """
        ["/p/adapters/logger.ts", "/p/adapters/auth.ts"]
        """
      And the files read are:
        """
        ["/p/adapters/auth.ts", "/p/adapters/gone.ts", "/p/adapters/lib/sign.ts", "/p/adapters/logger.ts"]
        """

    Scenario: a module that is missing
      Given the file "/p/adapters/auth.ts" exists
      And the folder "/p/adapters" lists these files for "**/*":
        """
        ["auth.ts"]
        """
      And the file "/p/adapters/auth.ts" holds:
        """
        export const auth = 1;
        """
      When the project's adapters are read
      Then the problems are:
        """
        [{"severity": "error", "code": "no-adapter", "message": "pickle.json says the project binds logger itself, but adapters/logger.ts is missing.", "location": {"file": "pickle.json", "line": 1}}]
        """
      And the adapter files are:
        """
        [{"path": "auth.ts", "content": "export const auth = 1;"}]
        """

  @id:project-shape
  Rule: With a valid pickle.json, loading reads its own adapters, and then the shape file at the project's folder joined with the shape file's path in pickle.json; when reading it answers nothing, that is a no-shape problem with the message "The shape file ", its path, " is missing."; when the data port refuses its text as YAML, that is a bad-shape problem with the message its path, " is not valid YAML: " and the data port's reason; each of these is an error at line 1 of the shape file's path; otherwise the problems are those of reading the YAML value as a shape, followed, when that gives a shape, by that shape's problems for the kind of app pickle.json says, and then, when the YAML value is a mapping with a command, by the problems of reading that command as a command line for the shape and that kind of app, each at line 1 of the shape file's path unless it has a location of its own; the adapters' problems come first, then the shape's

    Scenario: a missing shape file
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "no-shape", "message": "The shape file shape.yaml is missing.", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """
      And there is no project
      And the files read are:
        """
        ["/p/pickle.json", "/p/shape.yaml"]
        """

    Scenario: a shape file in a folder of its own
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop", "shape": "spec/shape.yaml"}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "no-shape", "message": "The shape file spec/shape.yaml is missing.", "location": {"file": "spec/shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """
      And the files read are:
        """
        ["/p/pickle.json", "/p/spec/shape.yaml"]
        """

    Scenario: a shape file that is not YAML
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds this text, which the data port refuses as YAML with "unexpected end of the stream":
        """
        operations: [
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "bad-shape", "message": "shape.yaml is not valid YAML: unexpected end of the stream", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """

    Scenario: the shape's problems are located in the shape file
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"functions": {"Count": {"input": {"text": "text"}, "output": "int"}}}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "bad-name", "message": "Function Count \"Count\" must be written in camelCase, starting with a lowercase letter.", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """

    Scenario: a shape that does not fit the kind of app
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"functions": {"count": {"input": {"text": "text"}, "output": "int"}}}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "functions-in-service", "message": "Functions are built into libraries for now. Set \"kind\": \"library\" in pickle.json, or remove \"functions\".", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """

    Scenario: a service with a command line
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}, "command": {"name": "shop", "summary": "sells things.", "commands": {}}}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "command-in-service", "message": "A service has no command line of its own: it runs with serve and run. Take \"command\" out of the shape file.", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """

    Scenario: a library's command line that does not fit its workflow
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "notes", "kind": "library"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"functions": {"count": {"input": {"text": "text"}, "output": "int"}}, "command": {"name": "notes", "summary": "counts.", "commands": {"count": {"help": "Count", "runs": "count", "options": {"text": "<text>"}}}}}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "command-mismatch", "message": "Command \"count\" runs count, which must be a workflow that takes the command's options in order, a flag as bool and any other as text, and gives an int.", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """

    Scenario: the adapters' problems come before the shape's
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop", "adapters": ["logger"]}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "no-adapter", "message": "pickle.json says the project binds logger itself, but adapters/logger.ts is missing.", "location": {"file": "pickle.json", "line": 1}},
         {"severity": "error", "code": "no-shape", "message": "The shape file shape.yaml is missing.", "location": {"file": "shape.yaml", "line": 1}},
         {"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """

  @id:project-features
  Rule: After the shape file, the feature files are those the fs port lists in the project's folder for each of pickle.json's feature patterns, asked in order, with each file once, sorted in the order of their UTF-16 code units; when there are none, that is a no-features problem, an error at line 1 of "pickle.json" with the message "No feature files match ", the patterns separated by ", ", and "."; each file, in order, is read at the project's folder joined with it, a file whose reading answers nothing is left out, and the gherkin port parses each of the others with its path and its text; a file it refuses adds the gherkin port's problem; these problems come after the shape's, no-features first

    Background:
      Given the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """

    Scenario: files that match two patterns are read once, in order
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop", "features": ["features/**/*.feature", "features/a.feature"]}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/b.feature", "features/a.feature"]
        """
      And the folder "/p" lists these files for "features/a.feature":
        """
        ["features/a.feature"]
        """
      And the file "/p/features/a.feature" holds this text, which the gherkin port refuses with a gherkin-syntax problem "a is broken" at line 2:
        """
        Feature: A
        """
      And the file "/p/features/b.feature" holds this text, which the gherkin port refuses with a no-feature problem "b has no Feature: line" at line 1:
        """
        Feature: B
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "gherkin-syntax", "message": "a is broken", "location": {"file": "features/a.feature", "line": 2}},
         {"severity": "error", "code": "no-feature", "message": "b has no Feature: line", "location": {"file": "features/b.feature", "line": 1}}]
        """
      And there is no project
      And the folders listed are:
        """
        [["/p", "features/**/*.feature"], ["/p", "features/a.feature"]]
        """
      And the files read are:
        """
        ["/p/pickle.json", "/p/shape.yaml", "/p/features/a.feature", "/p/features/b.feature"]
        """
      And the files parsed are:
        """
        ["features/a.feature", "features/b.feature"]
        """

    Scenario: no feature file matches
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop", "features": ["features/**/*.feature", "more/*.feature"]}
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "no-features", "message": "No feature files match features/**/*.feature, more/*.feature.", "location": {"file": "pickle.json", "line": 1}}]
        """
      And there is no project

  @id:project-loaded
  Rule: The project's rules come from reading its parsed features, in order, with the wordings the identity port gives for their wording texts, asked in order, pickle's technology words and pickle.json's subject words; the problems of that reading come after the parse problems, followed by the folded-step problems of the parsed features with those wordings; loading gives a project only when the shape was read and no problem is an error, and the project then holds the project's folder, pickle.json decoded, the shape, the shape file's text, the features and rules read, the adapters' files, and the command line read from the shape file, when it has one; the problems come in every case

    Background:
      Given the file "/p/features/totals.feature" holds the source of this feature, which the gherkin port gives for it:
        """
        {"file": "features/totals.feature", "source": "Feature: Totals\n  @id:never-negative\n  Rule: Totals are never negative\n", "name": "Totals",
         "tags": [], "background": [], "scenarios": [],
         "rules": [{"name": "Totals are never negative", "line": 3, "tags": [{"name": "@id:never-negative", "line": 2}], "description": "", "scenarios": []}]}
        """
      And the identity port words these texts:
        """
        [{"text": "Totals", "normalized": "totals", "slug": "totals", "isRuleId": false, "assumes": []},
         {"text": "Totals are never negative", "normalized": "totals are never negative", "slug": "totals-are-never-negative", "isRuleId": false, "assumes": []},
         {"text": "", "normalized": "", "slug": "", "isRuleId": false, "assumes": []},
         {"text": "never-negative", "normalized": "never-negative", "slug": "never-negative", "isRuleId": true, "assumes": []}]
        """

    Scenario: a project, with the warnings found in it
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/totals.feature", "features/gone.feature"]
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "warning", "code": "no-scenario", "message": "Rule \"totals are never negative\" has no scenario, so no end-to-end test checks it.", "location": {"file": "features/totals.feature", "line": 3}}]
        """
      And the project's folder is "/p"
      And the project's name is "shop"
      And the project's shape source is:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """
      And the project's shape has the operations:
        """
        ["ping"]
        """
      And the project's features are:
        """
        ["features/totals.feature"]
        """
      And the project's rules are:
        """
        ["never-negative"]
        """
      And the project's adapter files are:
        """
        []
        """
      And the project has no command line
      And the texts worded are:
        """
        ["Totals", "Totals are never negative", "", "never-negative"]
        """
      And the files read are:
        """
        ["/p/pickle.json", "/p/shape.yaml", "/p/features/gone.feature", "/p/features/totals.feature"]
        """

    Scenario: a library with a command line
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "notes", "kind": "library"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"ports": {"files": {"list": {"input": {"dir": "text"}, "output": "text[]"}}},
         "functions": {"indexCommand": {"input": {"dir": "text", "dryRun": "bool"}, "output": "int", "ports": ["files"]}},
         "command": {"name": "notes", "summary": "indexes a folder of notes.", "commands": {"index": {"help": "Index the notes in a folder", "runs": "indexCommand", "options": {"dir": "<folder>", "dryRun": "flag"}}}}}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/totals.feature"]
        """
      When the project is loaded
      Then the project's name is "notes"
      And the project's command line is:
        """
        {"name": "notes", "summary": "indexes a folder of notes.", "notes": [],
         "commands": [{"name": "index", "help": "Index the notes in a folder", "runs": "indexCommand", "options": [{"name": "dir", "value": "folder"}, {"name": "dryRun"}]}]}
        """

    Scenario: an error anywhere means no project
      Given the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/broken.feature", "features/totals.feature"]
        """
      And the file "/p/features/broken.feature" holds this text, which the gherkin port refuses with a gherkin-syntax problem "unexpected end of file" at line 4:
        """
        Feature: Broken
        """
      When the project is loaded
      Then the problems are:
        """
        [{"severity": "error", "code": "gherkin-syntax", "message": "unexpected end of file", "location": {"file": "features/broken.feature", "line": 4}},
         {"severity": "warning", "code": "no-scenario", "message": "Rule \"totals are never negative\" has no scenario, so no end-to-end test checks it.", "location": {"file": "features/totals.feature", "line": 3}}]
        """
      And there is no project

  @id:check-command
  Rule: Running the check command for a folder loads the project at the absolute path the shell port gives for the folder, or for "." when the folder is empty text, and writes through the shell port the check summary of what it found: the loading problems, followed, when loading gave a project, by the faults of the cache in ".pickle/cache" and then its stale entries, for the ids of the project's rules, the names of its shape's operations and functions, and the files of its features, and, when loading gave a project, its name, its kind, its number of features and of rules, and its number of functions for a library or of operations for a service; the cache is not looked at when loading gave no project; the exit code is 0 when loading gave a project and the cache has no faults, and 1 otherwise

    Background:
      Given the file "/p/features/totals.feature" holds the source of this feature, which the gherkin port gives for it:
        """
        {"file": "features/totals.feature", "source": "Feature: Totals\n  @id:never-negative\n  Rule: Totals are never negative\n", "name": "Totals",
         "tags": [], "background": [], "scenarios": [],
         "rules": [{"name": "Totals are never negative", "line": 3, "tags": [{"name": "@id:never-negative", "line": 2}], "description": "", "scenarios": []}]}
        """
      And the identity port words these texts:
        """
        [{"text": "Totals", "normalized": "totals", "slug": "totals", "isRuleId": false, "assumes": []},
         {"text": "Totals are never negative", "normalized": "totals are never negative", "slug": "totals-are-never-negative", "isRuleId": false, "assumes": []},
         {"text": "", "normalized": "", "slug": "", "isRuleId": false, "assumes": []},
         {"text": "never-negative", "normalized": "never-negative", "slug": "never-negative", "isRuleId": true, "assumes": []}]
        """

    Scenario: checking a project from the command line
      Given the shell gives "/p" as the absolute path of "shop"
      And the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/totals.feature"]
        """
      When the command line is run with "check --dir shop"
      Then it exits with 0
      And the shell was given these lines to write, each followed by a line feed:
        """
        warning: features/totals.feature:3: Rule "totals are never negative" has no scenario, so no end-to-end test checks it.
        shop: 1 feature file, 1 rule, 1 operation
        check passed
        """

    Scenario: a cache entry changed after pickle wrote it fails the check
      Given the shell gives "/p" as the absolute path of "shop"
      And the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/totals.feature"]
        """
      And the hash port answers "d1"
      And the cache's files hold:
        """
        {"logic/ping.json": {"key": "k1", "body": "return { ok: false };", "digest": "d0"},
         "rule-trees/never-negative.json": {"key": "k2", "rule": "never-negative", "digest": "d1"}}
        """
      When the command line is run with "check --dir shop"
      Then it exits with 1
      And the shell was given these lines to write, each followed by a line feed:
        """
        warning: features/totals.feature:3: Rule "totals are never negative" has no scenario, so no end-to-end test checks it.
        error: .pickle/cache/logic/ping.json:1: The cache entry was changed after pickle wrote it: its digest does not match. Restore it from git, or delete it and run a dev build to make it again.
        shop: 1 feature file, 1 rule, 1 operation
        check failed
        """

    Scenario: a cache entry the project no longer uses is a warning, and the check still passes
      Given the shell gives "/p" as the absolute path of "shop"
      And the file "/p/pickle.json" holds:
        """
        {"schemaVersion": 1, "name": "shop"}
        """
      And the file "/p/shape.yaml" holds:
        """
        {"operations": {"ping": {"output": {"ok": "bool"}}}}
        """
      And the folder "/p" lists these files for "features/**/*.feature":
        """
        ["features/totals.feature"]
        """
      And the hash port answers "d1", then "d2"
      And the cache's files hold:
        """
        {"logic/ping.json": {"key": "k1", "body": "return { ok: true };", "digest": "d1"},
         "rule-trees/totals-stay-positive.json": {"key": "k2", "rule": "totals-stay-positive", "digest": "d2"}}
        """
      When the command line is run with "check --dir shop"
      Then it exits with 0
      And the shell was given these lines to write, each followed by a line feed:
        """
        warning: features/totals.feature:3: Rule "totals are never negative" has no scenario, so no end-to-end test checks it.
        warning: .pickle/cache/rule-trees/totals-stay-positive.json:1: No rule, operation, function or feature of the project uses this cache entry. Delete it.
        shop: 1 feature file, 1 rule, 1 operation
        check passed
        """

    Scenario: checking the folder the command runs in, which has no pickle.json
      Given the shell gives "/p" as the absolute path of "."
      When the command line is run with "check"
      Then it exits with 1
      And the shell was given these lines to write, each followed by a line feed:
        """
        error: pickle.json:1: There is no pickle.json here. Run pickle in the project's folder.
        check failed
        """
      And the files read are:
        """
        ["/p/pickle.json"]
        """
