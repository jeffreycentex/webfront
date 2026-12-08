import type { ReactNode } from 'react';
import { Button, EmptyState } from '@/ui';
import { unlockFinance, useFinanceUnlocked } from '@/lib/financeLock';

/**
 * PHASE 0 STUB (owner: lock workstream). Renders `children` only when Finance is unlocked;
 * otherwise an unlock screen. The real version unlocks with a passkey (Face ID / Touch ID /
 * Windows Hello) via /api/auth/step-up, falls back to the account password, and relocks on idle.
 */
export function FinanceGate({ children }: { children: ReactNode }) {
  const unlocked = useFinanceUnlocked();
  if (unlocked) return <>{children}</>;
  return (
    <EmptyState title="Finance is locked" className="py-10">
      <Button variant="primary" onClick={() => unlockFinance()}>
        Unlock (stub)
      </Button>
    </EmptyState>
  );
}
