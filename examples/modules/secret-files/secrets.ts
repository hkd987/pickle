// Reads each secret from a file named after it, in one folder: how Kubernetes mounts a Secret into
// a pod, and how Docker Swarm and systemd's credentials hand them over. A file is read each time
// its secret is asked for, so a module that reads a secret later sees it rotated; the store and the
// API tokens are read once, when the service starts.
//
// Settings: SECRETS_DIR, the folder (default /var/run/secrets/app).
import type { Basics, Secrets, Settings } from '@pickle/runtime';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function secrets(settings: Settings, _bound: Basics): Secrets {
  const folder = settings['SECRETS_DIR'] ?? '/var/run/secrets/app';
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`SECRETS_DIR names ${folder}, which is not a folder.`);
  }
  return {
    get: (name) => {
      // A name is a file in the folder, never a path out of it.
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(name)) {
        return undefined;
      }
      try {
        return readFileSync(join(folder, name), 'utf8').replace(/\r?\n$/u, '');
      } catch {
        return undefined;
      }
    },
  };
}
