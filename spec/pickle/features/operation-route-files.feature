Feature: Operation route files
  An operation on no entity has a handler, which runs it as a route and as a command, and the
  routes module gathers every route and command of the service. These rules say how the handlers,
  the operations file and the routes module are written. A line break is a line feed.

  Shapes are written as JSON. Unless a scenario says otherwise, the shape has the machines
  CartStatus and light; the entities Cart, which has a CartStatus, Box, which is public, and
  LineItem, which has a light; the operations applyCoupon and pay on Cart, recount on LineItem,
  splitBill and ping on no entity, and touch, on an entity the shape does not have; only a
  caller with the role lead or member may call ping.

  Background:
    Given this shape:
      """
      {"machines": [
        {"name":"CartStatus","states":["open","paid"],"initial":"open","transitions":[{"from":"open","to":"paid"}],"requires":[]},
        {"name":"light","states":["off","on"],"initial":"off","transitions":[],"requires":[]}
       ],
       "entities": [
        {"name":"Cart","fields":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"name":"Box","fields":[{"name":"size","type":{"kind":"scalar","scalar":"int"}}],"access":"public"},
        {"name":"LineItem","fields":[{"name":"qty","type":{"kind":"scalar","scalar":"int"}},{"name":"glow","type":{"kind":"machine","machine":"light"}}],"access":"public"}
       ],
       "operations": [
        {"kind":"operation","name":"applyCoupon","on":"Cart","input":[{"name":"percent","type":{"kind":"scalar","scalar":"int"}}],"changes":["total"],"output":[],"access":"authenticated"},
        {"kind":"operation","name":"pay","on":"Cart","input":[],"changes":["status","note"],"output":[{"name":"receipt","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
        {"kind":"operation","name":"recount","on":"LineItem","input":[{"name":"by","type":{"kind":"scalar","scalar":"int"}}],"changes":["qty","glow"],"output":[],"access":"public"},
        {"kind":"operation","name":"splitBill","input":[{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"ways","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"share","type":{"kind":"scalar","scalar":"money"}}],"access":"public"},
        {"kind":"operation","name":"ping","input":[],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated","roles":["lead","member"]},
        {"kind":"operation","name":"touch","on":"Ghost","input":[],"changes":["seen"],"output":[],"access":"public"}
       ],
       "functions": [],
       "types": []}
      """

  @id:operation-handler-code
  Rule: An operation's handler is these lines, joined by line breaks: "/** ", its name, ": ", the names of its input fields separated by ", ", or "no input" when it has no input fields, " to ", the names of its output fields separated by ", ", and ". */"; "function ", its name, "Handler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {"; "  return (raw) => {"; "    const problems: string[] = [];"; "    const request = decode", its name in Pascal case, "Request(raw.body, problems);"; "    if (request === undefined) {"; "      return Promise.resolve(invalid(problems));"; "    }"; its checked call with replies promised, each line after four spaces; "    return Promise.resolve(reply(200, { ", each of its output fields as its name, ": output." and its name, separated by ", ", " }));"; "  };"; and "}"

    Scenario: the handler of an operation with input
      When the handler of the operation "splitBill" is written
      Then the code is:
        """
        /** splitBill: total, ways to share. */
        function splitBillHandler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {
          return (raw) => {
            const problems: string[] = [];
            const request = decodeSplitBillRequest(raw.body, problems);
            if (request === undefined) {
              return Promise.resolve(invalid(problems));
            }
            const input: SplitBillInput = { total: request.total, ways: request.ways };
            const unmet = unmetSplitBillAssumptions(input);
            if (unmet.length > 0) {
              return Promise.resolve(preconditionFailed(unmet));
            }
            const output = splitBill(input);
            const broken = brokenSplitBillInvariants(input, output);
            if (broken.length > 0) {
              ports.logger.error('invariant-broken', { operation: 'splitBill', broken });
              return Promise.resolve(internalError());
            }
            return Promise.resolve(reply(200, { share: output.share }));
          };
        }
        """

    Scenario: the handler of an operation with no input
      When the handler of the operation "ping" is written
      Then the code is:
        """
        /** ping: no input to ok. */
        function pingHandler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {
          return (raw) => {
            const problems: string[] = [];
            const request = decodePingRequest(raw.body, problems);
            if (request === undefined) {
              return Promise.resolve(invalid(problems));
            }
            const input: PingInput = {  };
            const unmet = unmetPingAssumptions(input);
            if (unmet.length > 0) {
              return Promise.resolve(preconditionFailed(unmet));
            }
            const output = ping(input);
            const broken = brokenPingInvariants(input, output);
            if (broken.length > 0) {
              ports.logger.error('invariant-broken', { operation: 'ping', broken });
              return Promise.resolve(internalError());
            }
            return Promise.resolve(reply(200, { ok: output.ok }));
          };
        }
        """

  @id:operations-file
  Rule: The operations file is the header of a file generated from "the shape file"; then, when any operation is on no entity, "import type { Command, Ports, Reply, Route, RouteRequest } from '@pickle/runtime';", "import { internalError, invalid, preconditionFailed, ", then "refused, " when any of those operations refuses, "reply } from '@pickle/runtime';", for each of those operations "import { ", its name, " } from '../logic/", its name in kebab case, ".ts';", then "import type { ", their input types separated by ", ", " } from '../types/index.ts';" and "import { ", their codec names sorted in order of their UTF-16 code units and separated by ", ", " } from './codec.ts';", and otherwise "import type { Command, Ports, Route } from '@pickle/runtime';"; an empty line; for each of those operations, its handler and an empty line; "export function operationRoutes(", P, ": Ports): readonly Route[] {"; "  return ["; for each of those operations, "    { method: 'POST', path: '/operations/", its name in kebab case, "', policy: ", the policy for its access needing its roles, or no roles when it has none, ", handle: ", its name, "Handler(ports) },"; "  ];"; "}"; an empty line; "export function operationCommands(", P, ": Ports): readonly Command[] {"; "  return ["; for each of those operations, "    { name: '", its name in kebab case, "', summary: ", its summary quoted, ", run: (input) => ", its name, "Handler(ports)({ params: {}, query: {}, body: input, principal: undefined }) },"; "  ];"; "}"; and an empty line; all joined by line breaks; P is "ports" when any operation is on no entity and "_ports" otherwise; an operation's codec names are "decode", its name in Pascal case and "Request", "unmet", its name in Pascal case and "Assumptions", and "broken", its name in Pascal case and "Invariants"; its summary is its name, ": " and the names of its input fields separated by ", ", or "no input" when it has no input fields

    Scenario: the operations file of a shape with operations of its own
      When the operations file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Command, Ports, Reply, Route, RouteRequest } from '@pickle/runtime';
        import { internalError, invalid, preconditionFailed, reply } from '@pickle/runtime';
        import { splitBill } from '../logic/split-bill.ts';
        import { ping } from '../logic/ping.ts';
        import type { SplitBillInput, PingInput } from '../types/index.ts';
        import { brokenPingInvariants, brokenSplitBillInvariants, decodePingRequest, decodeSplitBillRequest, unmetPingAssumptions, unmetSplitBillAssumptions } from './codec.ts';

        /** splitBill: total, ways to share. */
        function splitBillHandler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {
          return (raw) => {
            const problems: string[] = [];
            const request = decodeSplitBillRequest(raw.body, problems);
            if (request === undefined) {
              return Promise.resolve(invalid(problems));
            }
            const input: SplitBillInput = { total: request.total, ways: request.ways };
            const unmet = unmetSplitBillAssumptions(input);
            if (unmet.length > 0) {
              return Promise.resolve(preconditionFailed(unmet));
            }
            const output = splitBill(input);
            const broken = brokenSplitBillInvariants(input, output);
            if (broken.length > 0) {
              ports.logger.error('invariant-broken', { operation: 'splitBill', broken });
              return Promise.resolve(internalError());
            }
            return Promise.resolve(reply(200, { share: output.share }));
          };
        }

        /** ping: no input to ok. */
        function pingHandler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {
          return (raw) => {
            const problems: string[] = [];
            const request = decodePingRequest(raw.body, problems);
            if (request === undefined) {
              return Promise.resolve(invalid(problems));
            }
            const input: PingInput = {  };
            const unmet = unmetPingAssumptions(input);
            if (unmet.length > 0) {
              return Promise.resolve(preconditionFailed(unmet));
            }
            const output = ping(input);
            const broken = brokenPingInvariants(input, output);
            if (broken.length > 0) {
              ports.logger.error('invariant-broken', { operation: 'ping', broken });
              return Promise.resolve(internalError());
            }
            return Promise.resolve(reply(200, { ok: output.ok }));
          };
        }

        export function operationRoutes(ports: Ports): readonly Route[] {
          return [
            { method: 'POST', path: '/operations/split-bill', policy: { access: 'public', reason: 'declared public in the shape file' }, handle: splitBillHandler(ports) },
            { method: 'POST', path: '/operations/ping', policy: { access: 'authenticated', roles: ['lead', 'member'] }, handle: pingHandler(ports) },
          ];
        }

        export function operationCommands(ports: Ports): readonly Command[] {
          return [
            { name: 'split-bill', summary: 'splitBill: total, ways', run: (input) => splitBillHandler(ports)({ params: {}, query: {}, body: input, principal: undefined }) },
            { name: 'ping', summary: 'ping: no input', run: (input) => pingHandler(ports)({ params: {}, query: {}, body: input, principal: undefined }) },
          ];
        }
        """

    Scenario: the operations file of a shape with an operation that may refuse
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Account","fields":[{"name":"balance","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}],
         "operations": [{"kind":"operation","name":"redeem","on":"Account","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":["balance"],"output":[],"refuses":["notEnoughPoints"],"access":"authenticated"},
                        {"kind":"operation","name":"quote","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"points","type":{"kind":"scalar","scalar":"int"}}],"refuses":["tooSmall"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the operations file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Command, Ports, Reply, Route, RouteRequest } from '@pickle/runtime';
        import { internalError, invalid, preconditionFailed, refused, reply } from '@pickle/runtime';
        import { quote } from '../logic/quote.ts';
        import type { QuoteInput } from '../types/index.ts';
        import { brokenQuoteInvariants, decodeQuoteRequest, unmetQuoteAssumptions } from './codec.ts';

        /** quote: cost to points. */
        function quoteHandler(ports: Ports): (raw: RouteRequest) => Promise<Reply> {
          return (raw) => {
            const problems: string[] = [];
            const request = decodeQuoteRequest(raw.body, problems);
            if (request === undefined) {
              return Promise.resolve(invalid(problems));
            }
            const input: QuoteInput = { cost: request.cost };
            const unmet = unmetQuoteAssumptions(input);
            if (unmet.length > 0) {
              return Promise.resolve(preconditionFailed(unmet));
            }
            const output = quote(input);
            if ('refused' in output) {
              return Promise.resolve(refused(output.refused));
            }
            const broken = brokenQuoteInvariants(input, output);
            if (broken.length > 0) {
              ports.logger.error('invariant-broken', { operation: 'quote', broken });
              return Promise.resolve(internalError());
            }
            return Promise.resolve(reply(200, { points: output.points }));
          };
        }

        export function operationRoutes(ports: Ports): readonly Route[] {
          return [
            { method: 'POST', path: '/operations/quote', policy: { access: 'authenticated' }, handle: quoteHandler(ports) },
          ];
        }

        export function operationCommands(ports: Ports): readonly Command[] {
          return [
            { name: 'quote', summary: 'quote: cost', run: (input) => quoteHandler(ports)({ params: {}, query: {}, body: input, principal: undefined }) },
          ];
        }
        """

    Scenario: the operations file of a shape whose only operation is on an entity
      Given this shape:
        """
        {"machines": [

         ],
         "entities": [
          {"name":"Box","fields":[{"name":"size","type":{"kind":"scalar","scalar":"int"}}],"access":"public"}
         ],
         "operations": [
          {"kind":"operation","name":"grow","on":"Box","input":[],"changes":["size"],"output":[],"access":"public"}
         ],
         "functions": [],
         "types": []}
        """
      When the operations file is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Command, Ports, Route } from '@pickle/runtime';

        export function operationRoutes(_ports: Ports): readonly Route[] {
          return [
          ];
        }

        export function operationCommands(_ports: Ports): readonly Command[] {
          return [
          ];
        }
        """

  @id:routes-file
  Rule: The routes module is the header of a file generated from "the shape file"; "import type { Command, Ports, Route } from '@pickle/runtime';"; for each entity, "import { ", its parameter name, "Routes } from './", its name in kebab case, ".ts';"; "import { operationCommands, operationRoutes } from './operations.ts';"; "export { jobs } from './jobs.ts';"; an empty line; "export function routes(ports: Ports): readonly Route[] {"; "  return [", for each entity "...", its parameter name and "Routes(ports)", then "...operationRoutes(ports)", all separated by ", ", and "];"; "}"; an empty line; "export function commands(ports: Ports): readonly Command[] {"; "  return operationCommands(ports);"; "}"; and an empty line; all joined by line breaks

    Scenario: the routes module of a shape with entities
      When the routes module is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Command, Ports, Route } from '@pickle/runtime';
        import { cartRoutes } from './cart.ts';
        import { boxRoutes } from './box.ts';
        import { lineItemRoutes } from './line-item.ts';
        import { operationCommands, operationRoutes } from './operations.ts';
        export { jobs } from './jobs.ts';

        export function routes(ports: Ports): readonly Route[] {
          return [...cartRoutes(ports), ...boxRoutes(ports), ...lineItemRoutes(ports), ...operationRoutes(ports)];
        }

        export function commands(ports: Ports): readonly Command[] {
          return operationCommands(ports);
        }
        """

    Scenario: the routes module of a shape with no entities
      Given this shape:
        """
        {"machines": [

         ],
         "entities": [

         ],
         "operations": [
          {"kind":"operation","name":"ping","input":[],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"access":"public"}
         ],
         "functions": [],
         "types": []}
        """
      When the routes module is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Command, Ports, Route } from '@pickle/runtime';
        import { operationCommands, operationRoutes } from './operations.ts';
        export { jobs } from './jobs.ts';

        export function routes(ports: Ports): readonly Route[] {
          return [...operationRoutes(ports)];
        }

        export function commands(ports: Ports): readonly Command[] {
          return operationCommands(ports);
        }
        """
