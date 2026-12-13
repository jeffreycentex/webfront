import { Check } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { put, useCollection } from '@/data';
import { Button, Field, Input, Logo, Select, Spinner, TagInput, cx, useOnline } from '@/ui';
// Deliberate exception to "features never import each other": a link saved to a wiki page must
// go through the wiki's merge-safe body save.
import { appendLinkToPage, createPage } from '../wiki/data';
import { formatLinkLine } from '../wiki/lib/linkCapture';
import { buildTree, flattenTree } from '../wiki/lib/tree';
import { resolveTitle } from './api';
import { allTags, useBookmarks, useCategories } from './data';
import { categoryOptions, normaliseUrl, parseCaptureParams, sortKeyForAppend } from './model';

const LAST_CATEGORY_KEY = 'wf.capture.category';
const LAST_TARGET_KEY = 'wf.capture.target';
const LAST_WIKI_PAGE_KEY = 'wf.capture.wikiPage';
/** Select value for "create a new page" when saving to the wiki. */
const NEW_PAGE = '__new';
export const DEFAULT_WIKI_PAGE_TITLE = 'To investigate';

type Target = 'bookmarks' | 'wiki';

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Bare route `/capture?url=&title=`: the window the save-this-page bookmarklet opens. Saves a
 * bookmark, or adds the link to a wiki page (its `Links` section, else the bottom), through
 * `@/data` (so it works offline too) and closes itself.
 */
export function CapturePage() {
  const { search } = useLocation();
  const initial = useMemo(() => parseCaptureParams(search), [search]);
  const categories = useCategories();
  const bookmarks = useBookmarks();
  const online = useOnline();
  const [url, setUrl] = useState(initial.url);
  const [title, setTitle] = useState(initial.title);
  const [categoryId, setCategoryId] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const wikiPages = useCollection('wikiPages');
  const [target, setTarget] = useState<Target>(() =>
    remembered(LAST_TARGET_KEY) === 'wiki' ? 'wiki' : 'bookmarks',
  );
  const [wikiPageId, setWikiPageId] = useState(() => remembered(LAST_WIKI_PAGE_KEY) ?? '');
  const [note, setNote] = useState('');
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const [state, setState] = useState<'form' | 'saving' | 'saved'>('form');
  const [error, setError] = useState<string | null>(null);
  const touched = useRef(Boolean(initial.title));

  // Remember the last used category on this device.
  useEffect(() => {
    try {
      const last = localStorage.getItem(LAST_CATEGORY_KEY);
      if (last) setCategoryId(last);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (initial.title || !initial.url) return;
    void resolveTitle(initial.url, online).then((t) => {
      if (!touched.current) setTitle(t);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.url]);

  // Compare normalised URLs: "example.com" typed by hand is the saved "https://example.com/".
  const existing = useMemo(() => {
    const key = normaliseUrl(url);
    return key ? (bookmarks ?? []).find((b) => normaliseUrl(b.url) === key) : undefined;
  }, [bookmarks, url]);

  const pageOptions = useMemo(
    () =>
      flattenTree(buildTree(wikiPages ?? [])).map((n) => ({
        id: n.page.id,
        label: `${'\u2003'.repeat(n.depth)}${n.page.title}`,
        title: n.page.title,
      })),
    [wikiPages],
  );
  // The remembered page, else one called "To investigate", else the first; "new" when none.
  const chosenPage =
    wikiPageId === NEW_PAGE || pageOptions.some((o) => o.id === wikiPageId)
      ? wikiPageId
      : (pageOptions.find((o) => o.title.toLowerCase() === DEFAULT_WIKI_PAGE_TITLE.toLowerCase())
          ?.id ??
        pageOptions[0]?.id ??
        NEW_PAGE);
  const [newPageTitle, setNewPageTitle] = useState(DEFAULT_WIKI_PAGE_TITLE);

  const chooseTarget = (t: Target) => {
    setTarget(t);
    setError(null);
    remember(LAST_TARGET_KEY, t);
  };

  const saveToWiki = async (safeUrl: string) => {
    let pageId = chosenPage;
    let pageTitle = pageOptions.find((o) => o.id === pageId)?.title ?? '';
    if (pageId === NEW_PAGE) {
      const page = await createPage({ title: newPageTitle.trim() || DEFAULT_WIKI_PAGE_TITLE });
      pageId = page.id;
      pageTitle = page.title;
    }
    const line = formatLinkLine({
      url: safeUrl,
      title: title.trim() || safeUrl,
      note,
      date: localDate(),
    });
    const placement = await appendLinkToPage(pageId, line);
    remember(LAST_WIKI_PAGE_KEY, pageId);
    setSavedTo(
      placement === 'section'
        ? `Added under Links on ${pageTitle}`
        : `Added to the bottom of ${pageTitle}`,
    );
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!url) return setError('This page has no usable address.');
    // The field is editable: re-check, so only an http(s) address is ever stored.
    const safeUrl = normaliseUrl(url);
    if (!safeUrl) return setError('Only http and https addresses can be saved.');
    if (target === 'wiki' && wikiPages === undefined) return; // page list still loading
    setState('saving');
    if (target === 'wiki') {
      try {
        await saveToWiki(safeUrl);
        setState('saved');
        setTimeout(() => window.close(), 1200);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save.');
        setState('form');
      }
      return;
    }
    try {
      const category = categories?.some((c) => c.id === categoryId) ? categoryId : '';
      await put('bookmarks', {
        url: safeUrl,
        title: title.trim() || safeUrl,
        categoryId: category || null,
        tags,
        sortKey: sortKeyForAppend(
          (bookmarks ?? []).filter((b) => b.categoryId === (category || null)),
        ),
      });
      remember(LAST_CATEGORY_KEY, category);
      setState('saved');
      setTimeout(() => window.close(), 700);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setState('form');
    }
  };

  if (state === 'saved') {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-bg p-4 text-fg">
        <Check aria-hidden className="size-8 text-ok" />
        <p className="text-base font-medium">Saved</p>
        {savedTo && <p className="text-sm text-fg-2">{savedTo}</p>}
        <p className="text-xs text-fg-3">You can close this window.</p>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-bg p-3 text-fg">
      <div className="mb-3 flex items-center gap-2">
        <Logo />
        <h1 className="text-base font-semibold">
          {target === 'wiki' ? 'Save link to wiki' : 'Save bookmark'}
        </h1>
        {(target === 'wiki' ? wikiPages : categories) === undefined && (
          <Spinner className="ml-auto size-3" />
        )}
      </div>
      <div
        role="radiogroup"
        aria-label="Save to"
        className="mb-2.5 inline-flex rounded-md border border-line p-0.5"
      >
        {(
          [
            ['bookmarks', 'Bookmarks'],
            ['wiki', 'Wiki page'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={target === value}
            onClick={() => chooseTarget(value)}
            className={cx(
              'rounded-sm px-2.5 py-0.5 text-sm',
              target === value ? 'bg-accent text-accent-fg' : 'text-fg-2 hover:bg-surface-2',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-2.5">
        <Field label="Address">
          {(p) => <Input {...p} value={url} onChange={(e) => setUrl(e.target.value)} />}
        </Field>
        <Field
          label="Title"
          hint={
            target === 'bookmarks' && existing
              ? 'Already saved. Saving again creates a second copy.'
              : undefined
          }
        >
          {(p) => (
            <Input
              {...p}
              autoFocus
              value={title}
              onChange={(e) => {
                touched.current = true;
                setTitle(e.target.value);
              }}
            />
          )}
        </Field>
        {target === 'wiki' ? (
          <>
            <Field
              label="Wiki page"
              hint="Goes into the page's Links section if it has one, otherwise at the bottom."
            >
              {(p) => (
                <Select {...p} value={chosenPage} onChange={(e) => setWikiPageId(e.target.value)}>
                  {pageOptions.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                  <option value={NEW_PAGE}>New page…</option>
                </Select>
              )}
            </Field>
            {chosenPage === NEW_PAGE && (
              <Field label="New page title">
                {(p) => (
                  <Input
                    {...p}
                    value={newPageTitle}
                    onChange={(e) => setNewPageTitle(e.target.value)}
                  />
                )}
              </Field>
            )}
            <Field label="Note" hint="Optional: why it is worth a look.">
              {(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </>
        ) : (
          <>
            <Field label="Category">
              {(p) => (
                <Select {...p} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Uncategorised</option>
                  {categoryOptions(categories ?? []).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Tags">
              {(p) => (
                <TagInput
                  id={p.id}
                  value={tags}
                  onChange={setTags}
                  suggestions={allTags(bookmarks)}
                />
              )}
            </Field>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-bad-text">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={() => window.close()}>Cancel</Button>
          <Button
            type="submit"
            variant="primary"
            // Saving to the wiki waits for the page list, or the remembered page is not known yet
            // and a quick save would create a new page instead.
            disabled={state === 'saving' || !url || (target === 'wiki' && wikiPages === undefined)}
          >
            Save
          </Button>
        </div>
      </form>
    </main>
  );
}
