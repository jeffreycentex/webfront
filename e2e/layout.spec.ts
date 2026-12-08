import type { Page } from '@playwright/test';
import { expect, signIn, test } from './helpers';

/**
 * Regression: scrolling a long page past its end, or following an in-page link, must never move
 * the app shell (sidebar and header stay put). The page scrolls inside <main> only.
 */

async function shellOffsets(page: Page) {
  return page.evaluate(() => {
    const main = document.getElementById('main')!;
    const shell = main.parentElement!.parentElement!;
    return {
      doc: document.scrollingElement?.scrollTop ?? 0,
      docOverflow:
        (document.scrollingElement?.scrollHeight ?? 0) -
        (document.scrollingElement?.clientHeight ?? 0),
      win: window.scrollY,
      shellScroll: shell.scrollTop,
      shellTop: Math.round(shell.getBoundingClientRect().top),
      mainTop: Math.round(main.getBoundingClientRect().top),
      mainAtEnd: Math.abs(main.scrollHeight - main.clientHeight - main.scrollTop) < 2,
    };
  });
}

test('scrolling past the end of Settings and following section links keeps the shell in place', async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  const before = await shellOffsets(page);

  // Wheel far past the end of <main>.
  await page.locator('#main').hover();
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 800);
  await page.waitForTimeout(300);
  const wheeled = await shellOffsets(page);
  expect(wheeled.mainAtEnd).toBe(true);
  expect({ ...wheeled, mainAtEnd: undefined }).toEqual({ ...before, mainAtEnd: undefined });

  // Keyboard to the very end.
  await page.locator('#main').focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const keyed = await shellOffsets(page);
  expect({ ...keyed, mainAtEnd: undefined }).toEqual({ ...before, mainAtEnd: undefined });

  // In-page section links (#hash) scroll <main>, not the shell.
  await page.locator('#main').evaluate((m) => m.scrollTo(0, 0));
  const nav = page.getByRole('navigation', { name: 'Settings sections' });
  await nav.getByRole('link', { name: 'About' }).click();
  await page.waitForTimeout(300);
  const linked = await shellOffsets(page);
  expect(linked.shellScroll).toBe(0);
  expect(linked.doc).toBe(0);
  expect(linked.shellTop).toBe(before.shellTop);
  await expect(page.locator('#about')).toBeInViewport();

  // The document cannot scroll or bounce while the shell is mounted (Safari rubber-banding).
  const css = await page.evaluate(() => {
    const html = getComputedStyle(document.documentElement);
    return { overflow: html.overflowY, overscroll: html.overscrollBehaviorY };
  });
  expect(css).toEqual({ overflow: 'hidden', overscroll: 'none' });
  expect(linked.docOverflow).toBe(0);

  // The sidebar is still fully on screen.
  await expect(page.getByRole('link', { name: /^Home/ }).first()).toBeInViewport();
});
