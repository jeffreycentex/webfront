import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, goTo, signIn, test, uid, USER } from './helpers';

/**
 * Finance > expenses: unlock, quick add (one refund), edit in the sheet, export the month as
 * CSV. Everything is suffixed so reruns on the same server never collide.
 */

/**
 * Unlock Finance from its lock screen. The single place that knows HOW it unlocks, so the
 * coordinator can swap the stub button for the real passkey / password flow.
 */
async function unlockFinance(page: Page) {
  await page.getByLabel('Password', { exact: true }).fill(USER.password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Finance', level: 1 })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('expenses: add (with a refund), edit, export CSV', async ({ page }) => {
  const s = uid();
  await goTo(page, 'Finance');
  await unlockFinance(page);

  const form = page.getByRole('form', { name: 'Add expense' });
  const what = form.getByLabel('What');

  // First entry: typed fast, saved with Enter, focus back on What.
  await what.fill(`Printer paper ${s}`);
  await form.getByLabel('Where').fill('Office Depot, New Braunfels');
  await form.getByLabel('Amount').fill('$12.34');
  await form.getByLabel('Purpose').fill('Client report');
  await form.getByLabel('Category').fill('Supplies');
  await form.getByLabel('Business').check();
  await form.getByLabel('Category').press('Enter');
  await expect(page.getByRole('button', { name: `Printer paper ${s}` })).toBeVisible();
  await expect(what).toBeFocused();
  await expect(what).toHaveValue('');

  // Second entry: a refund; Business is remembered from the last entry.
  await expect(form.getByLabel('Business')).toBeChecked();
  await what.fill(`Returned toner ${s}`);
  await form.getByLabel('Amount').fill('-4.50');
  await form.getByLabel('Amount').press('Enter');
  await expect(page.getByRole('button', { name: `Returned toner ${s}` })).toBeVisible();
  const refundRow = page.locator('tr').filter({ hasText: `Returned toner ${s}` });
  await expect(refundRow.getByTestId('expense-amount')).toHaveText('-$4.50');

  // Edit the first one: new amount and a note with a comma and a line break.
  await page.getByRole('button', { name: `Printer paper ${s}` }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit expense' });
  await sheet.getByLabel('Amount').fill('15.00');
  await sheet.getByLabel('Notes').fill('Two reams,\n=keep receipt');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  const paperRow = page.locator('tr').filter({ hasText: `Printer paper ${s}` });
  await expect(paperRow.getByTestId('expense-amount')).toHaveText('$15.00');

  // Export the month.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^expenses-\d{4}-\d{2}\.csv$/);
  const path = await download.path();
  const text = await readFile(path, 'utf8');
  expect(text.charCodeAt(0)).toBe(0xfeff);
  const lines = text.slice(1).split('\r\n');
  expect(lines[0]).toBe('Date,What,Where,Amount (USD),Purpose,Business expense,Category,Notes');
  const paper = lines.find((l) => l.includes(`Printer paper ${s}`));
  expect(paper).toMatch(
    new RegExp(
      `^\\d{4}-\\d{2}-\\d{2},Printer paper ${s},"Office Depot, New Braunfels",15.00,Client report,Yes,Supplies,"Two reams,\\n=keep receipt"$`,
    ),
  );
  expect(lines.find((l) => l.includes(`Returned toner ${s}`))).toMatch(
    new RegExp(`,Returned toner ${s},,-4\\.50,,Yes,,$`),
  );
});
