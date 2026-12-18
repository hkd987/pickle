import type { UiCall } from './contract.ts';
import { fieldOf, listOf, plainWords } from './words.ts';

/** What a call of the typed client answers: ClientReply, without its types. */
export type Reply =
  | { readonly ok: true; readonly status: number; readonly value: unknown }
  | { readonly ok: false; readonly status: number; readonly error: string; readonly reason?: string; readonly body: unknown };

type CallFn = (...args: unknown[]) => Promise<Reply>;

/** The client's function for a call, client.<group>.<name>, or undefined when it has none. */
export function callFn(client: object, group: string, name: string): CallFn | undefined {
  const fn = fieldOf(fieldOf(client, group), name);
  return typeof fn === 'function' ? (fn as CallFn) : undefined;
}

/** What a refusal says, in words a person reads: a title, and the lines under it. */
export function failureLines(reply: Reply, c: UiCall): { readonly title: string; readonly lines: readonly string[] } {
  if (reply.ok) {
    return { title: 'Done.', lines: [] };
  }
  const message = fieldOf(reply.body, 'message');
  const said = typeof message === 'string' ? [message] : [];
  switch (reply.error) {
    case 'unreachable':
      return { title: 'The service could not be reached.', lines: typeof reply.body === 'string' ? [reply.body] : [] };
    case 'unauthenticated':
      return { title: 'Sign in to do this.', lines: [] };
    case 'forbidden':
      return { title: c.roles === undefined || c.roles.length === 0 ? 'You may not do this.' : `Only a ${c.roles.join(' or ')} may do this.`, lines: [] };
    case 'not-found':
      return { title: 'There is no such record.', lines: [] };
    case 'invalid-request':
      return { title: 'The service did not take what was sent.', lines: listOf(fieldOf(reply.body, 'problems')).map(String) };
    case 'refused':
      return { title: `Refused: ${plainWords(reply.reason ?? 'no reason given')}.`, lines: [] };
    case 'transition-not-allowed':
      return { title: `That move is not allowed from ${String(fieldOf(reply.body, 'from'))}.`, lines: [] };
    case 'precondition-failed':
      return { title: 'A rule does not allow this.', lines: listOf(fieldOf(reply.body, 'unmet')).map(String) };
    case 'link-not-found':
    case 'limit-reached':
      return { title: 'Refused.', lines: said };
    default:
      return { title: `The service answered ${reply.status} ${reply.error}.`, lines: said };
  }
}

/**
 * A refusal's problems, each put beside the input field it names when it names one, and the rest
 * left for the form's notice.
 */
export function problemsByField(reply: Reply, names: readonly string[]): { readonly fields: ReadonlyMap<string, string>; readonly rest: readonly string[] } {
  if (reply.ok) {
    return { fields: new Map(), rest: [] };
  }
  const named = fieldOf(reply.body, 'field');
  if (reply.error === 'link-not-found' && typeof named === 'string' && names.includes(named)) {
    return { fields: new Map([[named, String(fieldOf(reply.body, 'message'))]]), rest: [] };
  }
  const fields = new Map<string, string>();
  const rest: string[] = [];
  for (const problem of listOf(fieldOf(reply.body, 'problems')).map(String)) {
    const key = /^"([^"]+)"/u.exec(problem)?.[1];
    if (key !== undefined && names.includes(key) && !fields.has(key)) {
      fields.set(key, problem);
    } else {
      rest.push(problem);
    }
  }
  return { fields, rest };
}
