import type { Habit, HabitTrend, HabitTrendsResponse, TrendBucketStats } from '@webfront/shared';
import { ChartColumn, ChevronLeft, ChevronRight, Download, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { downloadCsv, toCsv } from '@/lib/csv';
import {
  Button,
  EmptyState,
  IconButton,
  PageHeader,
  Panel,
  Select,
  Skeleton,
  buttonClasses,
  colourVar,
  cx,
  useOnline,
  useToast,
} from '@/ui';
import { habitsApi } from './api';
import { addDays, displayTime, localToday, shortDate } from './dates';
import { KIND_LABELS } from './HabitForm';

/* ------------------------------------------------------------------ ranges */

export type RangeKind = 'week' | 'month' | 'year';

export interface Range {
  kind: RangeKind;
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The week (Monday first), month or year containing `date`. */
export function rangeOf(kind: RangeKind, date: string): Range {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  if (kind === 'year') return { kind, from: `${y}-01-01`, to: `${y}-12-31` };
  if (kind === 'month') {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { kind, from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}` };
  }
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  const from = addDays(date, -dow);
  return { kind, from, to: addDays(from, 6) };
}

export function shiftRange(r: Range, n: number): Range {
  if (r.kind === 'week') return rangeOf('week', addDays(r.from, 7 * n));
  const [y, m] = r.from.split('-').map(Number) as [number, number];
  if (r.kind === 'year') return rangeOf('year', `${y + n}-01-01`);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return rangeOf('month', t.toISOString().slice(0, 10));
}

export function rangeLabel(r: Range): string {
  const [y, m] = r.from.split('-').map(Number) as [number, number];
  if (r.kind === 'year') return String(y);
  if (r.kind === 'month') {
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  return `${shortDate(r.from)} – ${shortDate(r.to)}`;
}

/* ------------------------------------------------------------------ page */

/** /today/trends: per-habit completion, streaks, values and event times for a range. */
export function TrendsPage() {
  const online = useOnline();
  const { toast } = useToast();
  const [range, setRange] = useState<Range>(() => rangeOf('month', localToday()));
  const [habitId, setHabitId] = useState<string>('');
  const [data, setData] = useState<HabitTrendsResponse | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!online) return;
    const ctrl = new AbortController();
    setStatus('loading');
    habitsApi
      .trends(
        { from: range.from, to: range.to, bucket: range.kind === 'year' ? 'week' : 'day' },
        ctrl.signal,
      )
      .then(
        (r) => {
          setData(r);
          setStatus('ready');
        },
        (err: unknown) => {
          if ((err as Error)?.name !== 'AbortError') setStatus('error');
        },
      );
    return () => ctrl.abort();
  }, [online, range.from, range.to, range.kind]);

  const shown = useMemo(() => {
    if (!data) return [];
    return data.habits
      .map((h, i) => ({ habit: h, trend: data.trends[i]! }))
      .filter(({ habit, trend }) => {
        if (habitId) return habit.id === habitId;
        // Hide archived habits with nothing in this range.
        return !habit.archivedAt || trend.buckets.some((b) => b.doneDays > 0 || b.count > 0);
      });
  }, [data, habitId]);

  const exportCsv = async () => {
    try {
      const h = await habitsApi.history(range.from, range.to);
      const byId = new Map(h.habits.map((x) => [x.id, x]));
      const rows: (string | number | null)[][] = [];
      for (const v of h.values) {
        const habit = byId.get(v.habitId);
        rows.push([
          v.date,
          '',
          habit?.name ?? '',
          habit ? KIND_LABELS[habit.kind].split(' (')[0]! : '',
          v.value,
          habit?.unit ?? '',
          v.note,
        ]);
      }
      for (const e of h.events) {
        const habit = byId.get(e.habitId);
        rows.push([
          e.date,
          e.occurredAt.slice(11, 16),
          habit?.name ?? '',
          'Event',
          e.value,
          habit?.eventValueLabel ?? habit?.unit ?? '',
          e.note,
        ]);
      }
      rows.sort(
        (a, b) =>
          String(a[0]).localeCompare(String(b[0])) ||
          String(a[1]).localeCompare(String(b[1])) ||
          String(a[2]).localeCompare(String(b[2])),
      );
      downloadCsv(
        `habits-${range.from}-to-${range.to}.csv`,
        toCsv(['Date', 'Time', 'Habit', 'Kind', 'Value', 'Unit', 'Note'], rows),
      );
    } catch (err) {
      toast({
        title: 'Export failed',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    }
  };

  return (
    <div className="wf-page mx-auto flex w-full max-w-6xl flex-col gap-3">
      <PageHeader
        title="Habit trends"
        icon={<ChartColumn aria-hidden />}
        actions={
          <>
            <Link to="/today" className={buttonClasses('ghost', 'sm')}>
              Back to Today
            </Link>
            <Button size="sm" onClick={() => void exportCsv()} disabled={!online}>
              <Download aria-hidden className="size-3.5" /> Export CSV
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-1">
          <div role="group" aria-label="Range" className="flex rounded-md border border-line p-0.5">
            {(['week', 'month', 'year'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={range.kind === k}
                onClick={() =>
                  setRange(
                    rangeOf(k, range.kind === 'year' && k !== 'year' ? localToday() : range.from),
                  )
                }
                className={cx(
                  'rounded-sm px-2 py-0.5 text-sm capitalize',
                  range.kind === k ? 'bg-accent text-accent-fg' : 'text-fg-2 hover:text-fg',
                )}
              >
                {k}
              </button>
            ))}
          </div>
          <IconButton
            size="sm"
            label="Previous"
            icon={<ChevronLeft />}
            onClick={() => setRange(shiftRange(range, -1))}
          />
          <span className="min-w-28 text-center text-sm font-medium">{rangeLabel(range)}</span>
          <IconButton
            size="sm"
            label="Next"
            icon={<ChevronRight />}
            onClick={() => setRange(shiftRange(range, 1))}
          />
          {data && data.habits.length > 1 && (
            <div className="w-48">
              <Select
                aria-label="Habit"
                value={habitId}
                onChange={(e) => setHabitId(e.target.value)}
              >
                <option value="">All habits</option>
                {data.habits.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      </PageHeader>

      {!online ? (
        <EmptyState title="Trends need a connection" className="py-10">
          <WifiOff aria-hidden className="mx-auto mb-1 size-4 text-fg-3" />
          Habit data is kept on the server only.
        </EmptyState>
      ) : status === 'error' ? (
        <EmptyState title="Could not load trends" className="py-10" />
      ) : status === 'loading' && !data ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : shown.length === 0 ? (
        <EmptyState title="No habits to show" className="py-10">
          <Link
            to="/settings#panel-habits"
            className="text-accent-text underline-offset-2 hover:underline"
          >
            Set up habits in Settings
          </Link>
        </EmptyState>
      ) : (
        <div
          className={cx(
            'grid gap-3',
            range.kind !== 'year' && 'md:grid-cols-2 min-[1800px]:grid-cols-3',
          )}
        >
          {shown.map(({ habit, trend }) => (
            <HabitTrendCard key={habit.id} habit={habit} trend={trend} range={range} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ one habit */

function totals(trend: HabitTrend) {
  let scheduled = 0;
  let doneScheduled = 0;
  let count = 0;
  let sum = 0;
  let met = 0;
  for (const b of trend.buckets) {
    scheduled += b.scheduledDays;
    doneScheduled += b.doneScheduledDays;
    count += b.count;
    sum += b.sum ?? 0;
    met += b.metDays ?? 0;
  }
  return { scheduled, doneScheduled, count, sum, met };
}

const fmt = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? '–' : Number.isInteger(n) ? String(n) : n.toFixed(digits);

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className="text-[11px] tracking-wide text-fg-3 uppercase">{label}</span>
      <span className="text-lg font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function HabitTrendCard({
  habit: h,
  trend,
  range,
}: {
  habit: Habit;
  trend: HabitTrend;
  range: Range;
}) {
  const t = totals(trend);
  const days = range.kind === 'year' ? null : trend.buckets;
  const rate = t.scheduled > 0 ? Math.round((t.doneScheduled / t.scheduled) * 100) : null;
  const dayCount = trend.buckets.reduce(
    (n, b) => n + (Date.parse(b.end) - Date.parse(b.start)) / 86_400_000 + 1,
    0,
  );

  return (
    <Panel
      title={h.name}
      colour={h.colour}
      actions={<span className="text-xs text-fg-3">{KIND_LABELS[h.kind].split(' (')[0]}</span>}
      flush={false}
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Done" value={rate === null ? '–' : `${rate}%`} />
          <Stat label="Streak" value={String(trend.currentStreak)} />
          <Stat label="Best streak" value={String(trend.longestStreak)} />
          {h.kind === 'check' ? (
            <Stat label="Days done" value={`${t.doneScheduled} / ${t.scheduled}`} />
          ) : h.kind === 'event' ? (
            <Stat label="Per day" value={fmt(dayCount ? t.sum / dayCount : null)} />
          ) : (
            <Stat label="Average" value={fmt(t.count ? t.sum / t.count : null)} />
          )}
        </div>
        {h.target !== null && h.kind !== 'check' && (
          <p className="text-xs text-fg-2">
            Target {h.targetDirection === 'at_most' ? 'at most' : 'at least'} {h.target}
            {h.unit ? ` ${h.unit}` : ''}: met on {t.met} day{t.met === 1 ? '' : 's'}.
          </p>
        )}

        {range.kind === 'year' ? (
          <YearGrid habit={h} from={range.from} to={range.to} trend={trend} />
        ) : h.kind === 'check' ? (
          <DayStrip habit={h} buckets={days!} />
        ) : (
          <Bars habit={h} buckets={days!} />
        )}
        {range.kind === 'year' && h.kind !== 'check' && (
          <Bars habit={h} buckets={trend.buckets} weekly />
        )}

        {h.kind === 'event' && trend.eventMinutes && trend.eventMinutes.length > 0 && (
          <TimeOfDay minutes={trend.eventMinutes} colour={h.colour} />
        )}

        <details className="text-xs">
          <summary className="cursor-pointer text-fg-2 select-none">Show as table</summary>
          <TrendTable habit={h} buckets={trend.buckets} weekly={range.kind === 'year'} />
        </details>
      </div>
    </Panel>
  );
}

const accent = (colour: Habit['colour']) => (colour ? colourVar(colour) : 'var(--wf-accent)');

/** Value shown for a bucket in charts: done days for checks, count for events, avg otherwise. */
function bucketValue(h: Habit, b: TrendBucketStats): number | null {
  if (h.kind === 'check') return b.doneDays;
  if (h.kind === 'event') return b.count;
  return b.avg;
}

function bucketLabel(h: Habit, b: TrendBucketStats, weekly: boolean): string {
  const when = weekly ? `Week of ${shortDate(b.start)}` : shortDate(b.start);
  const v = bucketValue(h, b);
  if (h.kind === 'check')
    return `${when}: ${b.doneDays > 0 ? 'done' : b.scheduledDays ? 'not done' : 'not scheduled'}`;
  if (v === null) return `${when}: no entry`;
  const unit = h.kind === 'event' ? (v === 1 ? ' time' : ' times') : h.unit ? ` ${h.unit}` : '';
  return `${when}: ${weekly && h.kind !== 'event' ? 'average ' : ''}${fmt(v)}${unit}`;
}

/** Day cells for a week or month: filled = done, outlined = scheduled but missed, faint = off. */
function DayStrip({ habit: h, buckets }: { habit: Habit; buckets: TrendBucketStats[] }) {
  const today = localToday();
  return (
    <ul className="flex flex-wrap gap-[3px]" aria-label={`${h.name} by day`}>
      {buckets.map((b) => {
        const done = b.doneDays > 0;
        const future = b.start > today;
        return (
          <li
            key={b.start}
            title={bucketLabel(h, b, false)}
            aria-label={bucketLabel(h, b, false)}
            className={cx(
              'flex size-6 items-center justify-center rounded-[4px] text-[10px] tabular-nums',
              done
                ? 'text-accent-fg'
                : b.scheduledDays && !future
                  ? 'border border-line-strong text-fg-3'
                  : 'bg-surface-2 text-fg-3 opacity-60',
            )}
            style={done ? { background: accent(h.colour) } : undefined}
          >
            {Number(b.start.slice(8))}
          </li>
        );
      })}
    </ul>
  );
}

/** Vertical bars from a zero baseline; one per bucket, a 2px gap between bars. */
function Bars({
  habit: h,
  buckets,
  weekly = false,
}: {
  habit: Habit;
  buckets: TrendBucketStats[];
  weekly?: boolean;
}) {
  const values = buckets.map((b) => bucketValue(h, b));
  const max = Math.max(
    h.kind === 'scale' ? h.scaleMax : 0,
    h.target ?? 0,
    ...values.map((v) => v ?? 0),
    1,
  );
  const W = 600;
  const H = 120;
  const n = buckets.length;
  const slot = W / n;
  const barW = Math.max(2, slot - 2);
  const y = (v: number) => H - (v / max) * (H - 4);
  return (
    <figure className="flex flex-col gap-1">
      <svg
        viewBox={`0 0 ${W} ${H + 14}`}
        className="h-auto w-full"
        role="img"
        aria-label={`${h.name}: ${weekly ? 'weekly' : 'daily'} ${h.kind === 'event' ? 'count' : 'values'}`}
      >
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--wf-line-strong)" strokeWidth={1} />
        {h.target !== null && h.target <= max && (
          <line
            x1={0}
            x2={W}
            y1={y(h.target)}
            y2={y(h.target)}
            stroke="var(--wf-fg-3)"
            strokeWidth={1}
            strokeDasharray="4 3"
          >
            <title>{`Target ${h.target}`}</title>
          </line>
        )}
        {buckets.map((b, i) => {
          const v = values[i] ?? null;
          const x = i * slot + (slot - barW) / 2;
          return (
            <g key={b.start}>
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent">
                <title>{bucketLabel(h, b, weekly)}</title>
              </rect>
              {v !== null && v > 0 && (
                <path
                  d={roundedTop(x, y(v), barW, H - y(v), Math.min(4, barW / 2))}
                  fill={accent(h.colour)}
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}
        <text x={0} y={H + 12} fontSize={10} fill="var(--wf-fg-3)">
          {shortDate(buckets[0]!.start)}
        </text>
        <text x={W} y={H + 12} fontSize={10} fill="var(--wf-fg-3)" textAnchor="end">
          {shortDate(buckets[n - 1]!.start)}
        </text>
        <text x={2} y={10} fontSize={10} fill="var(--wf-fg-3)">
          {fmt(max)}
        </text>
      </svg>
    </figure>
  );
}

/** A bar rectangle with only its top corners rounded (the end away from the baseline). */
function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

/** GitHub-style year: columns are weeks (Monday at the top), cells shaded by the day's value. */
function YearGrid({
  habit: h,
  from,
  to,
  trend,
}: {
  habit: Habit;
  from: string;
  to: string;
  trend: HabitTrend;
}) {
  const [days, setDays] = useState<Map<
    string,
    { value: number | null; scheduled: boolean }
  > | null>(null);
  const online = useOnline();
  useEffect(() => {
    if (!online) return;
    const ctrl = new AbortController();
    habitsApi.trends({ from, to, bucket: 'day', habitId: h.id }, ctrl.signal).then(
      (r) => {
        const m = new Map<string, { value: number | null; scheduled: boolean }>();
        for (const b of r.trends[0]?.buckets ?? []) {
          const v =
            h.kind === 'check'
              ? b.doneDays > 0
                ? 1
                : null
              : h.kind === 'event'
                ? b.count || null
                : b.avg;
          m.set(b.start, { value: v, scheduled: b.scheduledDays > 0 });
        }
        setDays(m);
      },
      () => undefined,
    );
    return () => ctrl.abort();
  }, [online, from, to, h.id, h.kind, trend]);

  if (!days) return <Skeleton className="h-24" />;
  const values = [...days.values()].map((d) => d.value ?? 0);
  const max = Math.max(h.kind === 'scale' ? h.scaleMax : 1, ...values);
  const start = addDays(from, -((new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7));
  const cells: { date: string; col: number; row: number }[] = [];
  for (let d = start, i = 0; d <= to; d = addDays(d, 1), i++)
    cells.push({ date: d, col: Math.floor(i / 7), row: i % 7 });
  const cols = cells[cells.length - 1]!.col + 1;
  const S = 11;
  const today = localToday();
  return (
    <svg
      viewBox={`0 0 ${cols * (S + 2)} ${7 * (S + 2)}`}
      className="h-auto w-full max-w-[720px]"
      role="img"
      aria-label={`${h.name}: the year by day`}
    >
      {cells.map(({ date, col, row }) => {
        if (date < from) return null;
        const d = days.get(date);
        const v = d?.value ?? null;
        const future = date > today;
        const opacity = v === null || v <= 0 ? 0 : 0.35 + 0.65 * Math.min(1, v / max);
        const label =
          v !== null && v > 0
            ? `${shortDate(date)}: ${h.kind === 'check' ? 'done' : fmt(v)}`
            : `${shortDate(date)}: ${future ? 'ahead' : d?.scheduled ? 'not done' : 'not scheduled'}`;
        return (
          <g key={date}>
            <rect
              x={col * (S + 2)}
              y={row * (S + 2)}
              width={S}
              height={S}
              rx={2}
              fill={d?.scheduled && !future ? 'var(--wf-surface-3)' : 'var(--wf-surface-2)'}
            />
            {opacity > 0 && (
              <rect
                x={col * (S + 2)}
                y={row * (S + 2)}
                width={S}
                height={S}
                rx={2}
                fill={accent(h.colour)}
                fillOpacity={opacity}
              />
            )}
            <rect
              x={col * (S + 2) - 1}
              y={row * (S + 2) - 1}
              width={S + 2}
              height={S + 2}
              fill="transparent"
            >
              <title>{label}</title>
            </rect>
          </g>
        );
      })}
    </svg>
  );
}

/** When events happen: one dot per event on a midnight-to-midnight line. */
function TimeOfDay({ minutes, colour }: { minutes: number[]; colour: Habit['colour'] }) {
  const W = 600;
  const x = (m: number) => 6 + (m / 1440) * (W - 12);
  return (
    <figure className="flex flex-col gap-0.5">
      <figcaption className="text-xs text-fg-2">Time of day</figcaption>
      <svg
        viewBox={`0 0 ${W} 34`}
        className="h-auto w-full"
        role="img"
        aria-label="Time of day of each event"
      >
        <line x1={6} x2={W - 6} y1={12} y2={12} stroke="var(--wf-line-strong)" strokeWidth={1} />
        {[0, 6, 12, 18, 24].map((hh) => (
          <text
            key={hh}
            x={x(hh * 60)}
            y={30}
            fontSize={10}
            fill="var(--wf-fg-3)"
            textAnchor={hh === 0 ? 'start' : hh === 24 ? 'end' : 'middle'}
          >
            {displayTime(`${pad(hh % 24)}:00`)}
          </text>
        ))}
        {minutes.map((m, i) => (
          <circle
            key={i}
            cx={x(m)}
            cy={12}
            r={4}
            fill={accent(colour)}
            fillOpacity={0.6}
            stroke="var(--wf-surface)"
            strokeWidth={1.5}
          >
            <title>{displayTime(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`)}</title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}

function TrendTable({
  habit: h,
  buckets,
  weekly,
}: {
  habit: Habit;
  buckets: TrendBucketStats[];
  weekly: boolean;
}) {
  return (
    <table className="mt-1 w-full text-left tabular-nums">
      <thead className="text-fg-3">
        <tr>
          <th className="py-0.5 font-medium">{weekly ? 'Week of' : 'Day'}</th>
          <th className="font-medium">Done</th>
          {h.kind !== 'check' && (
            <th className="font-medium">{h.kind === 'event' ? 'Count' : 'Average'}</th>
          )}
          {h.kind === 'number' && <th className="font-medium">Total</th>}
        </tr>
      </thead>
      <tbody>
        {buckets.map((b) => (
          <tr key={b.start} className="border-t border-line">
            <td className="py-0.5">{shortDate(b.start)}</td>
            <td>
              {weekly
                ? `${b.doneScheduledDays}/${b.scheduledDays}`
                : b.doneDays > 0
                  ? 'Yes'
                  : b.scheduledDays
                    ? 'No'
                    : '–'}
            </td>
            {h.kind !== 'check' && <td>{h.kind === 'event' ? b.count : fmt(b.avg)}</td>}
            {h.kind === 'number' && <td>{fmt(b.sum)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
