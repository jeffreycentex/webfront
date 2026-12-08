import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Field, IconButton, Input } from '@/ui';
import { useRates } from './hooks';
import { draftFromRates, ratesFromDraft, validateRates, type RateDraft } from './logic';

/** Settings > Mileage: optional reimbursement rate per year (dollars per mile). */
export default function MileageSettings() {
  const [rates, setRates] = useRates();
  const savedKey = JSON.stringify(rates);
  const [rows, setRows] = useState<RateDraft[]>(() => draftFromRates(rates));
  const [dirty, setDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  // Follow the stored value (it loads after the first render, and other devices may change it)
  // unless the owner is in the middle of editing.
  useEffect(() => {
    if (!dirty) setRows(draftFromRates(JSON.parse(savedKey) as Record<string, number>));
  }, [savedKey, dirty]);

  const check = validateRates(rows);
  const edit = (next: RateDraft[]) => {
    setRows(next);
    setDirty(true);
    setStatus(null);
  };

  const addYear = () => {
    const years = rows.map((r) => Number(r.year)).filter(Number.isFinite);
    const year = years.length ? Math.max(...years) + 1 : new Date().getFullYear();
    edit([{ year: String(year), rate: '' }, ...rows]);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    if (!check.ok) return;
    await setRates(ratesFromDraft(rows));
    setDirty(false);
    setShowErrors(false);
    setStatus('Saved.');
  };

  return (
    <form
      onSubmit={save}
      aria-label="Mileage rates"
      className="flex max-w-xl flex-col gap-2 text-sm"
    >
      <p className="text-xs text-fg-2">
        Rates are optional. A rate for a year adds Rate and Amount columns to that year&apos;s CSV
        exports.
      </p>
      {rows.length === 0 ? (
        <p className="text-xs text-fg-3">No rates set.</p>
      ) : (
        <ul className="flex flex-col gap-1.5" aria-label="Rates per year">
          {rows.map((r, i) => {
            const err = showErrors ? check.rows[i] : undefined;
            return (
              <li key={i} className="flex items-start gap-2">
                <Field label="Year" error={err?.year} className="w-24">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="numeric"
                      maxLength={4}
                      value={r.year}
                      onChange={(e) =>
                        edit(rows.map((x, j) => (j === i ? { ...x, year: e.target.value } : x)))
                      }
                    />
                  )}
                </Field>
                <Field label="Dollars per mile" error={err?.rate} className="w-40">
                  {(p) => (
                    <Input
                      {...p}
                      inputMode="decimal"
                      placeholder="0.725"
                      value={r.rate}
                      onChange={(e) =>
                        edit(rows.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))
                      }
                    />
                  )}
                </Field>
                <IconButton
                  className="mt-5"
                  label={`Remove ${r.year || 'year'}`}
                  icon={<Trash2 />}
                  onClick={() => edit(rows.filter((_, j) => j !== i))}
                />
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={addYear}>
          <Plus aria-hidden className="size-3.5" /> Add a year
        </Button>
        <Button size="sm" type="submit" variant="primary" disabled={!dirty}>
          Save rates
        </Button>
        {status && (
          <span role="status" className="text-xs text-fg-3">
            {status}
          </span>
        )}
      </div>
    </form>
  );
}
