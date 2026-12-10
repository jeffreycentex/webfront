import { readFile } from 'node:fs/promises';
import { expect, goTo, signIn, test, uid } from './helpers';

/**
 * Mileage: save a route, log it from the page and from the dashboard widget, log a round trip,
 * set a rate for the year and export the month's CSV.
 */

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('mileage: route, page and widget logging, round trip, rate and month CSV', async ({
  page,
}) => {
  const s = uid();
  const name = `New Braunfels → Business Office ${s}`;
  const purpose = `Clinic ${s}`;
  // The browser's local date decides the month (its time zone may differ from this process's).
  const [year, monthNo] = await page.evaluate(() => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1];
  });

  await goTo(page, 'Mileage');
  await expect(page.getByRole('heading', { name: 'Mileage', level: 1 })).toBeVisible();

  // Save the route.
  await page.getByRole('button', { name: 'Add route' }).click();
  const sheet = page.getByRole('dialog', { name: 'Add route' });
  await sheet.getByLabel('Name').fill(name);
  await sheet.getByLabel('From').fill('New Braunfels');
  await sheet.getByLabel('To').fill('Business Office');
  await sheet.getByLabel('Miles one way').fill('32');
  await sheet.getByLabel('Default purpose').fill(purpose);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  const savedRoutes = page.getByRole('list', { name: 'Saved routes' });
  await expect(savedRoutes.getByText(name)).toBeVisible();

  // Log it from the page.
  const form = page.getByRole('form', { name: 'Log a trip' });
  const pickRoute = () => form.getByLabel('Saved route').selectOption({ label: `${name} (32 mi)` });
  await pickRoute();
  await expect(form.getByLabel('Miles')).toHaveValue('32');
  await expect(form.getByLabel('Purpose')).toHaveValue(purpose);
  await form.getByRole('button', { name: 'Log trip' }).click();
  const trips = page.getByRole('list', { name: 'Trips' });
  await expect(trips.getByRole('listitem').filter({ hasText: purpose })).toHaveCount(1);

  // A round trip from the same route.
  await pickRoute();
  await form.getByRole('switch', { name: 'Round trip' }).click();
  await expect(form.getByLabel('Miles')).toHaveValue('64');
  await form.getByLabel('Miles').press('Enter');
  await expect(trips.getByRole('listitem').filter({ hasText: purpose })).toHaveCount(2);
  await expect(
    trips.getByRole('listitem').filter({ hasText: purpose }).filter({ hasText: 'Round trip' }),
  ).toHaveCount(1);

  // The home-page panel: pick the route, log for today, with Undo offered.
  await goTo(page, 'Home');
  const widget = page.getByRole('form', { name: 'Log a trip for today' });
  await widget.getByLabel('Route').selectOption({ label: `${name} (32 mi)` });
  await widget.getByRole('button', { name: 'Log for today' }).click();
  const toast = page.getByRole('status').filter({ hasText: `Logged ${name}, 32 mi` });
  await expect(toast.getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(toast.getByRole('button', { name: 'Edit trip' })).toBeVisible();

  // The rate for this year.
  await goTo(page, 'Settings');
  const rates = page.getByRole('form', { name: 'Mileage rates' });
  await rates.getByRole('button', { name: 'Add a year' }).click();
  await rates.getByLabel('Year', { exact: true }).first().fill(String(year));
  await rates.getByLabel('Dollars per mile', { exact: true }).first().fill('0.7');
  await rates.getByRole('button', { name: 'Save rates' }).click();
  await expect(rates.getByText('Saved.')).toBeVisible();

  // Export this month.
  await goTo(page, 'Mileage');
  await expect(trips.getByRole('listitem').filter({ hasText: purpose })).toHaveCount(3);
  await expect(page.getByLabel('Totals')).toContainText('at $0.70/mi');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  const month = String(monthNo).padStart(2, '0');
  expect(download.suggestedFilename()).toBe(`mileage-${year}-${month}.csv`);
  const text = (await readFile((await download.path())!, 'utf8')).replace(/^﻿/, '');
  const lines = text.split('\r\n');
  expect(lines[0]).toBe('Date,From,To,Purpose,Miles,Round trip,Rate (USD/mi),Amount (USD)');
  const mine = lines.filter((l) => l.includes(purpose));
  expect(mine).toHaveLength(3);
  for (const l of mine) expect(l).toMatch(/^\d{4}-\d{2}-\d{2},New Braunfels,Business Office,/);
  expect(mine.map((l) => l.split(',').slice(4).join(',')).sort()).toEqual([
    '32,No,0.7,22.40',
    '32,No,0.7,22.40',
    '64,Yes,0.7,44.80',
  ]);
});
