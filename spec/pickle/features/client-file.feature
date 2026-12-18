Feature: A service's typed client
  Every service build writes a typed client, src/client/index.ts, from the service's client
  contract alone: an interface for each record, and createClient, whose result has a group of calls
  for each entity, named by its collection path in camel case, and operations for the operations of
  their own. Each call sends one request and gives back a ClientReply: the value when the service
  did what was asked, or the error it named. A call never throws. The client imports nothing, so it
  can be copied into any project that has fetch, and pickle client writes the same file from a
  service's contract.json. These rules say how its text comes from the client contract.

  Contract types, fields, calls and client contracts are written as JSON, as client-contract.feature
  makes them. A call needs a signed-in caller when its access is authenticated.

  @id:client-type
  Rule: A contract type's client type is its type in TypeScript, by its kind: a scalar is "string" for text, "boolean" for bool, and "number" for int and money; a link is "number", the id of the record it names; a state is each of its states quoted, separated by " | "; and a record is its entity's name

    Scenario: the client type of each kind of contract type
      When the client type of each of these contract types is written:
        """
        [
         {"kind":"scalar","scalar":"int"},
         {"kind":"scalar","scalar":"money"},
         {"kind":"scalar","scalar":"text"},
         {"kind":"scalar","scalar":"bool"},
         {"kind":"link","entity":"Member"},
         {"kind":"state","states":["open","paid"]},
         {"kind":"state","states":["dim"]},
         {"kind":"record","entity":"Cart"}
        ]
        """
      Then the texts are:
        """
        [
         "number",
         "number",
         "string",
         "boolean",
         "number",
         "'open' | 'paid'",
         "'dim'",
         "Cart"
        ]
        """

  @id:client-field
  Rule: A contract field's client field is "readonly ", its name, "?" when it is optional, ": ", its client type, and " | null" when it is nullable

    Scenario: the client field of fields that are optional, nullable, both or neither
      When the client field of each of these contract fields is written:
        """
        [
         {"name":"total","type":{"kind":"scalar","scalar":"money"}},
         {"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":true},
         {"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true},
         {"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true,"optional":true},
         {"name":"owner","type":{"kind":"link","entity":"Member"},"optional":true},
         {"name":"to","type":{"kind":"state","states":["open","paid","void"]}}
        ]
        """
      Then the texts are:
        """
        [
         "readonly total: number",
         "readonly total?: number",
         "readonly note: string | null",
         "readonly note?: string | null",
         "readonly owner?: number",
         "readonly to: 'open' | 'paid' | 'void'"
        ]
        """

  @id:client-object
  Rule: The client object of a list of contract fields is "Record<string, never>" when the list is empty, and otherwise "{ ", the client field of each, in order, separated by "; ", and " }"

    Scenario: the client object of no fields, one field and two
      When the client object of each of these lists of contract fields is written:
        """
        [
         [],
         [{"name":"total","type":{"kind":"scalar","scalar":"money"}}],
         [{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true},{"name":"owner","type":{"kind":"link","entity":"Member"},"optional":true}]
        ]
        """
      Then the texts are:
        """
        [
         "Record<string, never>",
         "{ readonly total: number }",
         "{ readonly note: string | null; readonly owner?: number }"
        ]
        """

  @id:client-value
  Rule: A call's client value, the type of what it gives back, is, by the kind of its reply: a record, its entity's name; a page, "ClientPage<", its entity's name and ">"; and fields, the client object of its fields

    Scenario: the client value of each kind of reply
      When the client value of each of these replies is written:
        """
        [
         {"kind":"record","entity":"Cart"},
         {"kind":"page","entity":"Cart"},
         {"kind":"fields","fields":[]},
         {"kind":"fields","fields":[{"name":"cart","type":{"kind":"record","entity":"Cart"}},{"name":"discount","type":{"kind":"scalar","scalar":"money"}}]}
        ]
        """
      Then the texts are:
        """
        [
         "Cart",
         "ClientPage<Cart>",
         "Record<string, never>",
         "{ readonly cart: Cart; readonly discount: number }"
        ]
        """

  @id:client-record
  Rule: A contract record's client record is these lines: "/** A ", its name, ", as the service gives it back. */"; "export interface ", its name, " {"; for each of its fields, in order, two spaces, its client field and ";"; and "}"

    Scenario: the client record of a record with a state, a field that may hold null and a link
      When the client record of this contract record is written:
        """
        {"name":"Cart","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"state","states":["open","paid"]}},{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true},{"name":"owner","type":{"kind":"link","entity":"Member"}}]}
        """
      Then the lines are:
        """
        [
         "/** A Cart, as the service gives it back. */",
         "export interface Cart {",
         "  readonly id: number;",
         "  readonly total: number;",
         "  readonly status: 'open' | 'paid';",
         "  readonly note: string | null;",
         "  readonly owner: number;",
         "}"
        ]
        """

    Scenario: the client record of a record that has only its id
      When the client record of this contract record is written:
        """
        {"name":"Box","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}}]}
        """
      Then the lines are:
        """
        [
         "/** A Box, as the service gives it back. */",
         "export interface Box {",
         "  readonly id: number;",
         "}"
        ]
        """

  @id:client-call
  Rule: A call's client call is three lines. The first is "/** ", its summary, then, when it needs a signed-in caller, " Needs a signed-in caller." when it lists no role, and otherwise " Needs a signed-in caller with one of these roles: ", its roles separated by ", ", and "."; then " */". The second is its name, ": (", its parameters separated by ", ", and ") =>", where its parameters are "id: number" when its path holds ":id"; then "query: ", the client object of its query and " = {}" when its query has fields; then "input: " and the client object of its input when its input has fields. The third is "  send<", its client value, then, when it has reasons, ", " and its reasons, each quoted, separated by " | ", then ">(options, { ", its parts separated by ", ", and " }),", where its parts are "method: '", its method and "'"; "path: `", its path with each ":id" written "${id}", and "`"; "query" when its query has fields; "input" when its input has fields, or else "input: {}" when its method is POST; "authenticated: true" when it needs a signed-in caller, and otherwise "authenticated: false"; and "status: " and its status

    Scenario: creating a record, with fields a request may leave out, for callers with a role
      When the client call of this call is written:
        """
        {"group":"carts","name":"create","method":"POST","path":"/carts","access":"authenticated","summary":"Create a Cart.","roles":["clerk"],"query":[],"input":[{"name":"total","type":{"kind":"scalar","scalar":"money"},"optional":true},{"name":"note","type":{"kind":"scalar","scalar":"text"},"nullable":true,"optional":true},{"name":"owner","type":{"kind":"link","entity":"Member"}}],"status":201,"reply":{"kind":"record","entity":"Cart"},"reasons":[]}
        """
      Then the lines are:
        """
        [
         "/** Create a Cart. Needs a signed-in caller with one of these roles: clerk. */",
         "create: (input: { readonly total?: number; readonly note?: string | null; readonly owner: number }) =>",
         "  send<Cart>(options, { method: 'POST', path: `/carts`, input, authenticated: true, status: 201 }),"
        ]
        """

    Scenario: listing records, with a query
      When the client call of this call is written:
        """
        {"group":"carts","name":"list","method":"GET","path":"/carts","access":"authenticated","summary":"List Cart records, oldest first.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"owner","type":{"kind":"link","entity":"Member"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Cart"},"reasons":[]}
        """
      Then the lines are:
        """
        [
         "/** List Cart records, oldest first. Needs a signed-in caller. */",
         "list: (query: { readonly limit?: number; readonly after?: number; readonly owner?: number } = {}) =>",
         "  send<ClientPage<Cart>>(options, { method: 'GET', path: `/carts`, query, authenticated: true, status: 200 }),"
        ]
        """

    Scenario: reading one record of a public entity, by its id
      When the client call of this call is written:
        """
        {"group":"lineItems","name":"get","method":"GET","path":"/line-items/:id","access":"public","summary":"Read one LineItem.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"LineItem"},"reasons":[]}
        """
      Then the lines are:
        """
        [
         "/** Read one LineItem. */",
         "get: (id: number) =>",
         "  send<LineItem>(options, { method: 'GET', path: `/line-items/${id}`, authenticated: false, status: 200 }),"
        ]
        """

    Scenario: moving a machine field, for callers with one of two roles
      When the client call of this call is written:
        """
        {"group":"carts","name":"moveStatus","method":"POST","path":"/carts/:id/status","access":"authenticated","summary":"Move status to another state.","roles":["clerk","lead"],"query":[],"input":[{"name":"to","type":{"kind":"state","states":["open","paid","void"]}}],"status":200,"reply":{"kind":"record","entity":"Cart"},"reasons":[]}
        """
      Then the lines are:
        """
        [
         "/** Move status to another state. Needs a signed-in caller with one of these roles: clerk, lead. */",
         "moveStatus: (id: number, input: { readonly to: 'open' | 'paid' | 'void' }) =>",
         "  send<Cart>(options, { method: 'POST', path: `/carts/${id}/status`, input, authenticated: true, status: 200 }),"
        ]
        """

    Scenario: an operation on a record, with an input and reasons, which lists no role
      When the client call of this call is written:
        """
        {"group":"carts","name":"applyCoupon","method":"POST","path":"/carts/:id/apply-coupon","access":"authenticated","summary":"Operation applyCoupon on one Cart; it changes total.","roles":[],"query":[],"input":[{"name":"code","type":{"kind":"scalar","scalar":"text"}}],"status":200,"reply":{"kind":"fields","fields":[{"name":"cart","type":{"kind":"record","entity":"Cart"}},{"name":"discount","type":{"kind":"scalar","scalar":"money"}}]},"reasons":["expired","used"]}
        """
      Then the lines are:
        """
        [
         "/** Operation applyCoupon on one Cart; it changes total. Needs a signed-in caller. */",
         "applyCoupon: (id: number, input: { readonly code: string }) =>",
         "  send<{ readonly cart: Cart; readonly discount: number }, 'expired' | 'used'>(options, { method: 'POST', path: `/carts/${id}/apply-coupon`, input, authenticated: true, status: 200 }),"
        ]
        """

    Scenario: a public operation on a record, with no input
      When the client call of this call is written:
        """
        {"group":"httpServers","name":"reset","method":"POST","path":"/http-servers/:id/reset","access":"public","summary":"Operation reset on one HTTPServer.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[{"name":"httpServer","type":{"kind":"record","entity":"HTTPServer"}},{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}]},"reasons":[]}
        """
      Then the lines are:
        """
        [
         "/** Operation reset on one HTTPServer. */",
         "reset: (id: number) =>",
         "  send<{ readonly httpServer: HTTPServer; readonly ok: boolean }>(options, { method: 'POST', path: `/http-servers/${id}/reset`, input: {}, authenticated: false, status: 200 }),"
        ]
        """

    Scenario: an operation of its own, with no input and nothing to give back but a reason
      When the client call of this call is written:
        """
        {"group":"operations","name":"ping","method":"POST","path":"/operations/ping","access":"authenticated","summary":"Operation ping.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[]},"reasons":["asleep"]}
        """
      Then the lines are:
        """
        [
         "/** Operation ping. Needs a signed-in caller. */",
         "ping: () =>",
         "  send<Record<string, never>, 'asleep'>(options, { method: 'POST', path: `/operations/ping`, input: {}, authenticated: true, status: 200 }),"
        ]
        """

  @id:client-prelude
  Rule: The client prelude is the lines shown below: the interface ClientPage, the types ClientReply and ClientFetch, and the interface ClientOptions, each with its comment and each followed by an empty line

    Scenario: the client prelude
      When the client prelude is written
      Then the lines are:
        """
        [
         "/** A page of records, oldest first, and the after that reads the next page, or null when this page is the last. */",
         "export interface ClientPage<T> {",
         "  readonly items: readonly T[];",
         "  readonly next: number | null;",
         "}",
         "",
         "/**",
         " * What a call gives back; a call never throws. When the service did what was asked, ok is true,",
         " * with the status and the value. Otherwise ok is false, with the status, the error the service",
         " * named, the reason when an operation refused, and the whole body. When no reply came, the status",
         " * is 0 and the error is unreachable; a reply the service would not write has the error",
         " * unexpected-reply.",
         " */",
         "export type ClientReply<T, Reason extends string = never> =",
         "  | { readonly ok: true; readonly status: number; readonly value: T }",
         "  | { readonly ok: false; readonly status: number; readonly error: string; readonly reason?: Reason; readonly body: unknown };",
         "",
         "/** The part of fetch a client uses. */",
         "export type ClientFetch = (",
         "  url: string,",
         "  init: { readonly method: string; readonly headers: Record<string, string>; readonly body?: string },",
         ") => Promise<{ readonly status: number; text(): Promise<string> }>;",
         "",
         "/** How a client reaches the service. */",
         "export interface ClientOptions {",
         "  /** Where the service listens, such as http://localhost:3000. */",
         "  readonly url: string;",
         "  /** The bearer token for a call that needs a signed-in caller, or null to send none. */",
         "  readonly token?: () => string | null | Promise<string | null>;",
         "  /** What sends each request; the global fetch when it is left out. */",
         "  readonly fetch?: ClientFetch;",
         "}",
         ""
        ]
        """

  @id:client-helpers
  Rule: The client helpers are the lines shown below: the functions send, which sends one call and reads its reply, parse and textOf, each with its comment, with an empty line between each two

    Scenario: the client helpers
      When the client helpers are written
      Then the lines are:
        """
        [
         "/** Sends one call to the service and reads its reply. */",
         "async function send<T, Reason extends string = never>(",
         "  options: ClientOptions,",
         "  call: {",
         "    readonly method: 'GET' | 'POST';",
         "    readonly path: string;",
         "    readonly query?: Record<string, number | undefined>;",
         "    readonly input?: object;",
         "    readonly authenticated: boolean;",
         "    readonly status: number;",
         "  },",
         "): Promise<ClientReply<T, Reason>> {",
         "  const pairs = Object.entries(call.query ?? {}).flatMap(([name, value]) => (value === undefined ? [] : [`${name}=${value}`]));",
         "  const url = options.url.replace(/\\/+$/, '') + call.path + (pairs.length === 0 ? '' : `?${pairs.join('&')}`);",
         "  const fetcher: ClientFetch = options.fetch ?? fetch;",
         "  let status: number;",
         "  let text: string;",
         "  try {",
         "    const token = call.authenticated && options.token !== undefined ? await options.token() : null;",
         "    const response = await fetcher(url, {",
         "      method: call.method,",
         "      headers: {",
         "        accept: 'application/json',",
         "        ...(call.input === undefined ? {} : { 'content-type': 'application/json' }),",
         "        ...(token === null ? {} : { authorization: `Bearer ${token}` }),",
         "      },",
         "      ...(call.input === undefined ? {} : { body: JSON.stringify(call.input) }),",
         "    });",
         "    status = response.status;",
         "    text = await response.text();",
         "  } catch (error) {",
         "    return { ok: false, status: 0, error: 'unreachable', body: error instanceof Error ? error.message : String(error) };",
         "  }",
         "  const body = parse(text);",
         "  if (status === call.status && body.json) {",
         "    return { ok: true, status, value: body.value as T };",
         "  }",
         "  const error = textOf(body.value, 'error');",
         "  const reason = textOf(body.value, 'reason');",
         "  return {",
         "    ok: false,",
         "    status,",
         "    error: error ?? 'unexpected-reply',",
         "    ...(reason === undefined ? {} : { reason: reason as Reason }),",
         "    body: body.value,",
         "  };",
         "}",
         "",
         "/** The JSON a reply holds, or its text when it holds none. */",
         "function parse(text: string): { readonly json: boolean; readonly value: unknown } {",
         "  try {",
         "    const value: unknown = JSON.parse(text);",
         "    return { json: true, value };",
         "  } catch {",
         "    return { json: false, value: text };",
         "  }",
         "}",
         "",
         "/** The text a reply gives under a name, when it is an object that gives one. */",
         "function textOf(body: unknown, name: string): string | undefined {",
         "  if (typeof body !== 'object' || body === null) {",
         "    return undefined;",
         "  }",
         "  const value: unknown = Object.getOwnPropertyDescriptor(body, name)?.value;",
         "  return typeof value === 'string' ? value : undefined;",
         "}"
        ]
        """

  @id:client-file
  Rule: A client file is these lines, each followed by a line break: "// Generated by pickle from the contract of the service ", its service, ". Do not edit: change the service's shape file instead."; an empty line; the lines of the client prelude; for each of its records, in order, the lines of its client record and an empty line; "/** A client for the service ", its service, ": a group of calls for each entity, and operations for the operations of their own. */"; "export function createClient(options: ClientOptions) {"; "  return {"; for each group its calls name, in the order of each group's first call, four spaces, the group and ": {", then each line of the client call of each of its calls, in order, after six spaces, and "    },"; "  };"; "}"; an empty line; "/** What createClient gives back. */"; "export type ServiceClient = ReturnType<typeof createClient>;"; an empty line; and the lines of the client helpers

    Scenario: the client of a small service, whose operation of its own comes between two calls of one group
      When the client file of this client contract is written:
        """
        {"service":"tools","records":[{"name":"Tool","fields":[{"name":"id","type":{"kind":"scalar","scalar":"int"}},{"name":"name","type":{"kind":"scalar","scalar":"text"}}]}],"calls":[{"group":"tools","name":"create","method":"POST","path":"/tools","access":"public","summary":"Create a Tool.","query":[],"input":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"status":201,"reply":{"kind":"record","entity":"Tool"},"reasons":[]},{"group":"tools","name":"list","method":"GET","path":"/tools","access":"public","summary":"List Tool records, oldest first.","query":[{"name":"limit","type":{"kind":"scalar","scalar":"int"},"optional":true},{"name":"after","type":{"kind":"scalar","scalar":"int"},"optional":true}],"input":[],"status":200,"reply":{"kind":"page","entity":"Tool"},"reasons":[]},{"group":"tools","name":"get","method":"GET","path":"/tools/:id","access":"public","summary":"Read one Tool.","query":[],"input":[],"status":200,"reply":{"kind":"record","entity":"Tool"},"reasons":[]},{"group":"operations","name":"ping","method":"POST","path":"/operations/ping","access":"public","summary":"Operation ping.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[]},"reasons":[]},{"group":"tools","name":"sharpen","method":"POST","path":"/tools/:id/sharpen","access":"authenticated","summary":"Operation sharpen on one Tool.","query":[],"input":[],"status":200,"reply":{"kind":"fields","fields":[{"name":"tool","type":{"kind":"record","entity":"Tool"}}]},"reasons":["blunt"]}]}
        """
      Then the file is these lines, each followed by a line break, where the line "<prelude>" stands for the lines of the client prelude and the line "<helpers>" for the lines of the client helpers:
        """
        // Generated by pickle from the contract of the service tools. Do not edit: change the service's shape file instead.

        <prelude>
        /** A Tool, as the service gives it back. */
        export interface Tool {
          readonly id: number;
          readonly name: string;
        }

        /** A client for the service tools: a group of calls for each entity, and operations for the operations of their own. */
        export function createClient(options: ClientOptions) {
          return {
            tools: {
              /** Create a Tool. */
              create: (input: { readonly name: string }) =>
                send<Tool>(options, { method: 'POST', path: `/tools`, input, authenticated: false, status: 201 }),
              /** List Tool records, oldest first. */
              list: (query: { readonly limit?: number; readonly after?: number } = {}) =>
                send<ClientPage<Tool>>(options, { method: 'GET', path: `/tools`, query, authenticated: false, status: 200 }),
              /** Read one Tool. */
              get: (id: number) =>
                send<Tool>(options, { method: 'GET', path: `/tools/${id}`, authenticated: false, status: 200 }),
              /** Operation sharpen on one Tool. Needs a signed-in caller. */
              sharpen: (id: number) =>
                send<{ readonly tool: Tool }, 'blunt'>(options, { method: 'POST', path: `/tools/${id}/sharpen`, input: {}, authenticated: true, status: 200 }),
            },
            operations: {
              /** Operation ping. */
              ping: () =>
                send<Record<string, never>>(options, { method: 'POST', path: `/operations/ping`, input: {}, authenticated: false, status: 200 }),
            },
          };
        }

        /** What createClient gives back. */
        export type ServiceClient = ReturnType<typeof createClient>;

        <helpers>
        """
