import { FileUp, TriangleAlert } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { colourForLabel } from '@webfront/shared';
import {
  Button,
  Checkbox,
  colourStyle,
  cx,
  Drawer,
  Field,
  Select,
  Textarea,
  useIsPhone,
  useToast,
} from '@/ui';
import { useItemHistory } from './hooks';
import {
  parseImport,
  planImport,
  unknownCategories,
  withSections,
  type ImportAction,
} from './importCsv';
import { useListItems } from './ListPanel';
import { groupBySection } from './logic';
import { importItems, undoImport, type ShoppingList } from './store';

export interface ImportSheetProps {
  lists: readonly ShoppingList[];
  /** The list to import into when the sheet opens. */
  listId: string | null;
  open: boolean;
  onClose: () => void;
}

const PLACEHOLDER = `item,quantity,category,note
Chicken thighs,2 lb,Meat & fish,Curry
Cilantro,1 bunch,Produce,Curry; rice bowls`;

/** Paste or open a CSV shopping list, check what will be added, then add it to a list. */
export function ImportSheet({ lists, listId, open, onClose }: ImportSheetProps) {
  const phone = useIsPhone();
  return (
    <Drawer
      open={open && lists.length > 0}
      onClose={onClose}
      title="Import items"
      side={phone ? 'bottom' : 'right'}
      width="max-w-[520px]"
    >
      {open && <ImportBody lists={lists} initialListId={listId} onDone={onClose} />}
    </Drawer>
  );
}

function ImportBody({
  lists,
  initialListId,
  onDone,
}: {
  lists: readonly ShoppingList[];
  initialListId: string | null;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [listId, setListId] = useState(initialListId ?? lists[0]!.id);
  const list = lists.find((l) => l.id === listId) ?? lists[0]!;
  const [text, setText] = useState('');
  const [step, setStep] = useState<'paste' | 'preview'>('paste');
  const [addSections, setAddSections] = useState(true);
  /** Ticks the user changed, by row key; other rows use `defaultOn`. */
  const [picked, setPicked] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const live = useListItems(list.id);
  const history = useItemHistory();

  const parsed = useMemo(() => parseImport(text), [text]);
  const unknown = useMemo(
    () => unknownCategories(parsed.rows, list.sections),
    [parsed.rows, list.sections],
  );
  const sections = useMemo(
    () => (addSections ? withSections(list.sections, unknown) : list.sections),
    [addSections, list.sections, unknown],
  );
  const plan = useMemo(
    () => planImport(parsed.rows, live ?? [], history, sections),
    [parsed.rows, live, history, sections],
  );

  // Rows already on the list with nothing to change start unticked.
  const isOn = (a: ImportAction) => picked.get(a.row.key) ?? a.kind !== 'keep';
  const chosen = plan.filter(isOn);
  const groups = useMemo(
    () =>
      groupBySection(
        plan.map((a, i) => ({
          id: a.row.key,
          name: a.row.name,
          quantity: a.row.quantity,
          section: a.section,
          checked: false,
          sortKey: String(i).padStart(6, '0'),
          action: a,
        })),
        sections,
      ),
    [plan, sections],
  );

  const changeText = (next: string) => {
    setText(next);
    setPicked(new Map());
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    changeText(await file.text());
    setStep('preview');
  };

  const toggle = (key: string, on: boolean) => setPicked((m) => new Map(m).set(key, on));

  const run = async () => {
    setBusy(true);
    try {
      const rows = chosen.map((a) => a.row);
      const extra = addSections ? unknown.filter((u) => chosen.some((a) => a.section === u)) : [];
      const r = await importItems(list.id, rows, extra);
      const parts = [r.added && `added ${r.added}`, r.updated && `updated ${r.updated}`].filter(
        Boolean,
      );
      toast({
        title: parts.length ? `${list.name}: ${parts.join(', ')}` : 'Nothing to change',
        ...(parts.length
          ? { action: { label: 'Undo', onClick: () => void undoImport(r.undo) } }
          : {}),
      });
      onDone();
    } catch {
      toast({ title: 'Could not import', tone: 'error', description: 'Nothing was saved.' });
      setBusy(false);
    }
  };

  const listPicker =
    lists.length > 1 ? (
      <Field label="Add to list">
        {(p) => (
          <Select {...p} value={list.id} onChange={(e) => setListId(e.target.value)}>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    ) : null;

  if (step === 'paste') {
    return (
      <div className="flex flex-col gap-2.5">
        {listPicker}
        <Field
          label="Paste a CSV list"
          hint="Columns: item, quantity, category, note. A header row is optional; text copied from a spreadsheet works too."
        >
          {(p) => (
            <Textarea
              {...p}
              rows={10}
              value={text}
              placeholder={PLACEHOLDER}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => changeText(e.target.value)}
              className="font-mono text-xs"
            />
          )}
        </Field>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="hidden"
          aria-label="CSV file"
          onChange={(e) => void openFile(e.target.files?.[0])}
        />
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button onClick={() => fileRef.current?.click()} className="max-sm:h-[44px]">
            <FileUp aria-hidden className="size-3.5" /> Open file
          </Button>
          <Button
            variant="primary"
            disabled={!text.trim()}
            onClick={() => setStep('preview')}
            className="max-sm:h-[44px]"
          >
            Preview
          </Button>
        </div>
      </div>
    );
  }

  const allOn = chosen.length === plan.length;
  return (
    <div className="flex flex-col gap-2.5">
      {listPicker}
      {plan.length === 0 ? (
        <p className="text-sm text-fg-2">
          No items found. Check that each line has an item name, separated by commas.
        </p>
      ) : (
        <div className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-fg-2">
            {chosen.length} of {plan.length} {plan.length === 1 ? 'item' : 'items'} selected
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setPicked(new Map(plan.map((a) => [a.row.key, !allOn])))}
          >
            {allOn ? 'Select none' : 'Select all'}
          </Button>
        </div>
      )}

      {unknown.length > 0 && (
        <div className="rounded-md border border-line bg-surface-2 p-2 text-sm">
          <p className="text-fg-2">
            Not sections of {list.name}: <span className="text-fg">{unknown.join(', ')}</span>
          </p>
          <Checkbox
            label="Add them as sections"
            checked={addSections}
            onChange={(e) => setAddSections(e.target.checked)}
          />
          {!addSections && <p className="text-xs text-fg-3">Those items go under Other.</p>}
        </div>
      )}

      {parsed.problems.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-xs text-warn-text">
          {parsed.problems.map((p) => (
            <li key={p} className="flex items-start gap-1">
              <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
              {p}
            </li>
          ))}
        </ul>
      )}

      {groups.map((g) => (
        <section
          key={g.section}
          aria-label={g.section}
          style={colourStyle(colourForLabel(g.section))}
        >
          <h3 className="label-caps flex items-center gap-1.5 border-y border-line bg-[var(--c-soft)] px-2 py-0.5 text-[color:var(--c)]">
            <span aria-hidden className="size-2 rounded-full bg-[var(--c)]" />
            {g.section}
          </h3>
          <ul className="divide-y divide-line">
            {g.items.map(({ action: a }) => (
              <li key={a.row.key} className="flex items-start gap-2 py-1 max-sm:min-h-[44px]">
                <Checkbox
                  aria-label={a.row.name}
                  checked={isOn(a)}
                  className="items-start"
                  onChange={(e) => toggle(a.row.key, e.target.checked)}
                  label={
                    <span className="min-w-0">
                      <span className="block text-sm max-sm:text-base">
                        {a.row.name}
                        {a.row.quantity && (
                          <span className="ml-1.5 rounded-full bg-[var(--c-soft)] px-1.5 text-xs font-medium tabular-nums text-[color:var(--c)]">
                            {a.row.quantity}
                          </span>
                        )}
                      </span>
                      {a.row.note && <span className="block text-xs text-fg-3">{a.row.note}</span>}
                      <StatusLine action={a} />
                    </span>
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      ))}

      <div className="flex flex-wrap justify-end gap-1.5">
        <Button onClick={() => setStep('paste')} className="max-sm:h-[44px]">
          Back
        </Button>
        <Button
          variant="primary"
          disabled={busy || chosen.length === 0}
          onClick={() => void run()}
          className="max-sm:h-[44px]"
        >
          {chosen.length ? `Add ${chosen.length} to ${list.name}` : 'Nothing selected'}
        </Button>
      </div>
    </div>
  );
}

function StatusLine({ action: a }: { action: ImportAction }) {
  const text =
    a.kind === 'bump'
      ? `On the list: ${a.from ?? '1'} → ${a.to}`
      : a.kind === 'uncheck'
        ? 'In the trolley: goes back on the list'
        : a.kind === 'keep'
          ? `Already on the list${a.quantity ? ` (${a.quantity})` : ''}`
          : null;
  if (!text) return null;
  return (
    <span className={cx('block text-xs', a.kind === 'keep' ? 'text-fg-3' : 'text-accent-text')}>
      {text}
    </span>
  );
}
