/**
 * Limits across records (the shape file's `limits`): how many records may name one record in a
 * link, checked by the routes that could break one.
 */
import { type Reply, reply } from './http.ts';
import type { EntityStoreTx, Row, RowValue } from './ports.ts';

/**
 * At most `atMost` records of `entity`, kept in `table`, may name one record of `linksTo`, kept in
 * `linksToTable`, in their field `link` (the shape file's limits). With `counting`, only records
 * whose field is in one of its states count.
 */
export interface Limit {
  readonly entity: string;
  readonly table: string;
  readonly link: string;
  readonly linksTo: string;
  readonly linksToTable: string;
  readonly atMost: number;
  readonly counting?: { readonly field: string; readonly states: readonly string[] };
}

/** The record a row counts toward under a limit: the id its link holds, or undefined when it does not count. */
function countsToward(limit: Limit, row: Row | undefined): number | undefined {
  const id = row?.[limit.link];
  if (typeof id !== 'number') {
    return undefined;
  }
  if (limit.counting !== undefined) {
    const state = row?.[limit.counting.field];
    if (typeof state !== 'string' || !limit.counting.states.includes(state)) {
      return undefined;
    }
  }
  return id;
}

function limitWords(limit: Limit, id: number): string {
  const counting = limit.counting === undefined ? '' : ` while their ${limit.counting.field} is ${limit.counting.states.join(' or ')}`;
  return `At most ${limit.atMost} of the ${limit.entity} records may name ${limit.linksTo} ${id} as their ${limit.link}${counting}.`;
}

/** The reply to a write that would break a limit: a 422 naming the limit, the record and the most. */
export function limitReached(limit: Limit, id: number): Reply {
  return reply(422, { error: 'limit-reached', limit: `${limit.entity}.${limit.link}`, id, atMost: limit.atMost, message: limitWords(limit, id) });
}

/** The records a lock is taken on, each once, in order of table and then id. */
function lockOrder(records: readonly (readonly [string, number])[]): readonly (readonly [string, number])[] {
  const seen = new Set<string>();
  const once = records.filter(([table, id]) => {
    const key = `${table}#${String(id)}`;
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
  return once.sort(([a, x], [b, y]) => (a === b ? x - y : a < b ? -1 : 1));
}

/**
 * The reply for the first limit that writing `after` in place of `before` would break, or undefined
 * when it breaks none. `before` is the row as stored, and undefined for a new record. A row breaks a
 * limit when it counts toward a record it did not count toward before, and `atMost` other rows
 * already count toward it. Run it in the transaction that writes, before the write.
 *
 * It first locks each record the row would newly count toward, so no other write can slip in
 * between the count and the write: not this service's, whose transactions never interleave, and
 * not another writer's that locks the same record, such as the service whose tables a shape
 * adopts. The locks are taken in one order, by table and id, so two such writes never each wait for
 * the other.
 */
export async function reachedLimit(tx: EntityStoreTx, limits: readonly Limit[], before: Row | undefined, after: Row): Promise<Reply | undefined> {
  const checked = limits.flatMap((limit) => {
    const id = countsToward(limit, after);
    return id === undefined || countsToward(limit, before) === id ? [] : [{ limit, id }];
  });
  for (const [table, id] of lockOrder(checked.map(({ limit, id }) => [limit.linksToTable, id] as const))) {
    await tx.lock(table, id);
  }
  for (const { limit, id } of checked) {
    const counting = limit.counting;
    const wheres: readonly Row[] =
      counting === undefined
        ? [Object.fromEntries([[limit.link, id]])]
        : counting.states.map((state) => Object.fromEntries<RowValue>([[limit.link, id], [counting.field, state]]));
    let count = 0;
    for (const where of wheres) {
      count += (await tx.find(limit.table, where, limit.atMost - count)).length;
      if (count >= limit.atMost) {
        return limitReached(limit, id);
      }
    }
  }
  return undefined;
}
