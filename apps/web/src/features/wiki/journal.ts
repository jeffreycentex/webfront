import { compareBySortKey } from '@webfront/shared';
import { patch, reader, remove } from '@/data';
import { localToday } from '@/lib/periods';
import { createPage, listRevisions, pruneRevisions, type WikiPage } from './data';
import { saveBody } from './lib/bodySync';
import { bodyStore, wikiIO } from './runtime';

/**
 * Daily journal entries: ordinary wiki pages with a `journalDate`, filed as
 * Journal / 2026 / December 2026 / 2026-12-26 so the page tree stays short. They sync, search
 * and link like every page; only their revision history is thinner (see lib/revisions.ts:
 * hourly snapshots on the day, one kept per finished day).
 *
 * The Today page builds the entry's first text (template) and calls `openJournalEntry`.
 */

export const JOURNAL_TITLE = 'Journal';
const PRUNED_KEY = 'webfront.journal.prunedOn';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** "December 2026" for 2026-12-26 (English on purpose: titles are link targets). */
export function monthTitle(date: string): string {
  return `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
}

/** Live entries for `date`, oldest first (more than one = created on two devices offline). */
export function entriesFor(pages: readonly WikiPage[], date: string): WikiPage[] {
  return pages
    .filter((p) => p.journalDate === date)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

async function child(pages: WikiPage[], parentId: string | null, title: string): Promise<WikiPage> {
  const found = pages
    .filter((p) => p.parentId === parentId && p.title === title && !p.journalDate)
    .sort(compareBySortKey)[0];
  if (found) return found;
  const page = await createPage({ title, parentId });
  pages.push(page);
  return page;
}

/**
 * The Journal root page: the one saved in settings if it still exists, else a top-level page
 * titled "Journal", else a new one. Returns the page; the caller stores its id in settings.
 */
export async function journalRoot(pages: WikiPage[], savedId: string | null): Promise<WikiPage> {
  const saved = savedId ? pages.find((p) => p.id === savedId) : undefined;
  if (saved) return saved;
  return child(pages, null, JOURNAL_TITLE);
}

/**
 * The entry for `date`, created (with `body`) when there is none. Folders are created as
 * needed. Returns the entry and the root (so the caller can remember the root's id).
 */
export async function openJournalEntry(input: {
  date: string;
  rootId: string | null;
  /** First text of a new entry; called only when the entry is created. */
  body: () => Promise<string> | string;
}): Promise<{ entry: WikiPage; root: WikiPage; created: boolean }> {
  const pages = await reader.list('wikiPages');
  const root = await journalRoot(pages, input.rootId);
  const existing = entriesFor(pages, input.date)[0];
  if (existing) return { entry: existing, root, created: false };
  const year = await child(pages, root.id, input.date.slice(0, 4));
  const month = await child(pages, year.id, monthTitle(input.date));
  // Re-check: another tab may have created it while folders were being made.
  const again = entriesFor(await reader.list('wikiPages'), input.date)[0];
  if (again) return { entry: again, root, created: false };
  const entry = await createPage({
    title: input.date,
    parentId: month.id,
    body: await input.body(),
    journalDate: input.date,
  });
  return { entry, root, created: true };
}

/**
 * Two entries for one day (made on two devices while one was offline): append the second's
 * text to the first under a divider, then delete the second (it goes to Recently deleted).
 */
export async function mergeJournalEntries(keep: WikiPage, other: WikiPage): Promise<void> {
  const current = await reader.get('wikiPages', keep.id);
  const extra = await reader.get('wikiPages', other.id);
  if (!current || !extra) return;
  const merged = extra.body.trim()
    ? `${current.body.replace(/\s+$/, '')}\n\n---\n\n${extra.body.trim()}\n`
    : current.body;
  if (merged !== current.body) await saveBody(wikiIO, bodyStore, keep.id, merged, current.body);
  await remove('wikiPages', other.id);
}

/**
 * Thin the history of finished days to one revision each. Runs at most once per day per
 * device (the Today page calls it when it opens an entry); cheap when there is nothing to do.
 */
export async function pruneFinishedJournalDays(today: string = localToday()): Promise<number> {
  try {
    if (localStorage.getItem(PRUNED_KEY) === today) return 0;
  } catch {
    // No storage: just run.
  }
  const pages = (await reader.list('wikiPages')).filter(
    (p) => p.journalDate !== null && p.journalDate < today,
  );
  let pruned = 0;
  for (const page of pages) {
    const revs = await listRevisions(page.id);
    if (revs.length <= 1) continue;
    const before = revs.length;
    await pruneRevisions(revs, page);
    pruned += before - (await listRevisions(page.id)).length;
  }
  try {
    localStorage.setItem(PRUNED_KEY, today);
  } catch {
    // Runs again next time; harmless.
  }
  return pruned;
}

/** Re-file a page as a journal entry (or stop it being one). Used by tests and repairs. */
export async function setJournalDate(pageId: string, date: string | null): Promise<void> {
  await patch('wikiPages', pageId, { journalDate: date });
}

/**
 * Ids of journal pages: entries (pages with a journal date) and the Journal page with everything
 * under it (year and month folders). Used to keep the journal out of lists of wiki pages.
 */
export function journalPageIds(pages: readonly WikiPage[], rootId: string | null): Set<string> {
  const ids = new Set<string>();
  const byId = new Map(pages.map((p) => [p.id, p]));
  for (const p of pages) {
    if (p.journalDate === null) continue;
    ids.add(p.id);
    // Its folders, when the entry sits under the top-level Journal page (works before the
    // saved root id has synced; an entry moved elsewhere does not hide that section).
    const path: string[] = [];
    let cur = p.parentId ? byId.get(p.parentId) : undefined;
    while (cur && path.length < 50) {
      path.push(cur.id);
      if (cur.parentId === null) break;
      cur = byId.get(cur.parentId);
    }
    if (cur && cur.parentId === null && cur.title === JOURNAL_TITLE)
      for (const id of path) ids.add(id);
  }
  if (rootId === null || !byId.has(rootId)) return ids;
  const children = new Map<string | null, WikiPage[]>();
  for (const p of pages) {
    const list = children.get(p.parentId) ?? [];
    list.push(p);
    children.set(p.parentId, list);
  }
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue; // guards against a parent cycle
    seen.add(id);
    ids.add(id);
    for (const c of children.get(id) ?? []) stack.push(c.id);
  }
  return ids;
}
