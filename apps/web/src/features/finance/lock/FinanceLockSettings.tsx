import { API, passkeyListResponseSchema } from '@webfront/shared';
import { useEffect, useState } from 'react';
import { onPasskeysChanged } from '@/auth/passkeyEvents';
import { apiFetch } from '@/lib/api';
import { Button, Select, Switch, useOnline } from '@/ui';
import { useFinanceLock } from './useFinanceLock';

export const RELOCK_PRESETS = [1, 5, 15, 30, 60];

const minutesLabel = (m: number) =>
  m >= 60 && m % 60 === 0
    ? `${m / 60} hour${m === 60 ? '' : 's'}`
    : `${m} minute${m === 1 ? '' : 's'}`;

/** Settings > Finance lock: relock time, "Require passkey", Lock now. */
export default function FinanceLockSettings() {
  const lock = useFinanceLock();
  const online = useOnline();
  // null = unknown (loading, offline or failed); `failed` says which.
  const [passkeyCount, setPasskeyCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!online) return;
    let live = true;
    apiFetch(API.auth.passkeys, { schema: passkeyListResponseSchema }).then(
      (r) => {
        if (!live) return;
        setPasskeyCount(r.passkeys.length);
        setFailed(false);
      },
      () => {
        if (!live) return;
        setPasskeyCount(null);
        setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [online]);
  // A passkey added or removed in Account (same Settings page) updates this at once.
  useEffect(
    () =>
      onPasskeysChanged((count) => {
        setPasskeyCount(count);
        setFailed(false);
      }),
    [],
  );

  const noPasskeys = passkeyCount === 0;
  const options = RELOCK_PRESETS.includes(lock.relockMinutes)
    ? RELOCK_PRESETS
    : [...RELOCK_PRESETS, lock.relockMinutes].sort((a, b) => a - b);

  return (
    <div className="flex max-w-xl flex-col gap-2 text-sm">
      <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
        Lock Finance again after no activity for
        <Select
          value={lock.relockMinutes}
          onChange={(e) => void lock.setRelockMinutes(Number(e.target.value))}
        >
          {options.map((m) => (
            <option key={m} value={m}>
              {minutesLabel(m)}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex flex-col">
        <Switch
          checked={lock.requirePasskey && !noPasskeys}
          disabled={noPasskeys || (passkeyCount === null && !lock.requirePasskey)}
          onCheckedChange={(v) => void lock.setRequirePasskey(v)}
          label="Require passkey (no password unlock)"
        />
        {noPasskeys && (
          <p className="text-xs text-fg-3">
            Add a passkey in Settings &gt; Account first. Until then the password unlocks Finance.
          </p>
        )}
        {passkeyCount === null && (failed || !online) && !lock.requirePasskey && (
          <p className="text-xs text-fg-3">Available when the server is reachable.</p>
        )}
      </div>
      <p className="text-fg-3">
        The Finance lock hides your expenses on screen; it is not encryption. It also locks when the
        tab is hidden for more than a minute, when this device locks, and when you sign out.
      </p>
      <div>
        <Button size="sm" disabled={!lock.unlocked} onClick={() => lock.lock()}>
          Lock Finance now
        </Button>
      </div>
    </div>
  );
}
