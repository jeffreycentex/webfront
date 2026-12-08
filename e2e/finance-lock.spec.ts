import type { CDPSession, Page } from '@playwright/test';
import { BASE_A, USER, expect, goTo, signIn, test, uid } from './helpers';

/**
 * Finance screen lock: Finance is hidden until the owner unlocks with a passkey (Chrome's virtual
 * WebAuthn authenticator stands in for Face ID / Touch ID / Windows Hello) or the password. The
 * unlocked state is memory only, so "Lock now" and a reload lock it again.
 */
test.describe.configure({ mode: 'serial' });

async function addVirtualAuthenticator(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return cdp;
}

/** Delete every passkey so other specs see an account without passkeys. */
async function deleteAllPasskeys(page: Page) {
  const session = await page.request.get('/api/auth/session');
  if (!session.ok()) return;
  const { csrfToken } = (await session.json()) as { csrfToken: string };
  const list = (await (await page.request.get('/api/auth/passkeys')).json()) as {
    passkeys: Array<{ id: string }>;
  };
  for (const p of list.passkeys) {
    await page.request.delete(`/api/auth/passkeys/${p.id}`, {
      headers: { origin: BASE_A, 'x-csrf-token': csrfToken },
    });
  }
}

const locked = (page: Page) => page.getByRole('heading', { name: 'Finance is locked' });
const financePage = (page: Page) => page.getByRole('heading', { name: 'Finance', exact: true });

async function lockNow(page: Page) {
  await goTo(page, 'Settings');
  // Settings also has "Lock now" for the whole app (Security on this device); use the Finance
  // panel's own button, which loads lazily.
  await page.locator('#panel-finance').getByRole('button', { name: 'Lock Finance now' }).click();
  await goTo(page, 'Finance');
}

test('unlock Finance with a passkey, lock it again', async ({ page }) => {
  await signIn(page);
  await addVirtualAuthenticator(page);
  try {
    // Register a passkey through Settings > Account.
    await page.goto('/settings');
    const name = `E2E ${uid()}`;
    await page.getByLabel('Name for the new passkey').fill(name);
    await page.getByRole('button', { name: 'Add passkey' }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    await goTo(page, 'Finance');
    await expect(locked(page)).toBeVisible();
    await expect(financePage(page)).toHaveCount(0);

    await page.getByRole('button', { name: /Unlock with passkey/ }).click();
    await expect(financePage(page)).toBeVisible();
    await expect(locked(page)).toHaveCount(0);

    // Settings > Finance lock > Lock now.
    await lockNow(page);
    await expect(locked(page)).toBeVisible();
    await expect(financePage(page)).toHaveCount(0);

    // Unlock again; a reload forgets it (memory only).
    await page.getByRole('button', { name: /Unlock with passkey/ }).click();
    await expect(financePage(page)).toBeVisible();
    await page.reload();
    await expect(locked(page)).toBeVisible();

    // "Require passkey" hides the password field.
    await page.goto('/settings#panel-finance');
    const require = page.getByRole('switch', { name: /Require passkey/ });
    await expect(require).toBeEnabled();
    await require.click();
    await expect(require).toHaveAttribute('aria-checked', 'true');
    await goTo(page, 'Finance');
    await expect(page.getByText(/Password unlock is off/)).toBeVisible();
    await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
    await goTo(page, 'Settings');
    await require.click();
    await expect(require).toHaveAttribute('aria-checked', 'false');
  } finally {
    await deleteAllPasskeys(page);
  }
});

test('unlock Finance with the password', async ({ page }) => {
  await signIn(page);
  await goTo(page, 'Finance');
  await expect(locked(page)).toBeVisible();

  const field = page.getByLabel('Password', { exact: true });
  await field.fill('not the password');
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Wrong password.' })).toBeVisible();
  await expect(financePage(page)).toHaveCount(0);

  await field.fill(USER.password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(financePage(page)).toBeVisible();

  await lockNow(page);
  await expect(locked(page)).toBeVisible();
});
