import { useSyncExternalStore } from 'react';

/**
 * Finance screen lock STATE (owner: Finance lock workstream). Lives in lib/ so other features
 * (search, command palette, dashboard, Settings > Recently deleted) can check it without
 * importing the finance feature.
 *
 * The lock hides Finance on screen; it is not encryption (see docs/SECURITY.md). The unlocked
 * state is memory only: a reload, sign-out, idle relock or `lockFinance()` ends it.
 *
 * PHASE 0 STUB: always locked until `unlockFinance()` is called; the lock workstream adds the
 * passkey / password unlock flow, idle and tab-hidden relock, and the settings.
 */

let unlockedAt: number | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of [...listeners]) l();
};

export function isFinanceUnlocked(): boolean {
  return unlockedAt !== null;
}

/** Called by the lock UI after a successful passkey or password check. */
export function unlockFinance(now: number = Date.now()): void {
  unlockedAt = now;
  emit();
}

export function lockFinance(): void {
  if (unlockedAt === null) return;
  unlockedAt = null;
  emit();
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
