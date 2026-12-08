// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { financeSettings, STEP_UP_API } from '@webfront/shared';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthState } from '@/auth/context';
import { localVerifier } from '@/auth/localVerifier';
import { put } from '@/data';
import { getFinanceRelockMinutes, isFinanceUnlocked, lockFinance } from '@/lib/financeLock';
import { FinanceGate } from './FinanceGate';
import FinanceLockSettings from './FinanceLockSettings';

const webauthn = vi.hoisted(() => ({
  startAuthentication: vi.fn(),
  browserSupportsWebAuthn: vi.fn(() => true),
}));
vi.mock('@simplewebauthn/browser', () => webauthn);

const OPTIONS = { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost', userVerification: 'required' };
const ASSERTION = {
  id: 'abc',
  rawId: 'abc',
  type: 'public-key',
  response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA' },
  clientExtensionResults: {},
};
const OK = { ok: true, verifiedAt: '2026-12-07T12:00:00.000Z' };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
const apiError = (status: number, code: string, details?: unknown) =>
  json({ error: { code, message: code, ...(details ? { details } : {}) } }, status);

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
let routes: Record<string, Handler>;
let fetchMock: ReturnType<typeof vi.fn>;

const setSetting = (key: string, value: unknown) =>
  put('settings', { value: value as never }, { id: key });

function authState(patch: Partial<AuthState> = {}): AuthState {
  return {
    status: 'signed-in',
    session: null,
    passkeysAvailable: true,
    serverReachable: true,
    setup: vi.fn(),
    login: vi.fn(),
    loginWithPasskey: vi.fn(),
    logout: vi.fn(),
    refresh: vi.fn(),
    lock: vi.fn(),
    unlock: vi.fn(),
    unlockWithPassword: vi.fn(),
    ...patch,
  };
}

function renderGate(auth: Partial<AuthState> = {}) {
  const wrap = (ui: ReactNode) => (
    <AuthContext.Provider value={authState(auth)}>{ui}</AuthContext.Provider>
  );
  return render(wrap(<FinanceGate>{<p>Secret expenses</p>}</FinanceGate>));
}

const bodyOf = (path: string) => {
  const call = fetchMock.mock.calls.find(([u]) => u === path);
  return call ? JSON.parse((call[1] as RequestInit).body as string) : undefined;
};

beforeEach(async () => {
  localStorage.clear();
  lockFinance();
  webauthn.startAuthentication.mockReset();
  webauthn.browserSupportsWebAuthn.mockReturnValue(true);
  routes = {
    [STEP_UP_API.options]: () => json({ options: OPTIONS }),
    [STEP_UP_API.verify]: () => json(OK),
    [STEP_UP_API.password]: (_u, init) =>
      JSON.parse(init.body as string).password === 'right password'
        ? json(OK)
        : apiError(401, 'wrong_password'),
    '/api/auth/passkeys': () => json({ passkeys: [] }),
  };
  fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const h = routes[url];
    return h ? h(url, init) : json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  await setSetting(financeSettings.requirePasskey.key, false);
  await setSetting(financeSettings.relockMinutes.key, 5);
});

afterEach(() => {
  cleanup();
  lockFinance();
  vi.unstubAllGlobals();
});

describe('FinanceGate', () => {
  it('hides Finance until a passkey check succeeds', async () => {
    webauthn.startAuthentication.mockResolvedValue(ASSERTION);
    renderGate();
    expect(screen.getByRole('heading', { name: 'Finance is locked' })).toBeInTheDocument();
    expect(screen.queryByText('Secret expenses')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Unlock with passkey/ }));
    expect(await screen.findByText('Secret expenses')).toBeInTheDocument();
    expect(webauthn.startAuthentication).toHaveBeenCalledWith({ optionsJSON: OPTIONS });
    expect(bodyOf(STEP_UP_API.verify)).toEqual({ response: ASSERTION });
    expect(isFinanceUnlocked()).toBe(true);
  });

  it('says so when the passkey prompt is cancelled', async () => {
    webauthn.startAuthentication.mockRejectedValue(
      Object.assign(new Error('nope'), { name: 'NotAllowedError' }),
    );
    renderGate();
    await userEvent.click(screen.getByRole('button', { name: /Unlock with passkey/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The passkey check was cancelled. Try again, or use your password.',
    );
    expect(fetchMock.mock.calls.some(([u]) => u === STEP_UP_API.verify)).toBe(false);
    expect(isFinanceUnlocked()).toBe(false);
  });

  it('explains an account without passkeys', async () => {
    routes[STEP_UP_API.options] = () => apiError(409, 'no_passkeys');
    renderGate();
    await userEvent.click(screen.getByRole('button', { name: /Unlock with passkey/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/no passkeys/);
    expect(webauthn.startAuthentication).not.toHaveBeenCalled();
  });

  it('reports a rejected assertion and rate limiting', async () => {
    webauthn.startAuthentication.mockResolvedValue(ASSERTION);
    routes[STEP_UP_API.verify] = () => apiError(400, 'passkey_failed');
    renderGate();
    await userEvent.click(screen.getByRole('button', { name: /Unlock with passkey/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The passkey was not accepted.');

    routes[STEP_UP_API.verify] = () => apiError(429, 'rate_limited', { retryAfterSeconds: 8 });
    await userEvent.click(screen.getByRole('button', { name: /Unlock with passkey/ }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts. Wait 8 s'),
    );
  });

  it('unlocks with the password online, and says when it is wrong', async () => {
    renderGate();
    const field = screen.getByLabelText('Password');
    await userEvent.type(field, 'nope nope nope');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password.');
    expect(isFinanceUnlocked()).toBe(false);

    await userEvent.clear(field);
    await userEvent.type(field, 'right password');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('Secret expenses')).toBeInTheDocument();
    expect(bodyOf(STEP_UP_API.password)).toEqual({ password: 'nope nope nope' });
  });

  it('offline: checks the password with the local verifier, without the server', async () => {
    await localVerifier.set('right password');
    renderGate({ status: 'offline', serverReachable: false });
    expect(screen.getByRole('button', { name: /Unlock with passkey/ })).toBeDisabled();
    expect(screen.getByText('Passkey unlock needs a connection.')).toBeInTheDocument();

    const field = screen.getByLabelText('Password');
    await userEvent.type(field, 'wrong password');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password.');
    await userEvent.clear(field);
    await userEvent.type(field, 'right password');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('Secret expenses')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offline without a stored verifier: explains it needs a connection', async () => {
    renderGate({ status: 'offline', serverReachable: false });
    await userEvent.type(screen.getByLabelText('Password'), 'right password');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/needs a connection/);
    expect(isFinanceUnlocked()).toBe(false);
  });

  it('falls back to the local verifier when the server turns out unreachable', async () => {
    await localVerifier.set('right password');
    routes[STEP_UP_API.password] = () => {
      throw new TypeError('Failed to fetch');
    };
    renderGate();
    await userEvent.type(screen.getByLabelText('Password'), 'right password');
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('Secret expenses')).toBeInTheDocument();
  });

  it('hides the password when a passkey is required', async () => {
    await setSetting(financeSettings.requirePasskey.key, true);
    routes['/api/auth/passkeys'] = () =>
      json({
        passkeys: [
          {
            id: 'p1',
            name: 'Mac',
            backedUp: true,
            createdAt: '2026-12-01T00:00:00.000Z',
            lastUsedAt: null,
          },
        ],
      });
    renderGate();
    expect(await screen.findByText(/Password unlock is off/)).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => u === '/api/auth/passkeys')).toBe(true),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
  });

  it('offers the password right away when a passkey is required but the account has none', async () => {
    await setSetting(financeSettings.requirePasskey.key, true);
    renderGate();
    // The setting loads asynchronously (the first frame uses the default); wait for the
    // passkey check that only runs once "Require passkey" is known to be on.
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => u === '/api/auth/passkeys')).toBe(true),
    );
    await waitFor(() => expect(screen.getByLabelText('Password')).toBeInTheDocument());
  });

  it('shows the password anyway when the account turns out to have no passkeys', async () => {
    await setSetting(financeSettings.requirePasskey.key, true);
    routes['/api/auth/passkeys'] = () =>
      json({
        passkeys: [
          {
            id: 'p1',
            name: 'Mac',
            backedUp: true,
            createdAt: '2026-12-01T00:00:00.000Z',
            lastUsedAt: null,
          },
        ],
      });
    routes[STEP_UP_API.options] = () => apiError(409, 'no_passkeys');
    renderGate();
    await screen.findByText(/Password unlock is off/);
    await userEvent.click(screen.getByRole('button', { name: /Unlock with passkey/ }));
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
  });

  it('offers only the password where passkeys are not supported', () => {
    webauthn.browserSupportsWebAuthn.mockReturnValue(false);
    renderGate();
    expect(screen.queryByRole('button', { name: /Unlock with passkey/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
  });
});

describe('FinanceLockSettings', () => {
  const renderSettings = () =>
    render(
      <AuthContext.Provider value={authState()}>
        <FinanceLockSettings />
      </AuthContext.Provider>,
    );

  it('disables "Require passkey" without passkeys', async () => {
    renderSettings();
    expect(await screen.findByText(/Add a passkey in Settings/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Require passkey/ })).toBeDisabled();
    expect(screen.getByText(/not encryption/)).toBeInTheDocument();
  });

  it('turns "Require passkey" on when the account has passkeys', async () => {
    routes['/api/auth/passkeys'] = () =>
      json({
        passkeys: [
          {
            id: 'p1',
            name: 'Mac',
            backedUp: true,
            createdAt: '2026-12-01T00:00:00.000Z',
            lastUsedAt: null,
          },
        ],
      });
    renderSettings();
    const sw = screen.getByRole('switch', { name: /Require passkey/ });
    await waitFor(() => expect(sw).toBeEnabled());
    await userEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
  });

  it('sets the relock minutes and locks now', async () => {
    const { unlockFinance } = await import('@/lib/financeLock');
    unlockFinance();
    renderSettings();
    const select = screen.getByLabelText(/Lock Finance again after/);
    expect([...(select as HTMLSelectElement).options].map((o) => o.value)).toEqual([
      '1',
      '5',
      '15',
      '30',
      '60',
    ]);
    await userEvent.selectOptions(select, '15');
    await waitFor(() => expect(getFinanceRelockMinutes()).toBe(15));

    await userEvent.click(screen.getByRole('button', { name: 'Lock Finance now' }));
    expect(isFinanceUnlocked()).toBe(false);
    expect(screen.getByRole('button', { name: 'Lock Finance now' })).toBeDisabled();
  });
});
