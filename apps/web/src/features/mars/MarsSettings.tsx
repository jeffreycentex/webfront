import { marsSettings } from '@webfront/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button, Field, Switch, Textarea } from '@/ui';
import { useSetting } from '../settings/useSetting';
import { parseNetPresets } from './logic';

/** Settings > MARS net log: on/off switch and the net presets. */
export default function MarsSettings() {
  const [enabled, setEnabled] = useSetting(marsSettings.enabled);
  const [nets, setNets] = useSetting(marsSettings.nets);
  const [draft, setDraft] = useState(nets);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) setDraft(nets);
  }, [nets, dirty]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    await setNets(draft.trim());
    setDirty(false);
    setStatus('Saved.');
  };

  const preview = parseNetPresets(draft);

  return (
    <div className="flex max-w-xl flex-col gap-3 text-sm">
      <div className="flex flex-col gap-1">
        <Switch
          checked={enabled}
          onCheckedChange={(v) => void setEnabled(v)}
          label="Show the MARS net logger"
        />
        <p className="text-xs text-fg-2">
          Logs net check-ins in UTC: Start, Pause and End, hours rounded up to the next 0.1, monthly
          totals and CSV export.
          {enabled && (
            <>
              {' '}
              <Link to="/mars" className="text-accent-text underline-offset-2 hover:underline">
                Open the MARS log
              </Link>
            </>
          )}
        </p>
      </div>
      {enabled && (
        <form onSubmit={save} aria-label="MARS nets" className="flex flex-col gap-2">
          <Field
            label="Nets"
            hint="Comma separated. NAME=EXERCISE gives the name used when Exercise is on (6TX1=6EX1)."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setDirty(true);
                  setStatus(null);
                }}
              />
            )}
          </Field>
          <p className="text-xs text-fg-3">
            {preview.length === 0
              ? 'No presets.'
              : preview
                  .map((p) => (p.exercise ? `${p.name} (exercise ${p.exercise})` : p.name))
                  .join(', ')}
          </p>
          <div className="flex items-center gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={!dirty}>
              Save nets
            </Button>
            {status && (
              <span role="status" className="text-xs text-fg-2">
                {status}
              </span>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
