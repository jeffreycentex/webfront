import { journalSettings } from '@webfront/shared';
import { NotebookPen } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useCollection } from '@/data';
import { Button, EmptyState, Panel, Skeleton, useOnline, useToast } from '@/ui';
import { useCalendar } from '../calendar/model';
import { getSetting, useSetting } from '../settings/useSetting';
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
 * The journal half of the Today page: that day's wiki entry in the wiki's own editor. An entry
 * is created (from the template) only when the button is pressed, today included, so opening
 * the page or browsing through days never makes pages that are not wanted.
 */
export function JournalBlock({ date }: { date: string }) {
  const pages = useCollection('wikiPages');
  const { visibleEvents } = useCalendar();
  const [, setRootId] = useSetting(journalSettings.rootPageId);
  const online = useOnline();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  /** The date whose entry was just created here: it opens in the editor. */
  const [createdFor, setCreatedFor] = useState<string | null>(null);

  const today = localToday();
  const entries = pages ? entriesFor(pages, date) : null;
  const entry = entries?.[0];

  const create = async () => {
    setBusy(true);
    try {
      // Read settings from storage: the hook values are defaults until their records load.
      const [savedRoot, withWeather, withCalendar, question, weatherEnabled, place, units] =
        await Promise.all([
          getSetting(journalSettings.rootPageId),
          getSetting(journalSettings.includeWeather),
          getSetting(journalSettings.includeCalendar),
          getSetting(journalSettings.prompt),
          getSetting(weatherSettings.enabled),
          getSetting(weatherSettings.location),
          getSetting(weatherSettings.units),
        ]);
      const { root } = await openJournalEntry({
        date,
        rootId: savedRoot,
        body: () =>
          gatherTemplate({
            date,
            includeWeather: withWeather,
            includeCalendar: withCalendar,
            prompt: question,
            location: weatherEnabled ? place : null,
            unit: resolveUnit(units),
            events: visibleEvents,
            online,
          }),
      });
      if (root.id !== savedRoot) await setRootId(root.id);
      setCreatedFor(date);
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

  // Finished days are thinned once a day.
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
          title={date === today ? 'No journal entry yet today' : 'No journal entry for this day'}
          className="py-6"
        >
          <Button
            size="sm"
            variant={date === today ? 'primary' : 'secondary'}
            onClick={() => void create()}
            disabled={busy}
          >
            {busy
              ? 'Creating…'
              : date === today
                ? 'Write today’s entry'
                : 'Write an entry for this day'}
          </Button>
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
          <JournalEntryView
            page={entry}
            pages={pages}
            edit={date === today || createdFor === date}
          />
        </Suspense>
      </div>
    </div>
  );
}
