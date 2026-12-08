import { useSyncExternalStore } from 'react';

/**
 * Finance screen lock STATE (owner: Finance lock workstream). Lives in lib/ so other features
 * (search, command palette, dashboard, Settings > Recently deleted) can check it without
 * importing the finance feature.
 *
 * The lock hides Finance on screen; it is not encryption (see docs/SECURITY.md). The unlocked
 * state is memory only: a reload, sign-out, idle relock or `lockFinance()` ends it.
 *
 * Relock rules while unlocked (checked by listeners installed on unlock, removed on lock):
 * - no user input (pointer, key, wheel, touch) for `relockMinutes` (setting
 *   `financeSettings.relockMinutes`, pushed in with `setFinanceRelockMinutes`; default 5);
 * - the tab has been hidden for more than `HIDDEN_RELOCK_MS`;
 * - the app's idle lock, sign-out or session loss: the auth provider calls
 *   `relockFinanceForAuthStatus` with every status change.
 * Timers in background tabs are throttled, so every check uses wall-clock time and runs again
 * when the tab becomes visible; `isFinanceUnlocked()` also answers false once a limit passed.
 */

export const DEFAULT_RELOCK_MINUTES = 5;
/** A hidden tab relocks after this long (ms). */
export const HIDDEN_RELOCK_MS = 60_000;
const CHECK_INTERVAL_MS = 10_000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

let unlockedAt: number | null = null;
let relockMinutes = DEFAULT_RELOCK_MINUTES;
let lastActivity = 0;
let hiddenAt: number | null = null;
let disarm: (() => void) | null = null;

const listeners = new Set<() => void>();
const emit = () => {
  for (const l of [...listeners]) l();
};

const hasDom = () => typeof window !== 'undefined' && typeof document !== 'undefined';

function expired(now: number): boolean {
  if (now - lastActivity >= relockMinutes * 60_000) return true;
  return hiddenAt !== null && now - hiddenAt > HIDDEN_RELOCK_MS;
}

/** Lock if a relock limit has passed. Exported for tests and callers that want a check now. */
export function checkFinanceRelock(now: number = Date.now()): void {
  if (unlockedAt !== null && expired(now)) lockFinance();
}

function arm(now: number) {
  disarm?.();
  lastActivity = now;
  hiddenAt = null;
  if (!hasDom()) return;
  if (document.visibilityState === 'hidden') hiddenAt = now;
  const touch = () => {
    lastActivity = Date.now();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt ??= Date.now();
    } else {
      checkFinanceRelock();
      hiddenAt = null;
      // Coming back counts as activity only if Finance is still unlocked.
      if (unlockedAt !== null) touch();
    }
  };
  for (const e of ACTIVITY_EVENTS) window.addEventListener(e, touch, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  const timer = setInterval(() => checkFinanceRelock(), CHECK_INTERVAL_MS);
  disarm = () => {
    for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, touch);
    document.removeEventListener('visibilitychange', onVisibility);
    clearInterval(timer);
    disarm = null;
  };
}

export function isFinanceUnlocked(): boolean {
  if (unlockedAt === null) return false;
  if (expired(Date.now())) {
    // Never emit from inside a read (this runs as a React snapshot getter).
    queueMicrotask(() => checkFinanceRelock());
    return false;
  }
  return true;
}

/** Called by the lock UI after a successful passkey or password check. */
export function unlockFinance(now: number = Date.now()): void {
  unlockedAt = now;
  arm(now);
  emit();
}

export function lockFinance(): void {
  disarm?.();
  hiddenAt = null;
  if (unlockedAt === null) return;
  unlockedAt = null;
  emit();
}

/** Minutes without input before Finance relocks (from `financeSettings.relockMinutes`). */
export function setFinanceRelockMinutes(minutes: number): void {
  const m = Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_RELOCK_MINUTES;
  if (m === relockMinutes) return;
  relockMinutes = m;
  checkFinanceRelock();
}

export function getFinanceRelockMinutes(): number {
  return relockMinutes;
}

/**
 * Auth hook point: the auth provider passes every status. Finance stays unlocked only while the
 * app is open (`signed-in` or `offline`); the idle lock, sign-out and session loss relock it.
 */
export function relockFinanceForAuthStatus(status: string): void {
  if (status !== 'signed-in' && status !== 'offline') lockFinance();
}

export function subscribeFinanceLock(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** React: re-renders when Finance locks or unlocks. */
export function useFinanceUnlocked(): boolean {
  return useSyncExternalStore(subscribeFinanceLock, isFinanceUnlocked, () => false);
}
