import { expect, signIn, test } from './helpers';

/**
 * Foldable and tablet layouts (sizes from the iPhone Duo): a touchscreen without a mouse gets
 * finger-sized controls and always-visible row actions at any width; a short landscape phone
 * gets the tabs as a side rail; mid-size screens get the icon sidebar by default.
 */

test.describe('touchscreen at tablet width (open iPhone Duo)', () => {
  test.use({ viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true });

  test('finger-sized rows and visible row actions', async ({ page }) => {
    await signIn(page);
    await page.goto('/tasks');
    const rowH = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--row-h').trim(),
    );
    expect(rowH).toBe('44px');
    // The desktop layout (sidebar, not tabs) at this width, with the icon-only sidebar.
    const sidebar = page.locator('aside').first();
    await expect(sidebar).toBeVisible();
    expect((await sidebar.boundingBox())!.width).toBeLessThan(60);
    await page.screenshot({ path: 'test-results/duo-open-portrait-tasks.png' });
  });
});

test.describe('short landscape phone (closed iPhone Duo held sideways)', () => {
  test.use({ viewport: { width: 594, height: 372 }, hasTouch: true, isMobile: true });

  test('the tabs are a side rail, not a bottom bar', async ({ page }) => {
    await signIn(page);
    await page.goto('/mileage');
    const nav = page.getByRole('navigation', { name: 'Main' });
    await expect(nav).toBeVisible();
    const box = (await nav.boundingBox())!;
    expect(box.x).toBeLessThan(5);
    expect(box.height).toBeGreaterThan(box.width);
    expect(box.width).toBeLessThan(80);
    // All of the height below the header is content.
    const main = (await page.locator('#main').boundingBox())!;
    expect(main.y + main.height).toBeGreaterThan(372 - 2);
    await nav.getByRole('link', { name: 'Home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.screenshot({ path: 'test-results/duo-closed-landscape-home.png' });
  });
});

test.describe('closed iPhone Duo held upright', () => {
  test.use({ viewport: { width: 382, height: 618 }, hasTouch: true, isMobile: true });

  test('keeps the bottom tab bar', async ({ page }) => {
    await signIn(page);
    await page.goto('/mileage');
    const box = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(box.width).toBeGreaterThan(box.height);
    expect(box.y + box.height).toBeGreaterThan(618 - 2);
  });
});

test.describe('mouse at mid width', () => {
  test.use({ viewport: { width: 1000, height: 800 } });

  test('icon sidebar by default; Collapse/Expand still wins', async ({ page }) => {
    await signIn(page);
    await page.evaluate(() => localStorage.removeItem('wf.sidebar'));
    await page.goto('/');
    const sidebar = page.locator('aside').first();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeLessThan(60);
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeGreaterThan(150);
    await page.reload();
    await expect.poll(async () => (await sidebar.boundingBox())!.width).toBeGreaterThan(150);
    await page.evaluate(() => localStorage.removeItem('wf.sidebar'));
  });
});
