Feature: The types module
  Every generated app has a types module: the types of its machines, entities, operations and
  declared types, and the JSON and result types when its signatures use them. A library's types
  module exports each declared type from a file of its own; a prompt shows the model the whole
  module, with the declared types written in place. These rules say how each part is written. A
  line break is a line feed.

  Shapes, types and fields are written as JSON, and lines as a JSON list of texts. Unless a scenario
  says otherwise, the shape has the machines CartStatus and light; the entities Cart and line_item;
  the operations applyCoupon on Cart, splitBill on its own, and touch, on an entity the shape does
  not have; the functions keep and parse; and the declared types Color, Report, Step, Memo and
  Nothing.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"},{"from":"paid","to":"open"}],"requires":[]},
        {"name":"light","states":["off","on"],"initial":"off","transitions":[],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"name":"line_item","fields":[{"name":"qty","type":{"kind":"scalar","scalar":"int"}},{"name":"gift","type":{"kind":"scalar","scalar":"bool"}}],"access":"public"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"code","type":{"kind":"scalar","scalar":"text"}}],"changes":["total","status"],"output":[{"name":"discount","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
        {"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"},
        {"kind":"operation","name":"touch","on":"Ghost","input":[],"changes":["seen"],"output":[],"access":"public"}
       ],
       "functions": [
        {"kind":"function","name":"keep","params":[{"name":"value","type":{"kind":"json"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false},
        {"kind":"function","name":"parse","params":[{"name":"text","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"result","value":{"kind":"named","name":"Report"},"error":{"kind":"list","of":{"kind":"scalar","scalar":"text"}}},"uses":[],"internal":false}
       ],
       "types": [
        {"kind":"enum","name":"Color","values":["red","it's"]},
        {"kind":"record","name":"Report","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":false},{"name":"note","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"steps","type":{"kind":"list","of":{"kind":"named","name":"Step"}},"optional":false},{"name":"light","type":{"kind":"machine","machine":"light"},"optional":false}]},
        {"kind":"union","name":"Step","variants":[{"name":"add","fields":[{"name":"amount","type":{"kind":"scalar","scalar":"int"},"optional":false},{"name":"by","type":{"kind":"named","name":"Report"},"optional":true}]},{"name":"memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}],"record":"Memo"},{"name":"stop","fields":[]}]},
        {"kind":"record","name":"Memo","fields":[{"name":"text","type":{"kind":"scalar","scalar":"text"},"optional":false}],"tag":"memo"},
        {"kind":"record","name":"Nothing","fields":[]}
       ]}
      """

  @id:json-prelude
  Rule: The JSON prelude is the lines shown below: the Json type, the JsonObject interface, and the guards isObject and isJsonArray, each with its comment, each part followed by an empty line

    Scenario: the JSON prelude
      When the JSON prelude is written
      Then the lines are:
        """
        [
         "/** Any JSON value. */",
         "export type Json = string | number | boolean | null | readonly Json[] | JsonObject;",
         "export interface JsonObject {",
         "  readonly [key: string]: Json;",
         "}",
         "",
         "/** Whether a value is a JSON object: not null and not a list. */",
         "export function isObject(value: unknown): value is JsonObject {",
         "  return typeof value === 'object' && value !== null && !Array.isArray(value);",
         "}",
         "",
         "/** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */",
         "export function isJsonArray(value: Json | undefined): value is readonly Json[] {",
         "  return Array.isArray(value);",
         "}",
         ""
        ]
        """

  @id:result-prelude
  Rule: The result prelude is the lines shown below: the Result type, and the constructors ok and err, each part followed by an empty line

    Scenario: the result prelude
      When the result prelude is written
      Then the lines are:
        """
        [
         "/** A value, or the reason it could not be produced. */",
         "export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };",
         "",
         "export function ok<T>(value: T): { readonly ok: true; readonly value: T } {",
         "  return { ok: true, value };",
         "}",
         "",
         "export function err<E>(error: E): { readonly ok: false; readonly error: E } {",
         "  return { ok: false, error };",
         "}",
         ""
        ]
        """

  @id:record-field-text
  Rule: A declared field's text is "readonly ", its name, "?" when it may be left out, ": " and its type in TypeScript with no prefix

    Scenario Outline: writing a declared field's text
      When the text of this declared field is written:
        """
        <field>
        """
      Then the text is "<text>"

      Examples:
        | field                                                                                                                                                                | text                                                        |
        | {"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":false}                                                                                          | readonly total: Money                                       |
        | {"name":"note","type":{"kind":"scalar","scalar":"text"},"optional":true}                                                                                             | readonly note?: string                                      |
        | {"name":"steps","type":{"kind":"list","of":{"kind":"named","name":"Step"}},"optional":false}                                                                         | readonly steps: readonly Step[]                             |
        | {"name":"glow","type":{"kind":"machine","machine":"light"},"optional":true}                                                                                          | readonly glow?: Light                                       |
        | {"name":"raw","type":{"kind":"result","value":{"kind":"json"},"error":{"kind":"list","of":{"kind":"list","of":{"kind":"scalar","scalar":"bool"}}}},"optional":false} | readonly raw: Result<Json, readonly (readonly boolean[])[]> |

  @id:declared-type-lines
  Rule: A declared type's lines are, for an enum, "export const ", the values constant of its name, " = [", its values quoted and separated by ", ", "] as const;", then "export type ", its name, " = (typeof ", the values constant, ")[number];" and an empty line; for a record, "export type ", its name, " = {", then "  readonly kind: ", its tag quoted, and ";" when it has a tag, then each field as two spaces, the field's text and ";", then "};" and an empty line; for a union, "export type ", its name and " =", then for each variant "  | " and either the record it names or "{ ", "readonly kind: " and the variant's name quoted, then each of its fields' texts, all separated by "; ", and " }", with ";" after the last variant, and then an empty line

    Scenario: the lines of the declared type Color
      When the lines of the declared type "Color" are written
      Then the lines are:
        """
        [
         "export const COLOR_VALUES = ['red', 'it\\'s'] as const;",
         "export type Color = (typeof COLOR_VALUES)[number];",
         ""
        ]
        """

    Scenario: the lines of the declared type Report
      When the lines of the declared type "Report" are written
      Then the lines are:
        """
        [
         "export type Report = {",
         "  readonly total: Money;",
         "  readonly note?: string;",
         "  readonly steps: readonly Step[];",
         "  readonly light: Light;",
         "};",
         ""
        ]
        """

    Scenario: the lines of the declared type Memo
      When the lines of the declared type "Memo" are written
      Then the lines are:
        """
        [
         "export type Memo = {",
         "  readonly kind: 'memo';",
         "  readonly text: string;",
         "};",
         ""
        ]
        """

    Scenario: the lines of the declared type Step
      When the lines of the declared type "Step" are written
      Then the lines are:
        """
        [
         "export type Step =",
         "  | { readonly kind: 'add'; readonly amount: number; readonly by?: Report }",
         "  | Memo",
         "  | { readonly kind: 'stop' };",
         ""
        ]
        """

    Scenario: the lines of the declared type Nothing
      When the lines of the declared type "Nothing" are written
      Then the lines are:
        """
        [
         "export type Nothing = {",
         "};",
         ""
        ]
        """

  @id:declared-type-names
  Rule: The names a declared type uses from the types module are none for an enum; for a record, the names its fields' types need from the types module; for a union, the names that the types of the fields of its variants that name no record need, and the records its variants name, each once and sorted in order of their UTF-16 code units; a declared type never uses its own name

    Scenario Outline: finding the names a declared type uses
      When the names the declared type "<type>" uses are found
      Then the names are <names>

      Examples:
        | type    | names                    |
        | Color   | []                       |
        | Report  | ["Light","Money","Step"] |
        | Step    | ["Memo","Report"]        |
        | Memo    | []                       |
        | Nothing | []                       |

    Scenario: a union's records and its fields' names are sorted together
      When the names this declared type uses are found:
        """
        {"kind":"union","name":"Tree","variants":[{"name":"leaf","fields":[{"name":"size","type":{"kind":"scalar","scalar":"money"},"optional":false},{"name":"next","type":{"kind":"named","name":"Tree"},"optional":false}]},{"name":"zone","fields":[],"record":"Zone"},{"name":"box","fields":[],"record":"Box"},{"name":"again","fields":[],"record":"Box"},{"name":"self","fields":[],"record":"Tree"}]}
        """
      Then the names are ["Box","Money","Zone"]

  @id:declared-type-file
  Rule: A declared type's file is the header of a file generated from "the shape file", then, when the type uses any names from the types module, "import type { ", those names separated by ", ", " } from '../index.ts';" and an empty line, and then its lines, all joined by line breaks, with the white space at the end replaced by one line break

    Scenario: the file of a declared type that uses other types
      When the file of the declared type "Report" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Light, Money, Step } from '../index.ts';

        export type Report = {
          readonly total: Money;
          readonly note?: string;
          readonly steps: readonly Step[];
          readonly light: Light;
        };
        """

    Scenario: the file of a declared type that uses no other types
      When the file of the declared type "Color" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        export const COLOR_VALUES = ['red', 'it\'s'] as const;
        export type Color = (typeof COLOR_VALUES)[number];
        """

  @id:machine-lines
  Rule: A machine's lines are "export const ", its values constant, " = [", its states quoted and separated by ", ", and "] as const;"; "export type ", its type name, " = (typeof ", its values constant and ")[number];"; "export const ", its transitions constant, ": readonly (readonly [", its type name, ", ", its type name again and "])[] = ["; for each transition, "  [", its from state quoted, ", ", its to state quoted and "],"; "];"; and an empty line

    Scenario: the lines of a machine
      When the lines of the machine "CartStatus" are written
      Then the lines are:
        """
        [
         "export const CART_STATUS_VALUES = ['open', 'paid'] as const;",
         "export type CartStatus = (typeof CART_STATUS_VALUES)[number];",
         "export const CART_STATUS_TRANSITIONS: readonly (readonly [CartStatus, CartStatus])[] = [",
         "  ['open', 'paid'],",
         "  ['paid', 'open'],",
         "];",
         ""
        ]
        """

    Scenario: the lines of a machine with no transitions
      When the lines of the machine "light" are written
      Then the lines are:
        """
        [
         "export const LIGHT_VALUES = ['off', 'on'] as const;",
         "export type Light = (typeof LIGHT_VALUES)[number];",
         "export const LIGHT_TRANSITIONS: readonly (readonly [Light, Light])[] = [",
         "];",
         ""
        ]
        """

  @id:entity-type-lines
  Rule: An entity's type lines are "export type ", its fields type and " = {", then each field as "  readonly ", its name, ": ", its type in TypeScript with no prefix, " | null" when the field may hold null, and ";", then "};", then "export type ", its name in Pascal case, " = ", its fields type and " & { readonly id: number };", and an empty line

    Scenario: an entity's type lines
      When the type lines of the entity "Cart" are written
      Then the lines are:
        """
        [
         "export type CartFields = {",
         "  readonly total: Money;",
         "  readonly status: CartStatus;",
         "  readonly note: string;",
         "};",
         "export type Cart = CartFields & { readonly id: number };",
         ""
        ]
        """

    Scenario: an entity's name is written in Pascal case
      When the type lines of the entity "line_item" are written
      Then the lines are:
        """
        [
         "export type LineItemFields = {",
         "  readonly qty: number;",
         "  readonly gift: boolean;",
         "};",
         "export type LineItem = LineItemFields & { readonly id: number };",
         ""
        ]
        """

    Scenario: the type of a field that may hold null also takes null
      Given this shape:
        """
        {"machines": [{"name":"Seat","states":["free","taken"],"initial":"free","transitions":[],"requires":[]}],
         "entities": [
          {"name":"guest","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}},{"name":"email","type":{"kind":"scalar","scalar":"text"},"optional":true},{"name":"seats","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"tip","type":{"kind":"scalar","scalar":"money"},"optional":true},{"name":"vip","type":{"kind":"scalar","scalar":"bool"},"optional":true},{"name":"seat","type":{"kind":"machine","machine":"Seat"}}],"access":"public"}
         ],
         "operations": [], "functions": [], "types": []}
        """
      When the type lines of the entity "guest" are written
      Then the lines are:
        """
        [
         "export type GuestFields = {",
         "  readonly name: string;",
         "  readonly email: string | null;",
         "  readonly seats: number | null;",
         "  readonly tip: Money | null;",
         "  readonly vip: boolean | null;",
         "  readonly seat: Seat;",
         "};",
         "export type Guest = GuestFields & { readonly id: number };",
         ""
        ]
        """

  @id:operation-type-lines
  Rule: An operation's type lines are "/** What ", its name and " receives", then, for an operation on an entity, ": the ", the entity's parameter name and " as it is", then, when it reads any links, ", the records it reads (", the names of the links it reads separated by ", ", and ")", and then ", and the request's fields", then ". */"; "export type ", its input type and " = {", then, for an operation on an entity, "  readonly ", the entity's parameter name, ": ", the entity's fields type and ";", then, for each link it reads that is not from its input, "  readonly ", the link's name, ": ", the link's entity in Pascal case and ";", then a line for each input field, where an input field that is a link it reads has the link's entity in Pascal case in place of its type, and "};"; "export type ", its request type and " = {", a line for each input field, and "};"; "/** What ", its name and " returns", then ": the new " and its changes separated by ", " when it changes any, then ". */"; "export type ", its output type and " = {", a line for each of its output fields, and "};"; when it refuses, "/** Why ", its name, " may refuse a request: its logic gives back one of these in place of what it returns. */" and "export type ", its refusal type, " = { readonly refused: ", each of its reasons between single quotes, joined by " | ", " };"; and an empty line; a field's line is "  readonly ", its name, ": ", its type in TypeScript with no prefix and ";"

    Scenario: the type lines of an operation on an entity
      When the type lines of the operation "applyCoupon" are written
      Then the lines are:
        """
        [
         "/** What applyCoupon receives: the cart as it is, and the request's fields. */",
         "export type ApplyCouponInput = {",
         "  readonly cart: CartFields;",
         "  readonly code: string;",
         "};",
         "export type ApplyCouponRequest = {",
         "  readonly code: string;",
         "};",
         "/** What applyCoupon returns: the new total, status. */",
         "export type ApplyCouponOutput = {",
         "  readonly total: Money;",
         "  readonly status: CartStatus;",
         "  readonly discount: Money;",
         "};",
         ""
        ]
        """

    Scenario: the type lines of an operation on its own
      When the type lines of the operation "splitBill" are written
      Then the lines are:
        """
        [
         "/** What splitBill receives. */",
         "export type SplitBillInput = {",
         "  readonly total: Money;",
         "  readonly ways: number;",
         "};",
         "export type SplitBillRequest = {",
         "  readonly total: Money;",
         "  readonly ways: number;",
         "};",
         "/** What splitBill returns. */",
         "export type SplitBillOutput = {",
         "  readonly share: Money;",
         "};",
         ""
        ]
        """

    Scenario: an operation on an entity the shape does not have has none of its changed fields
      When the type lines of the operation "touch" are written
      Then the lines are:
        """
        [
         "/** What touch receives: the ghost as it is, and the request's fields. */",
         "export type TouchInput = {",
         "  readonly ghost: GhostFields;",
         "};",
         "export type TouchRequest = {",
         "};",
         "/** What touch returns: the new seen. */",
         "export type TouchOutput = {",
         "};",
         ""
        ]
        """

    Scenario: the type lines of an operation that may refuse
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Account","fields":[{"name":"balance","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}],
         "operations": [{"kind":"operation","name":"redeem","on":"Account","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":["balance"],"output":[],"refuses":["notEnoughPoints","closed"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the type lines of the operation "redeem" are written
      Then the lines are:
        """
        [
         "/** What redeem receives: the account as it is, and the request's fields. */",
         "export type RedeemInput = {",
         "  readonly account: AccountFields;",
         "  readonly cost: number;",
         "};",
         "export type RedeemRequest = {",
         "  readonly cost: number;",
         "};",
         "/** What redeem returns: the new balance. */",
         "export type RedeemOutput = {",
         "  readonly balance: number;",
         "};",
         "/** Why redeem may refuse a request: its logic gives back one of these in place of what it returns. */",
         "export type RedeemRefusal = { readonly refused: 'notEnoughPoints' | 'closed' };",
         ""
        ]
        """

    Scenario: the type lines of an operation that reads linked records
      Given this shape:
        """
        {"machines": [],
         "entities": [
          {"name":"tool_kit","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
          {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"tool_kit"}},{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}
         ],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spare","type":{"kind":"scalar","scalar":"int","link":"tool_kit"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"changes":["tool"],"output":[],"reads":["member","spare"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the type lines of the operation "swap" are written
      Then the lines are:
        """
        [
         "/** What swap receives: the loan as it is, the records it reads (member, spare), and the request's fields. */",
         "export type SwapInput = {",
         "  readonly loan: LoanFields;",
         "  readonly member: Member;",
         "  readonly spare: ToolKit;",
         "  readonly note: string;",
         "};",
         "export type SwapRequest = {",
         "  readonly spare: number;",
         "  readonly note: string;",
         "};",
         "/** What swap returns: the new tool. */",
         "export type SwapOutput = {",
         "  readonly tool: number;",
         "};",
         ""
        ]
        """

  @id:port-lines
  Rule: A port's lines are "/** The port ", its name, ": the code that imports the library provides it. */"; "export interface ", its name in PascalCase, " {"; for each method, two spaces, its name, "(", each parameter as its name, ": " and its type in TypeScript with no prefix, joined by ", ", "): Promise<", what it answers, and ">;", where what it answers is "void" when it has no output, its output's type in TypeScript with no prefix, and that followed by " | undefined" when it may answer nothing; "}"; and an empty line

    Scenario: a port's lines
      When the lines of this port are written:
        """
        {"name": "noteFiles", "methods": [{"name": "read", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "named", "name": "Note"}, "optional": true}, {"name": "write", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}, {"name": "notes", "type": {"kind": "list", "of": {"kind": "named", "name": "Note"}}}], "optional": false}, {"name": "list", "params": [], "output": {"kind": "result", "value": {"kind": "list", "of": {"kind": "scalar", "scalar": "text"}}, "error": {"kind": "machine", "machine": "door"}}, "optional": false}, {"name": "size", "params": [{"name": "path", "type": {"kind": "scalar", "scalar": "text"}}], "output": {"kind": "scalar", "scalar": "money"}, "optional": true}]}
        """
      Then the lines are these, each followed by a line break:
        """
        /** The port noteFiles: the code that imports the library provides it. */
        export interface NoteFiles {
          read(path: string): Promise<Note | undefined>;
          write(path: string, notes: readonly Note[]): Promise<void>;
          list(): Promise<Result<readonly string[], Door>>;
          size(path: string): Promise<Money | undefined>;
        }

        """

  @id:ports-lines
  Rule: The ports' lines are "/** Every port of the library: a workflow is given the ports it lists. */"; "export interface Ports {"; for each port, in order, "  readonly ", its name, ": ", its name in PascalCase and ";"; "}"; and an empty line

    Scenario: the ports' lines
      When the lines of these ports are written:
        """
        [{"name": "files", "methods": [{"name": "read", "params": [], "output": {"kind": "scalar", "scalar": "text"}, "optional": false}]}, {"name": "systemClock", "methods": [{"name": "now", "params": [], "output": {"kind": "scalar", "scalar": "int"}, "optional": false}]}]
        """
      Then the lines are these, each followed by a line break:
        """
        /** Every port of the library: a workflow is given the ports it lists. */
        export interface Ports {
          readonly files: Files;
          readonly systemClock: SystemClock;
        }

        """

  @id:types-module
  Rule: A types module is the header of a file generated from "the shape file"; then, when its declared types are written in their own files, for each name that the types of its ports' methods' parameters and outputs need from the types module and that is a declared type's name, in that order, "import type { ", the name, " } from './declared/", the name in kebab case and ".ts';", followed by an empty line when there are any, since a port's lines name those types in this file; then, for a service, which has entities or operations, or when the library's types need "Money" from the types module, the lines "/** An amount of money in whole cents: 10 dollars is 1000. */", "export type Money = number;" and an empty line; the JSON prelude when the library's types need "Json"; the result prelude when they need "Result"; the lines of each machine; the declarations, which are the lines of each declared type when they are written in place, and otherwise, for each declared type, "export * from './declared/", its name in kebab case and ".ts';"; then, when there are declarations and the last of them is not an empty line, an empty line; the lines of each port, in order, and then the ports' lines, when the shape declares ports; the type lines of each entity; and the type lines of each operation; all joined by line breaks, with the white space at the end replaced by one line break

    Scenario: a types module with its declared types in place
      When the types module is written with its declared types in place
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** An amount of money in whole cents: 10 dollars is 1000. */
        export type Money = number;

        /** Any JSON value. */
        export type Json = string | number | boolean | null | readonly Json[] | JsonObject;
        export interface JsonObject {
          readonly [key: string]: Json;
        }

        /** Whether a value is a JSON object: not null and not a list. */
        export function isObject(value: unknown): value is JsonObject {
          return typeof value === 'object' && value !== null && !Array.isArray(value);
        }

        /** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */
        export function isJsonArray(value: Json | undefined): value is readonly Json[] {
          return Array.isArray(value);
        }

        /** A value, or the reason it could not be produced. */
        export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

        export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
          return { ok: true, value };
        }

        export function err<E>(error: E): { readonly ok: false; readonly error: E } {
          return { ok: false, error };
        }

        export const CART_STATUS_VALUES = ['open', 'paid'] as const;
        export type CartStatus = (typeof CART_STATUS_VALUES)[number];
        export const CART_STATUS_TRANSITIONS: readonly (readonly [CartStatus, CartStatus])[] = [
          ['open', 'paid'],
          ['paid', 'open'],
        ];

        export const LIGHT_VALUES = ['off', 'on'] as const;
        export type Light = (typeof LIGHT_VALUES)[number];
        export const LIGHT_TRANSITIONS: readonly (readonly [Light, Light])[] = [
        ];

        export const COLOR_VALUES = ['red', 'it\'s'] as const;
        export type Color = (typeof COLOR_VALUES)[number];

        export type Report = {
          readonly total: Money;
          readonly note?: string;
          readonly steps: readonly Step[];
          readonly light: Light;
        };

        export type Step =
          | { readonly kind: 'add'; readonly amount: number; readonly by?: Report }
          | Memo
          | { readonly kind: 'stop' };

        export type Memo = {
          readonly kind: 'memo';
          readonly text: string;
        };

        export type Nothing = {
        };

        export type CartFields = {
          readonly total: Money;
          readonly status: CartStatus;
          readonly note: string;
        };
        export type Cart = CartFields & { readonly id: number };

        export type LineItemFields = {
          readonly qty: number;
          readonly gift: boolean;
        };
        export type LineItem = LineItemFields & { readonly id: number };

        /** What applyCoupon receives: the cart as it is, and the request's fields. */
        export type ApplyCouponInput = {
          readonly cart: CartFields;
          readonly code: string;
        };
        export type ApplyCouponRequest = {
          readonly code: string;
        };
        /** What applyCoupon returns: the new total, status. */
        export type ApplyCouponOutput = {
          readonly total: Money;
          readonly status: CartStatus;
          readonly discount: Money;
        };

        /** What splitBill receives. */
        export type SplitBillInput = {
          readonly total: Money;
          readonly ways: number;
        };
        export type SplitBillRequest = {
          readonly total: Money;
          readonly ways: number;
        };
        /** What splitBill returns. */
        export type SplitBillOutput = {
          readonly share: Money;
        };

        /** What touch receives: the ghost as it is, and the request's fields. */
        export type TouchInput = {
          readonly ghost: GhostFields;
        };
        export type TouchRequest = {
        };
        /** What touch returns: the new seen. */
        export type TouchOutput = {
        };
        """

    Scenario: a types module with its declared types in their own files
      When the types module is written with its declared types in their own files
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** An amount of money in whole cents: 10 dollars is 1000. */
        export type Money = number;

        /** Any JSON value. */
        export type Json = string | number | boolean | null | readonly Json[] | JsonObject;
        export interface JsonObject {
          readonly [key: string]: Json;
        }

        /** Whether a value is a JSON object: not null and not a list. */
        export function isObject(value: unknown): value is JsonObject {
          return typeof value === 'object' && value !== null && !Array.isArray(value);
        }

        /** Whether a JSON value is a list. Unlike `Array.isArray`, it keeps the items typed as JSON. */
        export function isJsonArray(value: Json | undefined): value is readonly Json[] {
          return Array.isArray(value);
        }

        /** A value, or the reason it could not be produced. */
        export type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

        export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
          return { ok: true, value };
        }

        export function err<E>(error: E): { readonly ok: false; readonly error: E } {
          return { ok: false, error };
        }

        export const CART_STATUS_VALUES = ['open', 'paid'] as const;
        export type CartStatus = (typeof CART_STATUS_VALUES)[number];
        export const CART_STATUS_TRANSITIONS: readonly (readonly [CartStatus, CartStatus])[] = [
          ['open', 'paid'],
          ['paid', 'open'],
        ];

        export const LIGHT_VALUES = ['off', 'on'] as const;
        export type Light = (typeof LIGHT_VALUES)[number];
        export const LIGHT_TRANSITIONS: readonly (readonly [Light, Light])[] = [
        ];

        export * from './declared/color.ts';
        export * from './declared/report.ts';
        export * from './declared/step.ts';
        export * from './declared/memo.ts';
        export * from './declared/nothing.ts';

        export type CartFields = {
          readonly total: Money;
          readonly status: CartStatus;
          readonly note: string;
        };
        export type Cart = CartFields & { readonly id: number };

        export type LineItemFields = {
          readonly qty: number;
          readonly gift: boolean;
        };
        export type LineItem = LineItemFields & { readonly id: number };

        /** What applyCoupon receives: the cart as it is, and the request's fields. */
        export type ApplyCouponInput = {
          readonly cart: CartFields;
          readonly code: string;
        };
        export type ApplyCouponRequest = {
          readonly code: string;
        };
        /** What applyCoupon returns: the new total, status. */
        export type ApplyCouponOutput = {
          readonly total: Money;
          readonly status: CartStatus;
          readonly discount: Money;
        };

        /** What splitBill receives. */
        export type SplitBillInput = {
          readonly total: Money;
          readonly ways: number;
        };
        export type SplitBillRequest = {
          readonly total: Money;
          readonly ways: number;
        };
        /** What splitBill returns. */
        export type SplitBillOutput = {
          readonly share: Money;
        };

        /** What touch receives: the ghost as it is, and the request's fields. */
        export type TouchInput = {
          readonly ghost: GhostFields;
        };
        export type TouchRequest = {
        };
        /** What touch returns: the new seen. */
        export type TouchOutput = {
        };
        """

    Scenario: a service with no machines and no declared types has no extra empty line
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[{"kind":"operation","name":"ping","input":[],"changes":[],"output":[],"access":"public"}],"functions":[],"types":[]}
        """
      When the types module is written with its declared types in their own files
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** An amount of money in whole cents: 10 dollars is 1000. */
        export type Money = number;

        /** What ping receives. */
        export type PingInput = {
        };
        export type PingRequest = {
        };
        /** What ping returns. */
        export type PingOutput = {
        };
        """

    Scenario: a library that needs nothing from the types module
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"add","params":[{"name":"a","type":{"kind":"scalar","scalar":"int"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false}],"types":[]}
        """
      When the types module is written with its declared types in place
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.
        """

    Scenario: a library that needs money
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"half","params":[{"name":"a","type":{"kind":"scalar","scalar":"money"}}],"output":{"kind":"scalar","scalar":"money"},"uses":[],"internal":false}],"types":[{"kind":"enum","name":"Size","values":["s"]}]}
        """
      When the types module is written with its declared types in their own files
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** An amount of money in whole cents: 10 dollars is 1000. */
        export type Money = number;

        export * from './declared/size.ts';
        """

    Scenario: a library with ports, its declared types in place
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false,"ports":["files","clock"]}],"types":[{"kind":"record","name":"Note","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false}]}],"ports":[{"name":"files","methods":[{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"named","name":"Note"},"optional":true},{"name":"list","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"optional":false}]},{"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"scalar","scalar":"int"},"optional":false}]}]}
        """
      When the types module is written with its declared types in place
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        export type Note = {
          readonly title: string;
        };

        /** The port files: the code that imports the library provides it. */
        export interface Files {
          read(path: string): Promise<Note | undefined>;
          list(dir: string): Promise<readonly string[]>;
        }

        /** The port clock: the code that imports the library provides it. */
        export interface Clock {
          now(): Promise<number>;
        }

        /** Every port of the library: a workflow is given the ports it lists. */
        export interface Ports {
          readonly files: Files;
          readonly clock: Clock;
        }
        """

    Scenario: a library with ports, its declared types in their own files
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"index","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"scalar","scalar":"int"},"uses":[],"internal":false,"ports":["files","clock"]}],"types":[{"kind":"record","name":"Note","fields":[{"name":"title","type":{"kind":"scalar","scalar":"text"},"optional":false}]}],"ports":[{"name":"files","methods":[{"name":"read","params":[{"name":"path","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"named","name":"Note"},"optional":true},{"name":"list","params":[{"name":"dir","type":{"kind":"scalar","scalar":"text"}}],"output":{"kind":"list","of":{"kind":"scalar","scalar":"text"}},"optional":false}]},{"name":"clock","methods":[{"name":"now","params":[],"output":{"kind":"scalar","scalar":"int"},"optional":false}]}]}
        """
      When the types module is written with its declared types in their own files
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Note } from './declared/note.ts';

        export * from './declared/note.ts';

        /** The port files: the code that imports the library provides it. */
        export interface Files {
          read(path: string): Promise<Note | undefined>;
          list(dir: string): Promise<readonly string[]>;
        }

        /** The port clock: the code that imports the library provides it. */
        export interface Clock {
          now(): Promise<number>;
        }

        /** Every port of the library: a workflow is given the ports it lists. */
        export interface Ports {
          readonly files: Files;
          readonly clock: Clock;
        }
        """

  @id:types-file
  Rule: A shape's types file is its types module with its declared types in their own files

    Scenario: a shape's types file
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"half","params":[{"name":"a","type":{"kind":"scalar","scalar":"money"}}],"output":{"kind":"scalar","scalar":"money"},"uses":[],"internal":false}],"types":[{"kind":"enum","name":"Size","values":["s"]}]}
        """
      When the types file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** An amount of money in whole cents: 10 dollars is 1000. */
        export type Money = number;

        export * from './declared/size.ts';
        """

  @id:types-text
  Rule: A shape's types text is its types module with its declared types in place

    Scenario: a shape's types text
      Given this shape:
        """
        {"machines":[],"entities":[],"operations":[],"functions":[{"kind":"function","name":"half","params":[{"name":"a","type":{"kind":"scalar","scalar":"money"}}],"output":{"kind":"scalar","scalar":"money"},"uses":[],"internal":false}],"types":[{"kind":"enum","name":"Size","values":["s"]}]}
        """
      When the types text is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        /** An amount of money in whole cents: 10 dollars is 1000. */
        export type Money = number;

        export const SIZE_VALUES = ['s'] as const;
        export type Size = (typeof SIZE_VALUES)[number];
        """
