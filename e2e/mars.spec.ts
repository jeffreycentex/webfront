import { readFile } from 'node:fs/promises';
import { expect, goTo, signIn, test, uid } from './helpers';

/**
 * MARS net log: off by default; switch it on in Settings, run a net (Start, Pause, Resume,
 * End), add an entry by hand, export the UTC month's CSV.
 */

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test('mars: switch on, run a net, add by hand, month CSV', async ({ page }) => {
  const s = uid();
  const comment = `QSL ${s}`;
  const nav = page.getByRole('navigation', { name: 'Main' });

  await goTo(page, 'Settings');
  const toggle = page.getByRole('switch', { name: 'Show the MARS net logger' });
  if ((await toggle.getAttribute('aria-checked')) !== 'true') {
    await expect(nav.getByRole('link', { name: 'MARS', exact: true })).toHaveCount(0);
    await toggle.click();
  }
  await expect(nav.getByRole('link', { name: 'MARS', exact: true })).toBeVisible();

  await goTo(page, 'MARS');
  await expect(page.getByRole('heading', { name: 'MARS net log', level: 1 })).toBeVisible();

  // Run a net.
  await page.getByRole('button', { name: '6TX1', exact: true }).click();
  await page.getByRole('switch', { name: 'ANCS' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('timer', { name: 'Time on the net' })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.getByRole('button', { name: 'One more message' }).click();
  await page.getByLabel('Comment (optional)').fill(comment);
  // Survives a reload while running.
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByLabel('Comment (optional)')).toHaveValue(comment);
  await page.getByRole('button', { name: 'End' }).click();
  const list = page.getByRole('list', { name: 'Check-ins' });
  const row = list.getByRole('listitem').filter({ hasText: comment });
  await expect(row).toContainText('0.1 h');
  await expect(row).toContainText('ANCS');
  await expect(row).toContainText('1 msg');

  // Add one by hand (today, UTC).
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Add check-in' });
  await sheet.getByLabel('Net').fill(`Special ${s}`);
  await sheet.getByLabel('Start (UTC)').fill('00:00');
  await sheet.getByLabel('End (UTC)').fill('01:01');
  await sheet.getByLabel('Messages').fill('4');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(list.getByRole('listitem').filter({ hasText: `Special ${s}` })).toContainText(
    '1.1 h',
  );

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  const now = new Date();
  const slug = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  expect(download.suggestedFilename()).toBe(`mars-${slug}.csv`);
  const text = (await readFile((await download.path())!, 'utf8')).replace(/^﻿/, '');
  const lines = text.split('\r\n');
  expect(lines[0]).toBe(
    'Date (UTC),Net,Start (UTC),End (UTC),Paused (min),Hours,Messages,NCS,ANCS,Exercise,Freq,Comment',
  );
  expect(lines.find((l) => l.includes(comment))).toMatch(/,6TX1,.*,0\.1,1,No,Yes,No,,QSL /);
  expect(lines.find((l) => l.includes(`Special ${s}`))).toMatch(/,00:00,01:01,0,1\.1,4,/);
  expect(lines.filter((l) => l.startsWith('Total,'))).toHaveLength(1);
});
