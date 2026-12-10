import { Minus, Pause, Play, Plus, Square } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  IconButton,
  Input,
  Panel,
  Switch,
  Textarea,
  useToast,
} from '@/ui';
import {
  activeMs,
  formatClock,
  formatTenths,
  isExerciseNet,
  netForExercise,
  presetChoices,
  tenthsOf,
  utcTime,
  type NetPreset,
} from './logic';
import {
  deleteCheckin,
  endCheckin,
  pauseCheckin,
  restoreCheckin,
  resumeCheckin,
  saveDetails,
  startCheckin,
  undoEnd,
  type MarsCheckin,
  type SessionDetails,
} from './store';

const EMPTY: SessionDetails = {
  net: '',
  freq: '',
  exercise: false,
  ncs: false,
  ancs: false,
  messages: 0,
  comment: '',
};

function detailsOf(c: MarsCheckin): SessionDetails {
  return {
    net: c.net,
    freq: c.freq,
    exercise: c.exercise,
    ncs: c.ncs,
    ancs: c.ancs,
    messages: c.messages,
    comment: c.comment,
  };
}

/**
 * Start / Pause / Resume / End for the current net. The running check-in is a synced record,
 * so it survives reloads and can be ended on another device. Details typed while running are
 * saved when a field loses focus (toggles and message counts at once) and again on End.
 */
export function NetSession({
  running,
  presets,
  netNames,
  freqs,
  now,
}: {
  running: MarsCheckin | undefined;
  presets: readonly NetPreset[];
  netNames: readonly string[];
  freqs: readonly string[];
  now: number;
}) {
  const { toast } = useToast();
  const [d, setD] = useState<SessionDetails>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const runningId = running?.id ?? null;

  // A new running record (started here or on another device) loads its details; after End
  // the form clears, keeping the net and frequency for the next check-in.
  useEffect(() => {
    if (running) setD(detailsOf(running));
    else setD((prev) => ({ ...EMPTY, net: prev.net, freq: prev.freq, exercise: prev.exercise }));
    // Only when the running record changes identity, not on every remote field update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningId]);

  const update = (patch: Partial<SessionDetails>, persist = false) => {
    setD((prev) => ({ ...prev, ...patch }));
    if (persist && running) void saveDetails(running, patch);
  };
  // Typed details are saved a second after typing stops, and at once when a field is left.
  const runningRef = useRef(running);
  runningRef.current = running;
  const dRef = useRef(d);
  dRef.current = d;
  const flush = useCallback(() => {
    const r = runningRef.current;
    if (!r || r.endedAt) return;
    const cur = dRef.current;
    const changed: Partial<SessionDetails> = {};
    for (const k of ['net', 'freq', 'messages', 'comment'] as const) {
      const v = cur[k];
      const stored = r[k];
      if ((typeof v === 'string' ? v.trim() : v) !== stored) Object.assign(changed, { [k]: v });
    }
    if (Object.keys(changed).length) void saveDetails(r, changed);
  }, []);
  useEffect(() => {
    if (!runningId) return;
    const t = setTimeout(flush, 1000);
    return () => clearTimeout(t);
  }, [runningId, d.net, d.freq, d.messages, d.comment, flush]);
  const persistField = (_key: keyof SessionDetails) => flush();

  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const start = () => run(() => startCheckin(d));
  const end = () =>
    run(async () => {
      if (!running) return;
      const done = await endCheckin(running, d);
      toast({
        title: `Logged ${done.net || 'net'}: ${formatTenths(tenthsOf(activeMs(done)))} h`,
        description: `${done.messages} message${done.messages === 1 ? '' : 's'}`,
        action: {
          label: 'Undo',
          onClick: () => void undoEnd(done),
        },
      });
    });

  const paused = Boolean(running?.pausedAt);
  const ms = running ? activeMs(running, now) : 0;
  const pausedSoFar = running
    ? running.pausedMs + (running.pausedAt ? Math.max(0, now - Date.parse(running.pausedAt)) : 0)
    : 0;
  const choices = presetChoices(presets, d.exercise);

  return (
    <Panel
      title={running ? 'On the net' : 'Check in'}
      actions={
        running && (paused ? <Badge tone="warn">Paused</Badge> : <Badge tone="ok">Running</Badge>)
      }
    >
      <div className="flex flex-col gap-3 p-2 max-sm:p-3">
        {running && (
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
            <div>
              <div
                className="font-mono text-3xl font-semibold tabular-nums"
                aria-label="Time on the net"
                role="timer"
              >
                {formatClock(ms)}
              </div>
              <div className="text-xs text-fg-2 tabular-nums">
                Started {utcTime(running.startedAt)}Z
                {pausedSoFar > 0 && ` · paused ${formatClock(pausedSoFar)}`}
              </div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-semibold tabular-nums">
                {formatTenths(tenthsOf(ms))} h
              </div>
              <div className="text-xs text-fg-3">rounded up</div>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <Field label="Net">
            {(p) => (
              <ListInput
                {...p}
                options={netNames}
                value={d.net}
                placeholder="6TX1"
                autoCapitalize="characters"
                onChange={(v) => update({ net: v })}
                onBlur={() => persistField('net')}
              />
            )}
          </Field>
          {choices.length > 0 && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Scheduled nets">
              {choices.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  variant={d.net.toUpperCase() === name.toUpperCase() ? 'primary' : 'secondary'}
                  aria-pressed={d.net.toUpperCase() === name.toUpperCase()}
                  onClick={() =>
                    update(
                      isExerciseNet(name, presets) ? { net: name, exercise: true } : { net: name },
                      true,
                    )
                  }
                >
                  {name}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Switch
            checked={d.exercise}
            label="Exercise"
            onCheckedChange={(v) =>
              update({ exercise: v, net: netForExercise(d.net, v, presets) }, true)
            }
          />
          <Switch checked={d.ncs} label="NCS" onCheckedChange={(v) => update({ ncs: v }, true)} />
          <Switch
            checked={d.ancs}
            label="ANCS"
            onCheckedChange={(v) => update({ ancs: v }, true)}
          />
        </div>

        <Field label="Freq (optional)">
          {(p) => (
            <ListInput
              {...p}
              options={freqs}
              value={d.freq}
              onChange={(v) => update({ freq: v })}
              onBlur={() => persistField('freq')}
            />
          )}
        </Field>

        {running && (
          <>
            <Field label="Messages">
              {(p) => (
                <div className="flex items-center gap-1">
                  <IconButton
                    label="One message fewer"
                    icon={<Minus />}
                    disabled={d.messages <= 0}
                    onClick={() => update({ messages: Math.max(0, d.messages - 1) }, true)}
                  />
                  <Input
                    {...p}
                    inputMode="numeric"
                    className="w-20 text-center tabular-nums"
                    value={String(d.messages)}
                    onChange={(e) => {
                      const n = Number(e.target.value.replace(/\D/g, '') || 0);
                      update({ messages: Math.min(n, 100_000) });
                    }}
                    onBlur={() => persistField('messages')}
                  />
                  <IconButton
                    label="One more message"
                    icon={<Plus />}
                    onClick={() => update({ messages: d.messages + 1 }, true)}
                  />
                </div>
              )}
            </Field>
            <Field label="Comment (optional)">
              {(p) => (
                <Textarea
                  {...p}
                  rows={2}
                  value={d.comment}
                  onChange={(e) => update({ comment: e.target.value })}
                  onBlur={() => persistField('comment')}
                />
              )}
            </Field>
          </>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {!running ? (
            <BigButton onClick={start} disabled={busy} variant="primary" icon={<Play />}>
              Start
            </BigButton>
          ) : (
            <>
              {paused ? (
                <BigButton
                  onClick={() => run(() => resumeCheckin(running))}
                  disabled={busy}
                  icon={<Play />}
                >
                  Resume
                </BigButton>
              ) : (
                <BigButton
                  onClick={() => run(() => pauseCheckin(running))}
                  disabled={busy}
                  icon={<Pause />}
                >
                  Pause
                </BigButton>
              )}
              <BigButton onClick={end} disabled={busy} variant="primary" icon={<Square />}>
                End
              </BigButton>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => setConfirmDiscard(true)}
              >
                Discard
              </Button>
            </>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmDiscard}
        title="Discard this check-in?"
        description="The running net is removed without logging it."
        confirmLabel="Discard"
        danger
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          if (!running) return;
          const id = running.id;
          void deleteCheckin(id);
          toast({
            title: 'Check-in discarded',
            action: { label: 'Undo', onClick: () => void restoreCheckin(id) },
          });
        }}
      />
    </Panel>
  );
}

function BigButton({
  children,
  icon,
  ...rest
}: {
  children: ReactNode;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
}) {
  return (
    <Button {...rest} className="h-[44px] min-w-28 px-4 text-base">
      <span aria-hidden className="[&>svg]:size-4">
        {icon}
      </span>
      {children}
    </Button>
  );
}

/** Text input with suggestions (a datalist). */
function ListInput({
  options,
  onChange,
  ...rest
}: {
  id?: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  autoCapitalize?: string;
  invalid?: boolean;
  'aria-describedby'?: string;
}) {
  const listId = useId();
  return (
    <>
      <Input
        {...rest}
        list={options.length ? listId : undefined}
        autoComplete="off"
        maxLength={200}
        onChange={(e) => onChange(e.target.value)}
      />
      {options.length > 0 && (
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </>
  );
}
