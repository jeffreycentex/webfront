import { financeSettings } from '@webfront/shared';
import { useEffect } from 'react';
import {
  lockFinance,
  setFinanceRelockMinutes,
  unlockFinance,
  useFinanceUnlocked,
} from '@/lib/financeLock';
import { useSetting } from '../../settings/useSetting';

/**
 * Finance lock state plus its two synced settings. Pushes `financeSettings.relockMinutes` into
 * the lock state (`@/lib/financeLock`), which runs the idle / hidden-tab relock timers.
 */
export function useFinanceLock() {
  const unlocked = useFinanceUnlocked();
  const [relockMinutes, setRelockMinutes] = useSetting(financeSettings.relockMinutes);
  const [requirePasskey, setRequirePasskey] = useSetting(financeSettings.requirePasskey);
  useEffect(() => setFinanceRelockMinutes(relockMinutes), [relockMinutes]);
  return {
    unlocked,
    lock: lockFinance,
    unlock: unlockFinance,
    relockMinutes,
    setRelockMinutes,
    requirePasskey,
    setRequirePasskey,
  };
}
