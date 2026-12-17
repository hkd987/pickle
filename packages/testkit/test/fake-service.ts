import { toJson } from '@pickle/runtime';
import type { ServiceUnderTest } from '../src/world.ts';
import { numberAt } from './helpers.ts';

export const TOKEN = 'secret-token';

export interface Lab {
  readonly services: { readonly id: number; closed: boolean }[];
  readonly newService: () => Promise<ServiceUnderTest>;
}

/** Makes counter services: each keeps its own count in memory and records whether it was closed. */
export function lab(): Lab {
  const services: { readonly id: number; closed: boolean }[] = [];
  const newService = (): Promise<ServiceUnderTest> => {
    const state = { id: services.length + 1, closed: false };
    services.push(state);
    let count = 0;
    return Promise.resolve({
      async handle(request: Request): Promise<Response> {
        const path = new URL(request.url).pathname;
        if (request.method === 'POST' && path === '/add') {
          if (request.headers.get('authorization') !== `Bearer ${TOKEN}`) {
            return Response.json({ error: 'sign in first' }, { status: 401 });
          }
          count += numberAt(toJson(await request.json()), 'by');
        }
        return Response.json({ count, service: state.id });
      },
      close() {
        state.closed = true;
        return Promise.resolve();
      },
    });
  };
  return { services, newService };
}

/** The 1-based line of the first source line that reads `text` once trimmed. */
export function lineOf(source: string, text: string): number {
  const index = source.split('\n').findIndex((line) => line.trim() === text);
  if (index < 0) {
    throw new Error(`The source has no line "${text}".`);
  }
  return index + 1;
}
