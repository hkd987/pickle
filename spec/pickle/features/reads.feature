Feature: The links an operation reads
  An operation may read the records its links point at: a link of the entity it acts on, such as a
  loan's tool, or a link in its input, such as a spare tool a loan is swapped for. Its logic then gets
  each record it reads, with its id and its fields, and a rule can say "the tool's deposit". The
  types, the signature, the route and the contract all find the links an operation reads the same
  way, by these rules.

  Shapes and links are written as JSON. Unless a scenario says otherwise, the shape has the
  entities Tool, with a deposit; Member, with a name; and Loan, which links to a Tool in its field
  tool and to a Member in its field member, and has a number of days. Its operations on Loan are
  handOver, which reads its tool; swap, which reads the spare tool it is given and its member; and
  extend, which reads nothing. Its operation peek acts on no entity.

  Background:
    Given this shape:
      """
      {"machines": [],
       "entities": [
        {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
        {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
       ],
       "operations": [
        {"kind":"operation","name":"handOver","on":"Loan","input":[],"changes":["days"],"output":[],"reads":["tool"],"access":"authenticated"},
        {"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spare","type":{"kind":"scalar","scalar":"int","link":"Tool"}}],"changes":["tool"],"output":[],"reads":["spare","member"],"access":"authenticated"},
        {"kind":"operation","name":"extend","on":"Loan","input":[{"name":"by","type":{"kind":"scalar","scalar":"int"}}],"changes":["days"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"peek","input":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}}],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"reads":["tool"],"access":"authenticated"}
       ],
       "functions": [],
       "types": []}
      """

  @id:read-links
  Rule: The links an operation reads are, for each name in its reads, in order, none when it has no reads: when its input has a field with that name, the first such field gives, when its type links to an entity, a link read by that name, of the entity it links to, from its input; otherwise, when the shape has an entity with the name the operation acts on and that entity has a field with that name, the first such field gives, when its type links to an entity, a link read by that name, of the entity it links to, not from its input; a name that gives no link is passed over

    Scenario Outline: finding the links an operation reads
      When the links the operation "<operation>" reads are found
      Then the links are:
        """
        <links>
        """

      Examples:
        | operation | links |
        | handOver  | [{"name": "tool", "entity": "Tool", "fromInput": false}] |
        | swap      | [{"name": "spare", "entity": "Tool", "fromInput": true}, {"name": "member", "entity": "Member", "fromInput": false}] |
        | extend    | [] |
        | peek      | [{"name": "tool", "entity": "Tool", "fromInput": true}] |

    Scenario: a field of the input comes before a field of the entity with the same name
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}}],"access":"authenticated"}
         ],
         "operations": [
          {"kind":"operation","name":"handOver","on":"Loan","input":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"reads":["tool"],"access":"authenticated"}
         ],
         "functions": [],
         "types": []}
        """
      When the links the operation "handOver" reads are found
      Then the links are:
        """
        [{"name": "tool", "entity": "Member", "fromInput": true}]
        """

    Scenario: names that are not links, or that the operation's entity does not have, are passed over
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [
          {"kind":"operation","name":"handOver","on":"Loan","input":[{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"reads":["note","days","ghost","tool"],"access":"authenticated"},
          {"kind":"operation","name":"haunt","on":"Ghost","input":[],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"reads":["tool"],"access":"authenticated"}
         ],
         "functions": [],
         "types": []}
        """
      When the links the operation "handOver" reads are found
      Then the links are:
        """
        [{"name": "tool", "entity": "Tool", "fromInput": false}]
        """
      When the links the operation "haunt" reads are found
      Then the links are:
        """
        []
        """
