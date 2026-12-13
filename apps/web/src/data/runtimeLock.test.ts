import 'fake-indexeddb/auto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { clearLocalData, startSync, stopSync } from './index';
import { createTestServer } from './test/harness';

/** A minimal exclusive Web Locks implementation (one lock name is enough here). */
function fakeLocks() {
  let held = false;
  const queue: Array<() => void> = [];
  const release = () => {
    held = false;
    queue.shift()?.();
  };
  return {
    get held() {
      return held;
    },
    request(
      _name: string,
      options: { ifAvailable?: boolean; signal?: AbortSignal },
      cb: (lock: object | null) => Promise<unknown>,
    ): Promise<unknown> {
      if (options.ifAvailable && held) return Promise.resolve(cb(null));
      return new Promise((resolve, reject) => {
        const run = () => {
          held = true;
          Promise.resolve(cb({})).then(
            (v) => (release(), resolve(v)),
            (e) => (release(), reject(e)),
          );
        };
        if (!held) return run();
        if (options.signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
        queue.push(run);
        options.signal?.addEventListener('abort', () => {
          const i = queue.indexOf(run);
          if (i >= 0) queue.splice(i, 1);
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    },
  };
}

describe('leader lock', () => {
  const locks = fakeLocks();
  afterAll(() => vi.unstubAllGlobals());

  it('stopSync() while startSync() is still starting releases the lock', async () => {
    const s = await createTestServer();
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      s.app.request(input as string, init),
    );
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });

    const starting = startSync();
    await stopSync();
    await starting;
    await vi.waitFor(() => expect(locks.held).toBe(false));

    // Concurrent starts share one request, and sign-out clears while holding the lock.
    await Promise.all([startSync(), startSync()]);
    expect(locks.held).toBe(true);
    await clearLocalData();
    expect(locks.held).toBe(false);
    await s.close();
  });
});
