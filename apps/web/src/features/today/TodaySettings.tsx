import { journalSettings, todaySettings } from '@webfront/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Field, Input, Switch, useOnline } from '@/ui';
import { useSetting } from '../settings/useSetting';
import { habitsApi } from './api';

/** This browser's IANA time zone ("America/Chicago"), or null if the browser will not say. */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** Settings > Today: on/off, journal template options, and the time zone kept for reminders. */
export default function TodaySettings() {
  const [enabled, setEnabled] = useSetting(todaySettings.enabled);
  const [weather, setWeather] = useSetting(journalSettings.includeWeather);
  const [calendar, setCalendar] = useSetting(journalSettings.includeCalendar);
  const [manualSave, setManualSave] = useSetting(journalSettings.manualSave);
  const [prompt, setPrompt] = useSetting(journalSettings.prompt);
  const [draft, setDraft] = useState(prompt);
  const [zone, setZone] = useState<string | null | undefined>(undefined);
  const online = useOnline();

  useEffect(() => setDraft(prompt), [prompt]);

  useEffect(() => {
    if (!enabled || !online) return;
    const ctrl = new AbortController();
    habitsApi.settings(ctrl.signal).then(
      (s) => setZone(s.timeZone),
      () => setZone(undefined),
    );
    return () => ctrl.abort();
  }, [enabled, online]);

  const here = browserTimeZone();

  return (
    <div className="flex max-w-xl flex-col gap-3 text-sm">
      <div className="flex flex-col gap-1">
        <Switch
          checked={enabled}
          onCheckedChange={(v) => void setEnabled(v)}
          label="Show the Today page (habits and journal)"
        />
        <p className="text-xs text-fg-2">
          Today's habits to tick off, with that day's journal entry (a wiki page) below. Habits are
          kept on the server only; the journal syncs like any wiki page.
          {enabled && (
            <>
              {' '}
              <Link to="/today" className="text-accent-text underline-offset-2 hover:underline">
                Open Today
              </Link>
            </>
          )}
        </p>
      </div>
      {enabled && (
        <>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1 text-xs font-medium text-fg-2">
              New journal entries include
            </legend>
            <Switch
              checked={weather}
              onCheckedChange={(v) => void setWeather(v)}
              label="The day's weather forecast"
            />
            <Switch
              checked={calendar}
              onCheckedChange={(v) => void setCalendar(v)}
              label="The day's calendar events"
            />
          </fieldset>
          <div className="flex flex-col gap-1">
            <Switch
              checked={manualSave}
              onCheckedChange={(v) => void setManualSave(v)}
              label="Save journal entries only when I press Save"
            />
            <p className="text-xs text-fg-3">
              Until you press Save (or ⌘S), what you type stays on this device and is back when you
              open the entry again; Discard drops it. Off: entries save as you type, like other wiki
              pages.
            </p>
          </div>
          <Field
            label="Journal prompt"
            hint="Optional question written under the date of each new entry, e.g. What went well today?"
          >
            {(p) => (
              <Input
                {...p}
                maxLength={300}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => {
                  if (draft.trim() !== prompt) void setPrompt(draft.trim());
                }}
              />
            )}
          </Field>
          <p className="text-xs text-fg-3">
            Time zone for habit reminders:{' '}
            {zone === undefined ? '…' : (zone ?? 'not set yet (set when you open Today)')}
            {zone && here && zone !== here && (
              <>
                {' '}
                ·{' '}
                <button
                  type="button"
                  className="text-accent-text underline-offset-2 hover:underline"
                  onClick={() =>
                    void habitsApi.saveSettings({ timeZone: here }).then((s) => setZone(s.timeZone))
                  }
                >
                  Use this device's ({here})
                </button>
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
}
