import { marsSettings } from '@webfront/shared';
import { Download, Plus, Radio, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { downloadCsv, toCsv } from '@/lib/csv';
import { periodLabel, type Period } from '@/lib/periods';
import {
  Badge,
  Button,
  EmptyState,
  IconButton,
  PageHeader,
  Panel,
  PeriodNav,
  Skeleton,
  useToast,
} from '@/ui';
import { useSetting } from '../settings/useSetting';
import { EntrySheet } from './EntrySheet';
import { useCheckins, useNetPresets, useNow } from './hooks';
import {
  activeMs,
  buildCsvRows,
  checkinsInPeriod,
  csvFilename,
  currentUtcMonth,
  formatTenths,
  runningCheckin,
  suggestions,
  tenthsOf,
  totals,
  utcDate,
  utcTime,
} from './logic';
import { NetSession } from './NetSession';
import { deleteCheckin, restoreCheckin, type MarsCheckin } from './store';

/** /mars: the MARS net log. Start/Pause/End, the UTC month's check-ins and totals, CSV. */
export function MarsPage() {
  const [enabled] = useSetting(marsSettings.enabled);
  const checkins = useCheckins();
  const presets = useNetPresets();
  const now = useNow();
  const [period, setPeriod] = useState<Period>(() => currentUtcMonth());
  const [params, setParams] = useSearchParams();
  const editId = params.get('edit');
  const { toast } = useToast();

  const all = useMemo(() => checkins ?? [], [checkins]);
  const running = useMemo(() => runningCheckin(all), [all]);
  const shown = useMemo(() => checkinsInPeriod(all, period), [all, period]);
  const sums = useMemo(() => totals(shown), [shown]);
  const netNames = useMemo(() => {
    const names = [...presets.flatMap((p) => (p.exercise ? [p.name, p.exercise] : [p.name]))];
    for (const n of suggestions(all, 'net')) if (!names.includes(n)) names.push(n);
    return names;
  }, [presets, all]);
  const freqs = useMemo(() => suggestions(all, 'freq'), [all]);

  const openEdit = (id: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('edit', id);
        else next.delete('edit');
        return next;
      },
      { replace: true },
    );

  const del = (c: MarsCheckin) => {
    void deleteCheckin(c.id);
    toast({
      title: 'Check-in deleted',
      description: `${c.net || 'Net'}, ${utcDate(c.startedAt)}`,
      action: { label: 'Undo', onClick: () => void restoreCheckin(c.id) },
    });
  };

  const exportCsv = () => {
    const { header, rows } = buildCsvRows(all, period);
    downloadCsv(csvFilename(period), toCsv(header, rows));
  };

  if (!enabled && checkins !== undefined && all.length === 0) {
    return (
      <EmptyState title="MARS net log is off" className="py-10">
        Turn it on in{' '}
        <Link to="/settings" className="text-accent-text underline-offset-2 hover:underline">
          Settings
        </Link>
        .
      </EmptyState>
    );
  }

  const nowIso = new Date(now).toISOString();

  return (
    <div className="wf-page mx-auto flex w-full max-w-6xl flex-col gap-3">
      <PageHeader
        title="MARS net log"
        icon={<Radio aria-hidden />}
        actions={
          <>
            <span
              className="font-mono text-sm tabular-nums text-fg-2"
              aria-label="Current UTC time"
            >
              {utcDate(nowIso)} {nowIso.slice(11, 19)}Z
            </span>
            <Button size="sm" onClick={exportCsv} disabled={checkins === undefined}>
              <Download aria-hidden className="size-3.5" /> Export CSV
            </Button>
          </>
        }
      >
        <PeriodNav value={period} onChange={setPeriod} />
      </PageHeader>

      {checkins === undefined ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-32" />
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[380px_minmax(0,1fr)]">
          <NetSession
            running={running}
            presets={presets}
            netNames={netNames}
            freqs={freqs}
            now={now}
          />
          <Panel
            title={`Check-ins: ${periodLabel(period)} (UTC)`}
            actions={
              <Button size="sm" variant="ghost" onClick={() => openEdit('new')}>
                <Plus aria-hidden className="size-3.5" /> Add
              </Button>
            }
          >
            <dl
              aria-label="Totals"
              className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-b border-line bg-surface-2 px-2 py-1 text-xs tabular-nums max-sm:px-3"
            >
              <div className="flex gap-1">
                <dt className="text-fg-3">Nets</dt>
                <dd className="font-semibold">{sums.count}</dd>
              </div>
              <div className="flex gap-1">
                <dt className="text-fg-3">Hours</dt>
                <dd className="font-semibold">{formatTenths(sums.tenths)}</dd>
              </div>
              <div className="flex gap-1">
                <dt className="text-fg-3">Messages</dt>
                <dd className="font-semibold">{sums.messages}</dd>
              </div>
            </dl>
            {shown.length === 0 ? (
              <EmptyState title="No check-ins" className="py-4">
                Nothing logged for {periodLabel(period)}.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-line" aria-label="Check-ins">
                {shown.map((c) => (
                  <CheckinRow key={c.id} c={c} onEdit={() => openEdit(c.id)} onDelete={del} />
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
      <EntrySheet
        entryId={editId}
        presets={presets}
        netNames={netNames}
        onClose={() => openEdit(null)}
        onDelete={del}
      />
    </div>
  );
}

function CheckinRow({
  c,
  onEdit,
  onDelete,
}: {
  c: MarsCheckin;
  onEdit: () => void;
  onDelete: (c: MarsCheckin) => void;
}) {
  const label = `${c.net || 'Net'}, ${utcDate(c.startedAt)} ${utcTime(c.startedAt)}Z`;
  const roles = [c.ncs && 'NCS', c.ancs && 'ANCS'].filter(Boolean) as string[];
  return (
    <li className="group/row flex min-h-(--row-h) items-center gap-1 px-2 text-sm hover:bg-surface-2 max-sm:px-3">
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Edit check-in ${label}`}
        className="flex min-h-[inherit] min-w-0 flex-1 items-center gap-2 py-0.5 text-left max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-0"
      >
        <span className="w-32 shrink-0 text-xs text-fg-2 tabular-nums">
          {utcDate(c.startedAt).slice(5)} {utcTime(c.startedAt)}–
          {c.endedAt ? utcTime(c.endedAt) : ''}Z
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{c.net || 'Net'}</span>
          {c.freq && <span className="text-fg-3"> · {c.freq}</span>}
          {c.comment && <span className="text-fg-3"> · {c.comment}</span>}
        </span>
        {c.exercise && <Badge tone="warn">Exercise</Badge>}
        {roles.map((r) => (
          <Badge key={r} tone="accent">
            {r}
          </Badge>
        ))}
        <span className="w-16 shrink-0 text-right text-xs text-fg-2 tabular-nums">
          {c.messages} msg
        </span>
        <span className="w-12 shrink-0 text-right font-medium tabular-nums">
          {formatTenths(tenthsOf(activeMs(c)))} h
        </span>
      </button>
      <IconButton
        size="sm"
        label={`Delete check-in ${label}`}
        icon={<Trash2 />}
        onClick={() => onDelete(c)}
      />
    </li>
  );
}
