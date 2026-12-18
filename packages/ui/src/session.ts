/**
 * Who is signed in, for the screens: the token the client sends, and the name to show for it. The
 * service checks the token on every call; the screens only keep it and show who it names.
 */
export interface Session {
  readonly token: () => string | null;
  /** The subject the token names, empty when it names none, or undefined when no one is signed in. */
  readonly who: () => string | undefined;
  readonly set: (token: string | undefined) => void;
}

/** Where a session keeps its token: the browser's session storage, or a stand-in for it. */
export interface TokenStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A token kept for the browser tab, under the service's name, so closing the tab signs out. */
export function tabSession(service: string, store: TokenStore = sessionStorage): Session {
  const key = `pickle:${service}:token`;
  const token = (): string | null => store.getItem(key);
  return {
    token,
    who: () => {
      const t = token();
      return t === null ? undefined : subjectOf(t);
    },
    set: (value) => {
      if (value === undefined) {
        store.removeItem(key);
      } else {
        store.setItem(key, value);
      }
    },
  };
}

/** The subject a JSON web token names, or empty text for a token that names none, such as an API token. */
export function subjectOf(token: string): string {
  const payload = token.split('.')[1];
  if (payload === undefined) {
    return '';
  }
  try {
    const claims: unknown = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
    const sub: unknown = typeof claims === 'object' && claims !== null ? Object.getOwnPropertyDescriptor(claims, 'sub')?.value : undefined;
    return typeof sub === 'string' ? sub : '';
  } catch {
    return '';
  }
}
