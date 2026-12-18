Feature: Entity route files
  Each entity has a routes file: routes to create, list and read its records, a route for each of
  its machine fields that moves it to another state, and a route for each operation on it. These
  rules say how each route and the file are written. A line break is a line feed.

  Shapes are written as JSON. Unless a scenario says otherwise, the shape has the machines
  CartStatus and light; the entities Cart, which has a CartStatus, Box, which is public, and
  LineItem, which has a light; the operations applyCoupon and pay on Cart, recount on LineItem,
  splitBill and ping on no entity, and touch, on an entity the shape does not have.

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
        {"kind":"operation","name":"ping","input":[],"changes":[],"output":[{"name":"ok","type":{"kind":"scalar","scalar":"bool"}}],"access":"authenticated"},
        {"kind":"operation","name":"touch","on":"Ghost","input":[],"changes":["seen"],"output":[],"access":"public"}
       ],
       "functions": [],
       "types": []}
      """

  @id:create-route-code
  Rule: An entity's create route is these lines, joined by line breaks: "{"; "  method: 'POST',"; "  path: '/", its collection path, "',"; "  policy: ", the policy for its access, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const fields = decode", its name in Pascal case, "Create(request.body, problems);"; "    if (fields === undefined) {"; "      return invalid(problems);"; "    }"; "    const id = await ports.store.insert(TABLE, ", its parameter name, "Row(fields));"; "    return reply(201, { ...fields, id });"; "  },"; and "}"

    Scenario: the route that creates a cart
      When the create route of the entity "Cart" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/carts',
          policy: { access: 'authenticated' },
          handle: async (request) => {
            const problems: string[] = [];
            const fields = decodeCartCreate(request.body, problems);
            if (fields === undefined) {
              return invalid(problems);
            }
            const id = await ports.store.insert(TABLE, cartRow(fields));
            return reply(201, { ...fields, id });
          },
        }
        """

    Scenario: the route that creates a public entity
      When the create route of the entity "Box" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/boxes',
          policy: { access: 'public', reason: 'declared public in the shape file' },
          handle: async (request) => {
            const problems: string[] = [];
            const fields = decodeBoxCreate(request.body, problems);
            if (fields === undefined) {
              return invalid(problems);
            }
            const id = await ports.store.insert(TABLE, boxRow(fields));
            return reply(201, { ...fields, id });
          },
        }
        """

  @id:list-route-code
  Rule: An entity's list route is these lines, joined by line breaks: "{"; "  method: 'GET',"; "  path: '/", its collection path, "',"; "  policy: ", the policy for its access, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const list = readList(request.query, [], problems);"; "    if (list === undefined) {"; "      return invalid(problems);"; "    }"; "    const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);"; "    const items = rows.slice(0, list.limit).flatMap((row) => {"; "      const record = decode", its name in Pascal case, "Row(row, problems);"; "      return record === undefined ? [] : [record];"; "    });"; "    if (problems.length > 0) {"; "      ports.logger.error('stored-record-invalid', { table: TABLE, problems });"; "      return internalError();"; "    }"; "    return reply(200, { items, next: nextAfter(rows, list.limit) });"; "  },"; and "}"

    Scenario: the route that lists carts
      When the list route of the entity "Cart" is written
      Then the code is:
        """
        {
          method: 'GET',
          path: '/carts',
          policy: { access: 'authenticated' },
          handle: async (request) => {
            const problems: string[] = [];
            const list = readList(request.query, [], problems);
            if (list === undefined) {
              return invalid(problems);
            }
            const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
            const items = rows.slice(0, list.limit).flatMap((row) => {
              const record = decodeCartRow(row, problems);
              return record === undefined ? [] : [record];
            });
            if (problems.length > 0) {
              ports.logger.error('stored-record-invalid', { table: TABLE, problems });
              return internalError();
            }
            return reply(200, { items, next: nextAfter(rows, list.limit) });
          },
        }
        """

    Scenario: the route that lists an entity whose name has two words
      When the list route of the entity "LineItem" is written
      Then the code is:
        """
        {
          method: 'GET',
          path: '/line-items',
          policy: { access: 'public', reason: 'declared public in the shape file' },
          handle: async (request) => {
            const problems: string[] = [];
            const list = readList(request.query, [], problems);
            if (list === undefined) {
              return invalid(problems);
            }
            const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
            const items = rows.slice(0, list.limit).flatMap((row) => {
              const record = decodeLineItemRow(row, problems);
              return record === undefined ? [] : [record];
            });
            if (problems.length > 0) {
              ports.logger.error('stored-record-invalid', { table: TABLE, problems });
              return internalError();
            }
            return reply(200, { items, next: nextAfter(rows, list.limit) });
          },
        }
        """

  @id:read-route-code
  Rule: An entity's read route is these lines, joined by line breaks: "{"; "  method: 'GET',"; "  path: '/", its collection path, "/:id',"; "  policy: ", the policy for its access, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const id = readId(request.params, problems);"; "    if (id === undefined) {"; "      return invalid(problems);"; "    }"; "    const tx = ports.store;"; the lines that load its row, each after four spaces; "    return reply(200, ", its parameter name, ");"; "  },"; and "}"

    Scenario: the route that reads a box
      When the read route of the entity "Box" is written
      Then the code is:
        """
        {
          method: 'GET',
          path: '/boxes/:id',
          policy: { access: 'public', reason: 'declared public in the shape file' },
          handle: async (request) => {
            const problems: string[] = [];
            const id = readId(request.params, problems);
            if (id === undefined) {
              return invalid(problems);
            }
            const tx = ports.store;
            const row = await tx.get(TABLE, id);
            if (row === undefined) {
              return notFound(`No box has id ${id}.`);
            }
            const box = decodeBoxRow(row, problems);
            if (box === undefined) {
              ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
              return internalError();
            }
            return reply(200, box);
          },
        }
        """

  @id:transition-route-code
  Rule: The route that moves an entity's machine field is these lines, joined by line breaks: "{"; "  method: 'POST',"; "  path: '/", the entity's collection path, "/:id/", the field's name in kebab case, "',"; "  policy: ", the policy for the entity's access, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const id = readId(request.params, problems);"; "    const body = readObject(request.body, problems);"; "    onlyKeys(body, ['to'], problems);"; "    const to = readEnum(body, 'to', ", the machine's values constant, ", problems);"; "    if (id === undefined || to === undefined || problems.length > 0) {"; "      return invalid(problems);"; "    }"; "    return ports.store.transaction(async (tx) => {"; the lines that load the entity's row, each after six spaces; "      if (!canTransition(", the machine's transitions constant, ", ", P, ".", F, ", to)) {"; "        return transitionNotAllowed('", F, "', ", P, ".", F, ", to);"; "      }"; "      const updated: ", the entity's name in Pascal case, " = { ...", P, ", ", F, ": to };"; "      await tx.update(TABLE, id, ", P, "Row(updated));"; "      return reply(200, updated);"; "    });"; "  },"; and "}"; where P is the entity's parameter name and F the field's name

    Scenario: the route that moves a cart's status
      When the route that moves the field "status" of the entity "Cart" with the machine "CartStatus" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/carts/:id/status',
          policy: { access: 'authenticated' },
          handle: async (request) => {
            const problems: string[] = [];
            const id = readId(request.params, problems);
            const body = readObject(request.body, problems);
            onlyKeys(body, ['to'], problems);
            const to = readEnum(body, 'to', CART_STATUS_VALUES, problems);
            if (id === undefined || to === undefined || problems.length > 0) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No cart has id ${id}.`);
              }
              const cart = decodeCartRow(row, problems);
              if (cart === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              if (!canTransition(CART_STATUS_TRANSITIONS, cart.status, to)) {
                return transitionNotAllowed('status', cart.status, to);
              }
              const updated: Cart = { ...cart, status: to };
              await tx.update(TABLE, id, cartRow(updated));
              return reply(200, updated);
            });
          },
        }
        """

    Scenario: the route that moves a field whose machine has a name in lower case
      When the route that moves the field "glow" of the entity "LineItem" with the machine "light" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/line-items/:id/glow',
          policy: { access: 'public', reason: 'declared public in the shape file' },
          handle: async (request) => {
            const problems: string[] = [];
            const id = readId(request.params, problems);
            const body = readObject(request.body, problems);
            onlyKeys(body, ['to'], problems);
            const to = readEnum(body, 'to', LIGHT_VALUES, problems);
            if (id === undefined || to === undefined || problems.length > 0) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No lineitem has id ${id}.`);
              }
              const lineItem = decodeLineItemRow(row, problems);
              if (lineItem === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              if (!canTransition(LIGHT_TRANSITIONS, lineItem.glow, to)) {
                return transitionNotAllowed('glow', lineItem.glow, to);
              }
              const updated: LineItem = { ...lineItem, glow: to };
              await tx.update(TABLE, id, lineItemRow(updated));
              return reply(200, updated);
            });
          },
        }
        """

  @id:entity-operation-route-code
  Rule: The route that runs an operation on an entity's record is these lines, joined by line breaks: "{"; "  method: 'POST',"; "  path: '/", the entity's collection path, "/:id/", the operation's name in kebab case, "',"; "  policy: ", the policy for the operation's access, ","; "  handle: async (raw) => {"; "    const problems: string[] = [];"; "    const id = readId(raw.params, problems);"; "    const request = decode", the operation's name in Pascal case, "Request(raw.body, problems);"; "    if (id === undefined || request === undefined) {"; "      return invalid(problems);"; "    }"; "    return ports.store.transaction(async (tx) => {"; then, each after six spaces, the lines that load the entity's row, the operation's checked call with replies not promised, and the transition checks; "      const updated: ", the entity's name in Pascal case, " = { ...", P, then, for each change, ", ", the change, ": output." and the change, and then " };"; "      await tx.update(TABLE, id, ", P, "Row(updated));"; "      return reply(200, { ", P, ": updated", then, for each output field, ", ", its name, ": output." and its name, and then " });"; "    });"; "  },"; and "}"; the transition checks are, for each change that names a field of the entity, the first field of that name, when the shape has the machine its type names, three lines: "if (output.", F, " !== ", P, ".", F, " && !canTransition(", that machine's transitions constant, ", ", P, ".", F, ", output.", F, ")) {"; "  return transitionNotAllowed('", F, "', ", P, ".", F, ", output.", F, ");"; and "}"; where P is the entity's parameter name and F the field's name

    Scenario: an operation that changes no machine field has no transition checks
      When the route of the operation "applyCoupon" on the entity "Cart" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/carts/:id/apply-coupon',
          policy: { access: 'authenticated' },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodeApplyCouponRequest(raw.body, problems);
            if (id === undefined || request === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No cart has id ${id}.`);
              }
              const cart = decodeCartRow(row, problems);
              if (cart === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              const input: ApplyCouponInput = { cart: cartFields(cart), percent: request.percent };
              const unmet = unmetApplyCouponAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = applyCoupon(input);
              const broken = brokenApplyCouponInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'applyCoupon', broken });
                return internalError();
              }
              const updated: Cart = { ...cart, total: output.total };
              await tx.update(TABLE, id, cartRow(updated));
              return reply(200, { cart: updated });
            });
          },
        }
        """

    Scenario: an operation that changes a machine field checks its transition
      When the route of the operation "pay" on the entity "Cart" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/carts/:id/pay',
          policy: { access: 'authenticated' },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodePayRequest(raw.body, problems);
            if (id === undefined || request === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No cart has id ${id}.`);
              }
              const cart = decodeCartRow(row, problems);
              if (cart === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              const input: PayInput = { cart: cartFields(cart) };
              const unmet = unmetPayAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = pay(input);
              const broken = brokenPayInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'pay', broken });
                return internalError();
              }
              if (output.status !== cart.status && !canTransition(CART_STATUS_TRANSITIONS, cart.status, output.status)) {
                return transitionNotAllowed('status', cart.status, output.status);
              }
              const updated: Cart = { ...cart, status: output.status, note: output.note };
              await tx.update(TABLE, id, cartRow(updated));
              return reply(200, { cart: updated, receipt: output.receipt });
            });
          },
        }
        """

    Scenario: a public operation on an entity whose name has two words
      When the route of the operation "recount" on the entity "LineItem" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/line-items/:id/recount',
          policy: { access: 'public', reason: 'declared public in the shape file' },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodeRecountRequest(raw.body, problems);
            if (id === undefined || request === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No lineitem has id ${id}.`);
              }
              const lineItem = decodeLineItemRow(row, problems);
              if (lineItem === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              const input: RecountInput = { lineItem: lineItemFields(lineItem), by: request.by };
              const unmet = unmetRecountAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = recount(input);
              const broken = brokenRecountInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'recount', broken });
                return internalError();
              }
              if (output.glow !== lineItem.glow && !canTransition(LIGHT_TRANSITIONS, lineItem.glow, output.glow)) {
                return transitionNotAllowed('glow', lineItem.glow, output.glow);
              }
              const updated: LineItem = { ...lineItem, qty: output.qty, glow: output.glow };
              await tx.update(TABLE, id, lineItemRow(updated));
              return reply(200, { lineItem: updated });
            });
          },
        }
        """

  @id:entity-routes-file
  Rule: An entity's routes file is the header of a file generated from "the shape file"; "import type { Ports, Route } from '@pickle/runtime';"; "import { ", its runtime names separated by ", ", " } from '@pickle/runtime';"; for each operation on it, "import { ", the operation's name, " } from '../logic/", the operation's name in kebab case, ".ts';"; "import type { ", the type names it uses separated by ", ", " } from '../types/index.ts';" when it uses any; "import { ", the machine constants it uses separated by ", ", " } from '../types/index.ts';" when it uses any; "import { ", the codec names it uses separated by ", ", " } from './codec.ts';"; an empty line; "const TABLE = '", its table name, "';"; an empty line; "export function ", its parameter name, "Routes(ports: Ports): readonly Route[] {"; "  return ["; its routes, with four spaces before each line that is not empty, separated by "," and a line break, and then ","; "  ];"; "}"; and an empty line; all joined by line breaks. Its routes are its create, list and read routes, then, for each of its machine fields whose machine the shape has, the route that moves it with that machine, then the route of each operation on it. Its runtime names are, in this order: canTransition when it has a machine field, internalError, invalid, nextAfter, notFound, onlyKeys when it has a machine field, preconditionFailed when any operation is on it, readEnum when it has a machine field, readId, readList, readObject when it has a machine field, reply, and transitionNotAllowed when it has a machine field. The names it uses are those that are whole words of its routes, a word being a run of letters A to Z, digits and underscores: its type names are taken from its name in Pascal case and then the input type of each operation on it, in that order; its machine constants from the values and transitions constants of the machine each of its machine fields names, each once, sorted in order of their UTF-16 code units; and its codec names from "decode", its name in Pascal case and "Create", "decode", its name in Pascal case and "Row", its parameter name and "Fields", its parameter name and "Row", and, for each operation on it, "decode", its name in Pascal case and "Request", "unmet", its name in Pascal case and "Assumptions", and "broken", its name in Pascal case and "Invariants", sorted in order of their UTF-16 code units

    Scenario: the routes of an entity with a machine field and operations
      When the routes file of the entity "Cart" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { canTransition, internalError, invalid, nextAfter, notFound, onlyKeys, preconditionFailed, readEnum, readId, readList, readObject, reply, transitionNotAllowed } from '@pickle/runtime';
        import { applyCoupon } from '../logic/apply-coupon.ts';
        import { pay } from '../logic/pay.ts';
        import type { Cart, ApplyCouponInput, PayInput } from '../types/index.ts';
        import { CART_STATUS_TRANSITIONS, CART_STATUS_VALUES } from '../types/index.ts';
        import { brokenApplyCouponInvariants, brokenPayInvariants, cartFields, cartRow, decodeApplyCouponRequest, decodeCartCreate, decodeCartRow, decodePayRequest, unmetApplyCouponAssumptions, unmetPayAssumptions } from './codec.ts';

        const TABLE = 'cart';

        export function cartRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/carts',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeCartCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                const id = await ports.store.insert(TABLE, cartRow(fields));
                return reply(201, { ...fields, id });
              },
            },
            {
              method: 'GET',
              path: '/carts',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, [], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const record = decodeCartRow(row, problems);
                  return record === undefined ? [] : [record];
                });
                if (problems.length > 0) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, problems });
                  return internalError();
                }
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/carts/:id',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const id = readId(request.params, problems);
                if (id === undefined) {
                  return invalid(problems);
                }
                const tx = ports.store;
                const row = await tx.get(TABLE, id);
                if (row === undefined) {
                  return notFound(`No cart has id ${id}.`);
                }
                const cart = decodeCartRow(row, problems);
                if (cart === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, cart);
              },
            },
            {
              method: 'POST',
              path: '/carts/:id/status',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const id = readId(request.params, problems);
                const body = readObject(request.body, problems);
                onlyKeys(body, ['to'], problems);
                const to = readEnum(body, 'to', CART_STATUS_VALUES, problems);
                if (id === undefined || to === undefined || problems.length > 0) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No cart has id ${id}.`);
                  }
                  const cart = decodeCartRow(row, problems);
                  if (cart === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  if (!canTransition(CART_STATUS_TRANSITIONS, cart.status, to)) {
                    return transitionNotAllowed('status', cart.status, to);
                  }
                  const updated: Cart = { ...cart, status: to };
                  await tx.update(TABLE, id, cartRow(updated));
                  return reply(200, updated);
                });
              },
            },
            {
              method: 'POST',
              path: '/carts/:id/apply-coupon',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeApplyCouponRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No cart has id ${id}.`);
                  }
                  const cart = decodeCartRow(row, problems);
                  if (cart === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const input: ApplyCouponInput = { cart: cartFields(cart), percent: request.percent };
                  const unmet = unmetApplyCouponAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = applyCoupon(input);
                  const broken = brokenApplyCouponInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'applyCoupon', broken });
                    return internalError();
                  }
                  const updated: Cart = { ...cart, total: output.total };
                  await tx.update(TABLE, id, cartRow(updated));
                  return reply(200, { cart: updated });
                });
              },
            },
            {
              method: 'POST',
              path: '/carts/:id/pay',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodePayRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No cart has id ${id}.`);
                  }
                  const cart = decodeCartRow(row, problems);
                  if (cart === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const input: PayInput = { cart: cartFields(cart) };
                  const unmet = unmetPayAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = pay(input);
                  const broken = brokenPayInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'pay', broken });
                    return internalError();
                  }
                  if (output.status !== cart.status && !canTransition(CART_STATUS_TRANSITIONS, cart.status, output.status)) {
                    return transitionNotAllowed('status', cart.status, output.status);
                  }
                  const updated: Cart = { ...cart, status: output.status, note: output.note };
                  await tx.update(TABLE, id, cartRow(updated));
                  return reply(200, { cart: updated, receipt: output.receipt });
                });
              },
            },
          ];
        }
        """

    Scenario: the routes of an entity with no machine field and no operations
      When the routes file of the entity "Box" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { internalError, invalid, nextAfter, notFound, readId, readList, reply } from '@pickle/runtime';
        import { boxRow, decodeBoxCreate, decodeBoxRow } from './codec.ts';

        const TABLE = 'box';

        export function boxRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/boxes',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeBoxCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                const id = await ports.store.insert(TABLE, boxRow(fields));
                return reply(201, { ...fields, id });
              },
            },
            {
              method: 'GET',
              path: '/boxes',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, [], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const record = decodeBoxRow(row, problems);
                  return record === undefined ? [] : [record];
                });
                if (problems.length > 0) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, problems });
                  return internalError();
                }
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/boxes/:id',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const id = readId(request.params, problems);
                if (id === undefined) {
                  return invalid(problems);
                }
                const tx = ports.store;
                const row = await tx.get(TABLE, id);
                if (row === undefined) {
                  return notFound(`No box has id ${id}.`);
                }
                const box = decodeBoxRow(row, problems);
                if (box === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, box);
              },
            },
          ];
        }
        """

    Scenario: the routes of a public entity whose name has two words
      When the routes file of the entity "LineItem" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { canTransition, internalError, invalid, nextAfter, notFound, onlyKeys, preconditionFailed, readEnum, readId, readList, readObject, reply, transitionNotAllowed } from '@pickle/runtime';
        import { recount } from '../logic/recount.ts';
        import type { LineItem, RecountInput } from '../types/index.ts';
        import { LIGHT_TRANSITIONS, LIGHT_VALUES } from '../types/index.ts';
        import { brokenRecountInvariants, decodeLineItemCreate, decodeLineItemRow, decodeRecountRequest, lineItemFields, lineItemRow, unmetRecountAssumptions } from './codec.ts';

        const TABLE = 'line_item';

        export function lineItemRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/line-items',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeLineItemCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                const id = await ports.store.insert(TABLE, lineItemRow(fields));
                return reply(201, { ...fields, id });
              },
            },
            {
              method: 'GET',
              path: '/line-items',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, [], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const record = decodeLineItemRow(row, problems);
                  return record === undefined ? [] : [record];
                });
                if (problems.length > 0) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, problems });
                  return internalError();
                }
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/line-items/:id',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const id = readId(request.params, problems);
                if (id === undefined) {
                  return invalid(problems);
                }
                const tx = ports.store;
                const row = await tx.get(TABLE, id);
                if (row === undefined) {
                  return notFound(`No lineitem has id ${id}.`);
                }
                const lineItem = decodeLineItemRow(row, problems);
                if (lineItem === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, lineItem);
              },
            },
            {
              method: 'POST',
              path: '/line-items/:id/glow',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (request) => {
                const problems: string[] = [];
                const id = readId(request.params, problems);
                const body = readObject(request.body, problems);
                onlyKeys(body, ['to'], problems);
                const to = readEnum(body, 'to', LIGHT_VALUES, problems);
                if (id === undefined || to === undefined || problems.length > 0) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No lineitem has id ${id}.`);
                  }
                  const lineItem = decodeLineItemRow(row, problems);
                  if (lineItem === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  if (!canTransition(LIGHT_TRANSITIONS, lineItem.glow, to)) {
                    return transitionNotAllowed('glow', lineItem.glow, to);
                  }
                  const updated: LineItem = { ...lineItem, glow: to };
                  await tx.update(TABLE, id, lineItemRow(updated));
                  return reply(200, updated);
                });
              },
            },
            {
              method: 'POST',
              path: '/line-items/:id/recount',
              policy: { access: 'public', reason: 'declared public in the shape file' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeRecountRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No lineitem has id ${id}.`);
                  }
                  const lineItem = decodeLineItemRow(row, problems);
                  if (lineItem === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const input: RecountInput = { lineItem: lineItemFields(lineItem), by: request.by };
                  const unmet = unmetRecountAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = recount(input);
                  const broken = brokenRecountInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'recount', broken });
                    return internalError();
                  }
                  if (output.glow !== lineItem.glow && !canTransition(LIGHT_TRANSITIONS, lineItem.glow, output.glow)) {
                    return transitionNotAllowed('glow', lineItem.glow, output.glow);
                  }
                  const updated: LineItem = { ...lineItem, qty: output.qty, glow: output.glow };
                  await tx.update(TABLE, id, lineItemRow(updated));
                  return reply(200, { lineItem: updated });
                });
              },
            },
          ];
        }
        """
