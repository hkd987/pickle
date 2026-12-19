Feature: Entity route files
  Each entity has a routes file: routes to create, list and read its records, a route for each of
  its machine fields that moves it to another state, and a route for each operation on it. These
  rules say how each route and the file are written. A line break is a line feed.

  Shapes are written as JSON. Unless a scenario says otherwise, the shape has the machines
  CartStatus and light; the entities Cart, which has a CartStatus, Box, which is public, and
  LineItem, which has a light; the operations applyCoupon and pay on Cart, recount on LineItem,
  splitBill and ping on no entity, and touch, on an entity the shape does not have. A scenario
  may add entities or operations to it.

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
  Rule: An entity's create route is these lines, joined by line breaks: "{"; "  method: 'POST',"; "  path: '/", its collection path, "',"; "  policy: ", the policy for its access needing its create roles, or no roles when it has none, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const fields = decode", its name in Pascal case, "Create(request.body, problems);"; "    if (fields === undefined) {"; "      return invalid(problems);"; "    }"; then, when none of its fields is a link, "    const id = await ports.store.insert(TABLE, ", its parameter name, "Row(fields));" and "    return reply(201, { ...fields, id });"; and otherwise "    return ports.store.transaction(async (tx) => {"; each after six spaces, the link checks named "missing" on its fields from "fields", and then the limit checks of the entity on the names of its fields, before "undefined" and after its parameter name and "Row(fields)"; "      const id = await tx.insert(TABLE, ", its parameter name, "Row(fields));"; "      return reply(201, { ...fields, id });"; and "    });"; then "  },"; and "}"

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

    Scenario: the route that creates a record with links checks them in the transaction that writes it
      Given the shape also has these entities:
        """
        [{"name":"Project","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Task","fields":[{"name":"project","type":{"kind":"scalar","scalar":"int","link":"Project"}},{"name":"title","type":{"kind":"scalar","scalar":"text"}},{"name":"assignee","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated"}]
        """
      When the create route of the entity "Task" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/tasks',
          policy: { access: 'authenticated' },
          handle: async (request) => {
            const problems: string[] = [];
            const fields = decodeTaskCreate(request.body, problems);
            if (fields === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const missing = await missingLink(tx, [{ field: 'project', entity: 'Project', table: 'project', id: fields.project }, { field: 'assignee', entity: 'Member', table: 'member', id: fields.assignee }]);
              if (missing !== undefined) {
                return missing;
              }
              const id = await tx.insert(TABLE, taskRow(fields));
              return reply(201, { ...fields, id });
            });
          },
        }
        """

    Scenario: the route that creates a record only some roles may create
      Given the shape also has these entities:
        """
        [{"name":"Project","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated","createRoles":["lead","owner"]}]
        """
      When the create route of the entity "Project" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/projects',
          policy: { access: 'authenticated', roles: ['lead', 'owner'] },
          handle: async (request) => {
            const problems: string[] = [];
            const fields = decodeProjectCreate(request.body, problems);
            if (fields === undefined) {
              return invalid(problems);
            }
            const id = await ports.store.insert(TABLE, projectRow(fields));
            return reply(201, { ...fields, id });
          },
        }
        """

    Scenario: the route that creates a record a limit counts checks each limit after its links and before it writes
      Given the shape also has these entities:
        """
        [{"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Room","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Booking","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"room","type":{"kind":"scalar","scalar":"int","link":"Room"}},{"name":"glow","type":{"kind":"machine","machine":"light"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated","limits":[{"link":"member","atMost":2,"counting":{"field":"glow","states":["on"]}},{"link":"room","atMost":10}]}]
        """
      When the create route of the entity "Booking" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/bookings',
          policy: { access: 'authenticated' },
          handle: async (request) => {
            const problems: string[] = [];
            const fields = decodeBookingCreate(request.body, problems);
            if (fields === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const missing = await missingLink(tx, [{ field: 'member', entity: 'Member', table: 'member', id: fields.member }, { field: 'room', entity: 'Room', table: 'room', id: fields.room }]);
              if (missing !== undefined) {
                return missing;
              }
              const limited = await reachedLimit(tx, [{ entity: 'Booking', table: TABLE, link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 2, counting: { field: 'glow', states: ['on'] } }, { entity: 'Booking', table: TABLE, link: 'room', linksTo: 'Room', linksToTable: 'room', atMost: 10 }], undefined, bookingRow(fields));
              if (limited !== undefined) {
                return limited;
              }
              const id = await tx.insert(TABLE, bookingRow(fields));
              return reply(201, { ...fields, id });
            });
          },
        }
        """

  @id:link-check-lines
  Rule: The link checks named N on some fields from a source S are no lines when none of the fields is a link, and otherwise these four lines: "const ", N, " = await missingLink(tx, [", then, for each field that is a link, in order, "{ field: '", its name, "', entity: '", the entity it links to, "', table: '", that entity's table name, "', id: ", S, ".", its name, " }", separated by ", ", and then "]);"; "if (", N, " !== undefined) {"; "  return ", N, ";"; and "}"

    Scenario: fields with no link need no checks
      When the link checks named "missing" on these fields from "fields" are written:
        """
        [{"name":"total","type":{"kind":"scalar","scalar":"money"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}]
        """
      Then there are no lines

    Scenario: each link is checked, in order, against its entity's table
      When the link checks named "moved" on these fields from "output" are written:
        """
        [{"name":"project","type":{"kind":"scalar","scalar":"int","link":"Project"}},{"name":"title","type":{"kind":"scalar","scalar":"text"}},{"name":"owner","type":{"kind":"scalar","scalar":"int","link":"LineItem"}}]
        """
      Then the lines are:
        """
        const moved = await missingLink(tx, [{ field: 'project', entity: 'Project', table: 'project', id: output.project }, { field: 'owner', entity: 'LineItem', table: 'line_item', id: output.owner }]);
        if (moved !== undefined) {
          return moved;
        }
        """

  @id:list-route-code
  Rule: An entity's list route is these lines, joined by line breaks: "{"; "  method: 'GET',"; "  path: '/", its collection path, "',"; "  policy: ", the policy for its access needing no roles, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const list = readList(request.query, [", the names of its fields that are links, each between single quotes, separated by ", ", "], problems);"; "    if (list === undefined) {"; "      return invalid(problems);"; "    }"; "    const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);"; "    const items = rows.slice(0, list.limit).flatMap((row) => {"; "      const unread: string[] = [];"; "      const record = decode", its name in Pascal case, "Row(row, unread);"; "      if (record === undefined) {"; "        ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });"; "        return [];"; "      }"; "      return [record];"; "    });"; "    return reply(200, { items, next: nextAfter(rows, list.limit) });"; "  },"; and "}". So a stored row the service cannot read is left out of the list and logged with its id, and the list still gives the rest and the page after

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
              const unread: string[] = [];
              const record = decodeCartRow(row, unread);
              if (record === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                return [];
              }
              return [record];
            });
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
              const unread: string[] = [];
              const record = decodeLineItemRow(row, unread);
              if (record === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                return [];
              }
              return [record];
            });
            return reply(200, { items, next: nextAfter(rows, list.limit) });
          },
        }
        """

    Scenario: the route that lists records with links filters them by each link
      Given the shape also has these entities:
        """
        [{"name":"Project","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Task","fields":[{"name":"project","type":{"kind":"scalar","scalar":"int","link":"Project"}},{"name":"title","type":{"kind":"scalar","scalar":"text"}},{"name":"assignee","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated"}]
        """
      When the list route of the entity "Task" is written
      Then the code is:
        """
        {
          method: 'GET',
          path: '/tasks',
          policy: { access: 'authenticated' },
          handle: async (request) => {
            const problems: string[] = [];
            const list = readList(request.query, ['project', 'assignee'], problems);
            if (list === undefined) {
              return invalid(problems);
            }
            const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
            const items = rows.slice(0, list.limit).flatMap((row) => {
              const unread: string[] = [];
              const record = decodeTaskRow(row, unread);
              if (record === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                return [];
              }
              return [record];
            });
            return reply(200, { items, next: nextAfter(rows, list.limit) });
          },
        }
        """

  @id:read-route-code
  Rule: An entity's read route is these lines, joined by line breaks: "{"; "  method: 'GET',"; "  path: '/", its collection path, "/:id',"; "  policy: ", the policy for its access needing no roles, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const id = readId(request.params, problems);"; "    if (id === undefined) {"; "      return invalid(problems);"; "    }"; "    const tx = ports.store;"; the lines that load its row, each after four spaces; "    return reply(200, ", its parameter name, ");"; "  },"; and "}"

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
  Rule: The route that moves an entity's machine field is these lines, joined by line breaks: "{"; "  method: 'POST',"; "  path: '/", the entity's collection path, "/:id/", the field's name in kebab case, "',"; "  policy: ", the policy for the entity's access needing the roles of the first of the entity's move roles whose field is the field's name, or no roles when there is none, ","; "  handle: async (request) => {"; "    const problems: string[] = [];"; "    const id = readId(request.params, problems);"; "    const body = readObject(request.body, problems);"; "    onlyKeys(body, ['to'], problems);"; "    const to = readEnum(body, 'to', ", the machine's values constant, ", problems);"; "    if (id === undefined || to === undefined || problems.length > 0) {"; "      return invalid(problems);"; "    }"; "    return ports.store.transaction(async (tx) => {"; the lines that load the entity's row, each after six spaces; "      if (!canTransition(", the machine's transitions constant, ", ", P, ".", F, ", to)) {"; "        return transitionNotAllowed('", F, "', ", P, ".", F, ", to);"; "      }"; "      const updated: ", the entity's name in Pascal case, " = { ...", P, ", ", F, ": to };"; each after six spaces, the limit checks of the entity on the field's name alone, before P, "Row(", P, ")" and after P and "Row(updated)"; "      await tx.update(TABLE, id, ", P, "Row(updated));"; "      return reply(200, updated);"; "    });"; "  },"; and "}"; where P is the entity's parameter name and F the field's name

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

    Scenario: the route that moves a field only some roles may move
      Given the shape also has these entities:
        """
        [{"name":"Order","fields":[{"name":"glow","type":{"kind":"machine","machine":"light"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated","createRoles":["admin"],"moveRoles":[{"field":"glow","roles":["admin"]},{"field":"status","roles":["lead","member"]}]}]
        """
      When the route that moves the field "status" of the entity "Order" with the machine "CartStatus" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/orders/:id/status',
          policy: { access: 'authenticated', roles: ['lead', 'member'] },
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
                return notFound(`No order has id ${id}.`);
              }
              const order = decodeOrderRow(row, problems);
              if (order === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              if (!canTransition(CART_STATUS_TRANSITIONS, order.status, to)) {
                return transitionNotAllowed('status', order.status, to);
              }
              const updated: Order = { ...order, status: to };
              await tx.update(TABLE, id, orderRow(updated));
              return reply(200, updated);
            });
          },
        }
        """

    Scenario: the route that moves a field no role is needed for, on an entity that needs roles for others
      Given the shape also has these entities:
        """
        [{"name":"Order","fields":[{"name":"glow","type":{"kind":"machine","machine":"light"}},{"name":"status","type":{"kind":"machine","machine":"CartStatus"}}],"access":"authenticated","createRoles":["admin"],"moveRoles":[{"field":"status","roles":["lead"]}]}]
        """
      When the route that moves the field "glow" of the entity "Order" with the machine "light" is written
      Then one of the code's lines, with its spaces trimmed, is "policy: { access: 'authenticated' },"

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

    Scenario: the route that moves a field a limit counts by checks that limit before it writes
      Given the shape also has these entities:
        """
        [{"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Room","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Booking","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"room","type":{"kind":"scalar","scalar":"int","link":"Room"}},{"name":"glow","type":{"kind":"machine","machine":"light"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated","limits":[{"link":"member","atMost":2,"counting":{"field":"glow","states":["on"]}},{"link":"room","atMost":10}]}]
        """
      When the route that moves the field "glow" of the entity "Booking" with the machine "light" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/bookings/:id/glow',
          policy: { access: 'authenticated' },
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
                return notFound(`No booking has id ${id}.`);
              }
              const booking = decodeBookingRow(row, problems);
              if (booking === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              if (!canTransition(LIGHT_TRANSITIONS, booking.glow, to)) {
                return transitionNotAllowed('glow', booking.glow, to);
              }
              const updated: Booking = { ...booking, glow: to };
              const limited = await reachedLimit(tx, [{ entity: 'Booking', table: TABLE, link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 2, counting: { field: 'glow', states: ['on'] } }], bookingRow(booking), bookingRow(updated));
              if (limited !== undefined) {
                return limited;
              }
              await tx.update(TABLE, id, bookingRow(updated));
              return reply(200, updated);
            });
          },
        }
        """

  @id:entity-operation-route-code
  Rule: The route that runs an operation on an entity's record is these lines, joined by line breaks: "{"; "  method: 'POST',"; "  path: '/", the entity's collection path, "/:id/", the operation's name in kebab case, "',"; "  policy: ", the policy for the operation's access needing its roles, or no roles when it has none, ","; "  handle: async (raw) => {"; "    const problems: string[] = [];"; "    const id = readId(raw.params, problems);"; "    const request = decode", the operation's name in Pascal case, "Request(raw.body, problems);"; "    if (id === undefined || request === undefined) {"; "      return invalid(problems);"; "    }"; "    return ports.store.transaction(async (tx) => {"; then these lines, each after six spaces: the lines that load the entity's row; the link checks named "missing" on the operation's input from "request"; the lines that read the records the operation reads; the operation's checked call with replies not promised; the transition checks; the link checks named "moved" on its changed fields from "output"; "const updated: ", the entity's name in Pascal case, " = { ...", P, then, for each change, ", ", the change, ": output." and the change, and then " };"; the limit checks of the entity on the names of its changed fields, before P, "Row(", P, ")" and after P and "Row(updated)"; "await tx.update(TABLE, id, ", P, "Row(updated));"; and "return reply(200, { ", P, ": updated", then, for each output field, ", ", its name, ": output." and its name, and then " });"; and after them "    });"; "  },"; and "}"; the transition checks are, for each change that names a field of the entity, the first field of that name, when the shape has the machine its type names, three lines: "if (output.", F, " !== ", P, ".", F, " && !canTransition(", that machine's transitions constant, ", ", P, ".", F, ", output.", F, ")) {"; "  return transitionNotAllowed('", F, "', ", P, ".", F, ", output.", F, ");"; and "}"; its changed fields are, for each change that names a field of the entity, the first field of that name; where P is the entity's parameter name and F the field's name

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

    Scenario: an operation that takes or changes a link checks it in the transaction that writes
      Given the shape also has these entities:
        """
        [{"name":"Project","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Task","fields":[{"name":"project","type":{"kind":"scalar","scalar":"int","link":"Project"}},{"name":"title","type":{"kind":"scalar","scalar":"text"}},{"name":"assignee","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"access":"authenticated"}]
        """
      And the shape also has this operation:
        """
        {"kind":"operation","name":"assign","on":"Task","input":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}}],"changes":["assignee"],"output":[],"access":"authenticated"}
        """
      When the route of the operation "assign" on the entity "Task" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/tasks/:id/assign',
          policy: { access: 'authenticated' },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodeAssignRequest(raw.body, problems);
            if (id === undefined || request === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No task has id ${id}.`);
              }
              const task = decodeTaskRow(row, problems);
              if (task === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              const missing = await missingLink(tx, [{ field: 'member', entity: 'Member', table: 'member', id: request.member }]);
              if (missing !== undefined) {
                return missing;
              }
              const input: AssignInput = { task: taskFields(task), member: request.member };
              const unmet = unmetAssignAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = assign(input);
              const broken = brokenAssignInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'assign', broken });
                return internalError();
              }
              const moved = await missingLink(tx, [{ field: 'assignee', entity: 'Member', table: 'member', id: output.assignee }]);
              if (moved !== undefined) {
                return moved;
              }
              const updated: Task = { ...task, assignee: output.assignee };
              await tx.update(TABLE, id, taskRow(updated));
              return reply(200, { task: updated });
            });
          },
        }
        """

    Scenario: an operation that reads linked records loads each after checking the links
      Given the shape also has these entities:
        """
        [{"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
         {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}]
        """
      And the shape also has this operation:
        """
        {"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spareTool","type":{"kind":"scalar","scalar":"int","link":"Tool"}}],"changes":["tool"],"output":[],"reads":["spareTool","tool"],"access":"authenticated"}
        """
      When the route of the operation "swap" on the entity "Loan" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/loans/:id/swap',
          policy: { access: 'authenticated' },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodeSwapRequest(raw.body, problems);
            if (id === undefined || request === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No loan has id ${id}.`);
              }
              const loan = decodeLoanRow(row, problems);
              if (loan === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              const missing = await missingLink(tx, [{ field: 'spareTool', entity: 'Tool', table: 'tool', id: request.spareTool }]);
              if (missing !== undefined) {
                return missing;
              }
              const linkedSpareToolRow = await tx.get('tool', request.spareTool);
              if (linkedSpareToolRow === undefined) {
                return linkNotFound('spareTool', 'Tool', request.spareTool);
              }
              const linkedSpareTool = decodeToolRow(linkedSpareToolRow, problems);
              if (linkedSpareTool === undefined) {
                ports.logger.error('stored-record-invalid', { table: 'tool', id: request.spareTool, problems });
                return internalError();
              }
              const linkedToolRow = await tx.get('tool', loan.tool);
              if (linkedToolRow === undefined) {
                return linkNotFound('tool', 'Tool', loan.tool);
              }
              const linkedTool = decodeToolRow(linkedToolRow, problems);
              if (linkedTool === undefined) {
                ports.logger.error('stored-record-invalid', { table: 'tool', id: loan.tool, problems });
                return internalError();
              }
              const input: SwapInput = { loan: loanFields(loan), tool: linkedTool, spareTool: linkedSpareTool };
              const unmet = unmetSwapAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = swap(input);
              const broken = brokenSwapInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'swap', broken });
                return internalError();
              }
              const moved = await missingLink(tx, [{ field: 'tool', entity: 'Tool', table: 'tool', id: output.tool }]);
              if (moved !== undefined) {
                return moved;
              }
              const updated: Loan = { ...loan, tool: output.tool };
              await tx.update(TABLE, id, loanRow(updated));
              return reply(200, { loan: updated });
            });
          },
        }
        """

    Scenario: an operation that changes a link a limit counts checks that limit before it writes
      Given the shape also has these entities:
        """
        [{"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Room","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
         {"name":"Booking","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"room","type":{"kind":"scalar","scalar":"int","link":"Room"}},{"name":"glow","type":{"kind":"machine","machine":"light"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated","limits":[{"link":"member","atMost":2,"counting":{"field":"glow","states":["on"]}},{"link":"room","atMost":10}]}]
        """
      And the shape also has this operation:
        """
        {"kind":"operation","name":"reseat","on":"Booking","input":[{"name":"to","type":{"kind":"scalar","scalar":"int","link":"Room"}}],"changes":["room"],"output":[],"access":"authenticated"}
        """
      When the route of the operation "reseat" on the entity "Booking" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/bookings/:id/reseat',
          policy: { access: 'authenticated' },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodeReseatRequest(raw.body, problems);
            if (id === undefined || request === undefined) {
              return invalid(problems);
            }
            return ports.store.transaction(async (tx) => {
              const row = await tx.get(TABLE, id);
              if (row === undefined) {
                return notFound(`No booking has id ${id}.`);
              }
              const booking = decodeBookingRow(row, problems);
              if (booking === undefined) {
                ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                return internalError();
              }
              const missing = await missingLink(tx, [{ field: 'to', entity: 'Room', table: 'room', id: request.to }]);
              if (missing !== undefined) {
                return missing;
              }
              const input: ReseatInput = { booking: bookingFields(booking), to: request.to };
              const unmet = unmetReseatAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = reseat(input);
              const broken = brokenReseatInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'reseat', broken });
                return internalError();
              }
              const moved = await missingLink(tx, [{ field: 'room', entity: 'Room', table: 'room', id: output.room }]);
              if (moved !== undefined) {
                return moved;
              }
              const updated: Booking = { ...booking, room: output.room };
              const limited = await reachedLimit(tx, [{ entity: 'Booking', table: TABLE, link: 'room', linksTo: 'Room', linksToTable: 'room', atMost: 10 }], bookingRow(booking), bookingRow(updated));
              if (limited !== undefined) {
                return limited;
              }
              await tx.update(TABLE, id, bookingRow(updated));
              return reply(200, { booking: updated });
            });
          },
        }
        """

    Scenario: an operation only some roles may call
      Given the shape also has this operation:
        """
        {"kind":"operation","name":"annotate","on":"Cart","input":[{"name":"text","type":{"kind":"scalar","scalar":"text"}}],"changes":["note"],"output":[],"access":"authenticated","roles":["lead"]}
        """
      When the route of the operation "annotate" on the entity "Cart" is written
      Then the code is:
        """
        {
          method: 'POST',
          path: '/carts/:id/annotate',
          policy: { access: 'authenticated', roles: ['lead'] },
          handle: async (raw) => {
            const problems: string[] = [];
            const id = readId(raw.params, problems);
            const request = decodeAnnotateRequest(raw.body, problems);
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
              const input: AnnotateInput = { cart: cartFields(cart), text: request.text };
              const unmet = unmetAnnotateAssumptions(input);
              if (unmet.length > 0) {
                return preconditionFailed(unmet);
              }
              const output = annotate(input);
              const broken = brokenAnnotateInvariants(input, output);
              if (broken.length > 0) {
                ports.logger.error('invariant-broken', { operation: 'annotate', broken });
                return internalError();
              }
              const updated: Cart = { ...cart, note: output.note };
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
  Rule: An entity's routes file is the header of a file generated from "the shape file"; "import type { Ports, Route } from '@pickle/runtime';"; "import { ", its runtime names separated by ", ", " } from '@pickle/runtime';"; for each operation on it, "import { ", the operation's name, " } from '../logic/", the operation's name in kebab case, ".ts';"; "import type { ", the type names it uses separated by ", ", " } from '../types/index.ts';" when it uses any; "import { ", the machine constants it uses separated by ", ", " } from '../types/index.ts';" when it uses any; "import { ", the codec names it uses separated by ", ", " } from './codec.ts';"; an empty line; "const TABLE = '", its table name, "';"; an empty line; "export function ", its parameter name, "Routes(ports: Ports): readonly Route[] {"; "  return ["; its routes, with four spaces before each line that is not empty, separated by "," and a line break, and then ","; "  ];"; "}"; and an empty line; all joined by line breaks. Its routes are its create, list and read routes, then, for each of its machine fields that is not closed and whose machine the shape has, the route that moves it with that machine, then the route of each operation on it; a field is closed when the first of its move roles whose field is the field's name lists no roles. Its runtime names are, in this order: canTransition when it has a machine field, internalError, invalid, linkNotFound when any operation on it reads a link, missingLink when any of its fields is a link or any operation on it has a link in its input, nextAfter, notFound, onlyKeys when it has a machine field that is not closed, preconditionFailed when any operation is on it, reachedLimit when it has any limits, readEnum when it has a machine field that is not closed, readId, readList, readObject when it has a machine field that is not closed, refused when any operation on it refuses, reply, and transitionNotAllowed when it has a machine field. The names it uses are those that are whole words of its routes, a word being a run of letters A to Z, digits and underscores: its type names are taken from its name in Pascal case and then the input type of each operation on it, in that order; its machine constants from the values and transitions constants of the machine each of its machine fields names, each once, sorted in order of their UTF-16 code units; and its codec names from "decode", its name in Pascal case and "Create", "decode", its name in Pascal case and "Row", its parameter name and "Fields", its parameter name and "Row", and, for each operation on it, "decode", its name in Pascal case and "Request", "unmet", its name in Pascal case and "Assumptions", "broken", its name in Pascal case and "Invariants", and, for each link it reads, "decode", the link's entity in Pascal case and "Row", each once, sorted in order of their UTF-16 code units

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
                  const unread: string[] = [];
                  const record = decodeCartRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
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

    Scenario: the routes of an entity with a link
      Given the shape also has these entities:
        """
        [{"name":"Comment","fields":[{"name":"task","type":{"kind":"scalar","scalar":"int","link":"Task"}}],"access":"authenticated"}]
        """
      When the routes file of the entity "Comment" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { internalError, invalid, missingLink, nextAfter, notFound, readId, readList, reply } from '@pickle/runtime';
        import { commentRow, decodeCommentCreate, decodeCommentRow } from './codec.ts';

        const TABLE = 'comment';

        export function commentRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/comments',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeCommentCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const missing = await missingLink(tx, [{ field: 'task', entity: 'Task', table: 'task', id: fields.task }]);
                  if (missing !== undefined) {
                    return missing;
                  }
                  const id = await tx.insert(TABLE, commentRow(fields));
                  return reply(201, { ...fields, id });
                });
              },
            },
            {
              method: 'GET',
              path: '/comments',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, ['task'], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const unread: string[] = [];
                  const record = decodeCommentRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/comments/:id',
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
                  return notFound(`No comment has id ${id}.`);
                }
                const comment = decodeCommentRow(row, problems);
                if (comment === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, comment);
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
                  const unread: string[] = [];
                  const record = decodeBoxRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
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
                  const unread: string[] = [];
                  const record = decodeLineItemRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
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

    Scenario: the routes of an entity whose machine field only an operation moves
      Given this shape:
        """
        {"machines": [{"name":"GateState","states":["shut","open"],"initial":"shut","transitions":[{"from":"shut","to":"open"},{"from":"open","to":"shut"}],"requires":[]}],
         "entities": [{"name":"Gate","fields":[{"name":"state","type":{"kind":"machine","machine":"GateState"}}],"access":"authenticated","moveRoles":[{"field":"state","roles":[]}]}],
         "operations": [{"kind":"operation","name":"unlock","on":"Gate","input":[],"changes":["state"],"output":[],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the routes file of the entity "Gate" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { canTransition, internalError, invalid, nextAfter, notFound, preconditionFailed, readId, readList, reply, transitionNotAllowed } from '@pickle/runtime';
        import { unlock } from '../logic/unlock.ts';
        import type { Gate, UnlockInput } from '../types/index.ts';
        import { GATE_STATE_TRANSITIONS } from '../types/index.ts';
        import { brokenUnlockInvariants, decodeGateCreate, decodeGateRow, decodeUnlockRequest, gateFields, gateRow, unmetUnlockAssumptions } from './codec.ts';

        const TABLE = 'gate';

        export function gateRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/gates',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeGateCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                const id = await ports.store.insert(TABLE, gateRow(fields));
                return reply(201, { ...fields, id });
              },
            },
            {
              method: 'GET',
              path: '/gates',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, [], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const unread: string[] = [];
                  const record = decodeGateRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/gates/:id',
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
                  return notFound(`No gate has id ${id}.`);
                }
                const gate = decodeGateRow(row, problems);
                if (gate === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, gate);
              },
            },
            {
              method: 'POST',
              path: '/gates/:id/unlock',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeUnlockRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No gate has id ${id}.`);
                  }
                  const gate = decodeGateRow(row, problems);
                  if (gate === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const input: UnlockInput = { gate: gateFields(gate) };
                  const unmet = unmetUnlockAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = unlock(input);
                  const broken = brokenUnlockInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'unlock', broken });
                    return internalError();
                  }
                  if (output.state !== gate.state && !canTransition(GATE_STATE_TRANSITIONS, gate.state, output.state)) {
                    return transitionNotAllowed('state', gate.state, output.state);
                  }
                  const updated: Gate = { ...gate, state: output.state };
                  await tx.update(TABLE, id, gateRow(updated));
                  return reply(200, { gate: updated });
                });
              },
            },
          ];
        }
        """

    Scenario: the routes of an entity with an operation that may refuse
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Account","fields":[{"name":"balance","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}],
         "operations": [{"kind":"operation","name":"redeem","on":"Account","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":["balance"],"output":[],"refuses":["notEnoughPoints"],"access":"authenticated"},
                        {"kind":"operation","name":"quote","input":[{"name":"cost","type":{"kind":"scalar","scalar":"int"}}],"changes":[],"output":[{"name":"points","type":{"kind":"scalar","scalar":"int"}}],"refuses":["tooSmall"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the routes file of the entity "Account" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { internalError, invalid, nextAfter, notFound, preconditionFailed, readId, readList, refused, reply } from '@pickle/runtime';
        import { redeem } from '../logic/redeem.ts';
        import type { Account, RedeemInput } from '../types/index.ts';
        import { accountFields, accountRow, brokenRedeemInvariants, decodeAccountCreate, decodeAccountRow, decodeRedeemRequest, unmetRedeemAssumptions } from './codec.ts';

        const TABLE = 'account';

        export function accountRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/accounts',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeAccountCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                const id = await ports.store.insert(TABLE, accountRow(fields));
                return reply(201, { ...fields, id });
              },
            },
            {
              method: 'GET',
              path: '/accounts',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, [], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const unread: string[] = [];
                  const record = decodeAccountRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/accounts/:id',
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
                  return notFound(`No account has id ${id}.`);
                }
                const account = decodeAccountRow(row, problems);
                if (account === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, account);
              },
            },
            {
              method: 'POST',
              path: '/accounts/:id/redeem',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeRedeemRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No account has id ${id}.`);
                  }
                  const account = decodeAccountRow(row, problems);
                  if (account === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const input: RedeemInput = { account: accountFields(account), cost: request.cost };
                  const unmet = unmetRedeemAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = redeem(input);
                  if ('refused' in output) {
                    return refused(output.refused);
                  }
                  const broken = brokenRedeemInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'redeem', broken });
                    return internalError();
                  }
                  const updated: Account = { ...account, balance: output.balance };
                  await tx.update(TABLE, id, accountRow(updated));
                  return reply(200, { account: updated });
                });
              },
            },
          ];
        }
        """

    Scenario: the routes of an entity with an operation that reads linked records
      Given this shape:
        """
        {"machines": [], "entities": [{"name":"Tool","fields":[{"name":"deposit","type":{"kind":"scalar","scalar":"money"}}],"access":"authenticated"},
         {"name":"Loan","fields":[{"name":"tool","type":{"kind":"scalar","scalar":"int","link":"Tool"}},{"name":"days","type":{"kind":"scalar","scalar":"int"}}],"access":"authenticated"}],
         "operations": [{"kind":"operation","name":"swap","on":"Loan","input":[{"name":"spareTool","type":{"kind":"scalar","scalar":"int","link":"Tool"}}],"changes":["tool"],"output":[],"reads":["spareTool","tool"],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the routes file of the entity "Loan" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { internalError, invalid, linkNotFound, missingLink, nextAfter, notFound, preconditionFailed, readId, readList, reply } from '@pickle/runtime';
        import { swap } from '../logic/swap.ts';
        import type { Loan, SwapInput } from '../types/index.ts';
        import { brokenSwapInvariants, decodeLoanCreate, decodeLoanRow, decodeSwapRequest, decodeToolRow, loanFields, loanRow, unmetSwapAssumptions } from './codec.ts';

        const TABLE = 'loan';

        export function loanRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/loans',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeLoanCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const missing = await missingLink(tx, [{ field: 'tool', entity: 'Tool', table: 'tool', id: fields.tool }]);
                  if (missing !== undefined) {
                    return missing;
                  }
                  const id = await tx.insert(TABLE, loanRow(fields));
                  return reply(201, { ...fields, id });
                });
              },
            },
            {
              method: 'GET',
              path: '/loans',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, ['tool'], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const unread: string[] = [];
                  const record = decodeLoanRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/loans/:id',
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
                  return notFound(`No loan has id ${id}.`);
                }
                const loan = decodeLoanRow(row, problems);
                if (loan === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, loan);
              },
            },
            {
              method: 'POST',
              path: '/loans/:id/swap',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeSwapRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No loan has id ${id}.`);
                  }
                  const loan = decodeLoanRow(row, problems);
                  if (loan === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const missing = await missingLink(tx, [{ field: 'spareTool', entity: 'Tool', table: 'tool', id: request.spareTool }]);
                  if (missing !== undefined) {
                    return missing;
                  }
                  const linkedSpareToolRow = await tx.get('tool', request.spareTool);
                  if (linkedSpareToolRow === undefined) {
                    return linkNotFound('spareTool', 'Tool', request.spareTool);
                  }
                  const linkedSpareTool = decodeToolRow(linkedSpareToolRow, problems);
                  if (linkedSpareTool === undefined) {
                    ports.logger.error('stored-record-invalid', { table: 'tool', id: request.spareTool, problems });
                    return internalError();
                  }
                  const linkedToolRow = await tx.get('tool', loan.tool);
                  if (linkedToolRow === undefined) {
                    return linkNotFound('tool', 'Tool', loan.tool);
                  }
                  const linkedTool = decodeToolRow(linkedToolRow, problems);
                  if (linkedTool === undefined) {
                    ports.logger.error('stored-record-invalid', { table: 'tool', id: loan.tool, problems });
                    return internalError();
                  }
                  const input: SwapInput = { loan: loanFields(loan), tool: linkedTool, spareTool: linkedSpareTool };
                  const unmet = unmetSwapAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = swap(input);
                  const broken = brokenSwapInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'swap', broken });
                    return internalError();
                  }
                  const moved = await missingLink(tx, [{ field: 'tool', entity: 'Tool', table: 'tool', id: output.tool }]);
                  if (moved !== undefined) {
                    return moved;
                  }
                  const updated: Loan = { ...loan, tool: output.tool };
                  await tx.update(TABLE, id, loanRow(updated));
                  return reply(200, { loan: updated });
                });
              },
            },
          ];
        }
        """

    Scenario: the routes of an entity with limits
      Given this shape:
        """
        {"machines": [{"name":"light","states":["off","on"],"initial":"off","transitions":[{"from":"off","to":"on"},{"from":"on","to":"off"}],"requires":[]}],
         "entities": [{"name":"Member","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Room","fields":[{"name":"name","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated"},
          {"name":"Booking","fields":[{"name":"member","type":{"kind":"scalar","scalar":"int","link":"Member"}},{"name":"room","type":{"kind":"scalar","scalar":"int","link":"Room"}},{"name":"glow","type":{"kind":"machine","machine":"light"}},{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"access":"authenticated","limits":[{"link":"member","atMost":2,"counting":{"field":"glow","states":["on"]}},{"link":"room","atMost":10}]}],
         "operations": [{"kind":"operation","name":"reseat","on":"Booking","input":[{"name":"to","type":{"kind":"scalar","scalar":"int","link":"Room"}}],"changes":["room"],"output":[],"access":"authenticated"},
          {"kind":"operation","name":"annotate","on":"Booking","input":[{"name":"note","type":{"kind":"scalar","scalar":"text"}}],"changes":["note"],"output":[],"access":"authenticated"}],
         "functions": [], "types": []}
        """
      When the routes file of the entity "Booking" is written
      Then the file is these lines, each followed by a line break:
        """
        // Generated by pickle from the shape file. Do not edit: change the shape file instead.

        import type { Ports, Route } from '@pickle/runtime';
        import { canTransition, internalError, invalid, missingLink, nextAfter, notFound, onlyKeys, preconditionFailed, reachedLimit, readEnum, readId, readList, readObject, reply, transitionNotAllowed } from '@pickle/runtime';
        import { reseat } from '../logic/reseat.ts';
        import { annotate } from '../logic/annotate.ts';
        import type { Booking, ReseatInput, AnnotateInput } from '../types/index.ts';
        import { LIGHT_TRANSITIONS, LIGHT_VALUES } from '../types/index.ts';
        import { bookingFields, bookingRow, brokenAnnotateInvariants, brokenReseatInvariants, decodeAnnotateRequest, decodeBookingCreate, decodeBookingRow, decodeReseatRequest, unmetAnnotateAssumptions, unmetReseatAssumptions } from './codec.ts';

        const TABLE = 'booking';

        export function bookingRoutes(ports: Ports): readonly Route[] {
          return [
            {
              method: 'POST',
              path: '/bookings',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const fields = decodeBookingCreate(request.body, problems);
                if (fields === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const missing = await missingLink(tx, [{ field: 'member', entity: 'Member', table: 'member', id: fields.member }, { field: 'room', entity: 'Room', table: 'room', id: fields.room }]);
                  if (missing !== undefined) {
                    return missing;
                  }
                  const limited = await reachedLimit(tx, [{ entity: 'Booking', table: TABLE, link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 2, counting: { field: 'glow', states: ['on'] } }, { entity: 'Booking', table: TABLE, link: 'room', linksTo: 'Room', linksToTable: 'room', atMost: 10 }], undefined, bookingRow(fields));
                  if (limited !== undefined) {
                    return limited;
                  }
                  const id = await tx.insert(TABLE, bookingRow(fields));
                  return reply(201, { ...fields, id });
                });
              },
            },
            {
              method: 'GET',
              path: '/bookings',
              policy: { access: 'authenticated' },
              handle: async (request) => {
                const problems: string[] = [];
                const list = readList(request.query, ['member', 'room'], problems);
                if (list === undefined) {
                  return invalid(problems);
                }
                const rows = await ports.store.find(TABLE, list.where, list.limit + 1, list.after);
                const items = rows.slice(0, list.limit).flatMap((row) => {
                  const unread: string[] = [];
                  const record = decodeBookingRow(row, unread);
                  if (record === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id: row['id'] ?? null, problems: unread });
                    return [];
                  }
                  return [record];
                });
                return reply(200, { items, next: nextAfter(rows, list.limit) });
              },
            },
            {
              method: 'GET',
              path: '/bookings/:id',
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
                  return notFound(`No booking has id ${id}.`);
                }
                const booking = decodeBookingRow(row, problems);
                if (booking === undefined) {
                  ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                  return internalError();
                }
                return reply(200, booking);
              },
            },
            {
              method: 'POST',
              path: '/bookings/:id/glow',
              policy: { access: 'authenticated' },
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
                    return notFound(`No booking has id ${id}.`);
                  }
                  const booking = decodeBookingRow(row, problems);
                  if (booking === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  if (!canTransition(LIGHT_TRANSITIONS, booking.glow, to)) {
                    return transitionNotAllowed('glow', booking.glow, to);
                  }
                  const updated: Booking = { ...booking, glow: to };
                  const limited = await reachedLimit(tx, [{ entity: 'Booking', table: TABLE, link: 'member', linksTo: 'Member', linksToTable: 'member', atMost: 2, counting: { field: 'glow', states: ['on'] } }], bookingRow(booking), bookingRow(updated));
                  if (limited !== undefined) {
                    return limited;
                  }
                  await tx.update(TABLE, id, bookingRow(updated));
                  return reply(200, updated);
                });
              },
            },
            {
              method: 'POST',
              path: '/bookings/:id/reseat',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeReseatRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No booking has id ${id}.`);
                  }
                  const booking = decodeBookingRow(row, problems);
                  if (booking === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const missing = await missingLink(tx, [{ field: 'to', entity: 'Room', table: 'room', id: request.to }]);
                  if (missing !== undefined) {
                    return missing;
                  }
                  const input: ReseatInput = { booking: bookingFields(booking), to: request.to };
                  const unmet = unmetReseatAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = reseat(input);
                  const broken = brokenReseatInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'reseat', broken });
                    return internalError();
                  }
                  const moved = await missingLink(tx, [{ field: 'room', entity: 'Room', table: 'room', id: output.room }]);
                  if (moved !== undefined) {
                    return moved;
                  }
                  const updated: Booking = { ...booking, room: output.room };
                  const limited = await reachedLimit(tx, [{ entity: 'Booking', table: TABLE, link: 'room', linksTo: 'Room', linksToTable: 'room', atMost: 10 }], bookingRow(booking), bookingRow(updated));
                  if (limited !== undefined) {
                    return limited;
                  }
                  await tx.update(TABLE, id, bookingRow(updated));
                  return reply(200, { booking: updated });
                });
              },
            },
            {
              method: 'POST',
              path: '/bookings/:id/annotate',
              policy: { access: 'authenticated' },
              handle: async (raw) => {
                const problems: string[] = [];
                const id = readId(raw.params, problems);
                const request = decodeAnnotateRequest(raw.body, problems);
                if (id === undefined || request === undefined) {
                  return invalid(problems);
                }
                return ports.store.transaction(async (tx) => {
                  const row = await tx.get(TABLE, id);
                  if (row === undefined) {
                    return notFound(`No booking has id ${id}.`);
                  }
                  const booking = decodeBookingRow(row, problems);
                  if (booking === undefined) {
                    ports.logger.error('stored-record-invalid', { table: TABLE, id, problems });
                    return internalError();
                  }
                  const input: AnnotateInput = { booking: bookingFields(booking), note: request.note };
                  const unmet = unmetAnnotateAssumptions(input);
                  if (unmet.length > 0) {
                    return preconditionFailed(unmet);
                  }
                  const output = annotate(input);
                  const broken = brokenAnnotateInvariants(input, output);
                  if (broken.length > 0) {
                    ports.logger.error('invariant-broken', { operation: 'annotate', broken });
                    return internalError();
                  }
                  const updated: Booking = { ...booking, note: output.note };
                  await tx.update(TABLE, id, bookingRow(updated));
                  return reply(200, { booking: updated });
                });
              },
            },
          ];
        }
        """
