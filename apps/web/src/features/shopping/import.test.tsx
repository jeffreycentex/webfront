// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearLocalData, patch, reader } from '@/data';
import { ToastProvider } from '@/ui';
import {
  matchSection,
  mergeQuantity,
  parseDelimited,
  parseImport,
  planImport,
  unknownCategories,
  withSections,
} from './importCsv';
import type { ItemLike } from './logic';
import { ShoppingPage } from './ShoppingPage';
import { addItem, createList, importItems, undoImport } from './store';

const SKILL_SAMPLE = `\`\`\`csv
item,quantity,category,note
Chicken thighs,2 lb,Meat & fish,Curry; sheet-pan dinner
Yellow onions,3,Produce,
Cilantro,1 bunch,Produce,Curry; rice bowls
"Tomatoes, diced",2 cans,Canned & jarred,Chili
Ground cumin,1 jar,Spices & seasonings,Chili; curry
\`\`\``;

describe('CSV parsing', () => {
  it('handles quotes, doubled quotes, embedded newlines and CRLF', () => {
    const recs = parseDelimited('a,"b, c","say ""hi"""\r\n"two\nlines",x\r\n\r\nlast');
    expect(recs).toEqual([
      { line: 1, cells: ['a', 'b, c', 'say "hi"'] },
      { line: 2, cells: ['two\nlines', 'x'] },
      { line: 5, cells: ['last'] },
    ]);
  });

  it('reads the meal-prep skill format, fences and all', () => {
    const { rows, problems } = parseImport(SKILL_SAMPLE);
    expect(problems).toEqual([]);
    expect(rows.map((r) => [r.name, r.quantity, r.category, r.note])).toEqual([
      ['Chicken thighs', '2 lb', 'Meat & fish', 'Curry; sheet-pan dinner'],
      ['Yellow onions', '3', 'Produce', ''],
      ['Cilantro', '1 bunch', 'Produce', 'Curry; rice bowls'],
      ['Tomatoes, diced', '2 cans', 'Canned & jarred', 'Chili'],
      ['Ground cumin', '1 jar', 'Spices & seasonings', 'Chili; curry'],
    ]);
  });

  it('works without a header, with tabs, and with columns in any order', () => {
    expect(
      parseImport('Milk,2,Dairy\nEggs').rows.map((r) => [r.name, r.quantity, r.category]),
    ).toEqual([
      ['Milk', '2', 'Dairy'],
      ['Eggs', null, null],
    ]);
    const tsv = parseImport('Section\tItem\tQty\nDairy\tMilk\t2');
    expect(tsv.rows[0]).toMatchObject({ name: 'Milk', quantity: '2', category: 'Dairy' });
  });

  it('merges repeated items and splits "2 milk" when there is no quantity', () => {
    const { rows } = parseImport(
      'item,quantity,category,note\nOnions,2,Produce,Curry\nonions,3,,Chili\n2 milk,,Dairy,\nRice,1 bag,,\nRice,500 g,,',
    );
    expect(rows.map((r) => [r.name, r.quantity, r.category, r.note])).toEqual([
      ['Onions', '5', 'Produce', 'Curry; Chili'],
      ['milk', '2', 'Dairy', ''],
      ['Rice', '1 bag + 500 g', null, ''],
    ]);
    expect(mergeQuantity(null, '2')).toBe('2');
  });

  it('reports lines with no item name', () => {
    const { rows, problems } = parseImport('item,quantity\n,2\nTea,1');
    expect(rows.map((r) => r.name)).toEqual(['Tea']);
    expect(problems).toEqual(['Line 2: no item name, skipped.']);
  });
});

describe('sections', () => {
  const sections = ['Produce', 'Meat & fish', 'Dairy', 'Other'];
  it('matches categories ignoring case, spacing and and/&', () => {
    expect(matchSection('produce', sections)).toBe('Produce');
    expect(matchSection('Meat and Fish', sections)).toBe('Meat & fish');
    expect(matchSection('Spices', sections)).toBeNull();
    expect(matchSection(null, sections)).toBeNull();
  });

  it('lists unknown categories once and appends them within the limit', () => {
    const { rows } = parseImport('a,,Spices\nb,,spices\nc,,Produce\nd,,Deli');
    const unknown = unknownCategories(rows, sections);
    expect(unknown).toEqual(['Spices', 'Deli']);
    expect(withSections(sections, unknown)).toEqual([...sections, 'Spices', 'Deli']);
    const full = Array.from({ length: 40 }, (_, i) => `S${i}`);
    expect(withSections(full, ['New'])).toHaveLength(40);
  });
});

describe('planImport', () => {
  const item = (id: string, name: string, over: Partial<ItemLike> = {}): ItemLike => ({
    id,
    name,
    checked: false,
    quantity: null,
    section: null,
    sortKey: id,
    ...over,
  });

  it('follows the quick add duplicate rules', () => {
    const { rows } = parseImport('Milk,2\nEggs,6\nTea,\nJam,1 jar\nBread,1,Bakery');
    const live = [
      item('1', 'milk', { quantity: '1' }),
      item('2', 'Eggs', { checked: true, quantity: '12' }),
      item('3', 'Tea'),
      item('4', 'Jam', { quantity: '2' }),
    ];
    const history = [{ key: 'bread', name: 'Sourdough?', count: 1, lastUsed: 0, section: 'Dairy' }];
    const plan = planImport(rows, live, history, ['Bakery', 'Dairy']);
    expect(plan.map((a) => a.kind)).toEqual(['bump', 'uncheck', 'keep', 'keep', 'add']);
    expect(plan[0]).toMatchObject({ from: '1', to: '3' });
    expect(plan[1]).toMatchObject({ quantity: '6' });
    // the category wins over the remembered section
    expect(plan[4]).toMatchObject({ section: 'Bakery' });
  });
});

beforeEach(async () => {
  localStorage.clear();
  await clearLocalData();
});
afterEach(cleanup);

const live = (listId: string) => reader.list('shoppingItems', { where: { listId } });

describe('importItems', () => {
  it('adds, bumps, unchecks and adds sections, and undo takes it back', async () => {
    const list = await createList('Groceries');
    const milk = await addItem(list.id, '1 milk');
    const eggs = await addItem(list.id, 'eggs');
    if (milk.kind !== 'added' || eggs.kind !== 'added') throw new Error('expected adds');
    await patch('shoppingItems', eggs.item.id, { checked: true });

    const { rows } = parseImport(
      'item,quantity,category,note\nMilk,2,Dairy,Curry\nEggs,6,Dairy,\nCumin,1 jar,Spices,Chili',
    );
    const r = await importItems(list.id, rows, ['Spices']);
    expect(r).toMatchObject({ added: 1, updated: 2 });

    const after = await live(list.id);
    const by = (n: string) => after.find((i) => i.name === n)!;
    expect(by('Milk')).toMatchObject({ quantity: '3', section: 'Dairy', note: 'Curry' });
    expect(by('Eggs')).toMatchObject({ checked: false, quantity: '6' });
    expect(by('Cumin')).toMatchObject({ quantity: '1 jar', section: 'Spices', note: 'Chili' });
    expect((await reader.get('shoppingLists', list.id))!.sections.at(-1)).toBe('Spices');

    await undoImport(r.undo);
    const undone = await live(list.id);
    expect(undone.map((i) => i.name).sort()).toEqual(['Eggs', 'Milk']);
    expect(undone.find((i) => i.name === 'Milk')).toMatchObject({
      quantity: '1',
      section: null,
      note: '',
    });
    expect(undone.find((i) => i.name === 'Eggs')).toMatchObject({ checked: true, quantity: null });
  });
});

describe('Import UI', () => {
  it('pastes CSV, previews it, unticks one row and imports the rest', async () => {
    const user = userEvent.setup();
    const list = await createList('Groceries');
    render(
      <MemoryRouter initialEntries={['/shopping']}>
        <ToastProvider>
          <ShoppingPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole('button', { name: 'Import' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import items' });
    // userEvent.type treats { and [ specially; paste the text instead.
    await user.click(within(dialog).getByLabelText('Paste a CSV list'));
    await user.paste(SKILL_SAMPLE);
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));

    expect(await within(dialog).findByText(/Not sections of Groceries/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Ground cumin' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add 4 to Groceries' }));

    await waitFor(async () => expect(await live(list.id)).toHaveLength(4));
    const names = (await live(list.id)).map((i) => i.name);
    expect(names).not.toContain('Ground cumin');
    // only the unknown category still used by a chosen row becomes a section
    const sections = (await reader.get('shoppingLists', list.id))!.sections;
    expect(sections).toContain('Canned & jarred');
    expect(sections).not.toContain('Spices & seasonings');
    expect(await screen.findByText('Groceries: added 4')).toBeInTheDocument();
  });
});
