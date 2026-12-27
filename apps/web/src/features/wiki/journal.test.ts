// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearLocalData, put, reader } from '@/data';
import { listRevisions, revisionIdsToPrune, snapshotPage, type WikiRevision } from './data';
import {
  entriesFor,
  mergeJournalEntries,
  monthTitle,
  openJournalEntry,
  pruneFinishedJournalDays,
} from './journal';
import {
  JOURNAL_SNAPSHOT_INTERVAL_MS,
  journalRevisionsToPrune,
  shouldSnapshot,
} from './lib/revisions';

/** Daily journal entries over the real local data layer (fake IndexedDB). */

beforeEach(async () => {
  await clearLocalData();
  localStorage.clear();
});

const pages = () => reader.list('wikiPages');

describe('revision policy for journal entries', () => {
  const rev = (id: string, createdAt: string) => ({ id, createdAt, body: id });

  it('snapshots hourly instead of every five minutes', () => {
    const latest = rev('a', '2026-12-26T10:00:00.000Z');
    const at = (min: number) => Date.parse('2026-12-26T10:00:00.000Z') + min * 60_000;
    expect(shouldSnapshot(latest, 'new', 'edit', at(10))).toBe(true);
    expect(shouldSnapshot(latest, 'new', 'edit', at(10), JOURNAL_SNAPSHOT_INTERVAL_MS)).toBe(false);
    expect(shouldSnapshot(latest, 'new', 'edit', at(60), JOURNAL_SNAPSHOT_INTERVAL_MS)).toBe(true);
    // Forced points (leaving the page, merges) still snapshot.
    expect(shouldSnapshot(latest, 'new', 'leave', at(1), JOURNAL_SNAPSHOT_INTERVAL_MS)).toBe(true);
  });

  it('a finished day keeps only its newest revision (and a protected one)', () => {
    const revs = [
      rev('r1', '2026-12-25T08:00:00.000Z'),
      rev('r3', '2026-12-25T20:00:00.000Z'),
      rev('r2', '2026-12-25T12:00:00.000Z'),
    ];
    expect(journalRevisionsToPrune(revs).sort()).toEqual(['r1', 'r2']);
    expect(journalRevisionsToPrune(revs, new Set(['r1']))).toEqual(['r2']);
  });

  it('applies the journal rule only to past journal days', () => {
    const revs = Array.from({ length: 5 }, (_, i) =>
      rev(`r${i}`, `2026-12-25T0${i}:00:00.000Z`),
    ) as unknown as WikiRevision[];
    const base = { baseRevisionId: null };
    expect(
      revisionIdsToPrune(revs, { ...base, journalDate: '2026-12-25' }, '2026-12-26'),
    ).toHaveLength(4);
    expect(revisionIdsToPrune(revs, { ...base, journalDate: '2026-12-26' }, '2026-12-26')).toEqual(
      [],
    );
    expect(revisionIdsToPrune(revs, { ...base, journalDate: null }, '2026-12-26')).toEqual([]);
  });
});

describe('journal entries', () => {
  it('files entries under Journal / year / month, once per date', async () => {
    const first = await openJournalEntry({
      date: '2026-12-26',
      rootId: null,
      body: () => '# Saturday\n',
    });
    expect(first.created).toBe(true);
    expect(first.entry).toMatchObject({ title: '2026-12-26', journalDate: '2026-12-26' });
    expect(first.entry.body).toBe('# Saturday\n');

    const all = await pages();
    const byId = new Map(all.map((p) => [p.id, p]));
    const month = byId.get(first.entry.parentId!)!;
    const year = byId.get(month.parentId!)!;
    expect([year.title, month.title]).toEqual(['2026', 'December 2026']);
    expect(byId.get(year.parentId!)!.title).toBe('Journal');
    expect(first.root.parentId).toBeNull();

    let calls = 0;
    const again = await openJournalEntry({
      date: '2026-12-26',
      rootId: first.root.id,
      body: () => {
        calls++;
        return 'x';
      },
    });
    expect(again).toMatchObject({ created: false, entry: { id: first.entry.id } });
    expect(calls).toBe(0);

    // A second day in the same month reuses the folders.
    await openJournalEntry({ date: '2026-12-27', rootId: first.root.id, body: () => '' });
    expect((await pages()).filter((p) => p.title === 'December 2026')).toHaveLength(1);
  });

  it('finds the Journal root by title when the saved id is gone', async () => {
    const a = await openJournalEntry({ date: '2026-12-26', rootId: 'missing', body: () => '' });
    const b = await openJournalEntry({ date: '2027-01-01', rootId: null, body: () => '' });
    expect(b.root.id).toBe(a.root.id);
    expect(monthTitle('2027-01-01')).toBe('January 2027');
  });

  it('merges a duplicate entry into the first and deletes the other', async () => {
    const { entry } = await openJournalEntry({
      date: '2026-12-26',
      rootId: null,
      body: () => 'From the laptop.\n',
    });
    // An entry for the same day made on another device while offline.
    const other = await put('wikiPages', {
      title: entry.title,
      slug: '2026-12-26-2',
      parentId: entry.parentId,
      body: 'From the phone.',
      sortKey: 'a1',
      journalDate: '2026-12-26',
    });
    const dupes = entriesFor(await pages(), '2026-12-26');
    expect(dupes).toHaveLength(2);
    await mergeJournalEntries(dupes[0]!, dupes[1]!);
    const left = entriesFor(await pages(), '2026-12-26');
    expect(left).toHaveLength(1);
    expect(left[0]!.body).toBe('From the laptop.\n\n---\n\nFrom the phone.\n');
    expect(await reader.get('wikiPages', other.id)).toBeUndefined();
  });

  it('thins finished days once a day, keeping the newest revision', async () => {
    const { entry } = await openJournalEntry({ date: '2026-12-25', rootId: null, body: () => 'a' });
    // Three revisions made during that day (forced snapshots, distinct bodies).
    for (const body of ['one', 'two', 'three']) {
      await put('wikiRevisions', {
        pageId: entry.id,
        title: entry.title,
        body,
        parentRevisionId: null,
      });
    }
    expect(await listRevisions(entry.id)).toHaveLength(3);
    expect(await pruneFinishedJournalDays('2026-12-26')).toBe(2);
    const left = await listRevisions(entry.id);
    expect(left).toHaveLength(1);
    // Runs only once that day.
    await put('wikiRevisions', {
      pageId: entry.id,
      title: entry.title,
      body: 'four',
      parentRevisionId: null,
    });
    expect(await pruneFinishedJournalDays('2026-12-26')).toBe(0);
  });

  it('snapshotting an ordinary page is unchanged', async () => {
    const { entry } = await openJournalEntry({ date: '2026-12-26', rootId: null, body: () => 'x' });
    const r = await snapshotPage(entry.id, 'create');
    expect(r?.body).toBe('x');
  });
});
