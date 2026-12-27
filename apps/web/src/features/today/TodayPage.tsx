import { todaySettings } from '@webfront/shared';
import { CalendarCheck, ChartColumn, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Button,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  buttonClasses,
  useHotkeys,
  useOnline,
} from '@/ui';
import { useSetting } from '../settings/useSetting';
import { habitsApi } from './api';
import { addDays, isDate, localToday, longDate } from './dates';
import { HabitsBlock } from './HabitsBlock';
import { useHabitList } from './HabitsSettings';
import { JournalBlock } from './JournalBlock';
import { browserTimeZone } from './TodaySettings';
import { useHabitDay } from './useHabitDay';

/** The date shown: `?date=YYYY-MM-DD`, or today. */
export function useTodayDate(): [string, (date: string) => void] {
  const [params, setParams] = useSearchParams();
  const today = localToday();
  const raw = params.get('date');
  const date = isDate(raw) ? raw : today;
  const set = (d: string) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (d === localToday()) next.delete('date');
        else next.set('date', d);
        return next;
      },
      { replace: true },
    );
  return [date, set];
}

/** The server needs the owner's time zone for reminders; record this device's the first time. */
function useRecordTimeZone() {
  const online = useOnline();
  useEffect(() => {
    if (!online) return;
    const zone = browserTimeZone();
    if (!zone) return;
    const ctrl = new AbortController();
    habitsApi.settings(ctrl.signal).then(
      (s) => {
        if (!s.timeZone) void habitsApi.saveSettings({ timeZone: zone }).catch(() => undefined);
      },
      () => undefined,
    );
    return () => ctrl.abort();
  }, [online]);
}

/** /today: the day's habits and its journal entry. */
export function TodayPage() {
  const [enabled] = useSetting(todaySettings.enabled);
  const [date, setDate] = useTodayDate();
  const day = useHabitDay(date);
  const { habits: all } = useHabitList();
  const today = localToday();
  useRecordTimeZone();

  useHotkeys({
    '[': () => setDate(addDays(date, -1)),
    ']': () => setDate(addDays(date, 1)),
    t: () => setDate(localToday()),
  });

  if (!enabled) {
    return (
      <EmptyState title="The Today page is off" className="py-10">
        Turn it on in{' '}
        <Link
          to="/settings#panel-today"
          className="text-accent-text underline-offset-2 hover:underline"
        >
          Settings
        </Link>
        .
      </EmptyState>
    );
  }

  const yesterday = addDays(today, -1);

  return (
    <div className="wf-page mx-auto flex w-full max-w-7xl flex-col gap-3">
      <PageHeader
        title={date === today ? 'Today' : date === yesterday ? 'Yesterday' : 'Day'}
        icon={<CalendarCheck aria-hidden />}
        actions={
          <Link to="/today/trends" className={buttonClasses('secondary', 'sm')}>
            <ChartColumn aria-hidden className="size-3.5" /> Trends
          </Link>
        }
      >
        <nav aria-label="Day" className="flex min-w-0 flex-wrap items-center gap-1">
          <IconButton
            size="sm"
            label="Previous day"
            shortcut="["
            icon={<ChevronLeft />}
            onClick={() => setDate(addDays(date, -1))}
          />
          <span className="min-w-0 truncate px-1 text-sm font-medium" aria-live="polite">
            {longDate(date)}
          </span>
          <IconButton
            size="sm"
            label="Next day"
            shortcut="]"
            icon={<ChevronRight />}
            onClick={() => setDate(addDays(date, 1))}
          />
          <Input
            type="date"
            aria-label="Go to date"
            className="!w-36"
            value={date}
            onChange={(e) => isDate(e.target.value) && setDate(e.target.value)}
          />
          {date !== today && (
            <Button size="sm" variant="ghost" onClick={() => setDate(today)}>
              Today
            </Button>
          )}
          {date !== yesterday && (
            <Button size="sm" variant="ghost" onClick={() => setDate(yesterday)}>
              Yesterday
            </Button>
          )}
        </nav>
      </PageHeader>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
        <HabitsBlock date={date} day={day} allHabits={all} />
        <JournalBlock date={date} />
      </div>
    </div>
  );
}
