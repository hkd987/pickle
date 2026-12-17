Feature: The model's replies
  The model answers in Markdown, with its code in a fenced code block. Pickle takes the code out of
  the reply, or refuses the reply with a reason the model can act on when the reply is asked for
  again.

  In the examples, \n in a cell is a line break. Languages are listed with a space between them.

  @id:code-blocks
  Rule: A code block starts with three backticks, then a language of letters only, which may be empty, then optional spaces or tabs and a line break; its code is everything after that line break up to the first line break that is followed by optional spaces or tabs and three backticks; a carriage return just before either of those two line breaks is part of neither; blocks are found from left to right, each one starting at the earliest place where a whole block fits, and they never overlap

    Scenario Outline: finding the code block
      When the one block in any of the languages "ts" is taken from this reply:
        """
        <reply>
        """
      Then the code is:
        """
        <code>
        """

      Examples:
        | reply                                      | code                      |
        | ```ts\nreturn 1;\n```                      | return 1;                 |
        | Here it is:\n```ts\nreturn 1;\n```\nDone.  | return 1;                 |
        | text ```ts\nx\n``` more                    | x                         |
        | ```ts\nconst a = 1;\n\nreturn a;\n```      | const a = 1;\n\nreturn a; |
        | ```ts   \nx\n```                           | x                         |
        | ```ts\nx\n    ```                          | x                         |
        | ```ts\nx\n```y                             | x                         |
        | ```ts\n\n```                               |                           |
        | ```ts\nx\n  y\n```                        | x\n  y                    |
        | ```ts\nconsole.log("```");\n```            | console.log("```");       |
        | ````ts\nx\n````                            | x                         |
        | ```ts\n```ts\nx\n```                       | ```ts\nx                  |
        | ```json\n{}\n```\n```ts\nx\n```            | x                         |
        | ```ts\na\n```\n```ts\n                     | a                         |

    Scenario Outline: finding no code block
      When the one block in any of the languages "ts" is taken from this reply:
        """
        <reply>
        """
      Then the reply is refused because:
        """
        The reply has no ```ts code block.
        """

      Examples:
        | reply                   |
        | return 1;               |
        | ```ts\n```              |
        | ```ts title\nx\n```     |
        | ```ts\nx                |
        | ```\nx\n```             |
        | ```t-s\nx\n```          |
        | ``ts\nx\n``             |

    Scenario Outline: code blocks whose lines end with a carriage return
      When the one block in any of the languages "ts" is taken from this reply, with every line break written as a carriage return and a line break:
        """
        <reply>
        """
      Then the code is, with every line break written as a carriage return and a line break:
        """
        <code>
        """

      Examples:
        | reply                     | code  |
        | ```ts\nx\n```             | x     |
        | ```ts\na\nb\n```          | a\nb  |
        | Here:\n```ts\nx\n```\nok. | x     |

  @id:one-code-block
  Rule: The code of a reply in some languages is the code of its one block whose language is one of them, ignoring letter case; a reply with no such block is refused because "The reply has no ```<language> code block.", and a reply with more than one because "The reply has <n> ```<language> code blocks; send exactly one.", where <language> is the first language asked for, or nothing when none was, and <n> is the number of such blocks

    Scenario Outline: choosing the block in the languages asked for
      When the one block in any of the languages "<languages>" is taken from this reply:
        """
        <reply>
        """
      Then the code is:
        """
        <code>
        """

      Examples:
        | languages     | reply                                     | code |
        | ts typescript | ```typescript\nx\n```                     | x    |
        | ts typescript | ```TS\nx\n```                             | x    |
        | ts typescript | ```TypeScript\nx\n```                     | x    |
        | json          | ```ts\nx\n```\n```json\n{}\n```           | {}   |
        | ts            | ```\nplain\n```\n```ts\nx\n```            | x    |
        | TS            | ```ts\nx\n```                             | x    |

    Scenario Outline: refusing a reply without exactly one block
      When the one block in any of the languages "<languages>" is taken from this reply:
        """
        <reply>
        """
      Then the reply is refused because:
        """
        <reason>
        """

      Examples:
        | languages     | reply                                           | reason                                                 |
        | ts typescript | ```js\nx\n```                                   | The reply has no ```ts code block.                     |
        | typescript ts | no code                                         | The reply has no ```typescript code block.             |
        | TS            | no code                                         | The reply has no ```TS code block.                     |
        |               | ```ts\nx\n```                                   | The reply has no ``` code block.                       |
        | ts            | ```ts\na\n```\ntext\n```ts\nb\n```              | The reply has 2 ```ts code blocks; send exactly one.   |
        | ts typescript | ```ts\na\n```\n```typescript\nb\n```            | The reply has 2 ```ts code blocks; send exactly one.   |
        | ts            | ```ts\na\n```\n```TS\nb\n```\n```Ts\nc\n```     | The reply has 3 ```ts code blocks; send exactly one.   |

  @id:function-body
  Rule: The body of a function is the code of the reply's one ts or typescript block with whitespace removed from both ends, minus the function's header and closing brace when the code starts with the header; the header is an optional export keyword and whitespace, then the function keyword, whitespace and the function's name exactly as given, then optional whitespace, an opening parenthesis, the fewest characters that let the rest of the header follow, a closing parenthesis, optional whitespace, a colon, optional whitespace, a return type of one or more characters none of which is {, = or ;, optional whitespace and an opening brace; after the header, the code with whitespace removed from its end must end with a closing brace, or the reply is refused because "The function in the ts block has no closing brace."; the body is what lies between, with whitespace removed from both ends; code without the header is the body as it is, and when that code is empty the reply is refused because "The ts block is empty."; a reply without exactly one ts or typescript block is refused as a reply without its one code block is; whitespace is what JavaScript's trim removes

    Scenario Outline: taking a function's body from a reply
      When the body of the function "<name>" is taken from this reply:
        """
        <reply>
        """
      Then the code is:
        """
        <body>
        """

      Examples:
        | name        | reply                                                                                       | body                                                     |
        | applyCoupon | ```ts\nreturn 1;\n```                                                                       | return 1;                                                |
        | applyCoupon | ```ts\n  const a = 1;\n  return a;\n```                                                     | const a = 1;\n  return a;                                |
        | applyCoupon | ```ts\nexport function applyCoupon(input: Input): Output {\n  return input;\n}\n```         | return input;                                            |
        | applyCoupon | ```typescript\nfunction applyCoupon(\n  input: Input,\n): Output {\n  const x = 1;\n  return x;\n}\n``` | const x = 1;\n  return x;                  |
        | applyCoupon | ```ts\n  function applyCoupon(): number {\n    return 1;\n  }\n```                          | return 1;                                                |
        | applyCoupon | ```ts\nexport  function  applyCoupon (input: Input) : Output\n{\n  return input;\n}\n```    | return input;                                            |
        | applyCoupon | ```ts\nfunction applyCoupon(a: { b: number }): number { return a.b; }\n```                  | return a.b;                                              |
        | applyCoupon | ```ts\nfunction applyCoupon(f: () => void): T.Result<readonly T.Item[], string> {\n  return T.ok([]);\n}\n``` | return T.ok([]);                   |
        | applyCoupon | ```ts\nfunction applyCoupon(input: Input): Output {}\n```                                   |                                                          |
        | applyCoupon | ```ts\nfunction other(input: Input): Output {\n  return input;\n}\n```                      | function other(input: Input): Output {\n  return input;\n} |
        | applyCoupon | ```ts\nfunction applyCouponNow(): number {\n  return 1;\n}\n```                             | function applyCouponNow(): number {\n  return 1;\n}      |
        | applyCoupon | ```ts\nfunction applyCoupon(): () => number {\n  return () => 1;\n}\n```                    | function applyCoupon(): () => number {\n  return () => 1;\n} |
        | applyCoupon | ```ts\nconst applyCoupon = (): number => 1;\n```                                            | const applyCoupon = (): number => 1;                     |
        | a.b         | ```ts\nfunction aXb(): number {\n  return 1;\n}\n```                                        | function aXb(): number {\n  return 1;\n}                 |
        | a.b         | ```ts\nfunction a.b(): number {\n  return 1;\n}\n```                                        | return 1;                                                |
        | (           | ```ts\nreturn 1;\n```                                                                       | return 1;                                                |
        | $x          | ```ts\nfunction $x(): number {\n  return 1;\n}\n```                                         | return 1;                                                |

    Scenario Outline: refusing a reply without a body
      When the body of the function "<name>" is taken from this reply:
        """
        <reply>
        """
      Then the reply is refused because:
        """
        <reason>
        """

      Examples:
        | name        | reply                                                                        | reason                                               |
        | applyCoupon | ```ts\nfunction applyCoupon(input: Input): Output {\n  return input;\n```    | The function in the ts block has no closing brace.   |
        | applyCoupon | ```ts\nfunction applyCoupon(): number {\n  return 1;\n};\n```                | The function in the ts block has no closing brace.   |
        | applyCoupon | ```ts\n\n```                                                                 | The ts block is empty.                               |
        | applyCoupon | ```ts\n   \n```                                                              | The ts block is empty.                               |
        | applyCoupon | return 1;                                                                    | The reply has no ```ts code block.                   |
        | applyCoupon | ```js\nreturn 1;\n```                                                        | The reply has no ```ts code block.                   |
        | applyCoupon | ```ts\na\n```\n```typescript\nb\n```                                         | The reply has 2 ```ts code blocks; send exactly one. |

  @id:module
  Rule: A module is the code of the reply's one ts or typescript block with whitespace removed from both ends and a line break added at the end; code that is only whitespace is refused because "The ts block is empty."; a reply without exactly one ts or typescript block is refused as a reply without its one code block is; whitespace is what JavaScript's trim removes

    Scenario Outline: taking a module from a reply
      When the module is taken from this reply:
        """
        <reply>
        """
      Then the code is these lines, then a line break:
        """
        <module>
        """

      Examples:
        | reply                                                       | module                                    |
        | ```ts\nimport x from 'y';\n\nexport const a = 1;\n```       | import x from 'y';\n\nexport const a = 1; |
        | Steps:\n```typescript\nexport {};\n```                      | export {};                                |
        | ```ts\n\n  const a = 1;  \n\n```                            | const a = 1;                              |

    Scenario Outline: refusing a reply without a module
      When the module is taken from this reply:
        """
        <reply>
        """
      Then the reply is refused because:
        """
        <reason>
        """

      Examples:
        | reply                            | reason                                               |
        | ```ts\n\n```                     | The ts block is empty.                               |
        | ```ts\n \n```                    | The ts block is empty.                               |
        | export {};                       | The reply has no ```ts code block.                   |
        | ```ts\na\n```\n```ts\nb\n```     | The reply has 2 ```ts code blocks; send exactly one. |
