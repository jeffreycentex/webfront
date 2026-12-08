// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RELOCK_MINUTES,
  HIDDEN_RELOCK_MS,
  getFinanceRelockMinutes,
  isFinanceUnlocked,
  lockFinance,
  relockFinanceForAuthStatus,
  setFinanceRelockMinutes,
  subscribeFinanceLock,
  unlockFinance,
} from './financeLock';

const MIN = 60_000;
let visibility: DocumentVisibilityState = 'visible';

function setVisibility(v: DocumentVisibilityState) {
  visibility = v;
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse('2026-12-07T12:00:00Z'));
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  setFinanceRelockMinutes(DEFAULT_RELOCK_MINUTES);
});

afterEach(() => {
  lockFinance();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('finance lock relock', () => {
  it('relocks after the idle minutes without input, and input postpones it', () => {
    expect(getFinanceRelockMinutes()).toBe(5);
    unlockFinance();
    vi.advanceTimersByTime(4 * MIN);
    expect(isFinanceUnlocked()).toBe(true);
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(4 * MIN);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    vi.advanceTimersByTime(4 * MIN + 50_000);
    expect(isFinanceUnlocked()).toBe(true);
    vi.advanceTimersByTime(11_000);
    expect(isFinanceUnlocked()).toBe(false);
  });

  it('notifies subscribers once when the timer relocks', () => {
    const seen: boolean[] = [];
    const off = subscribeFinanceLock(() => seen.push(isFinanceUnlocked()));
    unlockFinance();
    vi.advanceTimersByTime(6 * MIN);
    off();
    expect(seen).toEqual([true, false]);
  });

  it('uses the configured minutes, and a shorter setting applies at once', () => {
    setFinanceRelockMinutes(1);
    unlockFinance();
    vi.advanceTimersByTime(50_000);
    expect(isFinanceUnlocked()).toBe(true);
    vi.advanceTimersByTime(20_000);
    expect(isFinanceUnlocked()).toBe(false);

    setFinanceRelockMinutes(30);
    unlockFinance();
    vi.advanceTimersByTime(20 * MIN);
    expect(isFinanceUnlocked()).toBe(true);
    setFinanceRelockMinutes(15);
    expect(isFinanceUnlocked()).toBe(false);
    // Nonsense values fall back to the default.
    setFinanceRelockMinutes(Number.NaN);
    expect(getFinanceRelockMinutes()).toBe(DEFAULT_RELOCK_MINUTES);
  });

  it('answers locked right away when time jumped (sleeping device), then emits', async () => {
    unlockFinance();
    const fn = vi.fn();
    subscribeFinanceLock(fn);
    // Jump the clock without running the interval (frozen tab).
    vi.setSystemTime(Date.now() + 10 * MIN);
    expect(isFinanceUnlocked()).toBe(false);
    expect(fn).not.toHaveBeenCalled(); // no emit during a read
    await Promise.resolve();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('relocks when the tab was hidden for more than a minute', () => {
    unlockFinance();
    setVisibility('hidden');
    vi.advanceTimersByTime(30_000);
    setVisibility('visible');
    expect(isFinanceUnlocked()).toBe(true);

    setVisibility('hidden');
    vi.advanceTimersByTime(HIDDEN_RELOCK_MS + 1_000);
    expect(isFinanceUnlocked()).toBe(false);
  });

  it('relocks on return when timers did not run while hidden', () => {
    unlockFinance();
    setVisibility('hidden');
    vi.setSystemTime(Date.now() + 2 * MIN);
    const fn = vi.fn();
    subscribeFinanceLock(fn);
    setVisibility('visible');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(isFinanceUnlocked()).toBe(false);
  });

  it('stays locked after a relock: unlocking again starts fresh', () => {
    unlockFinance();
    vi.advanceTimersByTime(6 * MIN);
    expect(isFinanceUnlocked()).toBe(false);
    unlockFinance();
    expect(isFinanceUnlocked()).toBe(true);
    vi.advanceTimersByTime(4 * MIN);
    expect(isFinanceUnlocked()).toBe(true);
  });

  it('removes its listeners while locked', () => {
    const remove = vi.spyOn(window, 'removeEventListener');
    unlockFinance();
    lockFinance();
    expect(remove).toHaveBeenCalledWith('pointerdown', expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('relocks on the app lock, sign-out and session loss, not while open', () => {
    for (const status of ['locked', 'signed-out', 'setup-required', 'loading']) {
      unlockFinance();
      relockFinanceForAuthStatus(status);
      expect(isFinanceUnlocked(), status).toBe(false);
    }
    for (const status of ['signed-in', 'offline']) {
      unlockFinance();
      relockFinanceForAuthStatus(status);
      expect(isFinanceUnlocked(), status).toBe(true);
    }
  });
});
