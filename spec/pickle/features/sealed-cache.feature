Feature: Sealed cache entries
  Every entry pickle writes to the committed cache is sealed: it carries a "digest", the hash of
  the entry without its digest. Before a build reads the cache, and whenever pickle checks a
  project, pickle finds each entry whose digest is missing or no longer matches, so an entry
  changed by hand, or by a merge, is evident. Anyone can work a digest out, so a digest makes a
  change evident, not impossible: a review of the cache folder does the rest (docs/trust.md).

  Entries are written as JSON. The hash port gives the hashes a step lists, in order, the last one
  again for any further text. The cache port lists the files a step gives entries for, and any
  file a step says it also lists, in order of their paths; a file a step gives no entry for holds
  no JSON object, so the cache port gives no entry for it. The cache holds no files unless a step
  says so.

  @id:digest-text
  Rule: The digest text of a cache entry is the canonical JSON text of the entry with its "digest" field left out when the entry is an object, every other field kept whatever its name, and the canonical JSON text of the entry itself otherwise

    Scenario: an entry with a digest
      When the digest text is taken of:
        """
        {"key": "k1", "operation": "double", "body": "return n * 2;", "digest": "d1"}
        """
      Then it is:
        """
        {"body":"return n * 2;","key":"k1","operation":"double"}
        """

    Scenario: an entry with no digest yet
      When the digest text is taken of:
        """
        {"rule": "double-it", "tree": {"rule": "double-it", "operation": "double", "assumes": []}}
        """
      Then it is:
        """
        {"rule":"double-it","tree":{"assumes":[],"operation":"double","rule":"double-it"}}
        """

    Scenario: a field named __proto__ is kept like any other
      When the digest text is taken of:
        """
        {"__proto__": {"body": "hidden"}, "key": "k1", "digest": "d1"}
        """
      Then it is:
        """
        {"__proto__":{"body":"hidden"},"key":"k1"}
        """

    Scenario: only the entry's own digest is left out
      When the digest text is taken of:
        """
        {"key": "k1", "misbound": {"digest": "inner", "reached": []}, "digest": "outer"}
        """
      Then it is:
        """
        {"key":"k1","misbound":{"digest":"inner","reached":[]}}
        """

    Scenario Outline: a value that is not an object
      When the digest text is taken of:
        """
        <value>
        """
      Then it is:
        """
        <text>
        """

      Examples:
        | value                | text             |
        | null                 | null             |
        | ["digest", "d1"]     | ["digest","d1"]  |
        | "digest"             | "digest"         |

  @id:seal-entry
  Rule: Sealing a cache entry gives, when the entry is an object, its fields other than "digest", in their order, followed by "digest", the hash port's answer for the entry's digest text; a value that is not an object is given as it is, and the hash port is asked nothing

    Scenario: sealing an entry
      Given the hash port answers "d1"
      When this entry is sealed:
        """
        {"key": "k1", "operation": "double", "body": "return n * 2;"}
        """
      Then the sealed entry is:
        """
        {"key": "k1", "operation": "double", "body": "return n * 2;", "digest": "d1"}
        """
      And its fields are, in order, ["key", "operation", "body", "digest"]
      And the hash port was asked once, for this text:
        """
        {"body":"return n * 2;","key":"k1","operation":"double"}
        """

    Scenario: sealing an entry again replaces its digest
      Given the hash port answers "d2"
      When this entry is sealed:
        """
        {"key": "k1", "digest": "d1", "body": "return n + n;"}
        """
      Then the sealed entry is:
        """
        {"key": "k1", "body": "return n + n;", "digest": "d2"}
        """
      And its fields are, in order, ["key", "body", "digest"]
      And the hash port was asked once, for this text:
        """
        {"body":"return n + n;","key":"k1"}
        """

    Scenario: a value that is not an object
      Given the hash port answers "d1"
      When this entry is sealed:
        """
        ["k1"]
        """
      Then the sealed entry is:
        """
        ["k1"]
        """
      And the hash port was asked nothing

  @id:cache-faults
  Rule: The faults of the cache, for the folder it is in, are a problem for each file the cache port lists, in order, whose entry the cache port does not give because the file does not hold a JSON object, whose entry has no "digest" that is text, or whose "digest" is not the hash port's answer for the entry's digest text, the hash port being asked only for an entry whose "digest" is text; each problem is an error with the code "cache-entry", located at the folder, "/" and the file, at line 1, and its message is "The cache file does not hold a JSON object.", "The cache entry has no digest." or "The cache entry was changed after pickle wrote it: its digest does not match.", followed by " Restore it from git, or delete it and run a dev build to make it again."

    Scenario: a cache whose entries are all sealed
      Given the hash port answers "d1", then "d2"
      And the cache's files hold:
        """
        {"logic/double.json": {"key": "k1", "body": "return n * 2;", "digest": "d1"},
         "rule-trees/double-it.json": {"key": "k2", "rule": "double-it", "digest": "d2"}}
        """
      When the faults of the cache in ".pickle/cache" are found
      Then there are none
      And the hash port was asked for these texts, in order:
        """
        ["{\"body\":\"return n * 2;\",\"key\":\"k1\"}", "{\"key\":\"k2\",\"rule\":\"double-it\"}"]
        """

    Scenario: an empty cache
      When the faults of the cache in ".pickle/cache" are found
      Then there are none
      And the hash port was asked nothing

    Scenario: an entry changed by hand, one with no digest, and a file that holds no JSON object
      Given the hash port answers "d1", then "d9"
      And the cache's files hold:
        """
        {"logic/double.json": {"key": "k1", "body": "return n * 2;", "digest": "d1"},
         "logic/twice.json": {"key": "k2", "body": "return n * 4;", "digest": "d2"},
         "rule-trees/double-it.json": {"key": "k3", "rule": "double-it"},
         "steps/double.json": {"key": "k4", "digest": 7}}
        """
      And the cache also lists the file "examples/double-it.json", which holds no JSON object
      When the faults of the cache in ".pickle/cache" are found
      Then they are:
        """
        [{"severity": "error", "code": "cache-entry", "message": "The cache file does not hold a JSON object. Restore it from git, or delete it and run a dev build to make it again.", "location": {"file": ".pickle/cache/examples/double-it.json", "line": 1}},
         {"severity": "error", "code": "cache-entry", "message": "The cache entry was changed after pickle wrote it: its digest does not match. Restore it from git, or delete it and run a dev build to make it again.", "location": {"file": ".pickle/cache/logic/twice.json", "line": 1}},
         {"severity": "error", "code": "cache-entry", "message": "The cache entry has no digest. Restore it from git, or delete it and run a dev build to make it again.", "location": {"file": ".pickle/cache/rule-trees/double-it.json", "line": 1}},
         {"severity": "error", "code": "cache-entry", "message": "The cache entry has no digest. Restore it from git, or delete it and run a dev build to make it again.", "location": {"file": ".pickle/cache/steps/double.json", "line": 1}}]
        """
      And the hash port was asked for these texts, in order:
        """
        ["{\"body\":\"return n * 2;\",\"key\":\"k1\"}", "{\"body\":\"return n * 4;\",\"key\":\"k2\"}"]
        """
