import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, OUTBOX } from './db';
import { DataError, LocalStore } from './local';
import { createTestClient, createTestServer, sync, type TestServer } from './test/harness';

/** Races found in review: sign-out during sync, partial push acks, stop during start. */

const T0 = Date.parse('2026-12-12T10:00:00.000Z');
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

async function server(): Promise<TestServer> {
  const s = await createTestServer({ now: T0 });
  cleanups.push(() => s.close());
  return s;
}
function client(s: TestServer, opts: Parameters<typeof createTestClient>[1] = {}) {
  const c = createTestClient(s, opts);
  cleanups.push(() => c.close());
  return c;
}

describe('sync races', () => {
  it('a page downloaded for an earlier data generation is not written', async () => {
    const name = `gen-${Math.random().toString(16).slice(2)}`;
    const store = new LocalStore(createDatabase(name));
    cleanups.push(async () => store.db.close());
    const generation = await store.storedGeneration();
    await store.clear(); // sign-out in another tab while the page was downloading
    const page = { serverId: 's', records: [], cursor: 7, hasMore: false };
    await expect(store.applyPull(page, generation)).rejects.toMatchObject({ code: 'stale' });
    expect(await store.cursor()).toBe(0);
    await store.applyPull(page, await store.storedGeneration());
    expect(await store.cursor()).toBe(7);
  });

  it('a push response missing some results fails the cycle (backoff) instead of spinning', async () => {
    const s = await server();
    const a = client(s, { name: 'A' });
    await a.local.put('tasks', { title: 'one', sortKey: 'a0' });
    await a.local.put('tasks', { title: 'two', sortKey: 'a1' });
    const real = s.app.request.bind(s.app);
    s.app.request = (async (input: string, init?: RequestInit) => {
      const res = await real(input, init);
      if (!input.includes('/push')) return res;
      const body = (await res.json()) as { results: unknown[] };
      if (body.results.length > 1) body.results = body.results.slice(1);
      return new Response(JSON.stringify(body), { status: res.status, headers: res.headers });
    }) as typeof s.app.request;
    await sync(a);
    s.app.request = real;

    expect(a.engine.currentStatus.state).toBe('error');
    expect(a.calls.push).toBeLessThanOrEqual(3); // probe + one batch, no tight loop
    expect(await a.local.db.table(OUTBOX).count()).toBe(1);
    await sync(a);
    expect(await a.local.db.table(OUTBOX).count()).toBe(0);
  });

  it('stop() during start() leaves the engine stopped', async () => {
    const s = await server();
    const a = client(s, { name: 'A' });
    const starting = a.engine.start();
    await a.engine.stop();
    await starting;
    expect(a.engine.isRunning).toBe(false);
    expect(a.sse).toBeNull();
  });
});

describe('stale writes at startup', () => {
  it('data read before another tab reset it cannot be written into the new generation', async () => {
    const name = `race-${Math.random().toString(16).slice(2)}`;
    const tabA = new LocalStore(createDatabase(name));
    const tabB = new LocalStore(createDatabase(name));
    cleanups.push(async () => {
      tabA.db.close();
      tabB.db.close();
    });
    await tabA.list('tasks'); // tab A loads its UI (generation 0)
    await new Promise((r) => setTimeout(r, 0));
    await tabB.clear(); // tab B signs out: generation 1
    await expect(tabA.put('tasks', { title: 'old form', sortKey: 'a0' })).rejects.toMatchObject({
      code: 'stale',
    });
    expect(DataError).toBeDefined();
  });
});
