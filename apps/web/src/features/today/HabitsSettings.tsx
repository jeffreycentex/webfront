import type { Habit, HabitCreate, HabitPatch } from '@webfront/shared';
import { todaySettings } from '@webfront/shared';
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  ColourDot,
  ConfirmDialog,
  EmptyState,
  IconButton,
  Skeleton,
  useOnline,
  useToast,
} from '@/ui';
import { useSetting } from '../settings/useSetting';
import { habitsApi } from './api';
import { HabitForm, KIND_LABELS, daysLabel } from './HabitForm';

/** Live list of every habit (archived included) from the server; null while loading. */
export function useHabitList(): {
  habits: Habit[] | null;
  error: boolean;
  reload(): void;
  setHabits(h: Habit[]): void;
} {
  const online = useOnline();
  const [habits, setHabits] = useState<Habit[] | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!online) return;
    const ctrl = new AbortController();
    habitsApi.list(ctrl.signal).then(
      (h) => {
        setHabits(h);
        setError(false);
      },
      (err: unknown) => {
        if ((err as Error)?.name !== 'AbortError') setError(true);
      },
    );
    return () => ctrl.abort();
  }, [online, tick]);
  return { habits, error, reload: useCallback(() => setTick((t) => t + 1), []), setHabits };
}

/** Settings > Habits: add, edit, reorder, archive and delete habits. */
export default function HabitsSettings() {
  const [enabled] = useSetting(todaySettings.enabled);
  const online = useOnline();
  const { habits, error, reload, setHabits } = useHabitList();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Habit | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Habit | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  if (!enabled) {
    return <p className="text-sm text-fg-2">Turn on the Today page above to set up habits.</p>;
  }
  if (!online) {
    return (
      <p className="text-sm text-fg-2">Habits are kept on the server; connect to edit them.</p>
    );
  }
  if (error) {
    return (
      <div className="flex items-center gap-2 text-sm text-fg-2">
        Could not load habits.
        <Button size="sm" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (!habits) return <Skeleton className="h-24" />;

  const active = habits.filter((h) => !h.archivedAt);
  const archived = habits.filter((h) => h.archivedAt);

  const fail = (err: unknown) =>
    toast({
      title: 'Not saved',
      description: err instanceof Error ? err.message : undefined,
      tone: 'error',
    });

  const move = async (h: Habit, delta: number) => {
    const ids = active.map((x) => x.id);
    const i = ids.indexOf(h.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    try {
      setHabits(await habitsApi.reorder(ids));
    } catch (err) {
      fail(err);
    }
  };

  const save = async (body: HabitCreate | HabitPatch) => {
    if (editing === 'new') await habitsApi.create(body as HabitCreate);
    else if (editing) await habitsApi.patch(editing.id, body as HabitPatch);
    setEditing(null);
    reload();
  };

  const archive = async (h: Habit, on: boolean) => {
    try {
      await (on ? habitsApi.archive(h.id) : habitsApi.restore(h.id));
      reload();
      if (on) {
        toast({
          title: `${h.name} archived`,
          description: 'Its history is kept.',
          action: { label: 'Undo', onClick: () => void archive(h, false) },
        });
      }
    } catch (err) {
      fail(err);
    }
  };

  const row = (h: Habit, i: number, list: Habit[]) => (
    <li key={h.id} className="flex min-h-8 items-center gap-2 px-2 py-1">
      {h.colour && <ColourDot colour={h.colour} />}
      <span className="min-w-0 flex-1 truncate">{h.name}</span>
      <Badge>{KIND_LABELS[h.kind].split(' (')[0]}</Badge>
      <span className="hidden text-xs text-fg-3 sm:inline">{daysLabel(h.days)}</span>
      {!h.archivedAt && (
        <>
          <IconButton
            size="sm"
            label={`Move ${h.name} up`}
            icon={<ArrowUp />}
            disabled={i === 0}
            onClick={() => void move(h, -1)}
          />
          <IconButton
            size="sm"
            label={`Move ${h.name} down`}
            icon={<ArrowDown />}
            disabled={i === list.length - 1}
            onClick={() => void move(h, 1)}
          />
        </>
      )}
      <IconButton
        size="sm"
        label={`Edit ${h.name}`}
        icon={<Pencil />}
        onClick={() => setEditing(h)}
      />
      {h.archivedAt ? (
        <IconButton
          size="sm"
          label={`Restore ${h.name}`}
          icon={<ArchiveRestore />}
          onClick={() => void archive(h, false)}
        />
      ) : (
        <IconButton
          size="sm"
          label={`Archive ${h.name}`}
          icon={<Archive />}
          onClick={() => void archive(h, true)}
        />
      )}
      <IconButton
        size="sm"
        label={`Delete ${h.name}`}
        icon={<Trash2 />}
        onClick={() => setDeleting(h)}
      />
    </li>
  );

  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="text-xs text-fg-2">
        Kept on the server only (not stored on your devices). Archive a habit to stop tracking it
        and keep its history; delete removes the history too.
      </p>
      {active.length === 0 ? (
        <EmptyState title="No habits yet" className="py-4" />
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line" aria-label="Habits">
          {active.map(row)}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" onClick={() => setEditing('new')}>
          <Plus aria-hidden className="size-3.5" /> Add habit
        </Button>
        {archived.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'Hide' : 'Show'} archived ({archived.length})
          </Button>
        )}
      </div>
      {showArchived && archived.length > 0 && (
        <ul
          className="divide-y divide-line rounded-md border border-line text-fg-2"
          aria-label="Archived habits"
        >
          {archived.map(row)}
        </ul>
      )}
      {editing && (
        <HabitForm
          habit={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSubmit={save}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        danger
        title={`Delete ${deleting?.name ?? 'habit'}?`}
        description="This deletes the habit and every day and event logged for it. It cannot be undone. To stop tracking but keep the history, archive it instead."
        confirmLabel="Delete habit and history"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          const h = deleting!;
          setDeleting(null);
          try {
            await habitsApi.remove(h.id);
            reload();
          } catch (err) {
            fail(err);
          }
        }}
      />
    </div>
  );
}
