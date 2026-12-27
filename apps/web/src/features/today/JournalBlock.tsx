import { journalSettings } from '@webfront/shared';
import { NotebookPen } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useCollection } from '@/data';
import { Button, EmptyState, Panel, Skeleton, useOnline, useToast } from '@/ui';
import { useCalendar } from '../calendar/model';
import { useSetting } from '../settings/useSetting';
import { resolveUnit, weatherSettings } from '../weather/settings';
import {
  entriesFor,
  mergeJournalEntries,
  openJournalEntry,
  pruneFinishedJournalDays,
} from '../wiki/journal';
import { localToday } from './dates';
import { gatherTemplate } from './template';

const JournalEntryView = lazy(() => import('../wiki/JournalEntryView'));

/**
 * The journal half of the Today page: that day's wiki entry in the wiki's own editor. Today's
 * entry is created on first open (from the template); for other days a button creates one,
 * so browsing back through days never makes empty pages.
 */
export function JournalBlock({ date }: { date: string }) {
  const pages = useCollection('wikiPages');
  const { visibleEvents } = useCalendar();
  const [rootId, setRootId] = useSetting(journalSettings.rootPageId);
  const [includeWeather] = useSetting(journalSettings.includeWeather);
  const [includeCalendar] = useSetting(journalSettings.includeCalendar);
  const [prompt] = useSetting(journalSettings.prompt);
  const [weatherOn] = useSetting(weatherSettings.enabled);
  const [location] = useSetting(weatherSettings.location);
  const [unitSetting] = useSetting(weatherSettings.units);
  const online = useOnline();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const started = useRef<string | null>(null);

  const today = localToday();
  const entries = pages ? entriesFor(pages, date) : null;
  const entry = entries?.[0];

  const create = async () => {
    setBusy(true);
    try {
      const { root } = await openJournalEntry({
        date,
        rootId,
        body: () =>
          gatherTemplate({
            date,
            includeWeather,
            includeCalendar,
            prompt,
            location: weatherOn ? location : null,
            unit: resolveUnit(unitSetting),
            events: visibleEvents,
            online,
          }),
      });
      if (root.id !== rootId) await setRootId(root.id);
    } catch (err) {
      toast({
        title: 'Could not create the journal entry',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  // Today's entry is created as soon as the page opens; finished days are thinned once a day.
  useEffect(() => {
    if (!pages || date !== today || entry || started.current === date) return;
    started.current = date;
    void create();
    // `create` reads current settings; it must run once per date, not on every change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages === undefined, date, today, entry?.id]);

  useEffect(() => {
    if (pages) void pruneFinishedJournalDays(today).catch(() => undefined);
    // Once per mount with data; the function itself runs at most once a day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages === undefined, today]);

  if (!pages) return <Skeleton className="h-64" />;

  if (!entry) {
    return (
      <Panel title="Journal" icon={<NotebookPen aria-hidden />}>
        <EmptyState
          title={date === today ? 'Starting today’s entry…' : 'No journal entry for this day'}
          className="py-6"
        >
          {date !== today && (
            <Button size="sm" onClick={() => void create()} disabled={busy}>
              Write an entry for this day
            </Button>
          )}
        </EmptyState>
      </Panel>
    );
  }

  const duplicates = entries!.slice(1);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {duplicates.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-md border border-warn bg-warn-soft px-3 py-2 text-sm"
        >
          This day has {duplicates.length + 1} journal entries (written on two devices while one was
          offline).
          <Button
            size="sm"
            onClick={() =>
              void (async () => {
                for (const d of duplicates) await mergeJournalEntries(entry, d);
                toast({
                  title: 'Entries merged',
                  description: 'The extra entry is in Recently deleted.',
                });
              })()
            }
          >
            Merge into one
          </Button>
          <Link
            to={`/wiki/${duplicates[0]!.slug}`}
            className="text-accent-text underline-offset-2 hover:underline"
          >
            See the other
          </Link>
        </div>
      )}
      <div className="flex h-[min(78vh,56rem)] min-h-96 min-w-0 flex-col overflow-hidden rounded-md border border-line bg-surface">
        <Suspense fallback={<Skeleton className="h-full" />}>
          <JournalEntryView page={entry} pages={pages} edit={date === today} />
        </Suspense>
      </div>
    </div>
  );
}
