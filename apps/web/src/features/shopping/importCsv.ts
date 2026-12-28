import {
  bumpQuantity,
  findDuplicate,
  nameKey,
  parseQuantity,
  tidyName,
  type HistoryEntry,
  type ItemLike,
} from './logic';

/**
 * Pure logic for importing a shopping list from CSV (or tab-separated text pasted from a
 * spreadsheet). The format the meal-prep skill writes:
 *
 *   item,quantity,category,note
 *   Chicken thighs,2 lb,Meat & fish,Curry; sheet-pan dinner
 *
 * The header is optional (without one, columns are taken in that order) and its names are
 * matched loosely. No I/O here: `store.importItems` writes the plan.
 */

/** Longest name / quantity / note the item schema accepts. */
const MAX_TEXT = 200;
/** Most sections a list may have (see the shopping list schema). */
export const MAX_SECTIONS = 40;

/** One item read from the text, after merging repeats of the same name. */
export interface ImportRow {
  /** `nameKey` of the name: one row per key. */
  key: string;
  name: string;
  quantity: string | null;
  /** The category as written, or null. Matched to the list's sections later. */
  category: string | null;
  note: string;
  /** 1-based line of the first occurrence, for messages. */
  line: number;
}

export interface ImportParse {
  rows: ImportRow[];
  /** Human-readable problems with lines that were skipped. */
  problems: string[];
}

// ---- CSV ------------------------------------------------------------------------------------

/** Split delimited text into records (RFC 4180 quoting; CRLF or LF). Each with its line. */
export function parseDelimited(
  text: string,
  delimiter = ',',
): Array<{ line: number; cells: string[] }> {
  const out: Array<{ line: number; cells: string[] }> = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endRecord = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== '')) out.push({ line: start, cells });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (ch === delimiter) {
      cells.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      start = line;
    } else cell += ch;
  }
  endRecord();
  return out;
}

/** Drop Markdown code fences (```csv … ```) so a pasted AI answer block works as is. */
function stripFences(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => (/^\s*```/.test(l) ? '' : l))
    .join('\n');
}

const COLUMN_NAMES: Record<keyof Columns, readonly string[]> = {
  item: ['item', 'items', 'name', 'ingredient', 'product'],
  quantity: ['quantity', 'qty', 'amount', 'count'],
  category: ['category', 'section', 'aisle', 'department'],
  note: ['note', 'notes', 'recipe', 'recipes', 'for', 'comment'],
};

interface Columns {
  item: number;
  quantity: number;
  category: number;
  note: number;
}

function headerColumns(cells: readonly string[]): Columns | null {
  const names = cells.map((c) => c.trim().toLowerCase());
  const find = (k: keyof Columns) => names.findIndex((n) => COLUMN_NAMES[k].includes(n));
  const item = find('item');
  if (item < 0) return null;
  return { item, quantity: find('quantity'), category: find('category'), note: find('note') };
}

const clip = (s: string) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT).trimEnd() : s);
const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function mergeNotes(a: string, b: string): string {
  if (!b) return a;
  if (!a) return b;
  const parts = a.split(/;\s*/);
  for (const p of b.split(/;\s*/)) if (p && !parts.includes(p)) parts.push(p);
  return parts.join('; ');
}

/** Combine two quantities of the same item: added up when the units agree, else "a + b". */
export function mergeQuantity(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return bumpQuantity(a, b) ?? `${a} + ${b}`;
}

/**
 * Read pasted CSV or tab-separated text into rows. The same item listed twice becomes one row
 * (quantities added, notes joined). An item cell like "2 milk" with no quantity column value is
 * split the way quick add splits it.
 */
export function parseImport(input: string): ImportParse {
  const text = stripFences(input);
  const firstLine = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const records = parseDelimited(text, delimiter);
  const problems: string[] = [];
  if (records.length === 0) return { rows: [], problems };

  let cols = headerColumns(records[0]!.cells);
  const body = cols ? records.slice(1) : records;
  cols ??= { item: 0, quantity: 1, category: 2, note: 3 };

  const byKey = new Map<string, ImportRow>();
  for (const { line, cells } of body) {
    const at = (i: number) => (i >= 0 ? clean(cells[i]) : '');
    let name = at(cols.item);
    let quantity: string | null = at(cols.quantity) || null;
    if (!name) {
      problems.push(`Line ${line}: no item name, skipped.`);
      continue;
    }
    if (quantity === null) {
      const p = parseQuantity(name);
      if (p.name && p.quantity) {
        name = p.name;
        quantity = p.quantity;
      }
    }
    name = clip(name);
    const key = nameKey(name);
    if (!key) {
      problems.push(`Line ${line}: no item name, skipped.`);
      continue;
    }
    const category = at(cols.category) || null;
    const note = at(cols.note);
    const seen = byKey.get(key);
    if (seen) {
      seen.quantity = mergeQuantity(seen.quantity, quantity);
      seen.note = clip(mergeNotes(seen.note, note));
      seen.category ??= category;
      continue;
    }
    byKey.set(key, { key, name, quantity, category, note: clip(note), line });
  }
  for (const r of byKey.values()) if (r.quantity) r.quantity = clip(r.quantity);
  return { rows: [...byKey.values()], problems };
}

// ---- Sections -------------------------------------------------------------------------------

/** Case, spacing and "&" / "and" insensitive key for a section name. */
function sectionKey(s: string): string {
  return nameKey(s)
    .replace(/\s*(?:&|\+|\band\b)\s*/g, ' & ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The list's section a category means, or null when it has none by that name. */
export function matchSection(category: string | null, sections: readonly string[]): string | null {
  if (!category) return null;
  const k = sectionKey(category);
  return sections.find((s) => sectionKey(s) === k) ?? null;
}

/** Categories in the rows that match no section of the list (first spelling, in row order). */
export function unknownCategories(
  rows: readonly ImportRow[],
  sections: readonly string[],
): string[] {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (!r.category || matchSection(r.category, sections)) continue;
    const k = sectionKey(r.category);
    if (!out.has(k)) out.set(k, r.category.slice(0, 60).trim());
  }
  return [...out.values()];
}

/** The list's sections with `extra` appended (skipping ones it has), within the size limit. */
export function withSections(sections: readonly string[], extra: readonly string[]): string[] {
  const out = [...sections];
  for (const s of extra) {
    if (out.length >= MAX_SECTIONS) break;
    if (!matchSection(s, out)) out.push(s);
  }
  return out;
}

// ---- Plan -----------------------------------------------------------------------------------

export type ImportAction =
  /** Not on the list: added. */
  | { kind: 'add'; row: ImportRow; name: string; section: string | null }
  /** On the list, still to buy: the quantity goes up. */
  | {
      kind: 'bump';
      row: ImportRow;
      section: string | null;
      itemId: string;
      from: string | null;
      to: string;
    }
  /** In the trolley: put back on the list with the imported quantity. */
  | {
      kind: 'uncheck';
      row: ImportRow;
      section: string | null;
      itemId: string;
      quantity: string | null;
    }
  /** On the list already and nothing to change (no quantity, or units that do not add up). */
  | {
      kind: 'keep';
      row: ImportRow;
      section: string | null;
      itemId: string;
      quantity: string | null;
    };

/**
 * What importing `rows` into a list does, following quick add's duplicate rules. A row's section
 * is its category matched to `sections`, else the section the item was last filed under.
 */
export function planImport(
  rows: readonly ImportRow[],
  live: readonly ItemLike[],
  history: readonly HistoryEntry[],
  sections: readonly string[],
): ImportAction[] {
  const known = new Map(history.map((h) => [h.key, h]));
  return rows.map((row): ImportAction => {
    const h = known.get(row.key);
    const remembered = h?.section && sections.includes(h.section) ? h.section : null;
    const section = matchSection(row.category, sections) ?? remembered;
    const dup = findDuplicate(live, row.name);
    if (!dup) return { kind: 'add', row, name: h?.name ?? tidyName(row.name), section };
    if (dup.checked) {
      return {
        kind: 'uncheck',
        row,
        section,
        itemId: dup.id,
        quantity: row.quantity ?? dup.quantity,
      };
    }
    const to = row.quantity === null ? null : bumpQuantity(dup.quantity, row.quantity);
    if (to === null) return { kind: 'keep', row, section, itemId: dup.id, quantity: dup.quantity };
    return { kind: 'bump', row, section, itemId: dup.id, from: dup.quantity, to };
  });
}
