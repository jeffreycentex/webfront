import { useCallback, useEffect, useRef, useState } from 'react';
import { onDataReset, reader } from '@/data';
import { saveBody, snapshotPage, type WikiPage } from './data';
import { bodyStore, wikiIO } from './runtime';

/**
 * Editing state of one page body: the draft, debounced autosave through `@/data` (via the
 * body-sync `saveBody`, which merges if the stored body moved on underneath the editor), and
 * a visible save state.
 *
 * No data loss: every keystroke also goes to a localStorage backup (`webfront.wiki.draft.<id>`),
 * cleared once the text is stored; the draft is flushed on blur, when the tab is hidden or
 * closed, and when the page component unmounts (route change). A backup left behind by a tab
 * that closed mid-edit is merged back in the next time the page is opened.
 *
 * Manual mode (journal entries, `journal.manualSave`): nothing is written until `save()` is
 * called. Typing only updates the localStorage backup; leaving the page, hiding the tab or
 * switching to Read never saves, and the backup is loaded back into the editor as unsaved text
 * the next time the page is opened. Closing the tab with unsaved text asks first.
 *
 * After a data reset (server restore, `onDataReset`) the editor is dead: its pending save is
 * cancelled and later flushes do nothing, so text typed against the old page is never written
 * onto the restored one (the shell remounts the page with the restored data).
 */

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'error';

export const AUTOSAVE_MS = 700;
const BACKUP_PREFIX = 'webfront.wiki.draft.';

interface Backup {
  text: string;
  from: string;
  at: number;
}

function readBackup(id: string): Backup | null {
  try {
    const raw = localStorage.getItem(BACKUP_PREFIX + id);
    const b = raw ? (JSON.parse(raw) as Backup) : null;
    return b && typeof b.text === 'string' && typeof b.from === 'string' ? b : null;
  } catch {
    return null;
  }
}

function writeBackup(id: string, b: Backup | null) {
  try {
    if (b) localStorage.setItem(BACKUP_PREFIX + id, JSON.stringify(b));
    else localStorage.removeItem(BACKUP_PREFIX + id);
  } catch {
    // Storage full: autosave still runs.
  }
}

/** Merge a draft left behind by a closed tab into the page. Returns true if anything was recovered. */
export async function recoverBackup(pageId: string): Promise<boolean> {
  const b = readBackup(pageId);
  if (!b) return false;
  const page = await reader.get('wikiPages', pageId);
  if (!page) return false;
  if (b.text === page.body || b.text === b.from) {
    writeBackup(pageId, null);
    return false;
  }
  await saveBody(wikiIO, bodyStore, pageId, b.text, b.from);
  writeBackup(pageId, null);
  return true;
}

export interface BodyEditor {
  draft: string;
  state: SaveState;
  error: string | null;
  /** Bumped when the editor document must be replaced (merge or remote change). */
  replace: { text: string; n: number };
  setDraft(text: string): void;
  /** Autosave points (blur, hide, leave, Read): saves, except in manual mode. */
  flush(): Promise<void>;
  /** Write the draft now (the Save button and ⌘S). */
  save(): Promise<void>;
  /** Drop unsaved text and go back to the stored page. */
  discard(): void;
  manual: boolean;
}

/** Unsaved text kept on this device for a manual-save page, if it differs from the page. */
function pendingDraft(page: WikiPage): Backup | null {
  const b = readBackup(page.id);
  return b && b.text !== page.body ? b : null;
}

export function useBodyEditor(page: WikiPage, opts: { manual?: boolean } = {}): BodyEditor {
  const id = page.id;
  const manual = opts.manual ?? false;
  const [initial] = useState(() => (manual ? pendingDraft(page) : null));
  const [draft, setDraftState] = useState(initial?.text ?? page.body);
  const [state, setState] = useState<SaveState>(initial ? 'unsaved' : 'saved');
  const [error, setError] = useState<string | null>(null);
  const [replace, setReplace] = useState({ text: initial?.text ?? page.body, n: 0 });

  const draftRef = useRef(initial?.text ?? page.body);
  /** Last text known to be stored. */
  const savedRef = useRef(page.body);
  /** Body the draft was derived from (merge base for saveBody). */
  const fromRef = useRef(initial?.from ?? page.body);
  const manualRef = useRef(manual);
  manualRef.current = manual;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const edited = useRef(false);
  /** Set by a data reset: this editor's text belongs to data that no longer exists. */
  const dead = useRef(false);

  useEffect(
    () =>
      onDataReset(() => {
        dead.current = true;
        edited.current = false;
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
      }),
    [],
  );

  const pushReplace = useCallback((text: string) => {
    draftRef.current = text;
    setDraftState(text);
    setReplace((r) => ({ text, n: r.n + 1 }));
  }, []);

  const doFlush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (dead.current) return;
    const text = draftRef.current;
    if (text === savedRef.current) {
      writeBackup(id, null);
      setState('saved');
      return;
    }
    setState('saving');
    try {
      const res = await saveBody(wikiIO, bodyStore, id, text, fromRef.current);
      savedRef.current = res.body;
      if (res.body === text) {
        fromRef.current = text;
      } else if (draftRef.current === text) {
        // Merged with a change that arrived meanwhile: show the merged text.
        fromRef.current = res.body;
        pushReplace(res.body);
      } else {
        // The user kept typing: the next save merges against the text we just sent.
        fromRef.current = text;
      }
      if (draftRef.current === savedRef.current) writeBackup(id, null);
      setError(null);
      setState(draftRef.current === savedRef.current ? 'saved' : 'unsaved');
      void snapshotPage(id, manualRef.current ? 'save' : 'edit').catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState('error');
    }
  }, [id, pushReplace]);

  const save = useCallback(() => {
    chain.current = chain.current.then(doFlush, doFlush);
    return chain.current;
  }, [doFlush]);

  const flush = useCallback(() => (manualRef.current ? chain.current : save()), [save]);

  const setDraft = useCallback(
    (text: string) => {
      if (dead.current || text === draftRef.current) return;
      draftRef.current = text;
      edited.current = true;
      setDraftState(text);
      setState('unsaved');
      writeBackup(id, { text, from: fromRef.current, at: Date.now() });
      if (timer.current) clearTimeout(timer.current);
      timer.current = manualRef.current ? null : setTimeout(() => void flush(), AUTOSAVE_MS);
    },
    [id, flush],
  );

  const discard = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    fromRef.current = savedRef.current;
    writeBackup(id, null);
    pushReplace(savedRef.current);
    setState('saved');
  }, [id, pushReplace]);

  // Manual mode: ask before closing the tab with unsaved text (it would still come back from
  // the device backup, but the person chose to decide when to save).
  useEffect(() => {
    if (!manual || state === 'saved') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (draftRef.current !== savedRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [manual, state]);

  // A body that changed elsewhere (another device, the reconciler): adopt it when clean.
  useEffect(() => {
    if (dead.current || page.body === savedRef.current) return;
    if (draftRef.current === savedRef.current) {
      savedRef.current = page.body;
      fromRef.current = page.body;
      pushReplace(page.body);
    }
    // Dirty: the next save merges the draft into the new body (saveBody, against `from`).
  }, [page.body, pushReplace]);

  // Flush when the tab is hidden or closed, and on unmount (route change).
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    const onPageHide = () => void flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      if (manualRef.current) return; // unsaved text stays in the device backup
      void flush().then(() => {
        if (edited.current) void snapshotPage(id, 'leave').catch(() => undefined);
      });
    };
  }, [flush, id]);

  return { draft, state, error, replace, setDraft, flush, save, discard, manual };
}
