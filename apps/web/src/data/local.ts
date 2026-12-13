import Dexie from 'dexie';
import type { z } from 'zod';
import {
  CLIENT_ID_PATTERN,
  HLC_ZERO,
  HlcClock,
  applyLocalEdit,
  collections,
  isCollectionName,
  isValidRecordId,
  listCollections,
  mergeRecordDetailed,
  newClientId,
  newId,
  recordToChangeFields,
  stableStringify,
  validateFieldValue,
  valuesEqual,
  type CollectionName,
  type FieldChange,
  type FieldResolver,
  type FieldsInput,
  type FieldsOf,
  type HlcString,
  type PullResponse,
  type PushResult,
  type RecordChange,
  type RecordOf,
  type SyncRecord,
} from '@webfront/shared';
import {
  INTERNAL_STORES,
  META,
  OUTBOX,
  REJECTED,
  simpleIndexes,
  type MetaEntry,
  type OutboxEntry,
  type RejectedEntry,
} from './db';
import type { QueryOptions, SyncStatus } from './types';

/**
 * Local data store: every read and write the UI makes, plus the outbox/pull primitives the
 * sync engine uses. Pure IndexedDB (no network), so it is fully usable offline.
 *
 * Write path (put/patch/remove/restore), all in ONE IndexedDB transaction:
 *   validate with the shared schema → tick the persisted HLC → update the record →
 *   merge the stamped fields into the record's outbox entry → persist the HLC.
 * Only fields whose value actually changes are stamped, so writing an unchanged form never
 * overrides a concurrent edit made on another device.
 *
 * Methods await only Dexie promises, so they are safe inside Dexie transactions and
 * `liveQuery` (do not add `await fetch(...)` or timers here).
 */

export interface LocalIdentity {
  clientId: string;
  hlc: HlcString | null;
}

/** Persisted part of the sync status (the counts are computed live). */
export interface PersistedStatus {
  state: SyncStatus['state'];
  lastSyncedAt: string | null;
  error: string | null;
}

export const DEFAULT_STATUS: PersistedStatus = { state: 'offline', lastSyncedAt: null, error: null };

export interface ResolverHelpers {
  /** A fresh local HLC stamp, for resolvers that produce a genuinely new value (e.g. a text merge). */
  tick(): HlcString;
  clientId: string;
}

/**
 * Per-collection field resolvers used when merging pulled records (see `FieldResolver` in
 * shared `record.ts`). Either a map or a factory that receives helpers.
 */
export type FieldResolverSource =
  | Record<string, FieldResolver>
  | ((helpers: ResolverHelpers) => Record<string, FieldResolver>);

/** Arguments of a record resolver (see `registerRecordResolver`). */
export interface RecordResolverArgs<N extends CollectionName = CollectionName> {
  collection: N;
  /** The local record before this pull (includes the pending local edits). */
  local: RecordOf<N>;
  /** The pulled server record. */
  remote: RecordOf<N>;
  /** Plain per-field LWW result (after any field resolvers). Written if you return nothing. */
  merged: RecordOf<N>;
  /** This record's local writes not yet accepted by the server (field -> value + HLC). */
  pendingFields: Record<string, FieldChange>;
  /**
   * Pending fields the remote changed concurrently: the remote stamp is neither the stamp the
   * local edit was based on nor one minted by this replica. Non-empty whenever the resolver
   * is called. Each one may have won or
   * lost LWW: compare `merged[f]` with `pendingFields[f].value`.
   */
  conflictFields: string[];
  /** A fresh local HLC stamp (returned fields are stamped automatically; rarely needed). */
  tick(): HlcString;
  clientId: string;
}

/**
 * Record-level merge hook. Return the fields to set on top of `merged` (validated, stamped
 * with ONE fresh local HLC, stored and queued for push in the pull's IndexedDB transaction),
 * or undefined / {} to keep `merged` as is. Must be synchronous and deterministic enough
 * for its inputs; it must not touch IndexedDB.
 */
export type RecordResolver<N extends CollectionName = CollectionName> = (
  args: RecordResolverArgs<N>,
) => Partial<FieldsOf<N>> | undefined | void;

export class DataError extends Error {
  constructor(
    /**
     * `stale`: the write came from state loaded before this device's local data was reset
     * (a server restore, or sign-out in another tab). It was not applied.
     */
    readonly code: 'not_found' | 'read_only' | 'invalid_id' | 'invalid_field' | 'stale',
    message: string,
  ) {
    super(message);
    this.name = 'DataError';
  }
}

type AnyRecord = SyncRecord & Record<string, unknown>;

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function maxClock(clocks: Record<string, string>): string | undefined {
  let max: string | undefined;
  for (const c of Object.values(clocks)) if (max === undefined || c > max) max = c;
  return max;
}

/** Advance `clock` past every stamp in `clocks` (so later local writes win over them). */
function observe(clock: HlcClock, clocks: Record<string, string>): void {
  const max = maxClock(clocks);
  if (max !== undefined && max > clock.current) clock.receive(max);
}

function isIndexable(value: unknown): boolean {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

/** Default value of every domain field that has one (fills records written by older schemas). */
const DEFAULTS = new Map<CollectionName, Array<[string, unknown]>>();
for (const def of listCollections()) {
  const out: Array<[string, unknown]> = [];
  for (const [key, schema] of Object.entries(def.fields.shape)) {
    const r = (schema as z.ZodType).safeParse(undefined);
    if (r.success) out.push([key, r.data]);
  }
  DEFAULTS.set(def.name, out);
}

function withDefaults<T extends AnyRecord>(collection: CollectionName, record: T): T {
  const defaults = DEFAULTS.get(collection) ?? [];
  let out: T | undefined;
  for (const [key, value] of defaults) {
    if (!hasOwn(record, key)) {
      out ??= { ...record };
      (out as Record<string, unknown>)[key] = structuredClone(value);
    }
  }
  return out ?? record;
}

/** The entries of `clocks` whose keys are in `fields`. */
function pick(
  clocks: Record<string, HlcString> | undefined,
  fields: Record<string, unknown>,
): Record<string, HlcString> {
  const out: Record<string, HlcString> = {};
  for (const [k, c] of Object.entries(clocks ?? {})) if (hasOwn(fields, k)) out[k] = c;
  return out;
}

/** Rough JSON size of a change, for batching. */
function changeSize(entry: { fields: Record<string, FieldChange> }): number {
  let n = 100;
  for (const [k, fc] of Object.entries(entry.fields)) {
    n += k.length + 40;
    const v = fc.value;
    n += typeof v === 'string' ? v.length : stableStringify(v).length;
  }
  return n;
}

export function outboxEntryToChange(entry: OutboxEntry): RecordChange {
  return {
    collection: entry.collection,
    id: entry.id,
    createdAt: entry.createdAt,
    fields: entry.fields,
  };
}

export interface LocalStoreOptions {
  /** Clock source (tests). */
  now?: () => number;
}

/** Why local data was reset. */
export type DataResetReason = 'restore' | 'clear';

/** Passed to `onDataReset` listeners. */
export interface DataResetEvent {
  /** The new data generation (increases by one per reset). */
  generation: number;
  reason: DataResetReason;
}

/**
 * Shown by the shell after a restore reset (persisted in `_meta`, so every tab sees it and it
 * survives reloads until dismissed).
 */
export interface RestoreNotice {
  at: string;
  /** Records with unsynced changes that were set aside (outbox entries). */
  setAside: number;
  /** Set-aside entries dropped because the store was over its cap. */
  dropped: number;
}

/** One reset's worth of set-aside outbox entries. */
export interface SetAsideBatch {
  at: string;
  serverId: string | null;
  fromEpoch: string | null;
  toEpoch: string | null;
  changes: RecordChange[];
}

/** Caps for the set-aside store (oldest batches go first, then the tail of an oversized batch). */
export const MAX_SET_ASIDE_CHANGES = 5000;
export const MAX_SET_ASIDE_BYTES = 8 * 1024 * 1024;

/** Keep the newest batches within the caps. Returns the kept batches and how many changes went. */
export function capSetAside(batches: SetAsideBatch[]): { kept: SetAsideBatch[]; dropped: number } {
  const kept: SetAsideBatch[] = [];
  let count = 0;
  let bytes = 0;
  let dropped = 0;
  for (let i = batches.length - 1; i >= 0; i--) {
    const b = batches[i]!;
    const changes: RecordChange[] = [];
    for (const c of b.changes) {
      const size = changeSize(c);
      if (count + 1 > MAX_SET_ASIDE_CHANGES || bytes + size > MAX_SET_ASIDE_BYTES) {
        dropped++;
        continue;
      }
      changes.push(c);
      count++;
      bytes += size;
    }
    if (changes.length > 0) kept.unshift({ ...b, changes });
  }
  return { kept, dropped };
}

export class LocalStore {
  private readonly now: () => number;
  private readonly resolvers = new Map<CollectionName, FieldResolverSource>();
  private readonly recordResolvers = new Map<CollectionName, RecordResolver>();
  private readonly writeListeners = new Set<() => void>();
  private readonly pullListeners = new Set<(collections: CollectionName[]) => void>();
  private readonly resetListeners = new Set<(event: DataResetEvent) => void>();
  /**
   * The data generation this tab's in-memory state belongs to (undefined until first read).
   * Writes from a tab whose generation is behind the stored one are rejected (`stale`): they
   * come from editors and forms that still hold data from before a reset.
   */
  private ackedGeneration: number | undefined;
  private acking: Promise<void> = Promise.resolve();
  /**
   * The stored generation when this tab first read data, before the generation watcher has
   * reported one. A write made in that window is checked against it, so data read before a
   * reset in another tab cannot be written into the new generation.
   */
  private firstReadStarted = false;
  private firstReadGeneration: number | undefined;

  private noteRead(): void {
    if (this.ackedGeneration !== undefined || this.firstReadStarted) return;
    this.firstReadStarted = true;
    // Outside any caller's transaction; the value is kept for write() to use synchronously
    // (methods here await only Dexie promises, so they stay safe inside transactions).
    void Dexie.ignoreTransaction(() => this.storedGeneration()).then(
      (g) => {
        this.firstReadGeneration = g;
      },
      () => undefined,
    );
  }

  constructor(
    readonly db: Dexie,
    options: LocalStoreOptions = {},
  ) {
    this.now = options.now ?? Date.now;
  }

  /* ---------------------------------------------------------------- tables and metadata */

  allTables(): string[] {
    return [...listCollections().map((c) => c.name), ...INTERNAL_STORES];
  }

  private table(name: string) {
    return this.db.table(name);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const row = (await this.table(META).get(key)) as MetaEntry<T> | undefined;
    return row?.value;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    await this.table(META).put({ key, value } satisfies MetaEntry<T>);
  }

  /** Load the persisted clock (creating the client id on first use). Call inside a rw tx. */
  private async loadClock(): Promise<HlcClock> {
    let identity = await this.getMeta<LocalIdentity>('local');
    if (!identity || !CLIENT_ID_PATTERN.test(identity.clientId)) {
      identity = { clientId: newClientId(), hlc: null };
      await this.setMeta('local', identity);
    }
    return new HlcClock(identity.clientId, {
      now: this.now,
      ...(identity.hlc ? { last: identity.hlc } : {}),
    });
  }

  private async saveClock(clock: HlcClock): Promise<void> {
    await this.setMeta<LocalIdentity>('local', { clientId: clock.node, hlc: clock.current });
  }

  /** This replica's client id (16 hex chars, also its HLC node id). */
  async clientId(): Promise<string> {
    return this.db.transaction('rw', [META], async () => (await this.loadClock()).node);
  }

  async cursor(): Promise<number> {
    return (await this.getMeta<number>('cursor')) ?? 0;
  }

  /**
   * Before syncing: make sure earlier pulls covered every collection this build knows. An older
   * build skips records of collections it does not know while its cursor moves past them, so
   * after an update that adds collections (or on a replica that predates this check) the
   * replica pulls everything again once. Re-applying records it already has changes nothing,
   * and the outbox is untouched. Returns true when the cursor was reset.
   */
  async coverNewCollections(): Promise<boolean> {
    const names = listCollections()
      .map((c) => c.name)
      .sort();
    return this.db.transaction('rw', [META], async () => {
      const cursor = (await this.getMeta<number>('cursor')) ?? 0;
      const covered = await this.getMeta<string[]>('pulledCollections');
      const complete = Array.isArray(covered) && names.every((n) => covered.includes(n));
      if (cursor > 0 && !complete) {
        await this.setMeta('cursor', 0);
        await this.setMeta('pulledCollections', names);
        return true;
      }
      if (!complete) await this.setMeta('pulledCollections', names);
      return false;
    });
  }

  async knownServerId(): Promise<string | null> {
    return (await this.getMeta<string>('serverId')) ?? null;
  }

  async rememberServerId(serverId: string): Promise<void> {
    await this.setMeta('serverId', serverId);
  }

  /** The server epoch (restore marker) this replica's data is based on; null if never seen. */
  async knownEpoch(): Promise<string | null> {
    return (await this.getMeta<string>('epoch')) ?? null;
  }

  async rememberEpoch(epoch: string): Promise<void> {
    await this.setMeta('epoch', epoch);
  }

  /** Remember the server identity (first contact, or adopting an epoch for the first time). */
  async rememberServer(serverId: string, epoch: string | undefined): Promise<void> {
    await this.db.transaction('rw', [META], async () => {
      await this.setMeta('serverId', serverId);
      if (epoch !== undefined) await this.setMeta('epoch', epoch);
    });
  }

  /* -------------------------------------------------------------- reset generation */

  /** The stored data generation (0 before the first reset). */
  async storedGeneration(): Promise<number> {
    return (await this.getMeta<number>('generation')) ?? 0;
  }

  /** The generation this tab has caught up with (undefined until known). */
  get generation(): number | undefined {
    return this.ackedGeneration;
  }

  /** Called (in this tab) after local data was reset, before stale writes are accepted again. */
  onReset(fn: (event: DataResetEvent) => void): () => void {
    this.resetListeners.add(fn);
    return () => this.resetListeners.delete(fn);
  }

  /**
   * Catch this tab up with the stored generation: when it moved on, run the reset listeners
   * (editors drop their in-memory text, features drop per-device state), then accept writes
   * again. Also finishes a reset whose device-state cleanup was interrupted (crash, reload).
   * Safe to call any time and from any tab; calls are serialised.
   */
  acknowledgeGeneration(): Promise<void> {
    this.acking = this.acking.then(
      () => this.doAcknowledge(),
      () => this.doAcknowledge(),
    );
    return this.acking;
  }

  private async doAcknowledge(): Promise<void> {
    const [stored, pending] = await this.db.transaction('r', [META], async () => [
      await this.storedGeneration(),
      await this.getMeta<{ generation: number; reason: DataResetReason }>('resetCleanup'),
    ]);
    const first = this.ackedGeneration === undefined;
    const moved = !first && stored !== this.ackedGeneration;
    const interrupted = pending !== undefined && pending.generation === stored;
    if (moved || interrupted) {
      const reason = interrupted ? pending.reason : ((await this.lastResetReason()) ?? 'restore');
      this.emitReset({ generation: stored, reason });
    }
    this.ackedGeneration = stored;
    if (interrupted) {
      // The listeners ran (synchronously) in this tab: the cleanup is done.
      await this.db.transaction('rw', [META], async () => {
        const cur = await this.getMeta<{ generation: number }>('resetCleanup');
        if (cur?.generation === stored) await this.table(META).delete('resetCleanup');
      });
    }
  }

  private async lastResetReason(): Promise<DataResetReason | undefined> {
    return this.getMeta<DataResetReason>('resetReason');
  }

  private emitReset(event: DataResetEvent): void {
    for (const fn of [...this.resetListeners]) {
      try {
        fn(event);
      } catch (err) {
        console.error('@/data: reset listener failed', err);
      }
    }
  }

  /** Inside a rw transaction that includes META: bump the generation and mark cleanup pending. */
  private async bumpGeneration(reason: DataResetReason): Promise<number> {
    const next = (await this.storedGeneration()) + 1;
    await this.setMeta('generation', next);
    await this.setMeta('resetReason', reason);
    await this.setMeta('resetCleanup', { generation: next, reason });
    return next;
  }

  /* ---------------------------------------------------------------- restore notice */

  async restoreNotice(): Promise<RestoreNotice | null> {
    return (await this.getMeta<RestoreNotice | null>('restoreNotice')) ?? null;
  }

  async dismissRestoreNotice(): Promise<void> {
    await this.table(META).delete('restoreNotice');
  }

  /** Outbox entries set aside by restore resets (newest batch last). */
  async setAsideChanges(): Promise<SetAsideBatch[]> {
    return (await this.getMeta<SetAsideBatch[]>('setAside')) ?? [];
  }

  async readStatus(): Promise<SyncStatus> {
    const persisted = (await this.getMeta<PersistedStatus>('status')) ?? DEFAULT_STATUS;
    const [pendingChanges, rejectedChanges] = await Promise.all([
      this.table(OUTBOX).count(),
      this.table(REJECTED).count(),
    ]);
    return { ...DEFAULT_STATUS, ...persisted, pendingChanges, rejectedChanges };
  }

  async writeStatus(status: PersistedStatus): Promise<void> {
    await this.setMeta('status', status);
  }

  /* ---------------------------------------------------------------------------- reads */

  async getRaw(collection: CollectionName, id: string): Promise<AnyRecord | undefined> {
    this.noteRead();
    const rec = (await this.table(collection).get(id)) as AnyRecord | undefined;
    return rec ? withDefaults(collection, rec) : undefined;
  }

  /** A live record (tombstones hidden unless `includeDeleted`). */
  async get<N extends CollectionName>(
    collection: N,
    id: string,
    options: { includeDeleted?: boolean } = {},
  ): Promise<RecordOf<N> | undefined> {
    const rec = await this.getRaw(collection, id);
    if (!rec || (rec.deleted && !options.includeDeleted)) return undefined;
    return rec as unknown as RecordOf<N>;
  }

  async list<N extends CollectionName>(
    collection: N,
    options: QueryOptions<N> = {},
  ): Promise<RecordOf<N>[]> {
    this.noteRead();
    const where = Object.entries((options.where ?? {}) as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    );
    const indexes = simpleIndexes(collection);
    const indexed = where.find(([k, v]) => indexes.has(k) && isIndexable(v));
    const table = this.table(collection);
    const rows = (
      indexed ? await table.where(indexed[0]).equals(indexed[1] as string).toArray() : await table.toArray()
    ) as AnyRecord[];

    let out: AnyRecord[] = [];
    for (const raw of rows) {
      if (raw.deleted && !options.includeDeleted) continue;
      const rec = withDefaults(collection, raw);
      if (!where.every(([k, v]) => valuesEqual(rec[k], v))) continue;
      if (options.filter && !options.filter(rec as unknown as RecordOf<N>)) continue;
      out.push(rec);
    }
    if (options.sort) {
      const sort = options.sort;
      out.sort((a, b) => sort(a as unknown as RecordOf<N>, b as unknown as RecordOf<N>));
    }
    if (options.limit !== undefined) out = out.slice(0, Math.max(0, options.limit));
    return out as unknown as RecordOf<N>[];
  }

  /* --------------------------------------------------------------------------- writes */

  /** Called after a pulled page is durably stored, with the collections that changed. */
  onPullApplied(fn: (collections: CollectionName[]) => void): () => void {
    this.pullListeners.add(fn);
    return () => this.pullListeners.delete(fn);
  }

  private emitPullApplied(names: CollectionName[]): void {
    for (const fn of [...this.pullListeners]) {
      try {
        fn(names);
      } catch (err) {
        console.warn('@/data: pull listener threw', err);
      }
    }
  }

  onLocalWrite(fn: () => void): () => void {
    this.writeListeners.add(fn);
    return () => this.writeListeners.delete(fn);
  }

  private emitLocalWrite(): void {
    for (const fn of [...this.writeListeners]) {
      try {
        fn();
      } catch (err) {
        console.error('@/data: write listener failed', err);
      }
    }
  }

  private assertWritable(collection: CollectionName): void {
    if (!hasOwn(collections, collection)) {
      throw new DataError('invalid_field', `unknown collection ${String(collection)}`);
    }
    if (!collections[collection].writable) {
      throw new DataError('read_only', `${collection} is read-only (server-owned)`);
    }
  }

  /**
   * Core write: `build(existing)` returns the desired values of the fields to write
   * (already validated). Fields whose value equals the stored one are skipped; the rest are
   * stamped with one fresh HLC and queued, atomically.
   */
  private async write(
    collection: CollectionName,
    id: string,
    build: (existing: AnyRecord | undefined) => Record<string, unknown>,
  ): Promise<AnyRecord> {
    const def = collections[collection];
    let stale = false;
    const baseline = this.ackedGeneration ?? this.firstReadGeneration;
    const stored = await this.db.transaction('rw', [collection, OUTBOX, META], async () => {
      const generation = await this.storedGeneration();
      if (this.ackedGeneration === undefined) this.ackedGeneration = baseline ?? generation;
      if (generation !== this.ackedGeneration) {
        // Thrown after the transaction (an error named DataError thrown inside it would be
        // rewrapped by Dexie as its own DataError).
        stale = true;
        return undefined;
      }
      const table = this.table(collection);
      const raw = (await table.get(id)) as AnyRecord | undefined;
      const existing = raw ? withDefaults(collection, raw) : undefined;
      const desired = build(existing);

      let values: Record<string, unknown> = desired;
      if (existing) {
        values = {};
        for (const [k, v] of Object.entries(desired)) {
          if (!hasOwn(existing, k) || !valuesEqual(existing[k], v)) values[k] = v;
        }
        if (Object.keys(values).length === 0) return existing;
      }

      const clock = await this.loadClock();
      if (existing) observe(clock, existing.clocks);
      const hlc = clock.tick();
      const nowIso = new Date(this.now()).toISOString();
      const { record, fields } = applyLocalEdit<AnyRecord>(existing, id, values, hlc, nowIso);
      const parsed = def.schema.parse(record) as unknown as AnyRecord;
      const next = { ...parsed, clocks: record.clocks } as AnyRecord;

      await table.put(next);
      await this.enqueue(collection, id, next.createdAt, fields, existing?.clocks);
      await this.saveClock(clock);
      return next;
    });
    if (stale || !stored) {
      // Catch this tab up (listeners invalidate stale editors) before writes are accepted again.
      void this.acknowledgeGeneration().catch(() => undefined);
      throw new DataError(
        'stale',
        `${collection}/${id}: not saved, this device's data was reset (restored backup or sign-out)`,
      );
    }
    this.emitLocalWrite();
    return stored;
  }

  /** Merge field writes into the record's outbox entry (newest stamp per field wins). */
  private async enqueue(
    collection: CollectionName,
    id: string,
    createdAt: string,
    fields: Record<string, FieldChange>,
    /** The record's clocks before these writes (become the base of newly pending fields). */
    priorClocks?: Record<string, string>,
  ): Promise<void> {
    if (Object.keys(fields).length === 0) return;
    const outbox = this.table(OUTBOX);
    const cur = (await outbox.where('[collection+id]').equals([collection, id]).first()) as
      | OutboxEntry
      | undefined;
    const merged: Record<string, FieldChange> = { ...cur?.fields };
    const baseClocks: Record<string, HlcString> = { ...cur?.baseClocks };
    for (const [k, fc] of Object.entries(fields)) {
      const prev = merged[k];
      if (!prev) {
        const base = priorClocks?.[k];
        if (base !== undefined) baseClocks[k] = base;
      }
      if (!prev || fc.hlc > prev.hlc) merged[k] = fc;
    }
    if (!cur) {
      await outbox.add({ collection, id, createdAt, fields: merged, baseClocks } satisfies OutboxEntry);
      return;
    }
    await outbox.put({
      ...cur,
      createdAt: cur.createdAt <= createdAt ? cur.createdAt : createdAt,
      fields: merged,
      baseClocks,
    } satisfies OutboxEntry);
  }

  async put<N extends CollectionName>(
    collection: N,
    values: FieldsInput<N>,
    options: { id?: string } = {},
  ): Promise<RecordOf<N>> {
    this.assertWritable(collection);
    const def = collections[collection];
    let id = options.id;
    if (id === undefined) {
      if (def.idKind !== 'uuid') {
        throw new DataError('invalid_id', `${collection} records need an explicit id (key)`);
      }
      id = newId(this.now());
    }
    if (!isValidRecordId(collection, id)) {
      throw new DataError('invalid_id', `invalid id for ${collection}: ${id}`);
    }
    // Validate and normalise every domain field (fills defaults); throws ZodError.
    const parsed = def.fields.parse(values) as Record<string, unknown>;
    const rec = await this.write(collection, id, (existing) =>
      existing?.deleted ? { ...parsed, deleted: false } : parsed,
    );
    return rec as unknown as RecordOf<N>;
  }

  async patch<N extends CollectionName>(
    collection: N,
    id: string,
    changes: Partial<FieldsOf<N>>,
  ): Promise<RecordOf<N>> {
    this.assertWritable(collection);
    const shape = collections[collection].fields.shape as Record<string, unknown>;
    const values: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(changes as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (!hasOwn(shape, k)) {
        throw new DataError('invalid_field', `${collection}.${k} is not a writable field`);
      }
      const checked = validateFieldValue(collection, k, v);
      if (!checked.ok) throw new DataError('invalid_field', checked.error);
      values[k] = checked.value;
    }
    const rec = await this.write(collection, id, (existing) => {
      if (!existing) throw new DataError('not_found', `${collection}/${id} not found`);
      return values;
    });
    return rec as unknown as RecordOf<N>;
  }

  private async setDeleted(collection: CollectionName, id: string, deleted: boolean) {
    this.assertWritable(collection);
    await this.write(collection, id, (existing) => {
      if (!existing) throw new DataError('not_found', `${collection}/${id} not found`);
      return { deleted };
    });
  }

  async remove(collection: CollectionName, id: string): Promise<void> {
    await this.setDeleted(collection, id, true);
  }

  async restore(collection: CollectionName, id: string): Promise<void> {
    await this.setDeleted(collection, id, false);
  }

  /** Run `fn` in one rw transaction over every store: its writes commit or roll back together. */
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    // Dexie only keeps its transaction zone alive across native `await`s when the scope function
    // is itself an `async function` (it detects that by the function's type). A plain arrow
    // returning a native promise (`() => helper()`) therefore committed early with
    // PrematureCommitError. Wrapping in an async function makes every caller shape safe.
    return this.db.transaction('rw', this.allTables(), async () => await fn());
  }

  /* ------------------------------------------------------------------------- resolvers */

  registerRecordResolver<N extends CollectionName>(
    collection: N,
    resolver: RecordResolver<N> | null,
  ): void {
    if (resolver) this.recordResolvers.set(collection, resolver as unknown as RecordResolver);
    else this.recordResolvers.delete(collection);
  }

  registerFieldResolvers(collection: CollectionName, source: FieldResolverSource | null): void {
    if (source) this.resolvers.set(collection, source);
    else this.resolvers.delete(collection);
  }

  private resolversFor(
    collection: CollectionName,
    clock: HlcClock,
  ): Record<string, FieldResolver> | undefined {
    const source = this.resolvers.get(collection);
    if (!source) return undefined;
    return typeof source === 'function'
      ? source({ tick: () => clock.tick(), clientId: clock.node })
      : source;
  }

  /* ------------------------------------------------------------------------ outbox / sync */

  /** Oldest outbox entries, capped by count and approximate payload size (at least one). */
  async outboxBatch(maxChanges: number, maxBytes: number): Promise<OutboxEntry[]> {
    const entries = (await this.table(OUTBOX).orderBy('seq').limit(maxChanges).toArray()) as OutboxEntry[];
    const out: OutboxEntry[] = [];
    let bytes = 0;
    for (const e of entries) {
      const size = changeSize(e);
      if (out.length > 0 && bytes + size > maxBytes) break;
      out.push(e);
      bytes += size;
    }
    return out;
  }

  async pendingCount(): Promise<number> {
    return this.table(OUTBOX).count();
  }

  /**
   * Apply push results. For each sent entry, remove exactly the field writes that were sent
   * (same field AND same stamp): writes made while the push was in flight stay queued.
   * Rejected writes are moved to `_rejected` so they never block the queue.
   * Returns how many sent entries had a matching result in the response (0 means the response
   * did not match). An entry with a result counts even if its outbox row was already gone
   * (cleared or acked meanwhile): the server did answer for it.
   */
  async ackPush(sent: OutboxEntry[], results: PushResult[]): Promise<number> {
    const byKey = new Map(results.map((r) => [`${r.collection}\u0000${r.id}`, r]));
    let matched = 0;
    await this.db.transaction('rw', this.allTables(), async () => {
      const outbox = this.table(OUTBOX);
      for (const s of sent) {
        const result = byKey.get(`${s.collection}\u0000${s.id}`);
        if (!result) continue;
        matched++;
        const cur = (await outbox.where('[collection+id]').equals([s.collection, s.id]).first()) as
          | OutboxEntry
          | undefined;
        if (!cur) continue;

        let keep: Record<string, FieldChange> = {};
        for (const [k, fc] of Object.entries(cur.fields)) {
          if (s.fields[k]?.hlc !== fc.hlc) keep[k] = fc;
        }

        if (result.status === 'rejected') {
          const whole =
            result.code === 'incomplete_record' ? await this.wholeRecordFields(s) : undefined;
          if (whole) {
            // The server lacks this record (e.g. its database was restored): send all of it.
            keep = { ...whole, ...keep };
          } else {
            await this.table(REJECTED).add({
              collection: s.collection,
              id: s.id,
              code: result.code,
              error: result.error,
              fields: s.fields,
              at: new Date(this.now()).toISOString(),
            } satisfies RejectedEntry);
            console.warn(`@/data: server rejected ${s.collection}/${s.id}: ${result.error}`);
          }
        }

        if (Object.keys(keep).length === 0) await outbox.delete(cur.seq!);
        else await outbox.put({ ...cur, fields: keep, baseClocks: pick(cur.baseClocks, keep) });
      }
    });
    return matched;
  }

  /**
   * Every field of the local record as a change, or undefined when the rejected change
   * already contained all of them (then the rejection is genuine and retrying cannot help).
   */
  private async wholeRecordFields(
    sent: OutboxEntry,
  ): Promise<Record<string, FieldChange> | undefined> {
    const rec = await this.getRaw(sent.collection, sent.id);
    if (!rec) return undefined;
    const all = recordToChangeFields(rec);
    if (Object.keys(all).every((k) => hasOwn(sent.fields, k))) return undefined;
    return all;
  }

  /**
   * Merge one pulled page into local records and advance the cursor, atomically.
   * Local field writes still in the outbox are kept when their stamp is newer (they are part
   * of the local record, and the merge is per-field LWW); queued writes that lost to a newer
   * remote stamp are dropped from the outbox. Values produced by a field resolver with a new
   * stamp are queued for push.
   * Returns the number of records that failed validation (skipped).
   */
  async applyPull(
    page: PullResponse,
    /** When given, nothing is written unless the stored data generation still equals it. */
    expectedGeneration?: number,
  ): Promise<{ changed: number; invalid: number; unknown: number }> {
    const valid: Array<{ collection: CollectionName; record: AnyRecord }> = [];
    let invalid = 0;
    let unknown = 0;
    for (const p of page.records) {
      // A collection this (older) client does not know: skip it, the cursor still advances.
      if (!isCollectionName(p.collection)) {
        unknown++;
        continue;
      }
      const parsed = collections[p.collection].schema.safeParse(p.record);
      if (!parsed.success) {
        invalid++;
        console.warn(`@/data: skipped invalid pulled record ${p.collection}/${p.record.id}`);
        continue;
      }
      const rec = parsed.data as unknown as AnyRecord;
      valid.push({ collection: p.collection, record: { ...rec, clocks: { ...p.record.clocks } } });
    }

    let changed = 0;
    const changedCollections = new Set<CollectionName>();
    let stale = false;
    await this.db.transaction('rw', this.allTables(), async () => {
      changed = 0;
      changedCollections.clear();
      if (
        expectedGeneration !== undefined &&
        (await this.storedGeneration()) !== expectedGeneration
      ) {
        stale = true;
        return;
      }
      const clock = await this.loadClock();
      for (const { record } of valid) observe(clock, record.clocks);
      for (const { collection, record } of valid) {
        if (await this.mergePulled(collection, record, clock)) {
          changed++;
          changedCollections.add(collection);
        }
      }
      const cur = await this.cursor();
      if (page.cursor > cur) await this.setMeta('cursor', page.cursor);
      await this.saveClock(clock);
    });
    if (stale) throw new DataError('stale', 'local data was reset while this page was downloading');
    if (changedCollections.size > 0) this.emitPullApplied([...changedCollections]);
    return { changed, invalid, unknown };
  }

  /** Merge one pulled record (inside applyPull's transaction). Returns true if stored. */
  private async mergePulled(
    collection: CollectionName,
    remote: AnyRecord,
    clock: HlcClock,
  ): Promise<boolean> {
    const table = this.table(collection);
    const outbox = this.table(OUTBOX);
    const raw = (await table.get(remote.id)) as AnyRecord | undefined;
    const local = raw ? withDefaults(collection, raw) : undefined;
    const fieldResolvers = this.resolversFor(collection, clock);
    const detailed = mergeRecordDetailed<AnyRecord>(
      local,
      remote,
      fieldResolvers ? { fieldResolvers } : {},
    );
    let merged = detailed.record;
    const changedFields = new Set(detailed.changedFields);

    const writable = collections[collection].writable;
    const entry = writable
      ? ((await outbox.where('[collection+id]').equals([collection, remote.id]).first()) as
          | OutboxEntry
          | undefined)
      : undefined;

    // Pending local writes that the remote changed concurrently.
    const conflictFields: string[] = [];
    if (entry && local) {
      for (const [k, fc] of Object.entries(entry.fields)) {
        if (!hasOwn(remote, k)) continue;
        const rc = remote.clocks[k] ?? HLC_ZERO;
        // Stamps minted by this replica (its own earlier writes echoed back) and the stamp
        // the local edit was based on are not concurrent edits.
        const ownWrite = rc.slice(-16) === clock.node;
        if (!ownWrite && rc !== fc.hlc && rc !== entry.baseClocks?.[k]) conflictFields.push(k);
      }
    }

    // Record-level resolver: its fields get one fresh stamp and are queued for push.
    const minted: Record<string, FieldChange> = {};
    const recordResolver = this.recordResolvers.get(collection);
    if (recordResolver && entry && local && conflictFields.length > 0) {
      const patch = recordResolver({
        collection,
        local: local as never,
        remote: remote as never,
        merged: merged as never,
        pendingFields: { ...entry.fields },
        conflictFields,
        tick: () => clock.tick(),
        clientId: clock.node,
      });
      const values = this.validateResolverPatch(collection, patch, merged);
      if (values && Object.keys(values).length > 0) {
        const hlc = clock.tick();
        const nowIso = new Date(this.now()).toISOString();
        const edited = applyLocalEdit<AnyRecord>(merged, merged.id, values, hlc, nowIso);
        merged = edited.record;
        for (const [k, fc] of Object.entries(edited.fields)) {
          minted[k] = fc;
          changedFields.add(k);
        }
      }
    }

    const unchanged =
      local &&
      changedFields.size === 0 &&
      merged.updatedAt === local.updatedAt &&
      merged.createdAt === local.createdAt;
    if (!unchanged) await table.put(merged);
    if (!writable) return !unchanged;

    // Reconcile the outbox: keep queued writes that are still the current value, add values
    // minted by resolvers (a stamp that is neither local nor remote), and remember the remote
    // stamps just merged as the new base of each still-pending field.
    const fields: Record<string, FieldChange> = {};
    for (const [k, fc] of Object.entries(entry?.fields ?? {})) {
      if (merged.clocks[k] === fc.hlc) fields[k] = fc;
    }
    for (const k of changedFields) {
      const c = merged.clocks[k];
      if (c !== undefined && c !== local?.clocks[k] && c !== remote.clocks[k]) {
        fields[k] = minted[k] ?? { value: merged[k], hlc: c };
      }
    }
    const baseClocks: Record<string, HlcString> = pick(entry?.baseClocks, fields);
    for (const k of Object.keys(fields)) {
      const rc = remote.clocks[k];
      if (rc !== undefined && hasOwn(remote, k)) baseClocks[k] = rc;
    }

    const hasFields = Object.keys(fields).length > 0;
    if (entry && !hasFields) await outbox.delete(entry.seq!);
    else if (entry) await outbox.put({ ...entry, fields, baseClocks });
    else if (hasFields) {
      await outbox.add({
        collection,
        id: remote.id,
        createdAt: merged.createdAt,
        fields,
        baseClocks,
      } satisfies OutboxEntry);
    }
    return !unchanged;
  }

  /** Validate a record resolver's result; invalid output is logged and ignored. */
  private validateResolverPatch(
    collection: CollectionName,
    patch: Record<string, unknown> | undefined | void,
    merged: AnyRecord,
  ): Record<string, unknown> | undefined {
    if (!patch) return undefined;
    const shape = collections[collection].fields.shape as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      const checked = hasOwn(shape, k) ? validateFieldValue(collection, k, v) : undefined;
      if (!checked?.ok) {
        console.error(
          `@/data: record resolver for ${collection} returned an invalid field "${k}"; ignored`,
          checked?.error,
        );
        return undefined;
      }
      if (!valuesEqual(merged[k], checked.value)) out[k] = checked.value;
    }
    return out;
  }

  /**
   * A different, EMPTY server database (fresh install after the old server was lost): forget
   * the cursor, drop server-owned data (it will be pulled again) and queue every local record
   * of writable collections for a full re-push, so this device repopulates the new server.
   * Never used for a restored database (see `resetForRestore`).
   */
  async resetForNewServer(serverId: string, epoch?: string): Promise<void> {
    await this.db.transaction('rw', this.allTables(), async () => {
      if (epoch !== undefined) await this.setMeta('epoch', epoch);
      for (const def of listCollections()) {
        const table = this.table(def.name);
        if (!def.writable) {
          await table.clear();
          continue;
        }
        const all = (await table.toArray()) as AnyRecord[];
        for (const rec of all) {
          await this.enqueue(def.name, rec.id, rec.createdAt, recordToChangeFields(rec), rec.clocks);
        }
      }
      await this.setMeta('cursor', 0);
      await this.setMeta('serverId', serverId);
    });
  }

  /**
   * The server database was restored from a backup (its epoch changed): the restored data is
   * the truth. In ONE transaction: set the outbox aside (kept in `_meta.setAside`, capped),
   * clear every synced collection and the outbox, reset the cursor, adopt the server identity,
   * bump the data generation (stale writes from open editors are rejected from now on) and
   * persist the notice. Then run the reset listeners in this tab. The caller pulls from 0.
   *
   * Crash-safe: if the transaction fails nothing changed and the next sync redoes it; if the
   * page dies after it committed, `acknowledgeGeneration()` on the next start finishes the
   * per-device cleanup (`resetCleanup` marker).
   */
  async resetForRestore(identity: {
    serverId: string;
    epoch: string | undefined;
    /** Tests: fail inside the transaction after this many steps. */
    _failAfter?: number;
  }): Promise<{ setAside: number }> {
    let setAside = 0;
    await this.db.transaction('rw', this.allTables(), async () => {
      let steps = 0;
      const step = () => {
        if (identity._failAfter !== undefined && ++steps > identity._failAfter) {
          throw new Error('injected failure during reset');
        }
      };
      const pending = (await this.table(OUTBOX).orderBy('seq').toArray()) as OutboxEntry[];
      setAside = pending.length;
      const prevBatches = await this.setAsideChanges();
      let dropped = 0;
      if (pending.length > 0) {
        const batch: SetAsideBatch = {
          at: new Date(this.now()).toISOString(),
          serverId: await this.knownServerId(),
          fromEpoch: await this.knownEpoch(),
          toEpoch: identity.epoch ?? null,
          changes: pending.map(outboxEntryToChange),
        };
        const capped = capSetAside([...prevBatches, batch]);
        dropped = capped.dropped;
        await this.setMeta('setAside', capped.kept);
      }
      step();
      for (const def of listCollections()) {
        await this.table(def.name).clear();
        step();
      }
      await this.table(OUTBOX).clear();
      step();
      await this.setMeta('cursor', 0);
      await this.setMeta('serverId', identity.serverId);
      if (identity.epoch !== undefined) await this.setMeta('epoch', identity.epoch);
      else await this.table(META).delete('epoch');
      await this.bumpGeneration('restore');
      const prev = await this.restoreNotice();
      await this.setMeta<RestoreNotice>('restoreNotice', {
        at: new Date(this.now()).toISOString(),
        // Two restores before the notice was dismissed: keep counting.
        setAside: (prev?.setAside ?? 0) + setAside,
        dropped: (prev?.dropped ?? 0) + dropped,
      });
      step();
    });
    await this.acknowledgeGeneration();
    return { setAside };
  }

  /**
   * Remove every local record, the outbox and all metadata (sign-out). The data generation is
   * kept and bumped, so editors still open in other tabs cannot write into the emptied store.
   */
  async clear(): Promise<void> {
    await this.db.transaction('rw', this.allTables(), async () => {
      const generation = await this.storedGeneration();
      for (const name of this.allTables()) await this.table(name).clear();
      await this.setMeta('generation', generation);
      await this.bumpGeneration('clear');
    });
    await this.acknowledgeGeneration();
  }
}
